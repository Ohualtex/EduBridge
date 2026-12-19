// Downloads the pinned model server and model once, into usb/.cache, and verifies them.
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cacheDir, downloads, sha256 } from './files.mjs';

async function download({ name, url, sha256: expected }) {
  const target = new URL(name, cacheDir);
  if (await sha256(target).catch(() => null) === expected) {
    console.log(`${name}: zaten indirilmiş.`);
    return;
  }
  const partial = new URL(`${name}.part`, cacheDir);
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`${name} indirilemedi (HTTP ${response.status}).`);
  const total = Number(response.headers.get('content-length')) || 0;
  const hash = createHash('sha256');
  let received = 0;
  let shown = -1;
  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      received += chunk.length;
      hash.update(chunk);
      const percent = total ? Math.floor((received / total) * 100) : 0;
      if (percent >= shown + 10) {
        shown = percent;
        process.stdout.write(`\r${name}: %${percent}`);
      }
      callback(null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(partial));
  process.stdout.write('\n');
  if (hash.digest('hex') !== expected) {
    await rm(partial, { force: true });
    throw new Error(`${name} beklenen SHA-256 özetiyle eşleşmedi.`);
  }
  await rename(partial, target);
}

await mkdir(cacheDir, { recursive: true });
for (const file of downloads) await download(file);
console.log('İndirmeler doğrulandı.');
