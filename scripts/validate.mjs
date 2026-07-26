import { access, readFile, readdir, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = resolve(root, 'public');
const data = JSON.parse(await readFile(resolve(root, 'src/data/site-content.json'), 'utf8'));
const missing = [];
const checked = new Set();

function collectAssetPaths(value) {
  if (typeof value === 'string') {
    if (value.startsWith('assets/')) checked.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach(collectAssetPaths);
    return;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach(collectAssetPaths);
  }
}
collectAssetPaths(data);

for (const rel of checked) {
  try {
    await access(resolve(publicDir, rel));
  } catch {
    missing.push(rel);
  }
}

const index = await readFile(resolve(root, 'index.html'), 'utf8');
for (const rel of ['assets/app.css', 'assets/data.js', 'assets/app.js', 'site.webmanifest']) {
  if (!index.includes(rel)) throw new Error(`index.html 缺少引用：${rel}`);
}
if (!index.includes('charset="UTF-8"')) throw new Error('index.html 未声明 UTF-8');
if (!index.includes('property="og:image"')) throw new Error('index.html 缺少 Open Graph 分享图片');
if (missing.length) throw new Error(`缺失 ${missing.length} 个资源：\n${missing.join('\n')}`);

const jsCheck = spawnSync(process.execPath, ['--check', resolve(root, 'src/app/app.js')], { encoding: 'utf8' });
if (jsCheck.status !== 0) throw new Error(jsCheck.stderr || 'app.js 语法检查失败');

async function countFiles(dir) {
  let count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    count += entry.isDirectory() ? await countFiles(resolve(dir, entry.name)) : 1;
  }
  return count;
}

console.log(`✓ JavaScript syntax valid`);
console.log(`✓ Data sections: ${Object.keys(data).length}`);
console.log(`✓ Referenced local assets: ${checked.size}, missing: 0`);
console.log(`✓ Public files: ${await countFiles(publicDir)}`);
console.log('✓ Validation passed');
