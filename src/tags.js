// A profit tag over every agent's head: what that desk earns in a day at the share it holds now.
//
// The sprite is parented to the agent's own root rather than followed from the render loop, so a
// walking agent carries its tag for free - the only per-frame cost left is the one Three pays to
// face a sprite at the camera. Text is repainted only when the figure it shows actually changes.
import * as THREE from 'three';
import { dailyUsd, networkPower } from './mining.js';

const W = 256;
const H = 86;
const HEAD = 3.95;        // above the rig's origin, which sits at its feet
const WIDE = 1.5;         // world units across; the canvas aspect sets the rest

const FONT = '600 34px "IBM Plex Mono", ui-monospace, Consolas, monospace';
const SMALL = '500 17px "IBM Plex Mono", ui-monospace, Consolas, monospace';

/// How worn a desk is, as a colour. Green while it is being kept, through amber, to the ember the
/// rest of the page uses for anything burning down.
function wearInk(condition) {
  if (condition > 0.75) return '#2fbd77';
  if (condition > 0.5) return '#ffc96b';
  return '#e0531f';
}

/// `star` is the employee of the week: their chip is filled in the page's accent and leads with a
/// star, so the desk can be picked out from across the floor.
function paint(ctx, figure, condition, star = false) {
  const money = star ? `★ ${figure}` : figure;
  ctx.clearRect(0, 0, W, H);
  ctx.font = FONT;
  const moneyW = ctx.measureText(money).width;
  ctx.font = SMALL;
  const labelW = ctx.measureText('24H').width;
  const inner = moneyW + 9 + labelW;
  const w = Math.min(W - 6, inner + 30);
  const x = (W - w) / 2;
  const y = 11;
  const h = 46;

  // A chip behind it, cut square like everything else on the page: the floor under an agent is
  // sometimes bright carpet and sometimes dark desk, and a bare figure disappears into one of them.
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.fillStyle = star ? '#ff9a3d' : 'rgba(236, 228, 214, .94)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = star ? '#2a1202' : 'rgba(224, 83, 31, .55)';
  ctx.stroke();

  const start = (W - inner) / 2;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = FONT;
  ctx.fillStyle = star ? '#2a1202' : '#e0531f';
  ctx.fillText(money, start, y + h / 2 + 1);
  ctx.font = SMALL;
  ctx.fillStyle = star ? 'rgba(42, 18, 2, .6)' : 'rgba(20, 20, 20, .45)';
  ctx.fillText('24H', start + moneyW + 9, y + h / 2 + 2);

  // The condition of the desk, under the money it is making. In a shared office this is the point:
  // a desk left to rot is visible to everyone who walks past it, not just to whoever owns it.
  const track = w - 22;
  const by = y + h + 9;
  ctx.fillStyle = 'rgba(20, 20, 20, .22)';
  ctx.fillRect(x + 11, by, track, 6);
  ctx.fillStyle = wearInk(condition);
  // The floor is 35%, so the bar is drawn across the range a desk can actually move in - otherwise
  // a desk that has bottomed out still looks a third full and the warning never lands.
  ctx.fillRect(x + 11, by, track * Math.max(0, (condition - 0.35) / 0.65), 6);
}

/// Tags for a floor of agents. `update` is called at the panel refresh rate, not per frame.
export function createTags() {
  const made = new Map();   // agent -> { sprite, ctx, texture, shown }

  function attach(agent) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
    sprite.scale.set(WIDE, WIDE * H / W, 1);
    sprite.position.y = HEAD;
    sprite.renderOrder = 10;        // depthTest is off, so this decides it is drawn over the office
    agent.root.add(sprite);
    const entry = { sprite, ctx: canvas.getContext('2d'), texture, shown: null };
    made.set(agent, entry);
    return entry;
  }

  return {
    update(agents) {
      const network = networkPower(agents.map((a) => a.profile).filter(Boolean));
      for (const agent of agents) {
        if (!agent.profile) continue;
        let entry = made.get(agent);
        // Re-attach rather than assume: swapping your own character rebuilds the root the tag hung on.
        if (!entry || entry.sprite.parent !== agent.root) {
          made.get(agent)?.sprite.removeFromParent();
          entry = attach(agent);
        }
        const money = `$${Math.round(dailyUsd(agent.profile, network)).toLocaleString('en-US')}`;
        // Condition is rounded to the nearest percent before it counts as a change: it falls
        // continuously, and repainting every agent's canvas on every tick would be the most
        // expensive thing on the floor.
        const worn = Math.round(agent.profile.condition * 100);
        const star = Boolean(agent.profile.star);
        const key = `${money}|${worn}|${star}`;
        if (key === entry.shown) continue;
        paint(entry.ctx, money, worn / 100, star);
        entry.texture.needsUpdate = true;
        entry.shown = key;
      }
    },
    setVisible(on) {
      for (const { sprite } of made.values()) sprite.visible = on;
    },
  };
}
