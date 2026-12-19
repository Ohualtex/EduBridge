import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { askQuestion, getFeedback, lesson } from './assistant.mjs';

const host = '127.0.0.1';
const port = readPort('EDUBRIDGE_PORT', 4173);
const modelPort = readPort('EDUBRIDGE_MODEL_PORT', 8080);
if (port === modelPort) throw new Error('Uygulama ve model farklı portlarda çalışmalı.');

const origin = `http://${host}:${port}`;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.mjs', ['app.mjs', 'text/javascript; charset=utf-8']],
  ['/quiz.mjs', ['quiz.mjs', 'text/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function readPort(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new Error(`${name} geçerli bir port numarası olmalı.`);
  }
  return value;
}

function json(response, status, body) {
  if (response.destroyed) return;
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  // Too-large bodies are drained so the client can still read the error response.
  for await (const chunk of request) {
    size += chunk.length;
    if (size <= 4096) chunks.push(chunk);
  }
  if (size > 4096) throw new TypeError('İstek çok büyük.');
  const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('İstek bir nesne olmalı.');
  }
  return value;
}

const server = createServer(async (request, response) => {
  response.setHeader('cache-control', 'no-store');
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('content-security-policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");

  if (request.headers.host !== `${host}:${port}` ||
    (request.headers.origin && request.headers.origin !== origin)) {
    return json(response, 403, { message: 'Uygulama bu cihazın yerel adresinde kullanılabilir.' });
  }

  const abort = new AbortController();
  response.once('close', () => abort.abort());
  try {
    const url = new URL(request.url, origin);
    if (request.method === 'GET') {
      if (url.pathname === '/api/lesson') return json(response, 200, lesson);
      const asset = assets.get(url.pathname);
      if (asset) {
        const [file, contentType] = asset;
        const bytes = await readFile(new URL(`./public/${file}`, import.meta.url));
        response.writeHead(200, { 'content-type': contentType });
        return response.end(bytes);
      }
    }

    if (request.method === 'POST' && ['/api/ask', '/api/feedback'].includes(url.pathname)) {
      if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        return json(response, 415, { message: 'İstek JSON biçiminde olmalı.' });
      }
      const input = await readJson(request).catch(() => null);
      if (!input) return json(response, 400, { message: 'İstek okunamadı.' });
      const model = { modelPort, signal: abort.signal };
      if (url.pathname === '/api/ask') {
        const question = typeof input.question === 'string' ? input.question.trim() : '';
        if (question.length < 2 || question.length > 300) {
          return json(response, 400, { message: '2–300 karakter arasında bir soru yaz.' });
        }
        return json(response, 200, await askQuestion(question, model));
      }
      const result = await getFeedback(input, model);
      return json(response, result.kind === 'invalid' ? 400 : 200, result);
    }

    return json(response, 404, { message: 'Bu sayfa bulunamadı.' });
  } catch {
    return json(response, 503, { kind: 'unavailable', message: 'Yerel model yanıt veremedi. Ders notlarını okuyabilir ve alıştırmaları çözebilirsin.' });
  }
});

server.requestTimeout = 15_000;
server.listen(port, host, () => console.log(`EduBridge hazır · ${origin}`));
