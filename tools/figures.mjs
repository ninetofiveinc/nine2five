// Figures for the docs page.
//
// Two kinds, one registry: photographs of the real app, and drawings that move. A drawing is
// hand-written SVG with CSS keyframes - no library, no runtime, nothing to load. That is not
// austerity for its own sake: the docs page is one static file, and a motion library would be the
// only dependency on it.
//
// Every drawing's *resting* state is a complete, true state of the system. Motion is added on top.
// That is what makes `prefers-reduced-motion` a one-line rule at the bottom of the stylesheet
// rather than a second set of artwork, and it means a printed page still says something correct.
//
// Referenced from docs/PROTOCOL.md as a comment on its own line:
//
//   <!-- fig: wear-curve -->
//
// Unknown names and missing image files fail the build, in tools/build-docs.mjs.
//
// Every number a drawing shows is read from src/mining.js rather than typed in here. A figure that
// quotes a stale card table is worse than no figure: it is wrong in the one place a reader is most
// likely to believe it, and nothing would fail. src/mining.js imports nothing, so a Node tool can
// read it as happily as the browser can.

import {
  CARDS, CONDITION_FLOOR, POOL_PER_EPOCH, POOL_STEADY_STATE, RELEASE_PER_DAY, LEVEL_CAP, tierPays, isAsset,
} from '../src/mining.js';

// The worked floor from section 6, which is what makes the per-day figures mean anything. Spelled
// out as its composition so it follows the card table instead of being a number that agrees with it
// today: 7xL1 Ledger, 3xL1 Quant, 4xL2 Ledger, 2xL3 Quant, 2xL4 Quant, 1xL4 Arbiter, 1xL5 Arbiter.
const FLOOR_20 = [7 + 4, 3 + 2 + 2, 1 + 1].reduce((t, n, i) => t + n * CARDS[i].power, 0);
const perDay = (power) => POOL_PER_EPOCH * power / FLOOR_20;

/// Epochs a card takes to wear its desk from full condition down to the floor. Rounded, not
/// truncated, to agree with the refurbishment cycles in section 3 - the Ledger's 32.5 is the 33
/// days quoted there.
const toFloor = (card) => (1 - CONDITION_FLOOR) / card.wear;
const cycle = (card) => Math.round(toFloor(card));

const usd = (n) => `$${n.toFixed(2)}`;

const INK = '#141414';
const DIM = 'rgba(20,20,20,.5)';
const FAINT = 'rgba(20,20,20,.14)';
const GOLD = '#ffc96b';
const AMBER = '#ff9a3d';
const EMBER = '#e0531f';
const SIGNAL = '#2fbd77';

// ---------------------------------------------------------------------------------------------
// 1. The two levers. Left panel is deliberately static - three bars of three heights needs no
//    animation to read. Only the right panel moves, because the claim being made is that it
//    *doesn't*: the level climbs, the menu grows, and the bar stays exactly where it was.

