// Bridge HYPE out of Elysium to HyperEVM, to the same address. The way back from bridge-hype.mjs.
//
//   node tools/bridge-out.mjs 0.004          # checks and simulates, signs nothing
//   node tools/bridge-out.mjs 0.004 --send   # starts the withdrawal
//
// Leaving a rollup is two transactions a day apart. This is the first: ArbSys.withdrawEth burns the
// HYPE on Elysium and records a message for HyperEVM. The message can be executed on HyperEVM only
// once an assertion that contains it has been confirmed - the rollup's confirm period is 86,400
// HyperEVM blocks, about a day. The second transaction, on HyperEVM, is Outbox.executeTransaction
// with a proof; everything it needs is in this one's receipt, so keep the hash this prints.
//
// It always withdraws to the deployer's own address, never to an outside one: what comes out of the
// Outbox is an internal call from a bridge contract, which an exchange will not credit as a deposit.
// Send it on from HyperEVM with tools/pay-out.mjs. The key is DEPLOYER_KEY in .env.deploy.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, decodeEventLog, defineChain, formatEther, http, parseAbi, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium, explore } from '../src/chain.js';

const ARBSYS = '0x0000000000000000000000000000000000000064';     // the same precompile on every Arbitrum chain
const INBOX = '0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff';      // on HyperEVM; see bridge-hype.mjs
const hyperevm = defineChain({
  id: 999, name: 'HyperEVM', nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.hyperliquid.xyz/evm'] } },
});
const arbsys = parseAbi([
  'function arbChainID() view returns (uint256)',
  'function withdrawEth(address destination) payable returns (uint256)',
  'event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)',
]);
const l1 = parseAbi([
  'function bridge() view returns (address)', 'function rollup() view returns (address)',
  'function chainId() view returns (uint256)', 'function outbox() view returns (address)', 'function confirmPeriodBlocks() view returns (uint64)',
]);
// Gas kept on Elysium for what the deployer still has to sign there.
const KEEP = parseEther('0.003');
const die = (msg) => { console.error(msg); process.exit(1); };

const [amountArg, flag] = process.argv.slice(2);
if (!/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die('usage: node tools/bridge-out.mjs <hype> [--send]');
const value = parseEther(amountArg);
if (value === 0n) die('Nothing to bridge.');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);

const child = createPublicClient({ chain: elysium, transport: http(env.ELYSIUM_RPC || undefined, { retryCount: 6, retryDelay: 500 }) });
const parent = createPublicClient({ chain: hyperevm, transport: http(undefined, { retryCount: 6, retryDelay: 500 }) });

// --- is this the rollup we think it is, at both ends? --------------------------------------------
if (await child.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');
if (await child.readContract({ address: ARBSYS, abi: arbsys, functionName: 'arbChainID' }) !== 99901n) die('ArbSys does not answer as chain 99901. Nothing was signed.');
const up = (address, functionName) => parent.readContract({ address, abi: l1, functionName });
const rollup = await up(await up(INBOX, 'bridge'), 'rollup');
if (await up(rollup, 'chainId') !== 99901n) die('The rollup on HyperEVM is not Elysium\'s. Nothing was signed.');
const [outbox, period] = await Promise.all([up(rollup, 'outbox'), up(rollup, 'confirmPeriodBlocks')]);

const [have, there] = await Promise.all([child.getBalance({ address: account.address }), parent.getBalance({ address: account.address })]);
console.log(`account   ${account.address}`);
console.log(`Elysium   ${formatEther(have)} HYPE`);
console.log(`HyperEVM  ${formatEther(there)} HYPE`);
console.log(`rollup    ${rollup}, outbox ${outbox}, confirm period ${period} HyperEVM blocks (about a day)`);
console.log(`withdraw  ${amountArg} HYPE to ${account.address} on HyperEVM`);
if (have < value + KEEP) die(`That would leave the deployer under ${formatEther(KEEP)} HYPE on Elysium, which it needs for gas.`);

const request = { address: ARBSYS, abi: arbsys, functionName: 'withdrawEth', args: [account.address], value, account };
await child.simulateContract(request).catch((e) => die(`withdrawEth would revert: ${e.shortMessage ?? e.message}`));
console.log('simulated: it goes through.');
if (flag !== '--send') { console.log('\nDRY RUN - add --send to start the withdrawal.'); process.exit(0); }

const wallet = createWalletClient({ account, chain: elysium, transport: http(env.ELYSIUM_RPC || undefined) });
const hash = await wallet.writeContract(request);
const receipt = await child.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The withdrawal reverted: ${explore(hash)}`);
const sent = receipt.logs.map((log) => { try { return decodeEventLog({ abi: arbsys, ...log }); } catch { return null; } }).find((e) => e?.eventName === 'L2ToL1Tx');
console.log(`started   ${explore(hash)}`);
console.log(`hash      ${hash}`);
if (sent) console.log(`message   position ${sent.args.position}, Elysium block ${sent.args.arbBlockNum}, HyperEVM block ${sent.args.ethBlockNum}, time ${sent.args.timestamp}`);
console.log(`\nIt can be claimed on HyperEVM about a day from now, from the outbox ${outbox}.`);
