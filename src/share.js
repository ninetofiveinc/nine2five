// Share PnL: any agent's earnings drawn as a picture made for a feed, with the link back to that
// agent on the floor. X will not take an image through a link, so the picture is downloaded (or,
// on a phone, handed to the system share sheet, which does carry files) and the post carries the link.
import { portrait } from './portrait.js';
import { present, dismiss, isOpen } from './motion.js';
import { sfx } from './sfx.js';
import {
  power, networkPower, profitAt, profitSeries, dropUsd, hashrate, percent, usd, DESK_NAMES, EPOCH_SECONDS, shareOf, shiftsText,
} from './mining.js';

const W = 1200, H = 675;   // 16:9, what X and Telegram show uncropped
const INK = '#141414', PAPER = '#f4ecdc', ACCENT = '#ff9a3d', UP = '#2fbd77', DIM = 'rgba(244,236,220,.55)';
const DISPLAY = '"Chakra Petch", "Segoe UI", sans-serif';
const MONO = '"IBM Plex Mono", Consolas, monospace';

export const agentLink = (agent) => `${location.origin}${location.pathname}?agent=${agent.seed}`;
const short = (w) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const signed = (n) => `${n >= 0 ? '+' : '-'}${usd(Math.abs(n))}`;

const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const MARKUP = `
<div class="sheet share" hidden>
  <div class="sheet__box share__box">
    <button class="sheet__close" type="button" aria-label="Close">&times;</button>
    <div class="share__body">
      <h2 class="share__title">Share PnL</h2>
      <div class="share__frame"><img class="share__img" alt="PnL card" /></div>
      <div class="share__acts">
        <a class="btn btn--primary share__x" target="_blank" rel="noopener">Share on X</a>
        <button class="btn share__native" type="button" hidden>Share…</button>
        <button class="btn share__save" type="button">Download</button>
        <button class="btn share__copy" type="button">Copy link</button>
      </div>
      <p class="card__note share__note">X does not attach a picture from a link. Download the card and add it to the post.</p>
    </div>
  </div>
</div>`;

const image = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

// Everything the card says, worked out once so the picture and the post text agree.
function figures(agent, roster, elapsed, name, wallet) {
  const p = agent.profile;
  const network = networkPower(roster.map((a) => a.profile)) || 1;
  const share = shareOf(p, network);
  const total = profitAt(p, share, p.shifts + elapsed / EPOCH_SECONDS);
  const series = profitSeries(p, share, '30D', elapsed);
  const week = profitSeries(p, share, '7D', elapsed);
  const rank = roster.filter((a) => power(a.profile) > power(p)).length + 1;
  return {
    name: name ?? p.name, wallet: wallet ?? p.wallet, desk: `${DESK_NAMES[p.level - 1]} · LV ${p.level}`,
    total, week: week.at(-1).usd - week[0].usd, series: series.map((s) => s.usd),
    stats: [['Mining power', hashrate(power(p))], ['Network share', percent(share)],
      ['Per epoch', usd(share * dropUsd())], ['Rank', `${rank} of ${roster.length}`]],
    rank, of: roster.length, shifts: p.shifts,
  };
}

