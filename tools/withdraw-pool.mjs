// Close the reward pool: take back what it has not promised to anybody, through the pool's own
// timelock. What a desk has been promised stays in the contract and stays claimable - the contract
// will not release it to the owner, and this never asks it to.
//
//   node tools/withdraw-pool.mjs                  # what is free, what is proposed, what is ready; signs nothing
//   node tools/withdraw-pool.mjs propose --send   # propose every free balance to the deployer; the 48h wait starts
//   node tools/withdraw-pool.mjs execute --send   # once the wait is over: execute every proposal that is ready
//
// StockDrop.proposeWithdraw and executeWithdraw are the owner's alone, so --send needs the owner
// key: OWNER_KEY in the environment, or secrets/owner.json. It is never printed.
//
// Stop the publisher first (disable the Stock drops workflow). A root published between the
// proposal and its execution promises more of a bucket away, and executeWithdraw then refuses the
// amount that was proposed.
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, formatEther, formatUnits, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ASSETS } from '../src/assets.js';
import { elysium, ADDRESS, explore } from '../src/chain.js';

const abi = parseAbi([
  'function owner() view returns (address)',
  'function unallocated(address asset) view returns (uint256)',
  'function withdrawals(uint256 id) view returns (address asset, uint256 amount, address to, uint64 readyAt)',
  'function proposeWithdraw(address asset, uint256 amount, address to) returns (uint256 id)',
  'function executeWithdraw(uint256 id)',
]);
const die = (msg) => { console.error(msg); process.exit(1); };

const argv = process.argv.slice(2);
const send = argv.includes('--send');
const [step] = argv.filter((a) => a !== '--send');
if (step && !['propose', 'execute'].includes(step)) die('usage: node tools/withdraw-pool.mjs [propose|execute] [--send]');

const env = existsSync('.env.deploy') ? Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
) : {};
// The money goes to the deployer: the one wallet the swap and bridge tools already sign with.
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy: the withdrawal is sent to that wallet.');
const to = privateKeyToAccount(env.DEPLOYER_KEY).address;

const transport = http(env.ELYSIUM_RPC || undefined, { retryCount: 6, retryDelay: 500 });
const client = createPublicClient({ chain: elysium, transport });
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');
const pool = (functionName, args = []) => client.readContract({ address: ADDRESS.drops, abi, functionName, args });
const meta = (address) => ASSETS.find((a) => a.address.toLowerCase() === address.toLowerCase()) ?? { symbol: address, decimals: 18 };
const show = (address, amount) => `${formatUnits(amount, meta(address).decimals)} ${meta(address).symbol}`;

const owner = await pool('owner');
const now = Number((await client.getBlock()).timestamp);

// Every withdrawal ever proposed. The array has no length getter, so it is read until it runs out.
const proposals = [];
for (let id = 0n; ; id++) {
  const w = await pool('withdrawals', [id]).catch(() => null);
  if (!w) break;
  proposals.push({ id, asset: w[0], amount: w[1], to: w[2], readyAt: Number(w[3]) });
}
const open = proposals.filter((p) => p.readyAt !== 0);

console.log(`pool      ${ADDRESS.drops}`);
console.log(`owner     ${owner}`);
console.log(`sends to  ${to}  (the deployer)`);
console.log('');
const free = {};
for (const a of ASSETS) {
  free[a.address] = await pool('unallocated', [a.address]);
  const mine = open.find((p) => p.asset.toLowerCase() === a.address.toLowerCase());
  const state = !mine ? '' : mine.readyAt <= now ? `  proposal #${mine.id} READY` : `  proposal #${mine.id} ready ${new Date(mine.readyAt * 1000).toISOString()}`;
  console.log(`${a.symbol.padEnd(7)} free ${formatUnits(free[a.address], a.decimals).padEnd(22)}${state}`);
}
if (!step) process.exit(0);

// --- what this run would sign -----------------------------------------------------------------------
const calls = [];
if (step === 'propose') {
  for (const a of ASSETS) {
    if (free[a.address] === 0n) continue;
    if (open.some((p) => p.asset.toLowerCase() === a.address.toLowerCase())) continue;     // one open proposal an asset
    calls.push({ label: `propose ${show(a.address, free[a.address])}`, functionName: 'proposeWithdraw', args: [a.address, free[a.address], to] });
  }
} else {
  for (const p of open) {
    if (p.readyAt > now) continue;
    // The contract refuses an amount the bucket no longer has free; say so here rather than revert.
    if (p.amount > free[meta(p.asset).address ?? p.asset]) { console.log(`#${p.id} is ready but ${show(p.asset, p.amount)} is more than the bucket has free now; left alone.`); continue; }
    calls.push({ label: `execute #${p.id}: ${show(p.asset, p.amount)} to ${p.to}`, functionName: 'executeWithdraw', args: [p.id] });
  }
}
console.log('');
if (!calls.length) { console.log(step === 'propose' ? 'Nothing left to propose.' : 'No proposal is ready to execute yet.'); process.exit(0); }
for (const call of calls) {
  await client.simulateContract({ address: ADDRESS.drops, abi, functionName: call.functionName, args: call.args, account: owner })
    .catch((e) => die(`${call.label} would revert: ${e.shortMessage ?? e.message}`));
  console.log(`would     ${call.label}`);
}
const gas = await client.getBalance({ address: owner });
console.log(`simulated as the owner: each goes through. The owner holds ${formatEther(gas)} HYPE for gas.`);
if (!send) { console.log('\nDRY RUN - add --send to sign.'); process.exit(0); }

// --- sign as the owner ------------------------------------------------------------------------------
const secret = process.env.OWNER_KEY
  ?? (existsSync('secrets/owner.json') ? JSON.parse(readFileSync('secrets/owner.json', 'utf8')).privateKey : undefined);
if (!/^0x[0-9a-fA-F]{64}$/.test(secret ?? '')) die('No owner key: set OWNER_KEY, or keep it in secrets/owner.json.');
const account = privateKeyToAccount(secret);
if (account.address.toLowerCase() !== owner.toLowerCase()) die(`That key is ${account.address}; the pool's owner is ${owner}. Nothing was signed.`);

const wallet = createWalletClient({ account, chain: elysium, transport });
console.log('');
for (const call of calls) {
  const hash = await wallet.writeContract({ address: ADDRESS.drops, abi, functionName: call.functionName, args: call.args });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') die(`${call.label} reverted: ${explore(hash)}`);
  console.log(`done      ${call.label}\n          ${explore(hash)}`);
}
if (step === 'propose') console.log('\nThe pool releases each of these 48 hours from now: node tools/withdraw-pool.mjs execute --send');
