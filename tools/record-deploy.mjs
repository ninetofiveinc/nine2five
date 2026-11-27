// Write the deployed addresses into src/chain.js.
//
//   node tools/record-deploy.mjs
//
// Foundry's broadcast log is the receipt, and contracts/broadcast/ is gitignored, so the DEPLOYED
// block in src/chain.js is the only record of the deployment that survives a clean checkout. Doing
// this by hand is three addresses typed from a terminal into a source file, which is exactly the
// job a transcription error waits for.
//
// Reads the office and drops addresses from the broadcast log and the token from .env.deploy, so the
// three agree with what was actually signed rather than with what anyone remembers.
import { readFileSync, writeFileSync } from 'node:fs';
import { getAddress } from 'viem';

const CHAIN_ID = 99901;   // Elysium mainnet; forge files the broadcast log under the chain id
const BROADCAST = `contracts/broadcast/Deploy.s.sol/${CHAIN_ID}/run-latest.json`;
const CHAIN_JS = 'src/chain.js';

const die = (msg) => { console.error(msg); process.exit(1); };

let log;
try {
  log = JSON.parse(readFileSync(BROADCAST, 'utf8'));
} catch {
  die(`No broadcast log at ${BROADCAST} - deploy with -Broadcast first (a simulation writes nothing).`);
}

// CREATE transactions only: a later setAsset call would also carry a contractName.
const created = Object.fromEntries(
  log.transactions
    .filter((t) => t.transactionType === 'CREATE' && t.contractAddress)
    .map((t) => [t.contractName, t.contractAddress]),
);

const office = created.Nine2Five;
const drops = created.StockDrop;
if (!office || !drops) {
  die(`Broadcast log has ${Object.keys(created).join(', ') || 'no creations'} - expected Nine2Five and StockDrop.`);
}

// The token is never deployed by us, so it comes from the inputs the deploy was given.
const env = readFileSync('.env.deploy', 'utf8');
const token = env.match(/^\s*TOKEN_925\s*=\s*(0x[0-9a-fA-F]{40})\s*$/m)?.[1];
if (!token) die('TOKEN_925 is not a valid address in .env.deploy.');

const source = readFileSync(CHAIN_JS, 'utf8');
const block = /const DEPLOYED = \{[^}]*\};/;
if (!block.test(source)) die(`Could not find the DEPLOYED block in ${CHAIN_JS}.`);

// Checksummed, because the broadcast log writes them lowercase and a checksummed address is the one
// that can be eyeballed against an explorer without doubt.
const replacement = `const DEPLOYED = {
  office: '${getAddress(office)}',
  token: '${getAddress(token)}',   // $925, created by Montra at launch
  drops: '${getAddress(drops)}',
};`;

writeFileSync(CHAIN_JS, source.replace(block, replacement));

console.log(`office  ${office}`);
console.log(`token   ${token}`);
console.log(`drops   ${drops}`);
console.log(`\nwritten to ${CHAIN_JS} - commit it, then rebuild and deploy the app.`);
console.log('Also set the OFFICE and DROPS secrets on GitHub: .\\tools\\setup-github.ps1 -Secrets');
