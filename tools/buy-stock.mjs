// Buy a tokenised stock for the reward pool, with HYPE, on Elysium.
//
//   node tools/buy-stock.mjs wNVDAx 0.4          # checks, quotes and simulates; signs nothing
//   node tools/buy-stock.mjs wNVDAx 0.4 --send   # for real
//
// The stocks are the wrapped xStocks in src/assets.js, and each trades against native HYPE in a
// Uniswap v4 pool (0.3%, no hook). v4 has no router of its own: a swap is three actions handed to
// the UniversalRouter - swap, pay what is owed, take what is due - and the router sends the result
// to whoever called it. The addresses are Uniswap's registry for chain 99901
// (developers.uniswap.org/docs/protocols/v4/deployments).
//
// Nothing here is taken on trust. The pool key is hashed and compared with the pool id in the
// catalogue; the price comes from Uniswap's own Quoter; and before anything is signed the exact
// call is run through Multicall3 with the stock's balance read on either side of it, so "it did not
// revert" is never mistaken for "the shares arrived". After a real swap the balance is counted
// again and that count is what is reported.
//
// ponytail: one pool per stock, the HYPE one. They hold $10-20k a side (4 December 2026), which
// prices a $50 buy within a percent; MAX_IMPACT refuses a buy the pool cannot absorb rather than
// filling it at any price. For bigger top-ups buy on HyperEVM, where the pools are deeper, and
// bridge through the ERC-20 gateway.
import { readFileSync } from 'node:fs';
import {
  concatHex, createPublicClient, createWalletClient, decodeFunctionResult, encodeAbiParameters, encodeFunctionData, erc20Abi,
  formatEther, formatUnits, http, keccak256, parseAbi, parseEther,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ASSETS, HYPE, assetBy } from '../src/assets.js';
import { elysium, explore } from '../src/chain.js';

const ROUTER = '0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a';     // UniversalRouter 2.2.0
const QUOTER = '0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5';     // v4 Quoter
const MULTICALL = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MAX_IMPACT = 0.02;       // refuse if the buy moves the pool's price more than this
const SLIPPAGE = 0.005;        // and accept at most this much less than the quote
const GAS_RESERVE = parseEther('0.01');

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
  'function aggregate3Value((address target, bool allowFailure, uint256 value, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])',
]);

const die = (msg) => { console.error(msg); process.exit(1); };

