// Generate the publisher key StockDrop commits roots with.
//
//   node tools/new-publisher.mjs
//
// The key is written straight to secrets/publisher.json and only the address is printed, because
// the terminal it would otherwise be printed to is logged. That key lives in GitHub Actions and
// signs one transaction a day; it holds nothing and can withdraw nothing, so a leak costs a
// re-deploy of nothing - setPublisher on StockDrop points at a new one.
//
// Refuses to overwrite: a second run after the first has been funded and wired into CI would
// silently strand it.
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const OUT = 'secrets/publisher.json';
if (existsSync(OUT)) {
  console.error(`${OUT} already exists - delete it yourself if you really mean to replace the key.`);
  process.exit(1);
}

const key = generatePrivateKey();
const account = privateKeyToAccount(key);

mkdirSync('secrets', { recursive: true });
writeFileSync(OUT, `${JSON.stringify({
  role: 'StockDrop publisher',
  address: account.address,
  privateKey: key,
  created: new Date().toISOString(),
  note: 'Goes in GitHub Actions as PUBLISHER_KEY. Never commit this file.',
}, null, 2)}\n`, { mode: 0o600 });

console.log(`publisher address  ${account.address}`);
console.log(`key written to     ${OUT}  (gitignored, not printed)`);