function twoLevers() {
  const top = Math.max(...CARDS.map((c) => c.power));
  const fills = [DIM, AMBER, EMBER];
  const STD = 1;                                    // the floor standard, and the right panel's desk

  // One column: a bar scaled against the strongest card, its name, its rating and what it earns.
  const col = (c, i, x, cls = '') => {
    const h = Math.round(c.power / top * 110);
    const mid = x + 27;
    return `
    <rect class="${cls}" x="${x}" y="${190 - h}" width="54" height="${h}" rx="3" fill="${fills[i]}" />
    <text class="f2l-name" x="${mid}" y="206" text-anchor="middle">${c.name}</text>
    <text class="f2l-val" x="${mid}" y="222" text-anchor="middle">${c.power.toLocaleString('en-US')}</text>
    <text class="f2l-money" x="${mid}" y="246" text-anchor="middle">${usd(perDay(c.power))}</text>`;
  };

  const pip = (i) => `<rect class="f2l-pip f2l-pip${i}" x="${375 + i * 22}" y="252" width="16" height="6" rx="3" />`;

  // A tier holding a real ticker gets a chip; a reserved one shows a dash and says so instead.
  // Kept to about fifteen characters: the column runs to the edge of the viewBox.
  const NOTES = ['dev top-up', 'creator fee', 'NVIDIA xStock', 'Nasdaq xStock', 'S&amp;P 500 xStock'];
  const chip = (i) => {
    // The figure has one slot a level, so a tier that pays two assets shows the first.
    const label = tierPays(i + 1)[0];
    const real = isAsset(label);
    return `
    <g class="f2l-chip f2l-chip${i}">
      <rect x="500" y="${64 + i * 30}" width="54" height="22" rx="4" fill="rgba(20,20,20,.07)" />
      <text class="f2l-tick${real ? ' is-real' : ''}" x="527" y="${79 + i * 30}" text-anchor="middle">${real ? label : '&#8212;'}</text>
      <text class="f2l-note" x="566" y="${79 + i * 30}">${NOTES[i]}</text>
    </g>`;
  };

  const std = CARDS[STD];
  const stdH = Math.round(std.power / top * 110);

  const svg = `<svg viewBox="0 0 660 290" role="img" aria-labelledby="f2l-t">
  <title id="f2l-t">Two levers: the card changes how much a desk is paid, the level changes only which assets it arrives as.</title>

  <text class="f2l-h" x="0" y="16">LEVER 1 &#183; THE CARD</text>
  <text class="f2l-sub" x="0" y="34">decides how much</text>

  ${CARDS.map((c, i) => col(c, i, 16 + i * 76)).join('')}
  <text class="f2l-note" x="16" y="272">a day, at the worked floor of 20</text>

  <line x1="296" y1="0" x2="296" y2="290" stroke="${FAINT}" />

  <text class="f2l-h" x="330" y="16">LEVER 2 &#183; THE LEVEL</text>
  <text class="f2l-sub" x="330" y="34">decides what it arrives as</text>

  <line class="f2l-guide" x1="330" y1="${190 - stdH}" x2="484" y2="${190 - stdH}" />
  <text class="f2l-guide-l" x="330" y="${182 - stdH}">never moves</text>
  ${col(std, STD, 396)}

  ${[0, 1, 2, 3, 4].map(pip).join('')}
  <text class="f2l-note" x="375" y="274">one slot a level, 120 $925 a step</text>

  ${Array.from({ length: LEVEL_CAP }, (_, i) => chip(i)).join('')}
</svg>`;

  // 10s, two seconds a level. Resting state is level 2: what the floor actually looks like at
  // launch, so a reader with motion turned off sees the truth rather than a frozen frame.
  const css = `
.f2l-h { font: 500 10px var(--mono); letter-spacing: .09em; fill: ${INK}; }
.f2l-sub, .f2l-note { font: 400 10px var(--mono); fill: ${DIM}; }
.f2l-name { font: 500 11px var(--sans); fill: ${INK}; }
.f2l-val { font: 400 10px var(--mono); fill: ${DIM}; }
.f2l-money { font: 500 13px var(--sans); fill: ${INK}; }
.f2l-tick { font: 500 9px var(--mono); letter-spacing: .04em; fill: ${INK}; }
.f2l-guide { stroke: ${EMBER}; stroke-width: 1; stroke-dasharray: 3 3; }
.f2l-guide-l { font: 400 9px var(--mono); letter-spacing: .07em; fill: ${EMBER}; }
.f2l-pip { fill: ${FAINT}; }
.f2l-pip0, .f2l-pip1 { fill: ${EMBER}; }
.f2l-chip { opacity: .28; }
.f2l-chip0, .f2l-chip1 { opacity: 1; }
.f2l-tick.is-real { fill: ${EMBER}; }

.f2l-pip, .f2l-chip { animation: 10s linear infinite both; }
.f2l-pip0 { animation-name: f2l-on; }
.f2l-pip1 { animation-name: f2l-on; animation-delay: 2s; }
.f2l-pip2 { animation-name: f2l-on; animation-delay: 4s; }
.f2l-pip3 { animation-name: f2l-on; animation-delay: 6s; }
.f2l-pip4 { animation-name: f2l-on; animation-delay: 8s; }
.f2l-chip0 { animation-name: f2l-lit; }
.f2l-chip1 { animation-name: f2l-lit; animation-delay: 2s; }
.f2l-chip2 { animation-name: f2l-lit; animation-delay: 4s; }
.f2l-chip3 { animation-name: f2l-lit; animation-delay: 6s; }
.f2l-chip4 { animation-name: f2l-lit; animation-delay: 8s; }

@keyframes f2l-on  { 0%, 1% { fill: ${FAINT}; } 2%, 100% { fill: ${EMBER}; } }
@keyframes f2l-lit { 0%, 1% { opacity: .28; } 2%, 100% { opacity: 1; } }`;
  return { svg, css };
}

