// Sell a tokenised stock for native HYPE on Elysium. The way back from buy-stock.mjs, for taking
// the pool's stock out as the one asset that has a proven road to an exchange.
//
//   node tools/sell-stock.mjs wNVDAx all          # checks and quotes; signs nothing
//   node tools/sell-stock.mjs wNVDAx all --send   # approve if needed, rehearse, then sell
//   node tools/sell-stock.mjs wNVDAx 0.004 --send
//
// The same v4 pool as the buy, crossed the other way: swap the stock in (0x06), settle the stock
// owed (0x0c), take all the HYPE due (0x0f). Selling a token differs from buying with HYPE in one
// way - the UniversalRouter collects a token through Permit2, so the stock is approved to Permit2
// and Permit2 is told the router may draw it. Both allowances are for the amount sold and no more.
//
// It quotes on Uniswap's own Quoter, refuses a sale that moves the price more than MAX_IMPACT,
// rehearses the exact call before signing it, and afterwards reports what the wallet's HYPE did.
// It signs with DEPLOYER_KEY from .env.deploy; the key is never printed.
import { readFileSync } from 'node:fs';
import {
  concatHex, createPublicClient, createWalletClient, encodeAbiParameters, erc20Abi, formatEther, formatUnits, http, keccak256, parseAbi, parseUnits,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ASSETS, HYPE, assetBy } from '../src/assets.js';
import { elysium, explore } from '../src/chain.js';

const ROUTER = '0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a';     // UniversalRouter 2.2.0
const QUOTER = '0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5';     // v4 Quoter
const PERMIT2 = '0x000000000022D473030F116dDEE9F6B43aC78BA3';    // the same address on every chain
const MAX_IMPACT = 0.02;       // refuse if the sale moves the pool's price more than this
const SLIPPAGE = 0.005;        // and accept at most this much less than the quote

