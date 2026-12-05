// Turn docs/PROTOCOL.md into a page that looks like the rest of the site.
//
// Written against exactly the Markdown that document uses - headings, paragraphs, tables, fenced
// code, lists, checklists, rules, and inline code, bold and links. That is a deliberate limit: a
// general parser would be a dependency and a surface, and this one only ever reads a file in this
// repo. If a new construct appears in the source it will come out as a plain paragraph, which is
// visible rather than silently wrong.
//
//   node tools/build-docs.mjs
import { statSync } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIGURES } from './figures.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'docs', 'PROTOCOL.md');
const OUT = join(root, 'public', 'docs', 'index.html');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/// Inline marks, applied after escaping so the source cannot inject markup. Code first, because
/// what is inside backticks must not then be read as bold or as a link.
function inline(s) {
  const code = [];
  let out = esc(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${code.push(`<code>${c}</code>`) - 1}\u0000`);
  out = out
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => code[+i]);
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function render(md) {
  const lines = md.split('\n');
  const html = [];
  const toc = [];
  const figs = [];
  let i = 0;

  const table = () => {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
    const cells = (r) => r.split('|').slice(1, -1).map((c) => c.trim());
    const head = cells(rows[0]);
    const body = rows.slice(2).map(cells);   // row 1 is the --- separator
    return `<div class="scroll"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>`
      + `<tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  };

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    // <!-- fig: name --> on a line of its own. A comment rather than a syntax of its own so the
    // source stays plain Markdown everywhere else that reads it; the figure is presentation and
    // belongs to this page, not to the specification.
    const fig = line.match(/^<!--\s*fig:\s*([a-z0-9-]+)\s*-->\s*$/);
    if (fig) {
      const name = fig[1];
      const f = FIGURES[name];
      if (!f) throw new Error(`${SRC}:${i + 1}  unknown figure "${name}". Known: ${Object.keys(FIGURES).join(', ')}`);
      // The first use of a figure can be linked to: /docs/#fig-<name>.
      const anchor = figs.includes(name) ? '' : ` id="fig-${name}"`;
      figs.push(name);
      // A drawing goes in the same scrolling box the wide tables use. Left to shrink to a phone's
      // width its 10px labels land around 5px, which is not small so much as absent; it would
      // rather be scrolled than squinted at. Photographs reflow fine and are left alone.
      // A film waits for its play button before it fetches anything (preload="none"), so the page
      // costs a reader the poster and no more.
      const art = f.draw
        ? `<div class="scroll">${f.draw().svg}</div>`
        : f.video
          ? `<video controls playsinline preload="none" poster="${f.poster}" aria-label="${esc(f.alt)}"><source src="${f.video}" type="video/mp4" /></video>`
          : `<img src="${f.img}" alt="${esc(f.alt)}" loading="lazy" decoding="async" />`;
      // On a narrow screen a drawing is cut off by its scrolling box, which reads as broken rather
      // than as scrollable the way a cut-off table does. The hint only renders below 760px.
      const hint = f.draw ? '<span class="hint">drag sideways for the rest</span>' : '';
      // The size is read off the file, so the link cannot promise a download it is not.
      const save = f.video
        ? `<a class="save" href="${f.video}" download>Download the video &middot; MP4, ${(statSync(join(root, 'public', f.video)).size / 1e6).toFixed(1)} MB</a>`
        : '';
      html.push(`<figure${anchor} class="fig${f.wide ? ' is-wide' : ''}">${art}`
        + `<figcaption>${inline(f.caption)}${hint}${save}</figcaption></figure>`);
      i++;
      continue;
    }

    if (line.startsWith('```')) {
      i++;
      const buf = [];
      while (i < lines.length && !lines[i].startsWith('```')) buf.push(lines[i++]);
      i++;
      html.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }

    if (line.startsWith('|')) { html.push(table()); continue; }

    if (/^---+$/.test(line.trim())) { html.push('<hr />'); i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      const id = slug(h[2]);
      if (level === 2) toc.push({ id, text: h[2] });
      html.push(`<h${level} id="${id}">${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }

    if (/^[-*]\s/.test(line)) {
      const items = [];
      while (i < lines.length && /^[-*]\s/.test(lines[i])) {
        const raw = lines[i++].replace(/^[-*]\s+/, '');
        const done = raw.match(/^\[([ x])\]\s*(.*)$/);
        items.push(done
          ? `<li class="task${done[1] === 'x' ? ' is-done' : ''}">${inline(done[2])}</li>`
          : `<li>${inline(raw)}</li>`);
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Anything else is a paragraph, which runs until a blank line or the start of another block.
    // What ends it has to be a whole block opener, not its first character: a line that begins
    // with **bold** or `code` is still prose, and stopping there cut such paragraphs in two.
    const buf = [lines[i++]];
    while (i < lines.length && lines[i].trim() && !/^(\||#{1,4}\s|```|[-*]\s|-{3,}\s*$|<!--)/.test(lines[i])) buf.push(lines[i++]);
    html.push(`<p>${inline(buf.join(' '))}</p>`);
  }

  return { body: html.join('\n'), toc, figs };
}

