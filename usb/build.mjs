// Assembles usb/dist/EduBridge-USB: app, Node runtime, llama-server and model, ready to copy to a USB stick.
import { spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheDir, downloads, sha256 } from './files.mjs';

if (process.platform !== 'win32') throw new Error('Windows paketi Windows üzerinde oluşturulmalı (node.exe buradan kopyalanır).');
if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('Node.js 22 veya üzeri gerekir.');

const repo = fileURLToPath(new URL('../', import.meta.url));
const out = fileURLToPath(new URL('./dist/EduBridge-USB/', import.meta.url));
const [llamaZip, model] = downloads.map(({ name }) => fileURLToPath(new URL(name, cacheDir)));

for (const [path, { name, sha256: expected }] of [[llamaZip, downloads[0]], [model, downloads[1]]]) {
  if (await sha256(path).catch(() => null) !== expected) {
    throw new Error(`${name} eksik veya bozuk. Önce "npm run usb:fetch" çalıştırın.`);
  }
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

// App: only what the server needs at run time.
const appDir = join(out, 'app');
await cp(join(repo, 'desktop'), join(appDir, 'desktop'), {
  recursive: true,
  filter: (source) => !source.endsWith('.test.mjs'),
});
await cp(join(repo, 'lessons'), join(appDir, 'lessons'), { recursive: true });
await copyFile(join(repo, 'package.json'), join(appDir, 'package.json'));
await mkdir(join(appDir, 'usb'));
await copyFile(join(repo, 'usb', 'launcher.mjs'), join(appDir, 'usb', 'launcher.mjs'));

// Node runtime: the node.exe running this script.
await mkdir(join(out, 'runtime', 'node'), { recursive: true });
await copyFile(process.execPath, join(out, 'runtime', 'node', 'node.exe'));

// llama-server: Windows' own tar.exe reads zip files.
const llamaDir = join(out, 'runtime', 'llama');
await mkdir(llamaDir, { recursive: true });
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
const extracted = spawnSync(tar, ['-xf', llamaZip, '-C', llamaDir], { stdio: 'inherit' });
if (extracted.status !== 0) throw new Error('llama.cpp arşivi açılamadı.');
const entries = await readdir(llamaDir, { withFileTypes: true });
if (!entries.some((entry) => entry.name === 'llama-server.exe')) {
  const nested = entries.find((entry) => entry.isDirectory());
  if (!nested) throw new Error('Arşivde llama-server.exe bulunamadı.');
  for (const name of await readdir(join(llamaDir, nested.name))) {
    await rename(join(llamaDir, nested.name, name), join(llamaDir, name));
  }
  await rm(join(llamaDir, nested.name), { recursive: true });
}

await mkdir(join(out, 'model'));
await copyFile(model, join(out, 'model', downloads[1].name));

await writeFile(join(out, 'EduBridge-Baslat.bat'), [
  '@echo off',
  'chcp 65001 >nul',
  'title EduBridge',
  '"%~dp0runtime\\node\\node.exe" "%~dp0app\\usb\\launcher.mjs"',
  'if errorlevel 1 pause',
  '',
].join('\r\n'));
await copyFile(join(repo, 'usb', 'OKU-BENI.txt'), join(out, 'OKU-BENI.txt'));

async function size(path) {
  const info = await stat(path);
  if (!info.isDirectory()) return info.size;
  let total = 0;
  for (const name of await readdir(path)) total += await size(join(path, name));
  return total;
}
console.log(`Paket hazır: ${out}`);
console.log(`Toplam boyut: ${((await size(out)) / 1024 ** 2).toFixed(0)} MB`);
