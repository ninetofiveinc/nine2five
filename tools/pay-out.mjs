// Send HYPE from the deployer to an outside address on HyperEVM: the last leg of taking the pool
// back out, and the way to test that an exchange's deposit address really credits.
//
//   node tools/pay-out.mjs <address> 0.01          # checks, signs nothing
//   node tools/pay-out.mjs <address> 0.01 --send
//
// A plain transfer from a plain wallet, on purpose. An exchange credits a deposit it can see as an
// ordinary transaction; money that arrives out of a bridge contract as an internal call is the
// kind it loses. So a withdrawal from Elysium is claimed to the deployer first and sent on from here.
// It pays with DEPLOYER_KEY from .env.deploy; the key is never printed.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, formatEther, getAddress, http, isAddress, parseEther, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

const hyperevm = defineChain({
  id: 999,
  name: 'HyperEVM',
  nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.hyperliquid.xyz/evm'] } },
});
// What stays behind for gas: claiming a withdrawal out of the rollup's Outbox is paid from here.
const KEEP = parseEther('0.0003');
const die = (msg) => { console.error(msg); process.exit(1); };

const [toArg, amountArg, flag] = process.argv.slice(2);
if (!isAddress(toArg ?? '') || !/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die('usage: node tools/pay-out.mjs <address> <hype> [--send]');
const to = getAddress(toArg);
const value = parseEther(amountArg);
if (to === zeroAddress || value === 0n) die('Nothing to send, or nowhere to send it.');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);

const client = createPublicClient({ chain: hyperevm, transport: http(undefined, { retryCount: 6, retryDelay: 500 }) });
if (await client.getChainId() !== 999) die('The RPC is not HyperEVM (chain 999).');
const [have, theirs, code] = await Promise.all([client.getBalance({ address: account.address }), client.getBalance({ address: to }), client.getCode({ address: to })]);
console.log(`from      ${account.address}  ${formatEther(have)} HYPE`);
console.log(`to        ${to}  ${formatEther(theirs)} HYPE${code && code !== '0x' ? '  (a contract)' : ''}`);
console.log(`send      ${amountArg} HYPE on HyperEVM`);
if (have < value + KEEP) die(`That would leave the deployer under ${formatEther(KEEP)} HYPE, which it needs for gas here.`);
if (flag !== '--send') { console.log('\nDRY RUN - add --send to send it.'); process.exit(0); }

const wallet = createWalletClient({ account, chain: hyperevm, transport: http() });
const hash = await wallet.sendTransaction({ to, value });
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The transfer reverted: https://hyperevmscan.io/tx/${hash}`);
console.log(`sent      https://hyperevmscan.io/tx/${hash}`);
console.log(`they now hold ${formatEther(await client.getBalance({ address: to }))} HYPE; the deployer ${formatEther(await client.getBalance({ address: account.address }))}`);
