// Turn landing/index.html into one self-contained file by inlining the web fonts as base64.
//
// index.html is already usable on its own - it just pulls the fonts from Google. This produces the
// single-file version the brief asks for, which renders identically with no network at all beyond
// the three.js import map.
//
//   node landing/build.mjs
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'index.html');
const OUT = join(here, 'nova-agent.html');

const html = await readFile(SRC, 'utf8');
const urls = [...html.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
if (!urls.length) throw new Error('No gstatic font URLs found in index.html');

let out = html;
let bytes = 0;
for (const url of [...new Set(urls)]) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} fetching ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  bytes += buf.length;
  out = out.replaceAll(`url(${url})`, `url(data:font/woff2;base64,${buf.toString('base64')})`);
  console.log(`inlined ${(buf.length / 1024).toFixed(1)} kB  ${url.split('/').pop()}`);
}

await writeFile(OUT, out);
console.log(`\n${OUT}`);
console.log(`${(out.length / 1024).toFixed(1)} kB total, ${(bytes / 1024).toFixed(1)} kB of it fonts`);
