// Generate a key for one of StockDrop's roles.
//
//   node tools/new-publisher.mjs          # the publisher, which commits the daily roots
//   node tools/new-publisher.mjs owner    # the owner, which is also given the guardian's seat
//   node tools/new-publisher.mjs deployer # a throwaway that pays the gas for the deploy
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
// silently strand it.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const ROLES = {
  publisher: ['StockDrop publisher', 'Goes in GitHub Actions as PUBLISHER_KEY. Never commit this file.'],
  owner: ['StockDrop owner and guardian', 'Custodian of the pool: holds the catalogue, can withdraw unallocated balance, can veto a root. '
    + 'Import it into a wallet to use it; setRoles moves the roles to another address. Never commit this file.'],
  // Signs the two creates and is given no role in either contract, so it only ever needs gas.
  deployer: ['Deployer', 'A throwaway: signs the two create transactions and nothing else. Needs a little HYPE on Elysium for gas. Never commit this file.'],
};
const name = process.argv[2] ?? 'publisher';
if (!ROLES[name]) {
  console.error(`Unknown role "${name}" - expected one of: ${Object.keys(ROLES).join(', ')}.`);
  process.exit(1);
}

const OUT = `secrets/${name}.json`;
if (existsSync(OUT)) {
  console.error(`${OUT} already exists - delete it yourself if you really mean to replace the key.`);
  process.exit(1);
}

const key = generatePrivateKey();
const account = privateKeyToAccount(key);

mkdirSync('secrets', { recursive: true });
writeFileSync(OUT, `${JSON.stringify({
  role: ROLES[name][0],
  address: account.address,
  privateKey: key,
  created: new Date().toISOString(),
  note: ROLES[name][1],
}, null, 2)}\n`, { mode: 0o600 });

console.log(`${name} address  ${account.address}`);
console.log(`key written to  ${OUT}  (gitignored, not printed)`);
