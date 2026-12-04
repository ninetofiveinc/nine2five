// Register an asset on the reward pool, or take one off. This is the switch that makes a tier pay.
//
//   node tools/set-asset.mjs wNVDAx           # what would change, simulated as the owner; signs nothing
//   node tools/set-asset.mjs wNVDAx --send    # register it at the tier src/assets.js gives it
//   node tools/set-asset.mjs wNVDAx 4 --send  # or at another tier
//   node tools/set-asset.mjs wNVDAx off --send
//
// StockDrop.setAsset is the owner's alone, so --send needs the owner key: OWNER_KEY in the
// environment, or secrets/owner.json. It is never printed. A dry run needs no key at all - it is
// simulated from the owner address the contract reports.
//
// Registering is what the page and the publisher both wait for: each asks the contract what is
// listed, so once this lands the ladder shows the asset and the next draw includes it, with no new
// build. Fund the bucket (tools/buy-stock.mjs, tools/fund-pool.mjs) before or after; an empty
// bucket simply pays nothing.
//
// A token is checked before it is registered: it must call itself what the catalogue calls it,
// have the decimals the catalogue says, and - for a bridged stock - name the HyperEVM parent the
// catalogue names. A look-alike with the right ticker fails the last of those.
import { existsSync, readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, erc20Abi, formatEther, http, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { ASSETS, HYPE, assetBy } from '../src/assets.js';
import { elysium, ADDRESS, explore } from '../src/chain.js';

const abi = parseAbi([
  'function owner() view returns (address)',
  'function allowed(address asset) view returns (bool)',
  'function tierOf(address asset) view returns (uint8)',
  'function setAsset(address asset, bool isAllowed, uint8 tier)',
  'function l1Address() view returns (address)',
]);
const die = (msg) => { console.error(msg); process.exit(1); };

const argv = process.argv.slice(2);
const send = argv.includes('--send');
const [which, how] = argv.filter((a) => a !== '--send');
const asset = assetBy(which);
if (!asset || (how && !/^([1-5]|off)$/.test(how))) die(`usage: node tools/set-asset.mjs <${ASSETS.map((a) => a.symbol).join('|')}> [1-5|off] [--send]`);
const list = how !== 'off';
const tier = list ? Number(how ?? asset.tier) : 0;

const env = existsSync('.env.deploy') ? Object.fromEntries(
  readFileSync('.env.deploy', 'utf8').split('\n').map((l) => l.match(/^\s*([A-Z_0-9]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]),
) : {};
const transport = http(env.ELYSIUM_RPC || undefined);
const client = createPublicClient({ chain: elysium, transport });
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
if (await client.getChainId() !== 99901) die('The RPC is not Elysium (chain 99901).');

const drops = (functionName, args = []) => client.readContract({ address: ADDRESS.drops, abi, functionName, args });
const [owner, isListed, at] = await Promise.all([drops('owner'), drops('allowed', [asset.address]), drops('tierOf', [asset.address])]);

// --- is this the token the catalogue means? -------------------------------------------------------
if (asset.address !== HYPE) {
  const token = (functionName, tokenAbi = erc20Abi) => client.readContract({ address: asset.address, abi: tokenAbi, functionName });
  const [symbol, decimals, parent] = await Promise.all([token('symbol'), token('decimals'), asset.parent ? token('l1Address', abi).catch(() => null) : null]);
  if (symbol !== asset.symbol) die(`${asset.address} calls itself ${symbol}, not ${asset.symbol}. Nothing was signed.`);
  if (decimals !== asset.decimals) die(`${asset.symbol} has ${decimals} decimals on chain and ${asset.decimals} in the catalogue. Nothing was signed.`);
  if (asset.parent && (!parent || !same(parent, asset.parent))) die(`${asset.symbol} names ${parent} as its HyperEVM parent, not ${asset.parent}. Nothing was signed.`);
}

console.log(`pool      ${ADDRESS.drops}`);
console.log(`owner     ${owner}`);
console.log(`asset     ${asset.symbol} ${asset.address}`);
console.log(`now       ${isListed ? `listed at tier ${at}` : 'not listed'}`);
console.log(`then      ${list ? `listed at tier ${tier}` : 'not listed'}`);
if (isListed === list && (!list || at === tier)) { console.log('\nAlready so. Nothing to do.'); process.exit(0); }

const request = { address: ADDRESS.drops, abi, functionName: 'setAsset', args: [asset.address, list, tier] };
await client.simulateContract({ ...request, account: owner }).catch((e) => die(`setAsset would revert: ${e.shortMessage ?? e.message}`));
const gas = await client.getBalance({ address: owner });
console.log(`simulated as the owner: it goes through. The owner holds ${formatEther(gas)} HYPE for gas.`);

if (!send) { console.log('\nDRY RUN - add --send to register it.'); process.exit(0); }

// --- sign as the owner ------------------------------------------------------------------------------
const secret = process.env.OWNER_KEY
  ?? (existsSync('secrets/owner.json') ? JSON.parse(readFileSync('secrets/owner.json', 'utf8')).privateKey : undefined);
if (!/^0x[0-9a-fA-F]{64}$/.test(secret ?? '')) die('No owner key: set OWNER_KEY, or keep it in secrets/owner.json.');
const account = privateKeyToAccount(secret);
if (!same(account.address, owner)) die(`That key is ${account.address}; the pool's owner is ${owner}. Nothing was signed.`);
if (gas === 0n) die(`The owner has no HYPE for gas. Send a little to ${owner} on Elysium first.`);

const wallet = createWalletClient({ account, chain: elysium, transport });
const hash = await wallet.writeContract(request);
const receipt = await client.waitForTransactionReceipt({ hash });
if (receipt.status !== 'success') die(`setAsset reverted: ${explore(hash)}`);
console.log(`set       ${explore(hash)}`);
console.log(`\n${asset.symbol} is ${list ? `listed at tier ${tier}` : 'off the list'}. The page and the next draw read it from the contract.`);