const [which, amountArg, flag] = process.argv.slice(2);
const stock = assetBy(which);
const stocks = ASSETS.filter((a) => a.pool).map((a) => a.symbol).join(', ');
if (!stock?.pool || !/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die(`usage: node tools/buy-stock.mjs <${stocks}> <hype> [--send]`);
const amountIn = parseEther(amountArg);
if (amountIn === 0n) die('Nothing to spend.');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8')
    .split('\n')
    .map((line) => line.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const secret = env.FUNDER_KEY || env.DEPLOYER_KEY;
if (!/^0x[0-9a-fA-F]{64}$/.test(secret ?? '')) die('Set FUNDER_KEY (or DEPLOYER_KEY) in .env.deploy.');
const account = privateKeyToAccount(secret);

const transport = http(env.ELYSIUM_RPC || undefined);
const client = createPublicClient({ chain: elysium, transport });
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');

// --- the pool, checked against the catalogue ---------------------------------------------------------
const poolKey = { currency0: HYPE, currency1: stock.address, fee: 3000, tickSpacing: 60, hooks: HYPE };
if (keccak256(encodeAbiParameters([keyType], [poolKey])) !== stock.pool) die(`The pool key does not hash to ${stock.symbol}'s pool id in src/assets.js. Nothing was signed.`);

const held = (who) => client.readContract({ address: stock.address, abi: erc20Abi, functionName: 'balanceOf', args: [who] });
const [symbol, have, before] = await Promise.all([
  client.readContract({ address: stock.address, abi: erc20Abi, functionName: 'symbol' }),
  client.getBalance({ address: account.address }),
  held(account.address),
]);
if (symbol !== stock.symbol) die(`${stock.address} calls itself ${symbol}, not ${stock.symbol}. Nothing was signed.`);

// --- what would it get? ---------------------------------------------------------------------------
// The Quoter runs the swap and reverts with the answer. A thousandth of the buy gives the pool's
// price before this buy leans on it; the gap between the two is the impact.
const quote = (amount) => client.simulateContract({
  address: QUOTER, abi, functionName: 'quoteExactInputSingle', args: [{ poolKey, zeroForOne: true, exactAmount: amount, hookData: '0x' }],
}).then((r) => r.result[0]);
const [out, probe] = await Promise.all([quote(amountIn), quote(amountIn / 1000n)]);
if (out === 0n || probe === 0n) die('The pool quoted nothing. Nothing was signed.');
const price = Number(amountArg) / Number(formatUnits(out, 18));
const marginal = (Number(amountArg) / 1000) / Number(formatUnits(probe, 18));
const impact = 1 - marginal / price;
const minOut = out * BigInt(Math.round((1 - SLIPPAGE) * 10_000)) / 10_000n;

console.log(`account   ${account.address}`);
console.log(`pool      ${stock.pool.slice(0, 18)}… (Uniswap v4, HYPE/${stock.symbol}, 0.3%)`);
console.log(`buy       ${amountArg} HYPE -> ${formatUnits(out, 18)} ${stock.symbol}`);
console.log(`price     1 ${stock.symbol} = ${price.toFixed(4)} HYPE (the pool starts at ${marginal.toFixed(4)}; impact ${(impact * 100).toFixed(2)}%)`);
console.log(`at least  ${formatUnits(minOut, 18)} ${stock.symbol}, or the swap reverts`);
if (impact > MAX_IMPACT) die(`That moves the pool ${(impact * 100).toFixed(2)}%, over the ${MAX_IMPACT * 100}% limit. Buy less, or split it. Nothing was signed.`);

// --- the call, and a rehearsal of it ----------------------------------------------------------------
// Three v4 actions: swap exactly this much in on one pool (0x06), settle the HYPE owed (0x0c), take
// all the stock due (0x0f). 0x10 is the UniversalRouter's command for "run these v4 actions".
const actions = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [concatHex(['0x06', '0x0c', '0x0f']), [
  encodeAbiParameters(swapType, [{ poolKey, zeroForOne: true, amountIn, amountOutMinimum: minOut, hookData: '0x' }]),
  encodeAbiParameters(pair, [HYPE, amountIn]),
  encodeAbiParameters(pair, [stock.address, minOut]),
]]);
const args = ['0x10', [actions], BigInt(Math.floor(Date.now() / 1000) + 600)];

// The rehearsal: Multicall3 reads its own balance of the stock, makes the same call, and reads it
// again. The router pays whoever called it, so the difference is what the swap delivers.
const look = { target: stock.address, allowFailure: false, value: 0n, callData: encodeFunctionData({ abi: erc20Abi, functionName: 'balanceOf', args: [MULTICALL] }) };
const rehearsal = encodeFunctionData({ abi, functionName: 'aggregate3Value', args: [[
  look, { target: ROUTER, allowFailure: false, value: amountIn, callData: encodeFunctionData({ abi, functionName: 'execute', args }) }, look,
]] });
// The wallet may not hold the HYPE yet when this is a dry run, so the rehearsal is given a balance.
const { data } = await client.call({ account: account.address, to: MULTICALL, data: rehearsal, value: amountIn, stateOverride: [{ address: account.address, balance: amountIn + GAS_RESERVE }] })
  .catch((e) => die(`The swap would revert: ${e.shortMessage ?? e.message}`));
const steps = decodeFunctionResult({ abi, functionName: 'aggregate3Value', data });
const rehearsed = BigInt(steps[2].returnData) - BigInt(steps[0].returnData);
console.log(`rehearsed ${formatUnits(rehearsed, 18)} ${stock.symbol} delivered`);
if (rehearsed < minOut) die('The rehearsal delivered less than the minimum. Nothing was signed.');

if (flag !== '--send') { console.log(`\nDRY RUN - add --send to buy it. The wallet holds ${formatEther(have)} HYPE.`); process.exit(0); }
if (have < amountIn + GAS_RESERVE) die(`Only ${formatEther(have)} HYPE here; ${amountArg} plus gas does not fit.`);

// --- send, then count what actually arrived ----------------------------------------------------------
const wallet = createWalletClient({ account, chain: elysium, transport });
const hash = await wallet.writeContract({ address: ROUTER, abi, functionName: 'execute', args, value: amountIn });
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The swap reverted: ${explore(hash)}`);
const got = await held(account.address) - before;
console.log(`bought    ${explore(hash)}`);
console.log(`received  ${formatUnits(got, 18)} ${stock.symbol}`);
console.log(`\nnext: node tools/fund-pool.mjs ${stock.symbol} ${formatUnits(got, 18)}`);