const md = await readFile(SRC, 'utf8');
const { body, toc, figs } = render(md);

// A figure that points at a file nobody shipped renders as a broken image, which is the kind of
// thing that survives a glance at the page. Fail here instead.
for (const name of new Set(figs)) {
  const f = FIGURES[name];
  for (const file of [f.img, f.video, f.poster].filter(Boolean)) {
    await access(join(root, 'public', file)).catch(() => {
      throw new Error(`figure "${name}" wants public${file}, which does not exist`);
    });
  }
}

// Only the drawings that are actually used, so an unreferenced one costs nothing.
const figCss = [...new Set(figs)]
  .map((n) => FIGURES[n].draw?.().css)
  .filter(Boolean)
  .join('\n');

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Nine2Five — how it works</title>
<meta name="description" content="The complete specification: the two levers, the maths, the reward pool, and every number behind them." />
<link rel="icon" href="/mark.png" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet" />
<style>
  :root {
    --paper: #ece4d6; --paper-lit: #f4ecdc; --ink: #141414;
    --dim: rgba(20,20,20,.56); --line: rgba(20,20,20,.12);
    --gold: #ffc96b; --amber: #ff9a3d; --ember: #e0531f; --signal: #2fbd77;
    --sans: 'Schibsted Grotesk', system-ui, sans-serif;
    --mono: 'IBM Plex Mono', ui-monospace, monospace;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0; color: var(--ink); font-family: var(--sans); -webkit-font-smoothing: antialiased;
    background:
      radial-gradient(78% 52% at 88% -8%, rgba(255,184,92,.5), rgba(255,184,92,0) 72%),
      radial-gradient(64% 40% at 2% 106%, rgba(196,92,36,.18), rgba(196,92,36,0) 72%),
      var(--paper);
    background-attachment: fixed;
  }
  a { color: inherit; text-decoration: none; border-bottom: 1px solid rgba(224,83,31,.4); }
  a:hover { border-bottom-color: var(--ember); }

  .nav {
    position: sticky; top: 0; z-index: 9; display: flex; align-items: center; gap: 14px;
    height: 56px; padding: 0 20px; border-bottom: 1px solid var(--line);
    background: rgba(236,228,214,.88); backdrop-filter: blur(8px);
  }
  .nav img { display: block; width: 30px; height: auto; }
  .nav b { font-size: 17px; font-weight: 500; letter-spacing: -.01em; }
  .nav .sp { margin-left: auto; }
  .nav a { font-family: var(--mono); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; border: 0; opacity: .75; }
  .nav a:hover { opacity: 1; }

  .wrap { display: grid; gap: 40px; max-width: 1180px; margin: 0 auto; padding: 44px 20px 90px; }
  @media (min-width: 940px) { .wrap { grid-template-columns: 210px minmax(0,1fr); } }

  .toc { align-self: start; position: sticky; top: 86px; font-family: var(--mono); font-size: 11px; line-height: 2; }
  .toc a { display: block; border: 0; color: var(--dim); }
  .toc a:hover { color: var(--ink); }
  @media (max-width: 939px) { .toc { position: static; } }

  main { min-width: 0; font-size: 15px; line-height: 1.72; }
  h1 { margin: 0 0 6px; font-size: clamp(30px, 4vw, 42px); font-weight: 600; letter-spacing: -.02em; }
  h2 { margin: 56px 0 14px; font-size: 23px; font-weight: 600; letter-spacing: -.01em; padding-top: 22px; border-top: 1px solid var(--line); }
  h3 { margin: 32px 0 10px; font-size: 16px; font-weight: 600; }
  h4 { margin: 24px 0 8px; font-size: 13px; font-weight: 600; }
  p { margin: 0 0 15px; max-width: 74ch; }
  hr { height: 0; margin: 34px 0; border: 0; border-top: 1px solid var(--line); }

  code { font-family: var(--mono); font-size: .89em; background: rgba(20,20,20,.06); padding: 1px 5px; border-radius: 3px; }
  pre {
    margin: 0 0 18px; padding: 14px 16px; border-radius: 5px; overflow-x: auto;
    background: rgba(20,20,20,.05); border: 1px solid var(--line);
  }
  pre code { background: 0; padding: 0; font-size: 12.5px; line-height: 1.7; }

  .scroll { overflow-x: auto; margin: 0 0 20px; }
  table { border-collapse: collapse; width: 100%; font-size: 13.5px; }
  th, td { text-align: left; padding: 9px 14px 9px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { font-family: var(--mono); font-size: 10px; letter-spacing: .07em; text-transform: uppercase; color: var(--dim); font-weight: 500; }
  td code { white-space: nowrap; }

  ul { margin: 0 0 16px; padding-left: 20px; max-width: 74ch; }
  li { margin-bottom: 5px; }
  li.task { list-style: none; margin-left: -20px; padding-left: 26px; position: relative; }
  li.task::before {
    content: ''; position: absolute; left: 0; top: .45em; width: 12px; height: 12px;
    border: 1px solid rgba(20,20,20,.3); border-radius: 3px;
  }
  li.task.is-done::before { content: '\\2713'; display: grid; place-items: center; font-size: 10px; border-color: var(--signal); color: var(--signal); }

  .fig {
    scroll-margin-top: 76px;   /* a linked figure stops below the sticky bar, not under it */
    margin: 26px 0 28px; padding: 16px 16px 0; border: 1px solid var(--line); border-radius: 7px;
    background: linear-gradient(180deg, rgba(255,255,255,.34), rgba(255,255,255,0));
  }
  .fig img, .fig svg, .fig video { display: block; width: 100%; height: auto; border-radius: 4px; }
  /* The ratio holds the box open before the poster arrives, so the text under it does not jump. */
  .fig video { aspect-ratio: 16 / 9; background: #f5efe3; }
  .fig .save {
    display: block; width: fit-content; margin-top: 11px; padding: 10px 14px;
    border: 1px solid rgba(20,20,20,.3); border-radius: 4px; color: var(--ink);
    font-family: var(--mono); font-size: 11px; letter-spacing: .06em; text-transform: uppercase;
  }
  .fig .save:hover { border-color: var(--ember); }
  .fig img { max-width: 560px; margin: 0 auto; }
  .fig.is-wide img { max-width: 100%; }
  .fig .scroll { margin: 0; }
  .fig .scroll svg { min-width: 600px; }
  figcaption {
    margin: 0; padding: 13px 2px 15px; max-width: 74ch;
    font-size: 12.5px; line-height: 1.6; color: var(--dim);
  }
  figcaption strong { color: var(--ink); font-weight: 500; }
  .hint { display: none; }
  @media (max-width: 760px) {
    .hint {
      display: block; margin-top: 7px; font-family: var(--mono); font-size: 10px;
      letter-spacing: .06em; text-transform: uppercase; opacity: .65;
    }
  }
  /* 1280, not 1100: .wrap tops out at 1180, so below 1180 + 2x46 the bleed pushes past the
     viewport and the whole page scrolls sideways. */
  @media (min-width: 1280px) { .fig.is-wide { margin-left: -46px; margin-right: -46px; } }

${figCss.split('\n').map((l) => (l ? `  ${l}` : l)).join('\n')}

  /* Every drawing is already complete standing still - the animations only replay how it got
     there - so switching them off loses nothing but the motion. */
  @media (prefers-reduced-motion: reduce) {
    .fig * { animation: none !important; }
  }

  .foot { padding: 26px 20px 40px; border-top: 1px solid var(--line); font-family: var(--mono); font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: var(--dim); }
  .foot a { border: 0; }
  .foot a:hover { color: var(--ink); }
</style>
</head>
<body>
<nav class="nav">
  <a href="/"><img src="/mark.png" alt="" /></a>
  <b>NINE2FIVE</b>
  <span class="sp"></span>
  <a href="/">Home</a>
  <a href="https://app.nine2five.studio/">Open the app &#8599;</a>
</nav>

<div class="wrap">
  <nav class="toc">
    ${toc.map((t) => `<a href="#${t.id}">${esc(t.text)}</a>`).join('\n    ')}
  </nav>
  <main>
${body}
  </main>
</div>

<footer class="foot">
  <a href="/">Nine2Five</a> &middot; 2026 &middot; no owner, no admin key &middot; the office mints nothing and pays nothing
</footer>
</body>
</html>
`;

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, page);
const drawn = new Set(figs.filter((n) => FIGURES[n].draw));
console.log(`${OUT}  ${(page.length / 1024).toFixed(1)} kB, ${toc.length} sections, `
  + `${figs.length} figures (${drawn.size} drawn, ${new Set(figs).size - drawn.size} photographed)`);
