// Builds every extension (or the ones named on the command line) into dist/<id>/, the layout Studio
// reads from an Extension Source: extension.json, server/ for Bun, ui/ as browser ESM, plus
// schemas/, i18n/, runtime/, assets/, presets/ and models/ when the extension has them.
//
//   bun run build            all extensions
//   bun run build hello      one extension, by folder name
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';
import { checkSkill } from './skill';
import { REPO_ROOT, loadStudioContract, resolveStudioDir } from './studio';

/** React comes from Studio's page; the host maps these specifiers to its own copy. */
export const UI_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react/jsx-dev-runtime',
  'react-dom',
  'react-dom/client',
];
const COPIED_FOLDERS = ['schemas', 'i18n', 'runtime', 'assets', 'presets', 'models'];
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const EXTENSIONS_DIR = path.join(REPO_ROOT, 'extensions');
export const DIST_DIR = path.join(REPO_ROOT, 'dist');

/** `server/index.js` in the manifest is built from `server/index.ts` (or .tsx, .js, .jsx). */
function sourceFor(folder: string, entry: string) {
  const stem = path.join(folder, entry.replace(/\.js$/, ''));
  const found = SOURCE_EXTENSIONS.map((ext) => stem + ext).find((file) => existsSync(file));
  if (!found) throw new Error(`${path.relative(REPO_ROOT, folder)}: no source for ${entry}`);
  return found;
}

async function bundle(options: Parameters<typeof Bun.build>[0], label: string) {
  const result = await Bun.build(options);
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error(`${label}: build failed`);
  }
  for (const output of result.outputs) {
    if (output.kind === 'entry-point' || output.kind === 'chunk')
      assertNoProcessLaunch(await output.text(), label);
  }
  return result.outputs;
}