// ---------------------------------------------------------------------------------------------
// 2. The wear curve. Three cards falling from 100% condition to the 35% floor at their own rates,
//    which is where the 33 / 27 / 16 day refurbishment cycles in section 3 come from. The fan is
//    the argument: the Arbiter reaches the floor in sixteen days, so it is the card that has to be
//    watched.

function wearCurve() {
  const X = (e) => (60 + e * 16.176).toFixed(1);
  const Y = (c) => (230 - (c - 30) * 2.857).toFixed(1);
  const floor = CONDITION_FLOOR * 100;
  const line = (card, cls) =>
    `<path class="fwc-line ${cls}" d="M ${X(0)},${Y(100)} L ${X(toFloor(card))},${Y(floor)} L ${X(34)},${Y(floor)}" />`;
  const key = (card, i, colour) => `
    <rect x="${X(17)}" y="${26 + i * 18}" width="10" height="2.5" rx="1.25" fill="${colour}" />
    <text x="${X(17.9)}" y="${31 + i * 18}">${card.name} &#183; ${(card.wear * 100).toFixed(2).replace(/0$/, '')}% &#183; floor at ${cycle(card)}</text>`;
  const grid = (c) => `<line class="fwc-grid" x1="60" y1="${Y(c)}" x2="610" y2="${Y(c)}" />
    <text class="fwc-ax" x="52" y="${(+Y(c) + 3.5).toFixed(1)}" text-anchor="end">${c}%</text>`;
  const tick = (e) => `<text class="fwc-ax" x="${X(e)}" y="248" text-anchor="middle">${e}</text>`;

  const svg = `<svg viewBox="0 0 660 272" role="img" aria-labelledby="fwc-t">
  <title id="fwc-t">Desk condition falling from 100 per cent to the 35 per cent floor: the Ledger takes 33 epochs, the Quant 27, the Arbiter 16.</title>

  ${[100, 75, 50].map(grid).join('\n  ')}
  <line class="fwc-floor" x1="60" y1="${Y(floor)}" x2="610" y2="${Y(floor)}" />
  <text class="fwc-ax" x="52" y="${(+Y(floor) + 3.5).toFixed(1)}" text-anchor="end">${floor}%</text>
  <text class="fwc-floorl" x="614" y="${(+Y(floor) + 3.5).toFixed(1)}">floor</text>

  ${line(CARDS[0], 'fwc-a')}
  ${line(CARDS[1], 'fwc-b')}
  ${line(CARDS[2], 'fwc-c')}

  ${[0, 10, 20, 30].map(tick).join('\n  ')}
  <text class="fwc-ax" x="60" y="266">epochs since refurbishment</text>

  <g class="fwc-key">
    ${key(CARDS[2], 0, EMBER)}
    ${key(CARDS[1], 1, AMBER)}
    ${key(CARDS[0], 2, DIM)}
  </g>
</svg>`;

  // The lines are solid at rest and drawn on by the animation, so nothing is hidden when motion is
  // off. 1200 is comfortably longer than any of the three paths.
  const css = `
.fwc-grid { stroke: ${FAINT}; }
.fwc-floor { stroke: ${DIM}; stroke-dasharray: 4 4; }
.fwc-floorl { font: 400 9px var(--mono); letter-spacing: .06em; fill: ${DIM}; }
.fwc-ax { font: 400 10px var(--mono); fill: ${DIM}; }
.fwc-key text { font: 400 10px var(--mono); fill: ${DIM}; }
.fwc-line { fill: none; stroke-width: 2; stroke-linejoin: round; animation: fwc-draw 4.5s ease-out both; }
.fwc-a { stroke: ${DIM}; animation-delay: .5s; }
.fwc-b { stroke: ${AMBER}; animation-delay: .25s; }
.fwc-c { stroke: ${EMBER}; }
@keyframes fwc-draw {
  from { stroke-dasharray: 1200; stroke-dashoffset: 1200; }
  to   { stroke-dasharray: 1200; stroke-dashoffset: 0; }
}`;
  return { svg, css };
}

