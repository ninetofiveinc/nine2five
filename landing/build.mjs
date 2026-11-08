// Turn landing/index.html into one HTML file by inlining the web fonts and the logo as base64.
//
// index.html is already usable on its own - it just pulls the fonts from Google. The output needs
// no network for its type, but it is not standalone: it still loads the agent model, the floor
// plan, the character portraits and the atlas from the same origin.
//
//   node landing/build.mjs
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, 'index.html');
const OUT = join(here, 'nine2five.html');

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

// The logo ships inside the file. It is the one image the page cannot do without: everything else
// it loads is content that can arrive late, but a page whose brand mark is a broken icon is worse
// than one with no mark at all.
let marks = 0;
for (const [, file] of [...out.matchAll(/src="\.\/([\w-]+\.png)"/g)]) {
  const buf = await readFile(join(here, file));
  marks += buf.length;
  out = out.replaceAll(`src="./${file}"`, `src="data:image/png;base64,${buf.toString('base64')}"`);
  console.log(`inlined ${(buf.length / 1024).toFixed(1)} kB  ${file}`);
}

await writeFile(OUT, out);
await rm(join(here, 'nova-agent.html'), { force: true });   // the name before the rebrand
console.log(`\n${OUT}`);
console.log(`${(out.length / 1024).toFixed(1)} kB total, ${(bytes / 1024).toFixed(1)} kB of it fonts, ${(marks / 1024).toFixed(1)} kB the logo`);
