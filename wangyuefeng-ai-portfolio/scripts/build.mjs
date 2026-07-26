import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(resolve(dist, 'assets'), { recursive: true });
await cp(resolve(root, 'public'), dist, { recursive: true });
await cp(resolve(root, 'index.html'), resolve(dist, 'index.html'));
await cp(resolve(root, 'site.webmanifest'), resolve(dist, 'site.webmanifest'));
await cp(resolve(root, 'src/app/app.js'), resolve(dist, 'assets/app.js'));
await cp(resolve(root, 'src/styles/app.css'), resolve(dist, 'assets/app.css'));

const data = JSON.parse(await readFile(resolve(root, 'src/data/site-content.json'), 'utf8'));
await writeFile(
  resolve(dist, 'assets/data.js'),
  `window.PORTFOLIO_DATA=${JSON.stringify(data)};`,
  'utf8',
);

console.log('✓ Build complete: dist/');
