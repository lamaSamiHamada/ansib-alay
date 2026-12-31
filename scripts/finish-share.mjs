// Vite emits share/index.html; the requested share artifact is share/ansib-alay.html.
import { renameSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'share';
const from = join(dir, 'index.html');
const to = join(dir, 'ansib-alay.html');

if (!existsSync(from)) {
  console.error('share/index.html not found — did the Vite build succeed?');
  process.exit(1);
}

if (existsSync(to)) rmSync(to);
renameSync(from, to);

// singlefile inlines everything; remove any leftover assets directory.
const assets = join(dir, 'assets');
if (existsSync(assets)) rmSync(assets, { recursive: true, force: true });

for (const entry of readdirSync(dir)) {
  const p = join(dir, entry);
  if (statSync(p).isDirectory()) rmSync(p, { recursive: true, force: true });
}

console.log(`Share file ready: ${to}`);