// ---------------------------------------------------------------------------------------------
// 3. The pool ramp. P(d) = 714.25 x (1 - 0.96^d): $28.57 a day in, 4% of the balance out. Plotted
//    straight from that recurrence rather than from the table, so the curve cannot drift away from
//    the numbers in section 5 - the week markers are read off the same function.

function poolRamp() {
  const CEIL = POOL_STEADY_STATE;
  const keep = 1 - RELEASE_PER_DAY;
  const P = (d) => CEIL * (1 - Math.pow(keep, d));
  const TOP = CEIL * 1.065;                               // a little headroom above the ceiling
  const X = (d) => (60 + d * 6.111).toFixed(1);
  const Y = (v) => (215 - v * 185 / TOP).toFixed(1);

  const days = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90];
  const pts = days.map((d) => `${X(d)},${Y(P(d))}`).join(' ');
  // `below` for a marker close to the ceiling, where a label above it would sit in the headline.
  const mark = (d, label, below) => {
    const y = +Y(P(d));
    const [ly, vy] = below ? [y + 19, y + 32] : [y - 10, y - 23];
    return `
    <line class="fpr-mark" x1="${X(d)}" y1="${y}" x2="${X(d)}" y2="215" />
    <circle class="fpr-dot" cx="${X(d)}" cy="${y}" r="3.5" />
    <text class="fpr-ml" x="${X(d)}" y="${ly.toFixed(1)}" text-anchor="middle">${label}</text>
    <text class="fpr-mv" x="${X(d)}" y="${vy.toFixed(1)}" text-anchor="middle">$${P(d).toFixed(0)}</text>`;
  };

  const svg = `<svg viewBox="0 0 660 258" role="img" aria-labelledby="fpr-t">
  <title id="fpr-t">The pool climbing toward its $714 ceiling: two months reaches within twelve per cent of it.</title>

  <line class="fpr-ceil" x1="60" y1="${Y(CEIL)}" x2="640" y2="${Y(CEIL)}" />
  <text class="fpr-ceill" x="60" y="${(+Y(CEIL) - 7).toFixed(1)}">$${CEIL.toFixed(0)} ceiling &#183; ${(1 / RELEASE_PER_DAY).toFixed(0)} days of its own income</text>

  <polygon class="fpr-area" points="60,215 ${pts} 610,215" />
  <polyline class="fpr-line" points="${pts}" />

  ${mark(7, 'week 1')}
  ${mark(56, 'week 8', true)}

  <line class="fpr-axis" x1="60" y1="215" x2="640" y2="215" />
  <text class="fpr-ax" x="60" y="232">day 0</text>
  <text class="fpr-ax" x="${X(30)}" y="232" text-anchor="middle">30</text>
  <text class="fpr-ax" x="${X(60)}" y="232" text-anchor="middle">60</text>
  <text class="fpr-ax" x="${X(90)}" y="232" text-anchor="middle">90</text>
  <text class="fpr-ax" x="60" y="250">${usd(POOL_PER_EPOCH)} a day in &#183; ${(RELEASE_PER_DAY * 100).toFixed(0)}% of the balance out &#183; settles where they meet</text>
</svg>`;

  const css = `
.fpr-ceil { stroke: ${EMBER}; stroke-dasharray: 4 4; }
.fpr-ceill { font: 400 10px var(--mono); letter-spacing: .04em; fill: ${EMBER}; }
.fpr-axis { stroke: ${FAINT}; }
.fpr-ax { font: 400 10px var(--mono); fill: ${DIM}; }
.fpr-area { fill: ${GOLD}; opacity: .3; animation: fpr-fade 3.6s ease-out both; }
.fpr-line { fill: none; stroke: ${AMBER}; stroke-width: 2.5; stroke-linejoin: round; animation: fpr-draw 3.2s ease-out both; }
.fpr-mark { stroke: ${FAINT}; }
.fpr-dot { fill: ${EMBER}; animation: fpr-pop 3.2s ease-out both; }
.fpr-ml { font: 400 9px var(--mono); letter-spacing: .06em; fill: ${DIM}; }
.fpr-mv { font: 500 12px var(--sans); fill: ${INK}; }
@keyframes fpr-draw {
  from { stroke-dasharray: 900; stroke-dashoffset: 900; }
  to   { stroke-dasharray: 900; stroke-dashoffset: 0; }
}
@keyframes fpr-fade { 0%, 40% { opacity: 0; } to { opacity: .3; } }
@keyframes fpr-pop  { 0%, 80% { opacity: 0; } to { opacity: 1; } }`;
  return { svg, css };
}

