import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Unmodified external-WASM WebGPU distribution, including its Asyncify glue.
// Pin the entire set together. A different build needs a new GPU partition audit.
const runtime = {
  'ort.webgpu.min.mjs': '8ae8f1340dd86f8aaa5acc0fd5ec2f42ae874ffd7c9cd804281b73fd177c9864',
  'ort-wasm-simd-threaded.asyncify.mjs': '249b4dc791f081d33bd11760bfd669fe85f97289e679bbeb291b874272125dff',
  'ort-wasm-simd-threaded.asyncify.wasm': 'babec0bbddb6d3082623b99b7e1391b75e0729bcca076ff8424d7753af97fada',
};

export async function copyCutoutEngine(studio: string, out: string) {
  const root = path.join(studio, 'node_modules', 'onnxruntime-web');
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.version !== '1.23.2' || pkg.license !== 'MIT')
    throw new Error('Cutout needs Studio’s onnxruntime-web 1.23.2 (MIT).');
  for (const [name, sha] of Object.entries(runtime)) {
    const bytes = await readFile(path.join(root, 'dist', name));
    if (createHash('sha256').update(bytes).digest('hex') !== sha)
      throw new Error('Cutout runtime hash mismatch for ' + name);
    // Studio serves ESM from assets. The server streams the binary as application/wasm.
    await writeFile(path.join(out, name.endsWith('.wasm') ? 'server' : 'assets', name), bytes);
  }
}
