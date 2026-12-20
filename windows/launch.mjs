import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const root = fileURLToPath(new URL('./', import.meta.url));
const host = '127.0.0.1';
const appPort = Number(process.env.EDUBRIDGE_PORT ?? 4173);
const appUrl = `http://${host}:${appPort}`;
const modelFile = join(root, 'models', '2b-v4-step200-Q4_K_M.gguf');
const modelRunner = join(root, 'runtime', 'llama', 'llama-server.exe');
const stopSignal = new AbortController();
const children = new Set();

function stop(code = 0) {
  if (stopSignal.signal.aborted) return;
  process.exitCode = code;
  stopSignal.abort();
  for (const child of children) child.kill();
}

process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
if (process.platform === 'win32') {
  process.on('SIGBREAK', () => stop());
  process.on('SIGHUP', () => stop());
}

function freePort(port) {
  return new Promise((resolve, reject) => {
    const socket = createServer();
    socket.once('error', reject);
    socket.listen(port, host, () => {
      const chosenPort = socket.address().port;
      socket.close((error) => error ? reject(error) : resolve(chosenPort));
    });
  });
}

function launch(file, args, options) {
  const child = spawn(file, args, {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
  const state = { child, problem: '', log: '' };
  children.add(child);
  child.once('error', (error) => {
    state.problem = error.message;
  });
  child.once('exit', (code, signal) => {
    state.problem ||= code === -1073741515 || code === 3221225781
      ? 'A required Windows runtime DLL could not be loaded.'
      : `Process stopped (${signal ?? code}).`;
  });
  child.once('close', () => children.delete(child));
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      state.log = (state.log + chunk).slice(-3000);
    });
  }
  return state;
}

async function waitUntilReady(state, url, timeoutMs) {
  const expires = Date.now() + timeoutMs;
  const { signal } = stopSignal;
  while (Date.now() < expires) {
    signal.throwIfAborted();
    if (state.problem) throw new Error(state.problem);
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
    }).catch(() => null);
    if (response) {
      await response.body?.cancel();
      if (response.ok) return;
    }
    await delay(250, undefined, { signal });
  }
  throw new Error('Startup timed out.');
}

function failureMessage(error, state) {
  return [error.message, state?.log.trim()].filter(Boolean).join('\n');
}

async function startModel(port) {
  let state;
  try {
    if (!(await stat(modelFile)).isFile()) throw new Error('The model path is not a file.');
    stopSignal.signal.throwIfAborted();
    state = launch(modelRunner, [
      '-m', modelFile,
      '--host', host, '--port', String(port),
      '-c', '2048', '--parallel', '1', '--reasoning', 'off',
      '--offline', '--no-ui', '-ngl', '0', '-t', String(Math.min(4, availableParallelism())),
    ], { cwd: join(root, 'runtime', 'llama') });
    console.log('Loading the local model. You can already open the lessons.');
    await waitUntilReady(state, `http://${host}:${port}/health`, 180_000);
    console.log('Local model is ready.');
    state.child.once('close', () => {
      if (!stopSignal.signal.aborted) {
        console.warn(`Local model stopped. The lessons are still available.\n${state.log.trim()}`);
      }
    });
  } catch (error) {
    if (stopSignal.signal.aborted) return;
    state?.child.kill();
    if (error.code === 'ENOENT' && !state) {
      console.warn(`Model file missing. Lessons are available. Copy the model to:\n${modelFile}`);
    } else {
      console.warn(`Local model unavailable. The lessons are still available.\n${failureMessage(error, state)}`);
    }
  }
}

function openBrowser() {
  if (process.platform !== 'win32') return;
  const handler = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe');
  const browser = spawn(handler, ['url.dll,FileProtocolHandler', appUrl], {
    stdio: 'ignore',
    windowsHide: true,
  });
  browser.once('error', () => console.warn(`Open ${appUrl} in your browser.`));
  browser.unref();
}

async function main() {
  if (!Number.isInteger(appPort) || appPort < 1 || appPort > 65_535) {
    throw new Error('EDUBRIDGE_PORT must be a valid port number.');
  }
  try {
    await freePort(appPort);
  } catch (error) {
    if (error.code === 'EADDRINUSE') {
      throw new Error(`Port ${appPort} is in use. If EduBridge is already running, open ${appUrl}. Otherwise close the program using this port and try again.`);
    }
    throw error;
  }
  const modelPort = await freePort(0);
  stopSignal.signal.throwIfAborted();
  const app = launch(process.execPath, [join(root, 'desktop', 'server.mjs')], {
    env: { ...process.env, EDUBRIDGE_PORT: String(appPort), EDUBRIDGE_MODEL_PORT: String(modelPort) },
  });
  try {
    await waitUntilReady(app, `${appUrl}/api/lessons`, 20_000);
  } catch (error) {
    throw new Error(failureMessage(error, app));
  }
  app.child.once('close', () => {
    if (!stopSignal.signal.aborted) {
      console.error(`EduBridge stopped.\n${app.log.trim()}`);
      stop(1);
    }
  });
  console.log(`EduBridge is ready at ${appUrl}. Keep this window open while using it. Press Ctrl+C to stop.`);
  openBrowser();
  await startModel(modelPort);
}

main().catch((error) => {
  if (stopSignal.signal.aborted) return;
  console.error(error.message);
  stop(1);
});
