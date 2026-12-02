// Bridge HYPE from HyperEVM to Elysium, to the same address.
//
//   node tools/bridge-hype.mjs 0.01          # checks and simulates, signs nothing
//   node tools/bridge-hype.mjs 0.01 --send   # for real
//
// Elysium is an Arbitrum Orbit rollup whose gas token is HyperEVM's own native coin, so the way in
// is the rollup Inbox's depositEth() with the HYPE as msg.value. Kinetiq's docs list the Inbox and
// name no function, which is why this checks rather than trusts: the Inbox must point at a Bridge,
// the Bridge at a Rollup, and the Rollup must say it is chain 99901. A look-alike Inbox would take
// the deposit and credit nothing.
//
// The deposit of an ordinary account lands at its own address on Elysium, usually inside a few
// minutes. It pays with DEPLOYER_KEY from .env.deploy; the key is never printed.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, formatEther, http, parseAbi, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium } from '../src/chain.js';

// From https://elysium.kinetiq.xyz/docs/contract-addresses, then walked on chain below.
const INBOX = '0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff';
const hyperevm = defineChain({
  id: 999,
  name: 'HyperEVM',
  nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.hyperliquid.xyz/evm'] } },
});
const abi = parseAbi([
  'function bridge() view returns (address)',
  'function rollup() view returns (address)',
  'function chainId() view returns (uint256)',
  'function paused() view returns (bool)',
  'function depositEth() payable returns (uint256)',
]);

const die = (msg) => { console.error(msg); process.exit(1); };

const [amountArg, flag] = process.argv.slice(2);
if (!/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die('usage: node tools/bridge-hype.mjs <amount> [--send]');
const value = parseEther(amountArg);
if (value === 0n) die('Nothing to bridge.');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8')
    .split('\n')
    .map((line) => line.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);

const parent = createPublicClient({ chain: hyperevm, transport: http() });
const child = createPublicClient({ chain: elysium, transport: http(env.ELYSIUM_RPC || undefined) });

// --- is this really the door to Elysium? -----------------------------------------------------------
if (await parent.getChainId() !== 999) die('The parent RPC is not HyperEVM (chain 999).');
const read = (address, functionName) => parent.readContract({ address, abi, functionName });
const bridge = await read(INBOX, 'bridge');
const rollup = await read(bridge, 'rollup');
const leadsTo = await read(rollup, 'chainId');
if (leadsTo !== 99901n) die(`That Inbox leads to chain ${leadsTo}, not Elysium (99901). Nothing was signed.`);
if (await read(INBOX, 'paused')) die('The Inbox is paused. Nothing was signed.');

const [have, before] = await Promise.all([
  parent.getBalance({ address: account.address }),
  child.getBalance({ address: account.address }),
]);
console.log(`account   ${account.address}`);
console.log(`HyperEVM  ${formatEther(have)} HYPE`);
console.log(`Elysium   ${formatEther(before)} HYPE`);
console.log(`inbox     ${INBOX} -> rollup ${rollup}, chain ${leadsTo}`);

const request = { address: INBOX, abi, functionName: 'depositEth', value, account };
const gas = await parent.estimateContractGas(request)
  .catch((e) => die(`Cannot deposit ${amountArg} HYPE: ${e.shortMessage ?? e.message}`));
console.log(`deposit   ${amountArg} HYPE, about ${gas} gas`);

if (flag !== '--send') { console.log('\nDRY RUN - add --send to bridge it.'); process.exit(0); }

// --- send, then watch it arrive ---------------------------------------------------------------------
const wallet = createWalletClient({ account, chain: hyperevm, transport: http() });
const hash = await wallet.writeContract(request);
const receipt = await parent.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The deposit reverted: https://hyperevmscan.io/tx/${hash}`);
console.log(`sent      https://hyperevmscan.io/tx/${hash}`);

for (let waited = 0; waited < 20 * 60; waited += 10) {
  await new Promise((r) => setTimeout(r, 10_000));
  const now = await child.getBalance({ address: account.address }).catch(() => before);
  if (now > before) { console.log(`arrived   ${formatEther(now)} HYPE on Elysium after about ${waited + 10}s`); process.exit(0); }
}
die('Sent, but not on Elysium after 20 minutes. The deposit is a retryable message and does not expire for days - check the tx above.');
