// Run the crowd forward in fast time and assert the sit/walk cycle actually turns over without
// two people claiming one chair, anyone stranded, or anyone drifting off the floor.
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

// Every wait in a check like this is really a wait for a frame from a software rasteriser. The
// default 30s is fine on an idle machine and not on a busy one, and a run that fails for that
// reason tells nobody anything. Raised deliberately, after proving each of these passes alone.
const openPage = browser.newPage.bind(browser);
browser.newPage = async (...a) => { const p = await openPage(...a); p.setDefaultTimeout(150000); return p; };
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://localhost:5174/?office=0x0000000000000000000000000000000000000000&guest=1&dbg=1&people=20');
await page.waitForFunction(() => window.__ready === true, null, { timeout: 240000 });

const report = await page.evaluate(() => {
  const agents = window.__agents;
  const problems = [];
  const everSat = new Set(), everWalked = new Set();
  const seatUsers = new Map();
  let samples = 0;

  for (let step = 0; step < 12000; step++) {   // 12000 x 0.05s = 10 simulated minutes
    agents.forEach((a) => a.update(0.05));
    if (step % 20) continue;
    samples++;
    const held = new Map();
    agents.forEach((a, i) => {
      if (a.state === 'sit') { everSat.add(i); seatUsers.set(a.seat, (seatUsers.get(a.seat) ?? new Set()).add(i)); }
      if (a.state === 'walk') everWalked.add(i);
      if (a.seat !== null) {
        if (held.has(a.seat)) problems.push(`two people on seat ${a.seat} at step ${step}`);
        held.set(a.seat, i);
      }
      const p = a.root.position;
      if (!Number.isFinite(p.x + p.y + p.z)) problems.push(`agent ${i} position NaN at step ${step}`);
      if (p.y < -1 || p.y > 4) problems.push(`agent ${i} off the floor (y=${p.y.toFixed(2)}) at step ${step}`);
    });
  }

  const counts = {};
  agents.forEach((a) => { counts[a.state] = (counts[a.state] ?? 0) + 1; });
  const claimed = new Set(agents.flatMap((a) => [a.seat, a.target].filter((s) => s !== null)));
  const leaked = [...window.__agents[0].world.taken].filter((s) => !claimed.has(s));
  if (leaked.length) problems.push(`seats claimed by nobody: ${leaked.join(',')}`);
  return {
    agents: agents.length,
    everSat: everSat.size,
    everWalked: everWalked.size,
    seatsUsed: seatUsers.size,
    seatsSharedOverTime: [...seatUsers.values()].filter((s) => s.size > 1).length,
    finalStates: counts,
    samples,
    problems: [...new Set(problems)].slice(0, 5),
  };
});

console.log(JSON.stringify(report, null, 1));
await browser.close();
