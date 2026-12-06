// Generate a key for one of StockDrop's roles.
//
//   node tools/new-publisher.mjs          # the publisher, which commits the daily roots
//   node tools/new-publisher.mjs owner    # the owner, which is also given the guardian's seat
//   node tools/new-publisher.mjs deployer # a throwaway that pays the gas for the deploy
//   node tools/new-publisher.mjs floor 15 # the house agents the office opens with
//   node tools/new-publisher.mjs floor 6  # run again: six more, added to the ones already there
//
// The key is written straight to secrets/<role>.json and only the address is printed, because
// the terminal it would otherwise be printed to is logged. The publisher's key lives in GitHub
// Actions and signs one transaction a day; it holds nothing and can withdraw nothing, so a leak
// costs a re-deploy of nothing - setRoles on StockDrop points at a new one.
//
// The owner's key is the opposite case: it is the pool's custodian. Whoever holds that file can
// withdraw what the pool has not yet promised, so it wants backing up somewhere that is not this
// folder, and setRoles is how the role moves to a wallet held properly.
//
// Refuses to overwrite: a second run after the first has been funded and wired into CI would
// silently strand it. The floor is the one file that grows instead - a second run hires more house
// agents and keeps every key already in it.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const ROLES = {
  publisher: ['StockDrop publisher', 'Goes in GitHub Actions as PUBLISHER_KEY. Never commit this file.'],
  owner: ['StockDrop owner and guardian', 'Custodian of the pool: holds the catalogue, can withdraw unallocated balance, can veto a root. '
    + 'Import it into a wallet to use it; setRoles moves the roles to another address. Never commit this file.'],
  // Signs the two creates and is given no role in either contract, so it only ever needs gas.
  deployer: ['Deployer', 'A throwaway: signs the two create transactions and nothing else. Needs a little HYPE on Elysium for gas. Never commit this file.'],
  // The agents the office opens with. Real wallets rather than made-up addresses, so that anything
  // sent to an address printed on the floor goes somewhere it can be got back from, and so that
  // each one can be funded into a real desk later. Takes a count: `floor 15`.
  floor: ['House agents on the floor', 'The office\'s own agents. They hold no $925 and no desk on chain until they are funded. Never commit this file.'],
};
const name = process.argv[2] ?? 'publisher';
const count = Math.max(1, Number.parseInt(process.argv[3] ?? '1', 10) || 1);
if (!ROLES[name]) {
  console.error(`Unknown role "${name}" - expected one of: ${Object.keys(ROLES).join(', ')}.`);
  process.exit(1);
}

const OUT = `secrets/${name}.json`;
const staff = name === 'floor' && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
if (existsSync(OUT) && !Array.isArray(staff?.wallets)) {
  console.error(`${OUT} already exists - delete it yourself if you really mean to replace the key.`);
  process.exit(1);
}

const made = Array.from({ length: count }, () => {
  const key = generatePrivateKey();
  return { address: privateKeyToAccount(key).address, privateKey: key };
});

// One key keeps the shape the publisher's file has always had; several go in a list, and the floor
// is always a list so that it can be added to.
mkdirSync('secrets', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(staff ? { ...staff, wallets: [...staff.wallets, ...made] } : {
  role: ROLES[name][0],
  ...(count === 1 && name !== 'floor' ? made[0] : { wallets: made }),
  created: new Date().toISOString(),
  note: ROLES[name][1],
}, null, 2)}\n`, { mode: 0o600 });

for (const w of made) console.log(`${name} address  ${w.address}`);
console.log(`${count === 1 ? 'key' : `${count} keys`} ${staff ? `added to the ${staff.wallets.length} in` : 'written to'}  ${OUT}  (gitignored, not printed)`);
