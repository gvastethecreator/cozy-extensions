import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// External-WASM WebGPU distribution, including its Asyncify glue.
// Pin the entire set together. A different build needs a new GPU partition audit.
const runtime = {
  'ort.webgpu.min.mjs': '329cd956772397a1aedd668e911195d39afefb182f6fc14aafa4f08ac8d8f379',
  'ort-wasm-simd-threaded.asyncify.mjs': '59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302',
  'ort-wasm-simd-threaded.asyncify.wasm': 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec',
};

export async function copyCutoutEngine(repoRoot: string, out: string) {
  const root = path.join(repoRoot, 'node_modules', 'onnxruntime-web');
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.version !== '1.31.1' || pkg.license !== 'MIT')
    throw new Error('Cutout needs onnxruntime-web 1.31.1 (MIT). Run bun install in the extensions repository.');
  for (const [name, sha] of Object.entries(runtime)) {
    const bytes = await readFile(path.join(root, 'dist', name));
    if (createHash('sha256').update(bytes).digest('hex') !== sha)
      throw new Error('Cutout runtime hash mismatch for ' + name);
    // Keep WASM offsets stable when removing the CI directory from diagnostic strings.
    if (name.endsWith('.wasm')) {
      const prefix = bytes.toString('latin1').match(/\x00(\/mnt\/[^/]+\/_work\/\d+\/)/)?.[1];
      const replacement = 'onnxruntime-web/distribution/';
      if (prefix?.length !== replacement.length) throw new Error('Unexpected ONNX build directory');
      for (let i = bytes.indexOf(prefix); i !== -1; i = bytes.indexOf(prefix, i + prefix.length))
        bytes.write(replacement, i, 'ascii');
      if (createHash('sha256').update(bytes).digest('hex') !==
          '9d8928386bc81f6d7fc7ceb1cd62200ef83b707ed6f149b685dd17c580413f7b')
        throw new Error('Unexpected Cutout runtime output');
    }
    // Studio serves ESM from assets. The server streams the binary as application/wasm.
    await writeFile(path.join(out, name.endsWith('.wasm') ? 'server' : 'assets', name), bytes);
  }
}
