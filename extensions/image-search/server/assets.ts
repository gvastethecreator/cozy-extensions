import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, readdirSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import catalog from '../runtime/catalog.json' with { type: 'json' };

const REVISION = 'dedd1e35000301332db9d8d769b3c0f9d5af72ad';
// Changing preprocessing, weights, or the model runtime invalidates the regenerable vectors.
export const SEMANTIC_REVISION = REVISION + '-ort1.31.1-tok0.2.0-v1';
const target = process.platform + '/' + process.arch;
// Digest of the sorted, extracted runtime tree (POSIX relative path, NUL, file SHA-256, LF).
const targets: Record<string, [number, string]> = {
  'win32/x64': [68978914, 'c436259526ca9b2fc192bdfe55a132083955c4a67838c0570d13828613f2935a'],
  'win32/arm64': [74440418, 'cbe8555a790327d53eb8ba4267ae0492789481fd16ae93f6eaf11e86408d08dc'],
  'linux/arm64': [26188258, 'b57ced1075653833213ad2e5bd9c76ec48da4f9e2eed7f81d424ae3a9eb11790'],
  'linux/x64': [48442514, '28e7cb1555635f7dcbd635e080328f7c17c94c2276501ff4d39c9d6e0ca3a25f'],
  'darwin/arm64': [91356730, '7db0e07acff5fe3d96b490690d02d0e81701d634a2d4ea83e05060f6b4173c3a'],
};
const installed = targets[target];
export const supported = !!installed;

export const model = catalog.models[0]!;
const weights = model.files.slice(0, 6);
const packages = model.files.slice(6);
const selections = [
  ['onnxruntime-node', 'dist/', 'bin/napi-v6/' + target + '/'],
  ['onnxruntime-common', 'dist/cjs/', 'package.json'],
  ['@huggingface/tokenizers', 'dist/tokenizers.mjs', 'LICENSE'],
];
export const downloadBytes = model.files.reduce((n, f) => n + f.size, 0);
export const downloads = [
  { name: 'SigLIP 2', source: 'Hugging Face', bytes: weights.reduce((n, f) => n + f.size, 0) },
  { name: 'ONNX + Tokenizers', source: 'npm', bytes: packages.reduce((n, f) => n + f.size, 0) },
];
export const installedBytes = downloadBytes + (installed?.[0] ?? 0);
export const previousBytes = installedBytes - downloads[1]!.bytes;
const mismatch = () => new Error('integrity');
async function regular(file: string) {
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1) throw mismatch();
  return info.size;
}
async function digest(file: string, signal?: AbortSignal) {
  const hash = createHash('sha256');
  for await (const bytes of createReadStream(file, { signal, highWaterMark: 1024 * 1024 }))
    hash.update(bytes);
  return hash.digest('hex');
}

async function verifyRuntime(root: string, signal?: AbortSignal) {
  if (!installed || !(await lstat(root)).isDirectory()) throw mismatch();
  const names: string[] = [];
  let total = 0;
  async function collect(relative: string) {
    const files = await readdir(path.join(root, relative), { withFileTypes: true });
    for (const file of files) {
      const name = relative ? relative + '/' + file.name : file.name;
      if (file.isDirectory()) {
        if (name.split('/').length > 8 || name.includes('..')) throw mismatch();
        await collect(name);
      } else {
        if (!file.isFile() || names.length >= 128) throw mismatch();
        total += await regular(path.join(root, name));
        names.push(name);
      }
    }
  }
  await collect('');
  if (total !== installed[0]) throw mismatch();
  const hash = createHash('sha256');
  for (const name of names.sort())
    hash.update(name + '\0' + (await digest(path.join(root, name), signal)) + '\n');
  if (hash.digest('hex') !== installed[1]) throw mismatch();
}

export function previousRoot(base: string | null) {
  if (!base || !existsSync(base) || !lstatSync(base).isDirectory()) return null;
  const prefix =
    createHash('sha256')
      .update(SEMANTIC_REVISION + process.platform + process.arch)
      .digest('hex')
      .slice(0, 12) + '-';
  const name = readdirSync(base)
    .filter((n) => n.startsWith(prefix) && /^\d{13}-[a-f0-9]{12}$/.test(n.slice(prefix.length)))
    .sort()
    .at(-1);
  return name ? path.join(base, name) : null;
}

export async function files(
  ctx: ExtensionServerContext,
  previous: string | null,
  signal: AbortSignal,
) {
  const verified = async (asset: (typeof weights)[number]) => {
    const name = asset.fileName;
    const file = previous
      ? path.join(previous, name.endsWith('.onnx') ? 'onnx' : '', name)
      : await ctx.runtime.file(name);
    if (
      !file ||
      (await regular(file)) !== asset.size ||
      (await digest(file, signal)) !== asset.sha256
    )
      throw mismatch();
    return file;
  };
  if (
    previous &&
    (!(await lstat(previous)).isDirectory() ||
      !(await lstat(path.join(previous, 'onnx'))).isDirectory())
  )
    throw mismatch();
  const paths = new Map<string, string>();
  for (const weight of weights) paths.set(weight.fileName, await verified(weight));
  // Keep the node_modules segment so the CPU bindings resolve their sibling dependency.
  const base = ctx.storage.file('cpu-' + process.platform + '-' + process.arch + '-1.31.1');
  const dir = previous ? path.join(previous, 'node_modules') : path.join(base, 'node_modules');
  if (!previous && existsSync(dir)) {
    try {
      await verifyRuntime(dir, signal);
      return { modules: dir, weight: (name: string) => paths.get(name)! };
    } catch {
      signal.throwIfAborted();
      // Keep the damaged extraction for inspection. Rebuild only from verified archives.
      await rename(dir, path.join(base, 'damaged-' + Date.now()));
    }
  }
  if (!previous) {
    await mkdir(base, { recursive: true });
    const stage = await mkdtemp(ctx.storage.file('unpack-'));
    try {
      for (const [i, asset] of packages.entries()) {
        const [pkg, ...allowed] = selections[i]!;
        const archive = new Bun.Archive(await Bun.file(await verified(asset)).bytes());
        for (const [name, entry] of await archive.files()) {
          signal.throwIfAborted();
          if (!name.startsWith('package/')) continue;
          const relative = name.slice(8);
          if (!allowed.some((p) => (p.endsWith('/') ? relative.startsWith(p) : relative === p)))
            continue;
          if (relative.includes('..') || relative.includes('\\') || relative.includes(':'))
            throw mismatch();
          await Bun.write(path.join(stage, pkg!, relative), entry, { createPath: true });
        }
      }
      await verifyRuntime(stage, signal);
      await rename(stage, dir);
    } finally {
      await rm(stage, { recursive: true, force: true });
    }
  } else await verifyRuntime(dir, signal);
  return { modules: dir, weight: (name: string) => paths.get(name)! };
}