// ---------------------------------------------------------------------------------------------
// 4. The daily epoch. Same shape as the ASCII diagram in docs/OPERATIONS.md, which is the one a
//    reader will have seen if they came from there. The pulse is the point of animating it: a root
//    is not live when it is committed, it is live thirty minutes later.

function epochLoop() {
  const xs = [60, 195, 330, 465, 600];
  const node = (i, tag, sub) => `
    <circle class="fel-n fel-n${i}" cx="${xs[i]}" cy="70" r="13" />
    <text class="fel-tag" x="${xs[i]}" y="104" text-anchor="middle">${tag}</text>
    <text class="fel-sub" x="${xs[i]}" y="120" text-anchor="middle">${sub}</text>`;

  const svg = `<svg viewBox="0 0 660 200" role="img" aria-labelledby="fel-t">
  <title id="fel-t">One epoch: read the floor, draw an asset per desk, split each bucket, commit the root, then a thirty minute window before it goes live.</title>

  <line class="fel-rail" x1="60" y1="70" x2="465" y2="70" />
  <line class="fel-wait" x1="465" y1="70" x2="600" y2="70" />

  ${node(0, 'FLOOR', 'read on chain')}
  ${node(1, 'DRAW', 'one asset per desk')}
  ${node(2, 'SPLIT', 'by mining power')}
  ${node(3, 'ROOT', 'committed')}
  ${node(4, 'LIVE', 'claimable')}

  <circle class="fel-pulse" cx="60" cy="70" r="4.5" />

  <text class="fel-win" x="532" y="56" text-anchor="middle">30 min</text>
  <path class="fel-veto" d="M 532,70 L 532,150" />
  <text class="fel-vt" x="524" y="154" text-anchor="end">guardian may veto, here and nowhere else</text>

  <text class="fel-foot" x="60" y="182">daily at 01:20 UTC &#183; the draw is reproducible from the recorded block hash</text>
</svg>`;

  // 9s: 7s travelling, 2s held at LIVE. The pulse crawls through the dashed segment rather than
  // sliding, because that stretch is a wait and should read as one.
  const css = `
.fel-rail { stroke: ${FAINT}; stroke-width: 2; }
.fel-wait { stroke: ${DIM}; stroke-width: 1; stroke-dasharray: 3 4; }
.fel-n { fill: var(--paper-lit); stroke: ${DIM}; stroke-width: 1.5; }
.fel-tag { font: 500 10px var(--mono); letter-spacing: .08em; fill: ${INK}; }
.fel-sub { font: 400 9px var(--mono); fill: ${DIM}; }
.fel-win { font: 400 9px var(--mono); letter-spacing: .06em; fill: ${DIM}; }
.fel-veto { fill: none; stroke: ${FAINT}; stroke-dasharray: 2 3; }
.fel-vt { font: 400 9px var(--mono); fill: ${DIM}; }
.fel-foot { font: 400 10px var(--mono); fill: ${DIM}; }
.fel-pulse { fill: ${EMBER}; animation: fel-run 9s linear infinite; }
.fel-n { animation: fel-hit 9s linear infinite; }
.fel-n0 { animation-delay: 0s; }
.fel-n1 { animation-delay: 1.2s; }
.fel-n2 { animation-delay: 2.4s; }
.fel-n3 { animation-delay: 3.6s; }
/* LIVE is the one node that stays lit once reached, and green rather than ember - it is a state,
   not a step. Its own keyframes, because an animation overrides a plain stroke declaration. */
.fel-n4 { stroke: ${SIGNAL}; animation-name: fel-live; animation-delay: 7s; }
@keyframes fel-live {
  0%, 4% { stroke: ${DIM}; }
  6%, 100% { stroke: ${SIGNAL}; }
}
@keyframes fel-run {
  0%    { transform: translateX(0); }
  13.3% { transform: translateX(135px); }
  26.6% { transform: translateX(270px); }
  40%   { transform: translateX(405px); }
  77.7% { transform: translateX(540px); }
  100%  { transform: translateX(540px); }
}
@keyframes fel-hit {
  0%, 4% { stroke: ${DIM}; }
  6%, 16% { stroke: ${EMBER}; }
  22%, 100% { stroke: ${DIM}; }
}`;
  return { svg, css };
}