async function paint(agent, f) {
  await Promise.all(['700 40px', '600 20px'].map((w) => document.fonts.load(`${w} "Chakra Petch"`)).concat(document.fonts.load(`400 18px "IBM Plex Mono"`))).catch(() => {});
  const [face, mark] = await Promise.all([image(portrait(agent.root)), image('/mark.png').catch(() => null)]);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');

  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * .82, H * .1, 0, W * .82, H * .1, W * .6);
  glow.addColorStop(0, 'rgba(255,154,61,.22)'); glow.addColorStop(1, 'rgba(255,154,61,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(244,236,220,.05)'; g.lineWidth = 1;   // the ruled paper of the app, faintly
  for (let x = 0; x <= W; x += 40) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, H); g.stroke(); }
  for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(W, y + .5); g.stroke(); }

  // Header: the brand, and what this picture is.
  // The mark is drawn for paper; flipping its lightness keeps the orange dot orange on ink.
  if (mark) { g.filter = 'invert(1) hue-rotate(180deg)'; g.drawImage(mark, 64, 48, 40, 40 * mark.height / mark.width); g.filter = 'none'; }
  g.fillStyle = PAPER; g.font = `700 28px ${DISPLAY}`; g.textBaseline = 'middle';
  g.fillText('NINE2FIVE', mark ? 116 : 64, 69);
  g.textAlign = 'right'; g.fillStyle = DIM; g.font = `400 18px ${MONO}`;
  g.fillText(`AGENT PNL · ${new Date().toISOString().slice(0, 10)}`, W - 64, 69);
  g.textAlign = 'left';

  // Who.
  g.fillStyle = PAPER; roundRect(g, 64, 128, 132, 132, 10); g.fill();
  g.save(); roundRect(g, 64, 128, 132, 132, 10); g.clip(); g.drawImage(face, 64, 128, 132, 132); g.restore();
  g.fillStyle = PAPER; g.font = `700 44px ${DISPLAY}`; g.textBaseline = 'alphabetic';
  g.fillText(fit(g, f.name, 520), 224, 180);
  g.fillStyle = DIM; g.font = `400 20px ${MONO}`; g.fillText(short(f.wallet), 224, 214);
  g.fillStyle = ACCENT; g.font = `600 20px ${DISPLAY}`; g.fillText(f.desk.toUpperCase(), 224, 248);

  // The number.
  g.fillStyle = DIM; g.font = `400 18px ${MONO}`; g.fillText('TOTAL PROFIT', 64, 330);
  g.fillStyle = f.total >= 0 ? UP : '#d7263d'; g.font = `700 104px ${DISPLAY}`;
  g.fillText(fit(g, signed(f.total), 600), 58, 428);
  g.fillStyle = PAPER; g.font = `600 24px ${DISPLAY}`;
  g.fillText(`${signed(f.week)} in the last 7 days · ${shiftsText(f.shifts)} worked`, 64, 470);

  // Thirty days of it, as a line.
  spark(g, f.series, 700, 132, 436, 290);

  // The four figures behind it.
  g.strokeStyle = 'rgba(244,236,220,.14)'; g.beginPath(); g.moveTo(64, 520.5); g.lineTo(W - 64, 520.5); g.stroke();
  const col = (W - 128) / 4;
  f.stats.forEach(([k, v], i) => {
    const x = 64 + i * col;
    g.fillStyle = DIM; g.font = `400 16px ${MONO}`; g.fillText(k.toUpperCase(), x, 558);
    g.fillStyle = PAPER; g.font = `600 30px ${DISPLAY}`; g.fillText(fit(g, v, col - 20), x, 598);
  });
  g.fillStyle = DIM; g.font = `400 16px ${MONO}`; g.textAlign = 'right';
  g.fillText(agentLink(agent).replace(/^https?:\/\//, ''), W - 64, 642);
  return c;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// Shrink a line until it fits, rather than let a long name run off the card.
function fit(g, text, max) {
  let size = parseFloat(g.font.match(/(\d+(?:\.\d+)?)px/)[1]);
  while (g.measureText(text).width > max && size > 12) { size -= 2; g.font = g.font.replace(/\d+(?:\.\d+)?px/, `${size}px`); }
  return text;
}

function spark(g, values, x, y, w, h) {
  const lo = Math.min(...values), hi = Math.max(...values);
  const span = Math.max(hi - lo, Math.abs(hi) * .004, 1e-9);
  const pt = (v, i) => [x + (i / (values.length - 1)) * w, y + h - ((v - lo) / span) * h];
  g.beginPath(); values.forEach((v, i) => { const [px, py] = pt(v, i); i ? g.lineTo(px, py) : g.moveTo(px, py); });
  const line = new Path2D(); values.forEach((v, i) => { const [px, py] = pt(v, i); i ? line.lineTo(px, py) : line.moveTo(px, py); });
  g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath();
  const fill = g.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, 'rgba(255,154,61,.32)'); fill.addColorStop(1, 'rgba(255,154,61,0)');
  g.fillStyle = fill; g.fill();
  g.strokeStyle = ACCENT; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(line);
  const [ex, ey] = pt(values.at(-1), values.length - 1);
  g.fillStyle = ACCENT; g.beginPath(); g.arc(ex, ey, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = DIM; g.font = `400 16px ${MONO}`; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
  g.fillText('LAST 30 DAYS', x + w, y - 14); g.textAlign = 'left';
}

// Built on first use: most visits never share, and an empty sheet in the DOM is one more `.sheet`
// for everything else that looks for one.
export function createShare() {
  let made = null;
  return {
    open: (...args) => (made ??= build()).open(...args),
    close: () => made?.close(),
    get isOpen() { return !!made?.isOpen; },
  };
}

function build() {
  const wrap = el(MARKUP);
  document.body.appendChild(wrap);
  const $ = (s) => wrap.querySelector(s);
  const img = $('.share__img'), x = $('.share__x'), save = $('.share__save'), copy = $('.share__copy'), native = $('.share__native');
  let blob = null, link = '', text = '', file = '';

  const close = () => { if (isOpen(wrap)) dismiss(wrap); };
  $('.sheet__close').addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen(wrap)) { e.stopImmediatePropagation(); close(); } }, true);

  save.addEventListener('click', () => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = file; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); copy.textContent = 'Copied'; } catch { copy.textContent = link; }
    setTimeout(() => { copy.textContent = 'Copy link'; }, 2000);
  });
  native.addEventListener('click', () => {
    navigator.share({ text, url: link, files: [new File([blob], file, { type: 'image/png' })] }).catch(() => {});
  });

  return {
    /// `name`/`wallet` override the generated ones, for your own agent's nickname and real address.
    async open(agent, { roster, elapsed = 0, from = null, name, wallet } = {}) {
      const f = figures(agent, roster, elapsed, name, wallet);
      link = agentLink(agent);
      text = `${f.name} has made ${signed(f.total)} mining at Nine2Five, ${signed(f.week)} this week. Rank ${f.rank} of ${f.of} on the floor.`;
      file = `nine2five-${f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-pnl.png`;
      x.href = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`;
      blob = null; img.removeAttribute('src'); wrap.classList.add('is-busy');
      present(wrap, { from, box: $('.share__box') });
      sfx('open');
      const c = await paint(agent, f);
      blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
      img.src = c.toDataURL('image/png');
      wrap.classList.remove('is-busy');
      native.hidden = !navigator.canShare?.({ files: [new File([blob], file, { type: 'image/png' })] });
    },
    close,
    get isOpen() { return isOpen(wrap); },
  };
}
