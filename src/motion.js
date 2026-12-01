// How every panel in the office arrives and leaves.
//
// A panel grows out of the control that opened it and shrinks back into it when it closes - the
// way an app on a phone flies out of its icon and is thrown back into it. Same path both ways, so
// it is always obvious where a thing went and how to get it back.
//
// Three rules, each one there because breaking it is what makes motion feel wrong:
//   - It grows from the trigger, not from its own centre. transform-origin is set to wherever
//     the button (or the tapped agent) is, measured in the panel's own box.
//   - It can be caught. Closing a panel that is still opening reverses the animation from the
//     frame it is on, instead of finishing the entrance and then starting the exit.
//   - It is a spring, critically damped: fast off the mark, settling without a bounce. Nothing
//     here was flicked, so nothing here overshoots.
//
// Web Animations rather than CSS transitions, because a transition cannot be reversed mid-flight
// from where it stands, and that is the whole point. Under reduced motion it is a short fade.

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/// Samples a damped spring from 0 to 1 into a CSS linear() easing. Apple's two parameters:
/// damping (1 = no overshoot) and response (seconds to get most of the way there).
function spring(damping, response) {
  const w = (2 * Math.PI) / response;
  const at = (t) => {
    if (damping >= 1) return 1 - (1 + w * t) * Math.exp(-w * t);
    const wd = w * Math.sqrt(1 - damping * damping);
    return 1 - Math.exp(-damping * w * t) * (Math.cos(wd * t) + (damping * w / wd) * Math.sin(wd * t));
  };
  // Long enough to settle to within half a percent, and no longer: the tail past that is a fraction
  // of a pixel on the largest panel here, and waiting it out only makes a close feel slow.
  let end = response * .5;
  while (Math.abs(1 - at(end)) > 5e-3 && end < 3) end += .01;
  const points = Array.from({ length: 41 }, (_, i) => +at((end * i) / 40).toFixed(4));
  points[40] = 1;
  return { easing: `linear(${points.join(', ')})`, duration: Math.round(end * 1000) };
}

const CAN_SPRING = typeof CSS !== 'undefined' && CSS.supports?.('animation-timing-function', 'linear(0, 1)');
const FALLBACK = 'cubic-bezier(.2, .9, .25, 1)';
const IN = spring(1, .42);
const OUT = spring(1, .3);    // leaving is quicker than arriving: it is the person's own decision
const timing = (s) => (CAN_SPRING ? s : { easing: FALLBACK, duration: s.duration * .8 });

const live = new WeakMap();   // el -> { anim, from }

/// Where the motion starts and ends, as a point on screen: the middle of a trigger element, or a
/// point given directly (the agent someone tapped on the floor).
function pointOf(from) {
  if (!from) return null;
  if (typeof from.x === 'number') return from;
  const r = from.getBoundingClientRect?.();
  return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

function frames(box, point) {
  const r = box.getBoundingClientRect();
  // With no trigger on screen the panel simply grows from a little below its own middle.
  const ox = point ? point.x - r.left : r.width / 2;
  const oy = point ? point.y - r.top : r.height / 2 + 24;
  box.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
  return [
    { transform: 'scale(.18)', opacity: 0, filter: 'blur(6px)' },
    { transform: 'scale(1)', opacity: 1, filter: 'blur(0px)' },
  ];
}

/// Opens `el`. `box` is the part that grows (a sheet's card, not its backdrop); `from` is what it
/// grows out of. Returns once it has landed.
export function present(el, { from = null, box = el } = {}) {
  const state = live.get(el);
  if (state?.leaving) {          // caught on its way out: turn it round from where it is
    state.leaving = false;
    state.anim.reverse();
    state.backdrop?.reverse();
    return state.anim.finished.catch(() => {});
  }
  if (!el.hidden) return Promise.resolve();
  el.hidden = false;
  const point = pointOf(from);
  if (calm()) {
    const anim = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    live.set(el, { anim, point, leaving: false });
    return anim.finished.catch(() => {});
  }
  const t = timing(IN);
  const anim = box.animate(frames(box, point), { ...t, fill: 'both' });
  const backdrop = box !== el ? el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: t.duration * .6, easing: 'ease-out', fill: 'both' }) : null;
  live.set(el, { anim, backdrop, point, box, leaving: false });
  anim.finished.then(() => { anim.cancel(); backdrop?.cancel(); }).catch(() => {});
  return anim.finished.catch(() => {});
}

/// Closes `el` back into whatever it came out of - or into `to`, if it has somewhere new to go.
export function dismiss(el, { to = null, done = null } = {}) {
  if (el.hidden) { done?.(); return Promise.resolve(); }
  const state = live.get(el) ?? {};
  if (state.leaving) return state.anim.finished.catch(() => {});
  const box = state.box ?? el;
  const finish = () => { el.hidden = true; box.style.transformOrigin = ''; done?.(); };

  // Still arriving: the same animation, played backwards from this frame.
  if (state.anim && state.anim.playState === 'running' && !calm()) {
    state.leaving = true;
    state.anim.reverse();
    state.backdrop?.reverse();
    state.anim.finished.then(() => { if (state.leaving) { state.anim.cancel(); state.backdrop?.cancel(); finish(); } }).catch(() => {});
    return state.anim.finished.catch(() => {});
  }

  if (calm()) {
    const anim = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
    live.set(el, { anim, leaving: true });
    anim.finished.then(() => { anim.cancel(); finish(); }).catch(() => {});
    return anim.finished.catch(() => {});
  }
  const t = timing(OUT);
  const point = pointOf(to) ?? state.point;
  const [shown, gone] = frames(box, point).reverse();
  const anim = box.animate([shown, gone], { ...t, fill: 'both' });
  const backdrop = box !== el ? el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: t.duration * .8, easing: 'ease-in', fill: 'both' }) : null;
  const next = { anim, backdrop, point, box, leaving: true };
  live.set(el, next);
  anim.finished.then(() => {
    if (!next.leaving) { anim.cancel(); backdrop?.cancel(); return; }   // caught and reopened
    anim.cancel(); backdrop?.cancel(); finish();
  }).catch(() => {});
  return anim.finished.catch(() => {});
}

/// Open or closed, counting a panel on its way out as already closed.
export const isOpen = (el) => !el.hidden && !live.get(el)?.leaving;

export const toggle = (el, opts) => (isOpen(el) ? dismiss(el, opts) : present(el, opts));

/// A cross-fade between two panes that share one place, for tabs.
export function swap(out, into) {
  if (out === into) return;
  out.hidden = true;
  into.hidden = false;
  if (calm()) return;
  into.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { ...timing(IN), duration: 320 });
}
