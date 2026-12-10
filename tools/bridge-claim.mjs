// Finish a withdrawal from Elysium: execute it on HyperEVM. The second half of bridge-out.mjs.
//
//   node tools/bridge-claim.mjs <elysium tx hash>          # where it stands; rehearses the claim if it is ready
//   node tools/bridge-claim.mjs <elysium tx hash> --send   # claim it
//
// A message out of the rollup can be executed once the rollup has confirmed an assertion that
// contains it. Each confirmation puts a send root in the Outbox (SendRootUpdated), which names the
// Elysium block it was taken at; that block's header says how many messages the root covers. If
// ours is one of them, Elysium's NodeInterface builds the merkle proof and Outbox.executeTransaction
// pays the HYPE to the address the withdrawal named - the deployer, always (see bridge-out.mjs).
//
// Anybody may execute anybody's message; it only ever pays the address written into it. So this
// can be rehearsed against a stranger's old withdrawal, where the right answer is "already spent".
// Pays HyperEVM gas with DEPLOYER_KEY from .env.deploy; the key is never printed.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, decodeEventLog, defineChain, formatEther, http, parseAbi, parseAbiItem } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium } from '../src/chain.js';

const ARBSYS = '0x0000000000000000000000000000000000000064';
const NODE_INTERFACE = '0x00000000000000000000000000000000000000C8';
const INBOX = '0xce59f8B65ad41C9DAE4c07A0571a39824bD92cff';      // on HyperEVM; see bridge-hype.mjs
const hyperevm = defineChain({
  id: 999, name: 'HyperEVM', nativeCurrency: { name: 'Hyperliquid', symbol: 'HYPE', decimals: 18 },
  rpcUrls: { default: { http: ['https://rpc.hyperliquid.xyz/evm'] } },
});
const sentEvent = parseAbiItem('event L2ToL1Tx(address caller, address indexed destination, uint256 indexed hash, uint256 indexed position, uint256 arbBlockNum, uint256 ethBlockNum, uint256 timestamp, uint256 callvalue, bytes data)');
const rootEvent = parseAbiItem('event SendRootUpdated(bytes32 indexed outputRoot, bytes32 indexed l2BlockHash)');
const abi = parseAbi([
  'function bridge() view returns (address)', 'function rollup() view returns (address)',
  'function chainId() view returns (uint256)', 'function outbox() view returns (address)',
  'function isSpent(uint256 index) view returns (bool)',
  'function executeTransaction(bytes32[] proof, uint256 index, address l2Sender, address to, uint256 l2Block, uint256 l1Block, uint256 l2Timestamp, uint256 value, bytes data)',
  'function constructOutboxProof(uint64 size, uint64 leaf) view returns (bytes32 send, bytes32 root, bytes32[] proof)',
]);
const die = (msg) => { console.error(msg); process.exit(1); };

const [hash, flag] = process.argv.slice(2);
if (!/^0x[0-9a-fA-F]{64}$/.test(hash ?? '') || (flag && flag !== '--send')) die('usage: node tools/bridge-claim.mjs <elysium tx hash> [--send]');

const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const account = privateKeyToAccount(env.DEPLOYER_KEY);
const child = createPublicClient({ chain: elysium, transport: http(env.ELYSIUM_RPC || undefined, { retryCount: 6, retryDelay: 500 }) });
// HyperEVM's public RPC answers a burst with "rate limited", so it is asked slowly and patiently.
const parent = createPublicClient({ chain: hyperevm, transport: http(undefined, { retryCount: 8, retryDelay: 1500 }) });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// --- the message, from the withdrawal's own receipt ------------------------------------------------
const receipt = await child.getTransactionReceipt({ hash }).catch(() => die('No such transaction on Elysium.'));
const message = receipt.logs.filter((l) => l.address.toLowerCase() === ARBSYS)
  .map((log) => { try { return decodeEventLog({ abi: [sentEvent], ...log }); } catch { return null; } }).find(Boolean)?.args;
if (!message) die('That transaction sent no message out of Elysium.');
console.log(`message   position ${message.position}: ${formatEther(message.callvalue)} HYPE from ${message.caller} to ${message.destination}`);

// --- the rollup's Outbox, walked from the Inbox as the other tools do -------------------------------
const up = (address, functionName, args = []) => parent.readContract({ address, abi, functionName, args });
const rollup = await up(await up(INBOX, 'bridge'), 'rollup');
if (await up(rollup, 'chainId') !== 99901n) die('The rollup on HyperEVM is not Elysium\'s.');
const outbox = await up(rollup, 'outbox');
if (await up(outbox, 'isSpent', [message.position])) { console.log('claimed   already - this withdrawal has been paid out on HyperEVM.'); process.exit(0); }

// --- the newest confirmed send root, and whether it covers the message ------------------------------
// ponytail: the Outbox's log is read backwards a thousand HyperEVM blocks at a time, as far as two
// days. Roots are confirmed every hour or so; widen the reach if the rollup ever goes quieter.
const tip = await parent.getBlockNumber();
let confirmed = null;
for (let to = tip; !confirmed && to > tip - 180_000n; to -= 1000n) {
  const logs = await parent.getLogs({ address: outbox, event: rootEvent, fromBlock: to - 999n, toBlock: to });
  if (logs.length) confirmed = logs.at(-1);
  else await pause(350);
}
if (!confirmed) die('No send root has been confirmed in the last two days. Nothing can be claimed yet.');
const block = await child.request({ method: 'eth_getBlockByHash', params: [confirmed.args.l2BlockHash, false] });
if (!block?.sendCount) die('Elysium does not know the block the newest send root names.');
const covered = BigInt(block.sendCount);
console.log(`confirmed the newest root covers messages 0 to ${covered - 1n} (Elysium block ${BigInt(block.number)})`);
if (message.position >= covered) {
  console.log(`not yet   this one is ${message.position}. It becomes claimable about a day after it was sent, once a root that covers it is confirmed.`);
  process.exit(0);
}

// --- the proof, and a rehearsal ---------------------------------------------------------------------
const [, root, proof] = await child.readContract({ address: NODE_INTERFACE, abi, functionName: 'constructOutboxProof', args: [covered, message.position] });
if (root.toLowerCase() !== confirmed.args.outputRoot.toLowerCase()) die('The proof does not lead to the confirmed root. Nothing was signed.');
const request = {
  address: outbox, abi, functionName: 'executeTransaction', account,
  args: [proof, message.position, message.caller, message.destination, message.arbBlockNum, message.ethBlockNum, message.timestamp, message.callvalue, message.data],
};
await parent.simulateContract(request).catch((e) => die(`The claim would revert: ${e.shortMessage ?? e.message}`));
console.log(`rehearsed the claim goes through: ${formatEther(message.callvalue)} HYPE to ${message.destination}`);
if (flag !== '--send') { console.log('\nDRY RUN - add --send to claim it.'); process.exit(0); }

const before = await parent.getBalance({ address: message.destination });
const wallet = createWalletClient({ account, chain: hyperevm, transport: http() });
const tx = await wallet.writeContract(request);
const done = await parent.waitForTransactionReceipt({ hash: tx });
if (done.status !== 'success') die(`The claim reverted: https://hyperevmscan.io/tx/${tx}`);
console.log(`claimed   https://hyperevmscan.io/tx/${tx}`);
console.log(`${message.destination} went from ${formatEther(before)} to ${formatEther(await parent.getBalance({ address: message.destination }))} HYPE on HyperEVM`);
