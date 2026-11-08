// Print an HTML page to PDF with the Chromium already installed for the checks.
//
//   node tools/to-pdf.mjs <in.html> <out.pdf>
//
// ponytail: no markdown pipeline and no PDF library - the source is hand-written HTML and Chrome's
// print engine already handles tables, page breaks and print colours better than either would.
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error('usage: node tools/to-pdf.mjs <in.html> <out.pdf>');
  process.exit(1);
}

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage();
await page.goto(pathToFileURL(resolve(src)).href, { waitUntil: 'load' });
await page.pdf({
  path: resolve(out),
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  headerTemplate: '<div></div>',
  footerTemplate:
    "<div style=\"width:100%;padding:0 15mm;font:7pt 'Segoe UI',sans-serif;color:rgba(20,20,20,.45);"
    + 'display:flex;justify-content:space-between"><span>Nine2Five — Mekanisme Reward Pool</span>'
    + '<span class="pageNumber"></span>/<span class="totalPages"></span></div>',
  margin: { top: '14mm', bottom: '16mm', left: '15mm', right: '15mm' },
});
await browser.close();
console.log(resolve(out));
