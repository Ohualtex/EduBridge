// Third-party files bundled into the Windows USB package, pinned by SHA-256.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';

export async function sha256(path) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

export const downloads = [
  {
    name: 'llama-b12005-bin-win-cpu-x64.zip',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12005/llama-b12005-bin-win-cpu-x64.zip',
    sha256: '96a257d50cd6fff66a884de562a3da595ffb9288e2eacad1b3e6804224a2aded',
  },
  {
    name: 'Qwen3.5-0.8B-Q4_0.gguf',
    url: 'https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/main/Qwen3.5-0.8B-Q4_0.gguf',
    sha256: '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf',
  },
];

export const cacheDir = new URL('./.cache/', import.meta.url);
