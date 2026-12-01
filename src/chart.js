// One-series line chart for profit over a chosen window.
//
// Single series, so there is no legend: the heading above says what is plotted. The line is 2px with
// a 10% wash beneath it, gridlines are hairline and recessive, the end point carries a ring in the
// surface colour and the only direct label, and hovering gives a crosshair and a tooltip. A
// visually hidden table carries the same numbers for anyone not using the pointer.
const NS = 'http://www.w3.org/2000/svg';
// Validated with the dataviz palette script against the chart plate (#141820): inside the dark
// lightness band and clear of 3:1 contrast. The brighter UI mint fails the band, so it is not used here.
const LINE = '#35a06d';
const PAD = { top: 14, right: 58, bottom: 22, left: 8 };

const make = (name, attrs = {}) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

// Axis ticks land on round numbers, never on the data's own ragged extremes.
function niceStep(range, target = 3) {
  const raw = range / target;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? mag * 10;
}

const agoLabel = (seconds) => {
  const s = Math.abs(seconds);
  if (s < 3600) return 'now';
  if (s < 2 * 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
};

export function createChart(host, { format = (v) => v.toFixed(2), label = 'Value' } = {}) {
  host.classList.add('chart');
  const svg = make('svg', { class: 'chart__svg' });
  const tip = document.createElement('div');
  tip.className = 'chart__tip';
  tip.hidden = true;
  const table = document.createElement('table');
  table.className = 'chart__table';
  host.append(svg, tip, table);

  let points = [];
  let size = { w: 0, h: 0 };
  let scale = null;
  let hover = null;      // index under the pointer, kept across redraws so the tooltip does not blink

  function draw() {
    svg.replaceChildren();
    const { w, h } = size;
    if (!w || !h || points.length < 2) return;

    const x0 = PAD.left, x1 = w - PAD.right, y0 = PAD.top, y1 = h - PAD.bottom;
    const maxV = Math.max(...points.map((p) => p.usd));
    const step = niceStep(maxV || 1);
    const top = Math.max(step, Math.ceil(maxV / step) * step);
    const px = (i) => x0 + (i / (points.length - 1)) * (x1 - x0);
    const py = (v) => y1 - (v / top) * (y1 - y0);
    scale = { x0, x1, px, py };

    for (let v = 0; v <= top + 1e-6; v += step) {
      svg.append(make('line', { class: 'chart__grid', x1: x0, x2: x1, y1: py(v), y2: py(v) }));
      const t = make('text', { class: 'chart__tick', x: x1 + 8, y: py(v) + 4 });
      t.textContent = format(v);
      svg.append(t);
    }

    const line = points.map((p, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)},${py(p.usd).toFixed(1)}`).join(' ');
    svg.append(make('path', { class: 'chart__area', d: `${line} L${px(points.length - 1).toFixed(1)},${py(0)} L${px(0).toFixed(1)},${py(0)} Z`, fill: LINE }));
    svg.append(make('path', { class: 'chart__line', d: line, stroke: LINE }));

    const last = points.at(-1);
    svg.append(make('circle', { class: 'chart__dot', cx: px(points.length - 1), cy: py(last.usd), r: 4.5, fill: LINE }));
    const end = make('text', { class: 'chart__end', x: px(points.length - 1) - 8, y: py(last.usd) - 10, 'text-anchor': 'end' });
    end.textContent = format(last.usd);
    svg.append(end);

    for (const i of [0, Math.floor((points.length - 1) / 2), points.length - 1]) {
      const t = make('text', { class: 'chart__tick', x: px(i), y: h - 6, 'text-anchor': i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle' });
      t.textContent = agoLabel(points[i].t);
      svg.append(t);
    }
    svg.append(make('line', { class: 'chart__cross', x1: 0, x2: 0, y1: y0, y2: y1, style: 'display:none' }));
  }

  function nearest(clientX) {
    if (!scale || !points.length) return -1;
    const rect = svg.getBoundingClientRect();
    const x = clientX - rect.left;
    const i = Math.round(((x - scale.x0) / (scale.x1 - scale.x0)) * (points.length - 1));
    return Math.min(points.length - 1, Math.max(0, i));
  }

  const hide = () => { hover = null; tip.hidden = true; svg.querySelector('.chart__cross')?.setAttribute('style', 'display:none'); };

  function showTip(i) {
    if (!scale || i < 0 || i >= points.length) return hide();
    hover = i;
    const cross = svg.querySelector('.chart__cross');
    cross?.setAttribute('style', '');
    cross?.setAttribute('x1', scale.px(i));
    cross?.setAttribute('x2', scale.px(i));
    tip.hidden = false;
    tip.innerHTML = `<b>${format(points[i].usd)}</b><span>${agoLabel(points[i].t)}</span>`;
    const box = host.getBoundingClientRect();
    tip.style.left = `${Math.min(box.width - tip.offsetWidth - 4, Math.max(4, scale.px(i) - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(2, scale.py(points[i].usd) - tip.offsetHeight - 10)}px`;
    return undefined;
  }

  svg.addEventListener('pointermove', (e) => showTip(nearest(e.clientX)));
  svg.addEventListener('pointerleave', hide);

  // Layout size, not on-screen size: this first fires the moment the panel appears, which is while it
  // is still growing out of its button at a fraction of its scale.
  new ResizeObserver(() => {
    size = { w: host.clientWidth, h: host.clientHeight };
    svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`);
    svg.setAttribute('width', size.w);
    svg.setAttribute('height', size.h);
    draw();
  }).observe(host);

  return {
    update(next) {
      const sameLength = points.length === next.length;
      points = next;
      draw();
      // A refresh must not snatch the tooltip away mid-read; only a change of shape dismisses it.
      if (hover !== null && sameLength) showTip(hover); else hide();
      table.innerHTML = `<caption>${label}</caption><tr><th>When</th><th>${label}</th></tr>`
        + points.map((p) => `<tr><td>${agoLabel(p.t)}</td><td>${format(p.usd)}</td></tr>`).join('');
    },
  };
}
