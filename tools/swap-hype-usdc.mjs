// Turn HYPE into USDC on Elysium, so a top-up that arrived as HYPE can fund the tier-1 bucket.
//
//   node tools/swap-hype-usdc.mjs 0.5          # checks, quotes and simulates; signs nothing
//   node tools/swap-hype-usdc.mjs 0.5 --send   # for real
//
// No exchange withdraws to Elysium, and HYPE is the one asset with a proven way in
// (tools/bridge-hype.mjs), so USDC for the pool is bought here rather than bridged.
//
// It trades through Uniswap v3's SwapRouter02, which wraps the HYPE itself when it is sent as
// msg.value. The addresses are Uniswap's own registry for chain 99901
// (developers.uniswap.org/docs/protocols/v3/deployments/v3-elysium-deployments) and WHYPE is from
// Kinetiq's contract-addresses page; neither is trusted until the router says it belongs to that
// factory and wraps that token.
//
// ponytail: one pool, the 0.05% one, because it is the only v3 WHYPE/USDC pool with liquidity. It
// held about $160 a side on 4 December 2026, which prices a $50 trade within half a percent and a
// $500 one badly - so MAX_IMPACT refuses a trade the pool cannot absorb instead of filling it at
// any price. For bigger top-ups route through the v4 pools (far deeper) or split the trade.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, erc20Abi, formatEther, formatUnits, http, parseAbi, parseEther, zeroAddress } from 'viem';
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
const GAS_RESERVE = parseEther('0.01');

const abi = parseAbi([
  'function factory() view returns (address)',
  'function WETH9() view returns (address)',
  'function getPool(address, address, uint24) view returns (address)',
  'function liquidity() view returns (uint128)',
  'function quoteExactInputSingle((address tokenIn, address tokenOut, uint256 amountIn, uint24 fee, uint160 sqrtPriceLimitX96)) returns (uint256 amountOut, uint160 sqrtPriceX96After, uint32 initializedTicksCrossed, uint256 gasEstimate)',
  'function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) payable returns (uint256 amountOut)',
]);

const die = (msg) => { console.error(msg); process.exit(1); };

const [amountArg, flag] = process.argv.slice(2);
if (!/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die('usage: node tools/swap-hype-usdc.mjs <hype> [--send]');
const amountIn = parseEther(amountArg);
if (amountIn === 0n) die('Nothing to swap.');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8')
    .split('\n')
    .map((line) => line.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const key = env.FUNDER_KEY || env.DEPLOYER_KEY;
if (!/^0x[0-9a-fA-F]{64}$/.test(key ?? '')) die('Set FUNDER_KEY (or DEPLOYER_KEY) in .env.deploy.');
const account = privateKeyToAccount(key);

const transport = http(env.ELYSIUM_RPC || undefined);
const client = createPublicClient({ chain: elysium, transport });
const read = (address, functionName, args = []) => client.readContract({ address, abi, functionName, args });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

// --- is this really Uniswap, and is there a pool behind it? ----------------------------------------
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');
const [routerFactory, wraps, pool] = await Promise.all([read(ROUTER, 'factory'), read(ROUTER, 'WETH9'), read(FACTORY, 'getPool', [WHYPE, USDC, FEE])]);
if (!same(routerFactory, FACTORY)) die(`That router belongs to factory ${routerFactory}, not ${FACTORY}. Nothing was signed.`);
if (!same(wraps, WHYPE)) die(`That router wraps ${wraps}, not WHYPE. Nothing was signed.`);
if (pool === zeroAddress || await read(pool, 'liquidity') === 0n) die('The WHYPE/USDC pool is missing or empty. Nothing was signed.');

const usdcOf = (who) => client.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [who] });
const [have, usdcBefore] = await Promise.all([client.getBalance({ address: account.address }), usdcOf(account.address)]);
if (have < amountIn + GAS_RESERVE) die(`Only ${formatEther(have)} HYPE here; ${amountArg} plus gas does not fit.`);

// --- what would it get? ---------------------------------------------------------------------------
// The quoter runs the swap and reverts with the answer, so nothing moves. A thousandth of the trade
// gives the pool's price before this trade leans on it; the gap between the two is the impact.
const quote = (amount) => client.simulateContract({
  address: QUOTER, abi, functionName: 'quoteExactInputSingle',
  args: [{ tokenIn: WHYPE, tokenOut: USDC, amountIn: amount, fee: FEE, sqrtPriceLimitX96: 0n }],
}).then((r) => r.result[0]);
const [out, probe] = await Promise.all([quote(amountIn), quote(amountIn / 1000n)]);
if (out === 0n || probe === 0n) die('The pool quoted nothing. Nothing was signed.');
const price = Number(formatUnits(out, 6)) / Number(amountArg);
const marginal = Number(formatUnits(probe, 6)) / (Number(amountArg) / 1000);
const impact = 1 - price / marginal;
const minOut = out * BigInt(Math.round((1 - SLIPPAGE) * 10_000)) / 10_000n;

console.log(`account   ${account.address}`);
console.log(`pool      ${pool} (Uniswap v3, ${FEE / 10_000}%)`);
console.log(`swap      ${amountArg} HYPE -> ${formatUnits(out, 6)} USDC`);
console.log(`price     1 HYPE = ${price.toFixed(4)} USDC (the pool starts at ${marginal.toFixed(4)}; impact ${(impact * 100).toFixed(2)}%)`);
console.log(`at least  ${formatUnits(minOut, 6)} USDC, or the swap reverts`);
if (impact > MAX_IMPACT) die(`That moves the pool ${(impact * 100).toFixed(2)}%, over the ${MAX_IMPACT * 100}% limit. Swap less, or split it. Nothing was signed.`);

const request = {
  address: ROUTER, abi, functionName: 'exactInputSingle', account, value: amountIn,
  args: [{ tokenIn: WHYPE, tokenOut: USDC, fee: FEE, recipient: account.address, amountIn, amountOutMinimum: minOut, sqrtPriceLimitX96: 0n }],
};
const simulated = await client.simulateContract(request)
  .catch((e) => die(`The swap would revert: ${e.shortMessage ?? e.message}`));
console.log(`simulated ${formatUnits(simulated.result, 6)} USDC out`);

if (flag !== '--send') { console.log('\nDRY RUN - add --send to swap it.'); process.exit(0); }

// --- send, then count what actually arrived ----------------------------------------------------------
const wallet = createWalletClient({ account, chain: elysium, transport });
const hash = await wallet.writeContract(request);
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The swap reverted: ${explore(hash)}`);
const got = await usdcOf(account.address) - usdcBefore;
console.log(`swapped   ${explore(hash)}`);
console.log(`received  ${formatUnits(got, 6)} USDC`);
