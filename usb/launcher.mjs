// Starts the bundled model server and the app from the USB package, then opens the browser.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const llamaServer = join(root, 'runtime', 'llama', 'llama-server.exe');
const appServer = join(root, 'app', 'desktop', 'server.mjs');
const children = new Set();

function freePort(preferred) {
  const tryListen = (port) => new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', () => {
      const { port: chosen } = probe.address();
      probe.close(() => resolve(chosen));
    });
  });
  // The preferred port keeps the browser origin, and the saved progress with it, stable.
  return tryListen(preferred).catch(() => tryListen(0));
}

function start(command, args, options) {
  const child = spawn(command, args, { windowsHide: true, ...options });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

async function waitUntilReady(url, child, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return true;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function stopAll() {
  for (const child of children) child.kill();
}

async function findModel() {
  const dir = join(root, 'model');
  const files = (await readdir(dir).catch(() => [])).filter((name) => name.toLowerCase().endsWith('.gguf'));
  return files.length > 0 ? join(dir, files.sort()[0]) : null;
}

process.on('SIGINT', () => { stopAll(); process.exit(0); });
process.on('SIGBREAK', () => { stopAll(); process.exit(0); });

const appPort = await freePort(4173);
const modelPort = await freePort(appPort === 8080 ? 8081 : 8080);
const model = await findModel();

console.log('EduBridge başlatılıyor. İnternet bağlantısı gerekmez.');
console.log('Bu pencereyi kapatınca EduBridge durur.\n');

if (model) {
  const logPath = join(tmpdir(), 'edubridge-model.log');
  const log = createWriteStream(logPath);
  const llama = start(llamaServer, [
    '-m', model, '--host', '127.0.0.1', '--port', String(modelPort),
    '-c', '2048', '--parallel', '1', '--reasoning', 'off', '--offline', '--no-webui', '-ngl', '0',
  ], { cwd: join(root, 'runtime', 'llama'), stdio: ['ignore', 'pipe', 'pipe'] });
  llama.stdout.pipe(log);
  llama.stderr.pipe(log);
  llama.once('error', () => {});

  process.stdout.write('Yerel model yükleniyor (USB belleğe göre 10–60 saniye sürebilir)...');
  const ready = await waitUntilReady(`http://127.0.0.1:${modelPort}/health`, llama, 180_000);
  console.log(ready ? ' hazır.' : ' başlatılamadı.');
  if (!ready) {
    llama.kill();
    console.log(`Ders notları ve alıştırmalar yine çalışır. Ayrıntı: ${logPath}`);
  }
} else {
  console.log('model klasöründe .gguf dosyası yok. Ders notları ve alıştırmalar yine çalışır.');
}

const app = start(process.execPath, [appServer], {
  env: { ...process.env, EDUBRIDGE_PORT: String(appPort), EDUBRIDGE_MODEL_PORT: String(modelPort) },
  stdio: ['ignore', 'inherit', 'inherit'],
});
app.once('exit', (code) => {
  stopAll();
  process.exit(code ?? 1);
});

const url = `http://127.0.0.1:${appPort}/`;
if (await waitUntilReady(url, app, 30_000)) {
  start('rundll32.exe', ['url.dll,FileProtocolHandler', url], { stdio: 'ignore' });
  console.log(`\nTarayıcı açılmazsa bu adresi yazın: ${url}`);
} else {
  console.log('Uygulama başlatılamadı.');
  stopAll();
  process.exit(1);
}
