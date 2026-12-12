// Turn USDC into native HYPE on Elysium. The way back from swap-hype-usdc.mjs, for taking the
// pool's USDC out as the one asset that has a proven road to an exchange.
//
//   node tools/swap-usdc-hype.mjs 44.4          # checks and quotes; signs nothing
//   node tools/swap-usdc-hype.mjs 44.4 --send   # approve if needed, then swap
//   node tools/swap-usdc-hype.mjs all --send    # everything the wallet holds
//
// Same pool and the same checks as the way in: Uniswap v3's SwapRouter02 on the 0.05% WHYPE/USDC
// pool, refused if the trade moves the price more than MAX_IMPACT. The router is told to keep the
// WHYPE it buys and unwrap it in the same call, so what arrives is HYPE itself.
// It signs with DEPLOYER_KEY from .env.deploy; the key is never printed.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatEther, formatUnits, http, parseAbi, parseUnits, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium, explore } from '../src/chain.js';

const FACTORY = '0x1707327F626496A7b5b3872e7E4d2879Df7d7a9f';
const ROUTER = '0x2d01411773c8C24805306E89A41F7855C3c4Fe65';
const QUOTER = '0x204FAca1764B154221e35c0d20aBb3c525710498';
const WHYPE = '0xbA876237B0F021A6c6D852d6c26E107997cC5E81';
const USDC = '0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65';
const FEE = 500;
const MAX_IMPACT = 0.02;       // refuse if the trade moves the pool's price more than this
const SLIPPAGE = 0.005;        // and accept at most this much less than the quote
const ROUTER_ITSELF = '0x0000000000000000000000000000000000000002';   // SwapRouter02's word for "keep it, I will unwrap it"

const abi = parseAbi([
  'function factory() view returns (address)',
  'function WETH9() view returns (address)',
  'function getPool(address, address, uint24) view returns (address)',
  'function liquidity() view returns (uint128)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)',
  'function unwrapWETH9(uint256 amountMinimum, address recipient) payable',
  'function multicall(bytes[] data) payable returns (bytes[] results)',
]);
const die = (msg) => { console.error(msg); process.exit(1); };

const [amountArg, flag] = process.argv.slice(2);
if (!/^(all|\d+(\.\d+)?)$/.test(amountArg ?? '') || (flag && flag !== '--send')) die('usage: node tools/swap-usdc-hype.mjs <usdc|all> [--send]');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);

const transport = http(env.ELYSIUM_RPC || undefined, { retryCount: 6, retryDelay: 500 });
const client = createPublicClient({ chain: elysium, transport });
const read = (address, functionName, args = []) => client.readContract({ address, abi, functionName, args });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// --- is this really Uniswap, and is there a pool behind it? ----------------------------------------
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');
const [routerFactory, wraps, pool] = await Promise.all([read(ROUTER, 'factory'), read(ROUTER, 'WETH9'), read(FACTORY, 'getPool', [WHYPE, USDC, FEE])]);
if (!same(routerFactory, FACTORY)) die(`That router belongs to factory ${routerFactory}, not ${FACTORY}. Nothing was signed.`);
if (!same(wraps, WHYPE)) die(`That router wraps ${wraps}, not WHYPE. Nothing was signed.`);
if (pool === zeroAddress || await read(pool, 'liquidity') === 0n) die('The WHYPE/USDC pool is missing or empty. Nothing was signed.');

const usdc = (functionName, args) => client.readContract({ address: USDC, abi: erc20Abi, functionName, args });
const [held, allowance, hypeBefore] = await Promise.all([usdc('balanceOf', [account.address]), usdc('allowance', [account.address, ROUTER]), client.getBalance({ address: account.address })]);
// A dry run may come before the wallet holds anything; it still quotes the amount that was asked.
const amountIn = amountArg === 'all' ? held : parseUnits(amountArg, 6);
if (amountIn === 0n) die('Nothing to swap: the wallet holds no USDC.');
const spent = Number(formatUnits(amountIn, 6));

// --- what would it get? ---------------------------------------------------------------------------
// The quoter runs the swap and reverts with the answer. A thousandth of the trade gives the pool's
// price before this trade leans on it; the gap between the two is the impact.
const quote = (amount) => client.simulateContract({
  address: QUOTER, abi, functionName: 'quoteExactInputSingle',
  args: [{ tokenIn: USDC, tokenOut: WHYPE, amountIn: amount, fee: FEE, sqrtPriceLimitX96: 0n }],
}).then((r) => r.result[0]);
const [out, probe] = await Promise.all([quote(amountIn), quote(amountIn / 1000n)]);
if (out === 0n || probe === 0n) die('The pool quoted nothing. Nothing was signed.');
const price = spent / Number(formatEther(out));
const marginal = (spent / 1000) / Number(formatEther(probe));
const impact = price / marginal - 1;
const minOut = out * BigInt(Math.round((1 - SLIPPAGE) * 10_000)) / 10_000n;

console.log(`account   ${account.address}  holds ${formatUnits(held, 6)} USDC, ${formatEther(hypeBefore)} HYPE`);
console.log(`pool      ${pool} (Uniswap v3, ${FEE / 10_000}%)`);
console.log(`swap      ${spent} USDC -> ${formatEther(out)} HYPE`);
console.log(`price     1 HYPE = ${price.toFixed(4)} USDC (the pool starts at ${marginal.toFixed(4)}; impact ${(impact * 100).toFixed(2)}%)`);
console.log(`at least  ${formatEther(minOut)} HYPE, or the swap reverts`);
if (impact > MAX_IMPACT) die(`That moves the pool ${(impact * 100).toFixed(2)}%, over the ${MAX_IMPACT * 100}% limit. Swap less, or split it. Nothing was signed.`);
if (held < amountIn) die(`The wallet holds ${formatUnits(held, 6)} USDC, less than that. ${flag === '--send' ? 'Nothing was signed.' : 'This was only a quote.'}`);
if (flag !== '--send') { console.log('\nDRY RUN - add --send to swap it.'); process.exit(0); }

// --- approve, rehearse, send, then count what actually arrived -----------------------------------------
const wallet = createWalletClient({ account, chain: elysium, transport });
if (allowance < amountIn) {
  const approve = await wallet.writeContract({ address: USDC, abi: erc20Abi, functionName: 'approve', args: [ROUTER, amountIn] });
  if ((await client.waitForTransactionReceipt({ hash: approve })).status !== 'success') die(`The approval reverted: ${explore(approve)}`);
  console.log(`approved  ${explore(approve)}`);
}
const request = {
  address: ROUTER, abi, functionName: 'multicall', account,
  args: [[
    encodeFunctionData({ abi, functionName: 'exactInputSingle', args: [{ tokenIn: USDC, tokenOut: WHYPE, fee: FEE, recipient: ROUTER_ITSELF, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }] }),
    encodeFunctionData({ abi, functionName: 'unwrapWETH9', args: [minOut, account.address] }),
  ]],
};
await client.simulateContract(request).catch((e) => die(`The swap would revert: ${e.shortMessage ?? e.message}`));
// The node's own estimate ran out a few hundred gas short on the first real swap. Unused gas is not charged.
const gas = await client.estimateContractGas(request) * 3n / 2n;
const hash = await wallet.writeContract({ ...request, gas });
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The swap reverted: ${explore(hash)}`);
const hypeAfter = await client.getBalance({ address: account.address });
console.log(`swapped   ${explore(hash)}`);
console.log(`the wallet went from ${formatEther(hypeBefore)} to ${formatEther(hypeAfter)} HYPE (gas included)`);
