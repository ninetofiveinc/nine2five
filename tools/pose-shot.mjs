// Isolate one agent against a grid with a marker plane at chair-seat height, for pose debugging.
// usage: node tools/pose-shot.mjs <out.png> [agentIndex] [seatY]
import { chromium } from 'playwright';

const [out = 'shots/pose.png', idx = '8', seatY = '0.95', view = 'side'] = process.argv.slice(2);
const OFFSETS = { side: [6, 1, 0], front: [0, 1, 6], back: [0, 1, -6], iso: [4, 3, 4] };
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://localhost:5174/?guest=1&dbg=1&t=2');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
await page.evaluate(({ idx, seatY, offset }) => {
  window.__poseOffset = offset;
  const T = window.__THREE;
  const seated = window.__agents.filter((p) => p.state === 'sit');
  const a = seated[idx % seated.length] ?? window.__agents[idx];
  for (const c of [...window.__scene.children]) if (c !== a.root && !c.isLight && !c.isCamera) window.__scene.remove(c);
  const t = a.root.position.clone();
  const seat = new T.Mesh(new T.BoxGeometry(1.4, 0.06, 1.4), new T.MeshBasicMaterial({ color: 0xff3333 }));
  seat.position.set(t.x, seatY, t.z);
  window.__scene.add(seat, new T.GridHelper(6, 12, 0x6666ff, 0x333366).translateX(t.x).translateZ(t.z));
  // Take over the loop: OrbitControls.update() would otherwise pull the camera back every frame.
  window.__renderer.setAnimationLoop(null);
  const c = window.__camera;
  const look = t.clone(); look.y = 1.4;
  Object.assign(c, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.2, zoom: 1 });
  // Camera offset is expressed relative to the character's facing: +Z is in front, +X is to its left.
  const off = new T.Vector3(...window.__poseOffset).applyAxisAngle(new T.Vector3(0, 1, 0), a.root.rotation.y);
  c.position.copy(look).add(off);
  c.lookAt(look);
  c.updateProjectionMatrix();
  window.__renderer.render(window.__scene, c);
}, { idx: +idx, seatY: +seatY, offset: OFFSETS[view] ?? OFFSETS.side });
await page.waitForTimeout(600);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
