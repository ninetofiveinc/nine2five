// Draw one tokenised stock per agent for an epoch, then commit the result to StockDrop.
//
// The draw happens here rather than on chain because Robinhood Chain has no VRF, and because the
// only thing being randomised is *which* ticker an agent receives - how much it is worth is their
// mining share, which is not random at all. The draw is seeded with a block hash recorded in the
// output, so anyone can replay this script against that block and get the same assignment.
//
// Roots are cumulative: an agent who never claims simply accumulates, and one claim settles the
// lot. That means the ledger has to be kept between runs, which is what .drops/ledger.json is.
//
//   node tools/publish-drops.mjs                 # dry run, writes the tree and the proofs
//   PUBLISHER_KEY=0x.. node tools/publish-drops.mjs --publish
//
// env: OFFICE, DROPS, RH_RPC (optional), STOCKS (optional, comma separated), PUBLISHER_KEY
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, defineChain, encodePacked, erc20Abi, http, keccak256, parseAbi } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { StandardMerkleTree } from '@openzeppelin/merkle-tree';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LEDGER = join(root, 'tools', '.drops', 'ledger.json');
const OUT = join(root, 'public', 'drops.json');

// Share of a stock's uncommitted balance handed out in one epoch. StockDrop itself refuses more
// than 5% per day, so this has to stay under that.
const DROP_BPS = 400n;

const rh = defineChain({
  id: 4663,
  name: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [process.env.RH_RPC ?? 'https://robinhood-rpc.publicnode.com'] } },
});

const OFFICE = process.env.OFFICE;
const DROPS = process.env.DROPS;
if (!OFFICE || !DROPS) {
  console.error('Set OFFICE and DROPS to the deployed addresses first.');
  process.exit(1);
}

const STOCKS = (process.env.STOCKS ?? [
  '0xe93237C50D904957Cf27E7B1133b510C669c2e74', // MSFT
  '0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9', // AAPL
  '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC', // NVDA
].join(',')).split(',').map((s) => s.trim().toLowerCase());

const officeAbi = parseAbi([
  'function epoch() view returns (uint256)',
  'function floor(uint256 offset, uint256 limit) view returns ((address account, uint8 level, uint8 character, uint8 skin, bytes32 nickname, uint256 condition, uint256 power, uint256 pending, uint256 claimed)[])',
]);
const dropsAbi = parseAbi([
  'function committed(address asset) view returns (uint256)',
  'function claimed(address asset) view returns (uint256)',
  'function publish(bytes32 newRoot, address[] assets, uint256[] newCommitted)',
]);

const client = createPublicClient({ chain: rh, transport: http() });

const readLedger = () => {
  try { return JSON.parse(readFileSync(LEDGER, 'utf8')); } catch { return { epoch: -1, entries: {} }; }
};

async function main() {
  const block = await client.getBlock();
  const epoch = await client.readContract({ address: OFFICE, abi: officeAbi, functionName: 'epoch' });

  const floor = [];
  for (let offset = 0n; ; offset += 250n) {
    const rows = await client.readContract({ address: OFFICE, abi: officeAbi, functionName: 'floor', args: [offset, 250n] });
    floor.push(...rows);
    if (rows.length < 250) break;
  }
  const working = floor.filter((a) => a.power > 0n);
  if (!working.length) { console.log('Nobody is at a desk. Nothing to drop.'); return; }

  const ledger = readLedger();
  if (BigInt(ledger.epoch) >= epoch) {
    console.log(`Epoch ${epoch} has already been drawn (ledger is at ${ledger.epoch}). Nothing to do.`);
    return;
  }

  // How much of each stock is free to hand out: what the pool holds, less what is already owed.
  const budget = {};
  for (const asset of STOCKS) {
    const [balance, committed, claimed] = await Promise.all([
      client.readContract({ address: asset, abi: erc20Abi, functionName: 'balanceOf', args: [DROPS] }),
      client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'committed', args: [asset] }),
      client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'claimed', args: [asset] }),
    ]);
    const owed = committed - claimed;
    budget[asset] = (balance > owed ? balance - owed : 0n) * DROP_BPS / 10_000n;
  }

  // The draw. One ticker per agent, seeded by this block so the result can be replayed.
  const drawn = working.map((a) => {
    const seed = keccak256(encodePacked(['bytes32', 'address', 'uint256'], [block.hash, a.account, epoch]));
    return { account: a.account, power: a.power, asset: STOCKS[Number(BigInt(seed) % BigInt(STOCKS.length))] };
  });

  // Within one ticker, the budget splits by mining power.
  const entries = { ...ledger.entries };
  const added = {};
  for (const asset of STOCKS) {
    const winners = drawn.filter((d) => d.asset === asset);
    const totalPower = winners.reduce((s, d) => s + d.power, 0n);
    if (!totalPower || !budget[asset]) continue;
    for (const w of winners) {
      const amount = budget[asset] * w.power / totalPower;
      if (!amount) continue;
      const key = `${w.account.toLowerCase()}|${asset}`;
      entries[key] = ((BigInt(entries[key] ?? 0n)) + amount).toString();
      added[asset] = (added[asset] ?? 0n) + amount;
    }
  }
  if (!Object.keys(added).length) { console.log('Every stock bucket is empty. Fund StockDrop first.'); return; }

  // Leaves must match the contract: (account, asset, cumulative), OZ StandardMerkleTree encoding.
  const leaves = Object.entries(entries).map(([key, cumulative]) => {
    const [account, asset] = key.split('|');
    return [account, asset, cumulative];
  });
  const tree = StandardMerkleTree.of(leaves, ['address', 'address', 'uint256']);

  // publish() wants assets strictly ascending, and the new cumulative total per asset.
  const assets = Object.keys(added).sort();
  const newCommitted = await Promise.all(assets.map(async (asset) => {
    const committed = await client.readContract({ address: DROPS, abi: dropsAbi, functionName: 'committed', args: [asset] });
    return (committed + added[asset]).toString();
  }));

  // Proofs go out as a static file, so claiming needs no server.
  const proofs = {};
  for (const [i, [account, asset, cumulative]] of tree.entries()) {
    (proofs[account.toLowerCase()] ??= []).push({ asset, cumulative, proof: tree.getProof(i) });
  }
  mkdirSync(dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify({ epoch: epoch.toString(), entries, block: block.number.toString() }, null, 1));
  writeFileSync(OUT, JSON.stringify({ root: tree.root, epoch: epoch.toString(), block: block.number.toString(), seedBlockHash: block.hash, proofs }, null, 1));

  console.log(`epoch ${epoch}, ${working.length} desks, seed block ${block.number}`);
  console.log('root', tree.root);
  assets.forEach((a, i) => console.log(' ', a, '+', added[a].toString(), '-> committed', newCommitted[i]));
  console.log('proofs ->', OUT);

  if (!process.argv.includes('--publish')) {
    console.log('\nDry run. Re-run with --publish and PUBLISHER_KEY set to commit this root.');
    return;
  }
  if (!process.env.PUBLISHER_KEY) throw new Error('PUBLISHER_KEY is not set');
  const wallet = createWalletClient({ chain: rh, transport: http(), account: privateKeyToAccount(process.env.PUBLISHER_KEY) });
  const hash = await wallet.writeContract({
    address: DROPS, abi: dropsAbi, functionName: 'publish',
    args: [tree.root, assets, newCommitted.map(BigInt)],
  });
  await client.waitForTransactionReceipt({ hash });
  console.log('published', hash);
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
