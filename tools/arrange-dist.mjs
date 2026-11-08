// Put the built pages where the hosts expect them.
//
// Vite names its outputs after the source paths, so a plain build gives dist/index.html (the app)
// and dist/landing/index.html (the page that sells it). The site wants the opposite at the root:
// nine2five.studio is the landing, and the office lives at /app/.
//
// This has to be a move on disk rather than a rewrite in vercel.json, because Vercel checks the
// filesystem *before* it applies rewrites - a rule whose source is an existing file never fires.
// That is the bug this script exists to make impossible.
//
// Asset URLs survive the move untouched: Vite emits them absolute (/assets/…), so a page works
// from whatever depth it is served at.
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const exists = (p) => stat(p).then(() => true, () => false);

if (!await exists(join(DIST, 'landing', 'index.html'))) {
  throw new Error('dist/landing/index.html is missing — run vite build first');
}

// The app steps aside, the landing takes the root, and the old landing folder goes with it.
await mkdir(join(DIST, 'app'), { recursive: true });
await rename(join(DIST, 'index.html'), join(DIST, 'app', 'index.html'));
await rename(join(DIST, 'landing', 'index.html'), join(DIST, 'index.html'));

// Anything else the landing shipped (its own mark images) moves up beside it.
for (const name of await readdir(join(DIST, 'landing'))) {
  await rename(join(DIST, 'landing', name), join(DIST, name));
}
await rm(join(DIST, 'landing'), { recursive: true, force: true });

console.log('dist/index.html      the landing');
console.log('dist/app/index.html  the office');
