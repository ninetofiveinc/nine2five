// Send gas money from the deployer to one of the project's own wallets, on Elysium.
//
//   node tools/send-hype.mjs owner 0.01           # checks and estimates; signs nothing
//   node tools/send-hype.mjs publisher 0.05 --send
//
// The owner signs setAsset and the publisher signs each day's root, and both were generated with
// nothing in them. This only ever pays the roles named in .env.deploy - it takes a role, not an
// address, so a mistyped destination is not something it can do.
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, formatEther, http, isAddress, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { elysium, explore } from '../src/chain.js';

const die = (msg) => { console.error(msg); process.exit(1); };
const [role, amountArg, flag] = process.argv.slice(2);
const env = Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const ROLES = { owner: env.OWNER_ADDRESS, publisher: env.PUBLISHER_ADDRESS, guardian: env.GUARDIAN_ADDRESS };
const to = ROLES[role];
if (!to || !/^\d+(\.\d+)?$/.test(amountArg ?? '') || (flag && flag !== '--send')) die(`usage: node tools/send-hype.mjs <${Object.keys(ROLES).join('|')}> <hype> [--send]`);
if (!isAddress(to)) die(`${role.toUpperCase()}_ADDRESS in .env.deploy is not an address.`);
if (!/^0x[0-9a-fA-F]{64}$/.test(env.DEPLOYER_KEY ?? '')) die('Set DEPLOYER_KEY in .env.deploy.');
const value = parseEther(amountArg);
if (value === 0n) die('Nothing to send.');

const account = privateKeyToAccount(env.DEPLOYER_KEY);
const transport = http(env.ELYSIUM_RPC || undefined);
const client = createPublicClient({ chain: elysium, transport });
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');
const [have, theirs] = await Promise.all([client.getBalance({ address: account.address }), client.getBalance({ address: to })]);
console.log(`from      ${account.address}  ${formatEther(have)} HYPE`);
console.log(`to        ${role} ${to}  ${formatEther(theirs)} HYPE`);
console.log(`send      ${amountArg} HYPE`);
// Leave the deployer enough to keep funding the pool afterwards.
if (have < value + parseEther('0.005')) die('That would leave the deployer without gas of its own.');
if (flag !== '--send') { console.log('\nDRY RUN - add --send to send it.'); process.exit(0); }

const wallet = createWalletClient({ account, chain: elysium, transport });
const hash = await wallet.sendTransaction({ to, value });
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`The transfer reverted: ${explore(hash)}`);
console.log(`sent      ${explore(hash)}`);
console.log(`${role} now holds ${formatEther(await client.getBalance({ address: to }))} HYPE`);