/** Catch accidental process launches in bundled dependencies too. This is a lint, not a sandbox. */
export function assertNoProcessLaunch(source: string, label: string) {
  if (/\b(?:child_process|Bun\s*(?:\.\s*|\[\s*['"])spawn(?:Sync)?\b|process\s*\.\s*dlopen\b|new\s+Worker\b)/.test(source))
    throw new Error(`${label}: use host capabilities instead of launching a process`);
}

/** Bare imports a UI bundle may keep; anything else must be bundled in. */
function assertUiImports(source: string, label: string) {
  const bare = new Bun.Transpiler({ loader: 'js' }).scanImports(source)
    .map(({ path: specifier }) => specifier)
    .filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('/') && !UI_EXTERNALS.includes(specifier));
  if (bare.length > 0)
    throw new Error(`${label}: the UI bundle imports ${bare.join(', ')}; bundle it or drop it`);
}

export async function buildExtension(name: string) {
  const { parseManifest, isSafePath } = await loadStudioContract();
  const folder = path.join(EXTENSIONS_DIR, name);
  const raw: unknown = JSON.parse(await readFile(path.join(folder, 'extension.json'), 'utf8'));
  const parsed = parseManifest(raw);
  if (!parsed.ok) throw new Error(`${name}/extension.json:\n  ${parsed.issues.join('\n  ')}`);
  const { manifest } = parsed;
  await checkSkill(folder, manifest);
  const out = path.join(DIST_DIR, manifest.id);
  const buildId = `${manifest.version}+${Date.now().toString(36)}`;
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });

  if (manifest.code.server) {
    const target = path.join(out, manifest.code.server);
    await bundle(
      {
        entrypoints: [sourceFor(folder, manifest.code.server)],
        outdir: path.dirname(target),
        naming: path.basename(target),
        target: 'bun',
        format: 'esm',
        // Lets a server report which build is running, for example after a dev reload.
        define: { 'process.env.COZY_BUILD_ID': JSON.stringify(buildId) },
      },
      `${name} server`,
    );
  }
  if (manifest.code.ui) {
    const target = path.join(out, manifest.code.ui.entry);
    const three = path.join(resolveStudioDir().dir, 'node_modules', 'three');
    const camera = manifest.id === 'cozy.camera';
    if (camera) {
      const { version } = JSON.parse(await readFile(path.join(three, 'package.json'), 'utf8'));
      if (version !== '0.188.0') throw new Error('Camera View needs three 0.188.0 in Studio.');
      await cp(path.join(three, 'LICENSE'), path.join(out, 'assets', 'THREE-LICENSE.txt'));
    }
    const [output] = await bundle(
      {
        entrypoints: [sourceFor(folder, manifest.code.ui.entry)],
        outdir: path.dirname(target),
        naming: path.basename(target),
        target: 'browser',
        format: 'esm',
        external: UI_EXTERNALS,
        // Bundle Three from the contract checkout, never from the running Studio page.
        plugins: manifest.id === 'cozy.prompt-wizard' ? [(await import('../extensions/prompt-wizard/build')).wizardStyles()] : camera ? [{
          name: 'camera-three',
          setup(build) {
            build.onResolve({ filter: /^three$/ }, () => ({ path: path.join(three, 'build', 'three.module.js') }));
            build.onResolve({ filter: /^three\/examples\/jsm\/geometries\/RoundedBoxGeometry\.js$/ },
              (args) => ({ path: path.join(three, args.path.slice('three/'.length)) }));
          },
        }] : [],
        define: { 'process.env.NODE_ENV': '"production"' },
      },
      `${name} ui`,
    );
    assertUiImports(await output.text(), `${name} ui`);
  }
  for (const copied of COPIED_FOLDERS) {
    const from = path.join(folder, copied);
    if (existsSync(from)) await cp(from, path.join(out, copied), { recursive: true });
  }
  // A workflow opts into the shared browser depth engine with its pinned files catalog.
  const runtime = manifest.code.runtime;
  const depth = runtime?.kind === 'files' && runtime.catalog === 'runtime/depth.json';
  if (depth) {
    const source = path.join(EXTENSIONS_DIR, 'shared', 'depth');
    const read = async (file: string) => JSON.parse(await readFile(file, 'utf8'));
    const catalog = await read(path.join(folder, runtime.catalog));
    if (
      !manifest.code.server || path.dirname(manifest.code.server) !== 'server' ||
      !isDeepStrictEqual(catalog, await read(path.join(source, 'catalog.json')))
    )
      throw new Error(`${name}: depth requires a server entry under server/ and the shared depth catalog`);
    await mkdir(path.join(out, 'assets'), { recursive: true });
    await bundle({
      entrypoints: [path.join(source, 'depthWorker.ts')],
      outdir: path.join(out, 'assets'),
      target: 'browser',
      format: 'esm',
    }, `${name} depth worker`);
  }
  if (manifest.id === 'cozy.cutout')
    await bundle(
      {
        entrypoints: [path.join(folder, 'ui', 'cutWorker.ts')],
        outdir: path.join(out, 'assets'),
        target: 'browser',
        format: 'esm',
      },
      `${name} worker`,
    );
  if (depth || manifest.id === 'cozy.cutout') {
    const { copyCutoutEngine } = await import('../extensions/cutout/build');
    await copyCutoutEngine(REPO_ROOT, out);
  }
  for (const file of ['extension.json', 'SKILL.md', 'usage.json']) {
    await cp(path.join(folder, file), path.join(out, file));
  }

  // Every path the manifest names must exist in the build.
  const named = [
    manifest.code.server,
    manifest.code.ui?.entry,
    ...(manifest.code.tools ?? []).map((tool) => tool.input),
    manifest.code.runtime?.catalog,
    ...(manifest.code.contributes?.providerPresets ?? []).map((preset) => preset.file),
    manifest.code.contributes?.modelSets,
  ].filter((entry): entry is string => typeof entry === 'string');
  const missing = named.filter((entry) => !isSafePath(entry) || !existsSync(path.join(out, entry)));
  if (missing.length > 0) throw new Error(`${name}: the build is missing ${missing.join(', ')}`);
  return { id: manifest.id, version: manifest.version, out };
}

export async function listExtensionFolders() {
  const entries = await readdir(EXTENSIONS_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && existsSync(path.join(EXTENSIONS_DIR, entry.name, 'extension.json')))
    .map((entry) => entry.name)
    .sort();
}

if (import.meta.main) {
  const names = process.argv.slice(2);
  for (const name of names.length > 0 ? names : await listExtensionFolders()) {
    const built = await buildExtension(name);
    console.log(`built ${built.id} ${built.version} -> ${path.relative(REPO_ROOT, built.out)}`);
  }
}