// ---------------------------------------------------------------------------------------------

export const FIGURES = {
  'office-plan': {
    img: '/office-plan.png',
    alt: 'The Nine2Five floor seen from directly above: desks, meeting rooms and walkways.',
    caption: 'The floor, from above. Two hundred desks, and an agent at each one that is taken.',
    wide: true,
  },
  'ui-card': {
    img: '/figures/ui-card.png',
    alt: 'The graphics card panel, with the Arbiter 16 Pro selected.',
    caption: 'Fitting a card. The three numbers that matter are rated speed, desk wear and what it costs to feed.',
  },
  'ui-desk': {
    img: '/figures/ui-desk.png',
    alt: 'The desk panel at level 4, listing USDC, HYPE, wNVDAx and wQQQx.',
    caption: 'A level-4 desk. Every level it has reached added one asset to what it can be paid in; the next adds the S&P 500.',
  },
  // A film rather than a still: build-docs.mjs gives it a player and a link that saves the file.
  'stock-intro': {
    video: '/media/nine2five-stock-rewards-intro.mp4',
    poster: '/media/nine2five-stock-rewards-intro.jpg',
    alt: 'A 27-second animation: the five levels as a staircase, then one epoch drawing one asset for a level-5 desk.',
    caption: 'The stock update in 27 seconds: the ladder, then one epoch drawing one asset for a corner office.',
    wide: true,
  },
  'ui-holdings': {
    img: '/figures/ui-holdings.png',
    alt: 'Assets mined: 43.264 USDC and 1.216 HYPE.',
    caption: 'The two buckets as a holder sees them. USDC does not move; HYPE does, which is the whole of what level 2 buys.',
  },
  'ui-wear': {
    img: '/figures/ui-wear.png',
    alt: 'A desk at 59 per cent condition, with the cost to refurbish it.',
    caption: 'A desk at 59%. The panel prices the refurbishment against the floor, so it can say whether it is worth doing.',
  },
  'ui-profit': {
    img: '/figures/ui-profit.png',
    alt: 'Total profit of $85.83, with the last twenty-four hours charted.',
    caption: 'What a desk has been paid, in dollars at the time each drop landed.',
  },

  'two-levers': {
    draw: twoLevers,
    caption: 'The card moves the bar. The level never does — it only adds tickers the same amount may arrive as.',
    wide: true,
  },
  'wear-curve': {
    draw: wearCurve,
    caption: `Condition falls from the moment a desk is refurbished and stops at ${CONDITION_FLOOR * 100}%. `
      + `The ${CARDS[2].name} gets there in ${cycle(CARDS[2])} days, which is why it is the card that needs watching.`,
    wide: true,
  },
  'pool-ramp': {
    draw: poolRamp,
    caption: `Funded at ${usd(POOL_PER_EPOCH)} a day and drawn at ${RELEASE_PER_DAY * 100}% of its balance, a bucket settles at `
      + `${1 / RELEASE_PER_DAY} days of its own income. Seeding it to $${POOL_STEADY_STATE.toFixed(0)} skips the ramp.`,
    wide: true,
  },
  'epoch-loop': {
    draw: epochLoop,
    caption: 'One epoch. A root is not claimable when it is committed — it is claimable thirty minutes later, and that gap is the only moment it can be withdrawn.',
    wide: true,
  },
};