const keyType = { type: 'tuple', components: [
  { name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' },
] };
const swapType = [{ type: 'tuple', components: [
  { ...keyType, name: 'poolKey' }, { name: 'zeroForOne', type: 'bool' }, { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMinimum', type: 'uint128' }, { name: 'hookData', type: 'bytes' },
] }];
const pair = [{ type: 'address' }, { type: 'uint256' }];
const abi = parseAbi([
  'function quoteExactInputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData)) returns (uint256 amountOut, uint256 gasEstimate)',
  'function execute(bytes commands, bytes[] inputs, uint256 deadline) payable',
  'function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)',
  'function approve(address token, address spender, uint160 amount, uint48 expiration)',
]);
const die = (msg) => { console.error(msg); process.exit(1); };

const [which, amountArg, flag] = process.argv.slice(2);
const stock = assetBy(which);
const stocks = ASSETS.filter((a) => a.pool).map((a) => a.symbol).join('|');
if (!stock?.pool || !/^(all|\d+(\.\d+)?)$/.test(amountArg ?? '') || (flag && flag !== '--send')) die(`usage: node tools/sell-stock.mjs <${stocks}> <amount|all> [--send]`);

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);

const transport = http(env.ELYSIUM_RPC || undefined, { retryCount: 6, retryDelay: 500 });
const client = createPublicClient({ chain: elysium, transport });
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');

// --- the pool, checked against the catalogue; and Permit2, which has to be there ---------------------
const poolKey = { currency0: HYPE, currency1: stock.address, fee: 3000, tickSpacing: 60, hooks: HYPE };
if (keccak256(encodeAbiParameters([keyType], [poolKey])) !== stock.pool) die(`The pool key does not hash to ${stock.symbol}'s pool id in src/assets.js. Nothing was signed.`);
if (((await client.getCode({ address: PERMIT2 })) ?? '0x') === '0x') die('Permit2 is not deployed at its usual address on this chain. Nothing was signed.');

const token = (functionName, args = []) => client.readContract({ address: stock.address, abi: erc20Abi, functionName, args });
const [symbol, held, hypeBefore] = await Promise.all([token('symbol'), token('balanceOf', [account.address]), client.getBalance({ address: account.address })]);
if (symbol !== stock.symbol) die(`${stock.address} calls itself ${symbol}, not ${stock.symbol}. Nothing was signed.`);
// A dry run may come before the wallet holds anything; it still quotes the amount that was asked.
const amountIn = amountArg === 'all' ? held : parseUnits(amountArg, stock.decimals);
if (amountIn === 0n) die(`Nothing to sell: the wallet holds no ${stock.symbol}.`);
const sold = Number(formatUnits(amountIn, stock.decimals));

// --- what would it get? ---------------------------------------------------------------------------
const quote = (amount) => client.simulateContract({
  address: QUOTER, abi, functionName: 'quoteExactInputSingle', args: [{ poolKey, zeroForOne: false, exactAmount: amount, hookData: '0x' }],
}).then((r) => r.result[0]);
const [out, probe] = await Promise.all([quote(amountIn), quote(amountIn / 1000n)]);
if (out === 0n || probe === 0n) die('The pool quoted nothing. Nothing was signed.');
const price = Number(formatEther(out)) / sold;
const marginal = Number(formatEther(probe)) / (sold / 1000);
const impact = 1 - price / marginal;
const minOut = out * BigInt(Math.round((1 - SLIPPAGE) * 10_000)) / 10_000n;

console.log(`account   ${account.address}  holds ${formatUnits(held, stock.decimals)} ${stock.symbol}, ${formatEther(hypeBefore)} HYPE`);
console.log(`pool      ${stock.pool.slice(0, 18)}… (Uniswap v4, HYPE/${stock.symbol}, 0.3%)`);
console.log(`sell      ${sold} ${stock.symbol} -> ${formatEther(out)} HYPE`);
console.log(`price     1 ${stock.symbol} = ${price.toFixed(4)} HYPE (the pool starts at ${marginal.toFixed(4)}; impact ${(impact * 100).toFixed(2)}%)`);
console.log(`at least  ${formatEther(minOut)} HYPE, or the swap reverts`);
if (impact > MAX_IMPACT) die(`That moves the pool ${(impact * 100).toFixed(2)}%, over the ${MAX_IMPACT * 100}% limit. Sell less, or split it. Nothing was signed.`);
if (held < amountIn) die(`The wallet holds ${formatUnits(held, stock.decimals)} ${stock.symbol}, less than that. ${flag === '--send' ? 'Nothing was signed.' : 'This was only a quote.'}`);
if (flag !== '--send') { console.log('\nDRY RUN - add --send to sell it.'); process.exit(0); }

// --- the two allowances the router collects through --------------------------------------------------
const wallet = createWalletClient({ account, chain: elysium, transport });
const signed = async (label, request) => {
  // The node's own estimate ran a few hundred gas short on a swap here. Unused gas is not charged.
  const gas = await client.estimateContractGas({ account, ...request }) * 3n / 2n;
  const hash = await wallet.writeContract({ ...request, gas });
  if ((await client.waitForTransactionReceipt({ hash })).status !== 'success') die(`${label} reverted: ${explore(hash)}`);
  console.log(`${label.padEnd(9)} ${explore(hash)}`);
  return hash;
};
if (await token('allowance', [account.address, PERMIT2]) < amountIn) {
  await signed('approved', { address: stock.address, abi: erc20Abi, functionName: 'approve', args: [PERMIT2, amountIn] });
}
const now = Math.floor(Date.now() / 1000);
const [allowed, expires] = await client.readContract({ address: PERMIT2, abi, functionName: 'allowance', args: [account.address, stock.address, ROUTER] });
if (allowed < amountIn || expires < now + 600) {
  await signed('permitted', { address: PERMIT2, abi, functionName: 'approve', args: [stock.address, ROUTER, amountIn, now + 3600] });
}

// --- the call, a rehearsal of it, then the real thing -------------------------------------------------
const actions = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [concatHex(['0x06', '0x0c', '0x0f']), [
  encodeAbiParameters(swapType, [{ poolKey, zeroForOne: false, amountIn, amountOutMinimum: minOut, hookData: '0x' }]),
  encodeAbiParameters(pair, [stock.address, amountIn]),
  encodeAbiParameters(pair, [HYPE, minOut]),
]]);
const request = { address: ROUTER, abi, functionName: 'execute', args: ['0x10', [actions], BigInt(now + 600)], account };
await client.simulateContract(request).catch((e) => die(`The sale would revert: ${e.shortMessage ?? e.message}`));
console.log('rehearsed the sale goes through');
await signed('sold', request);
const [left, hypeAfter] = await Promise.all([token('balanceOf', [account.address]), client.getBalance({ address: account.address })]);
console.log(`the wallet went from ${formatEther(hypeBefore)} to ${formatEther(hypeAfter)} HYPE (gas included), and holds ${formatUnits(left, stock.decimals)} ${stock.symbol}`);
