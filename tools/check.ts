// The repository gate: TypeScript, every extension.json against Studio's parser, and a scan that
// keeps this public repository free of local paths, email addresses and private keys.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { checkSkill } from './skill';
import { listExtensionFolders } from './build';
import { REPO_ROOT, loadStudioContract, resolveStudioDir } from './studio';

const SKIPPED = new Set(['node_modules', 'dist', 'packs', '.git', '.cache']);
const TEXT = /\.(ts|tsx|js|jsx|json|md|css|txt|yml|yaml)$|^\.git(ignore|attributes)$/;
const LEAKS: [RegExp, string][] = [
  [/\b[A-Za-z]:[\\/][A-Za-z0-9_ .-]+[\\/]/, 'an absolute Windows path'],
  [/(?:^|[\s"'`(])\/(?:Users|home)\/[^/\s]+/, 'an absolute home path'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/, 'an email address'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'a private key'],
];

async function listTextFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries
      .filter(
        (entry) =>
          !SKIPPED.has(entry.name) &&
          !(dir === REPO_ROOT && entry.isDirectory() && entry.name === '.scratch'),
      )
      .map((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return listTextFiles(full);
        return TEXT.test(entry.name) ? [full] : [];
      }),
  );
  return nested.flat();
}

async function typecheck() {
  let project = path.join(REPO_ROOT, 'tsconfig.json');
  const studio = resolveStudioDir();
  if (!studio.isDefault) {
    // COZY_STUDIO_DIR points the contract paths at another checkout, such as a Studio worktree.
    const api = path.join(studio.dir, 'packages', 'shared', 'src');
    const cache = path.join(REPO_ROOT, '.cache');
    await mkdir(cache, { recursive: true });
    project = path.join(cache, 'tsconfig.json');
    await writeFile(
      project,
      JSON.stringify({
        extends: '../tsconfig.json',
        compilerOptions: {
          paths: {
            '@cozy-extensions/sdk': ['../sdk/src/index.ts'],
            '@cozy-extensions/sdk/*': ['../sdk/src/*'],
            'three': [path.join(studio.dir, 'node_modules', '@types', 'three', 'index.d.ts')],
            'three/*': [path.join(studio.dir, 'node_modules', '@types', 'three', '*')],
            '#studio-extension-api': [path.join(api, 'extensionApi', 'index.ts')],
            '#studio-extensions': [path.join(api, 'extensions.ts')],
          },
        },
        include: [
          '../sdk/src/**/*',
          '../extensions/*/server/**/*',
          '../extensions/*/ui/**/*',
          '../templates/*/server/**/*',
          '../templates/*/ui/**/*',
          '../tools/**/*',
        ],
      }),
    );
  }
  const tsc = Bun.spawnSync([process.execPath, 'x', 'tsc', '-p', project], {
    cwd: REPO_ROOT,
    stdout: 'inherit',
    stderr: 'inherit',
  });
  return tsc.exitCode === 0;
}

const problems: string[] = [];
if (!(await typecheck())) problems.push('TypeScript reported errors');

const {
  parseManifest,
  parseRuntimeCatalog,
  parseRuntimeFilesCatalog,
  parseModelCatalog,
  parseProviderPreset,
} = await loadStudioContract();
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, 'utf8'));
// Templates are checked like extensions, so a copied template starts valid.
const templates = (await readdir(path.join(REPO_ROOT, 'templates'), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => `templates/${entry.name}`);
for (const folder of [
  ...(await listExtensionFolders()).map((name) => `extensions/${name}`),
  ...templates,
]) {
  const raw: unknown = JSON.parse(
    await readFile(path.join(REPO_ROOT, folder, 'extension.json'), 'utf8'),
  );
  const parsed = parseManifest(raw);
  if (!parsed.ok) {
    problems.push(`${folder}/extension.json: ${parsed.issues.join('; ')}`);
    continue;
  }
  await checkSkill(path.join(REPO_ROOT, folder), parsed.manifest);
  const catalogPath = parsed.manifest.code?.runtime?.catalog;
  if (catalogPath) {
    // The same check Studio runs before it offers a download: pinned URLs, sizes and SHA-256.
    const parse = parsed.manifest.code?.runtime?.kind === 'files' ? parseRuntimeFilesCatalog : parseRuntimeCatalog;
    const catalog = parse(await readJson(path.join(REPO_ROOT, folder, catalogPath)));
    if (!catalog.ok) problems.push(`${folder}/${catalogPath}: ${catalog.issues.join('; ')}`);
  }
  // Provider presets: the same checks Studio runs before it lists a preset in Settings.
  const contributes = parsed.manifest.code?.contributes;
  const modelSets = contributes?.modelSets;
  let models = null;
  if (modelSets) {
    const read = parseModelCatalog(await readJson(path.join(REPO_ROOT, folder, modelSets)));
    if (read.ok) models = read.catalog;
    else problems.push(`${folder}/${modelSets}: ${read.issues.join('; ')}`);
  }
  for (const preset of contributes?.providerPresets ?? []) {
    const read = parseProviderPreset(
      await readJson(path.join(REPO_ROOT, folder, preset.file)),
      preset.id,
      models,
    );
    if (!read.ok) problems.push(`${folder}/${preset.file}: ${read.issues.join('; ')}`);
  }
}

for (const file of await listTextFiles(REPO_ROOT)) {
  const lines = (await readFile(file, 'utf8')).split('\n');
  lines.forEach((line, index) => {
    for (const [pattern, what] of LEAKS)
      if (pattern.test(line))
        problems.push(`${path.relative(REPO_ROOT, file)}:${index + 1} has ${what}`);
  });
}

if (problems.length > 0) {
  console.error(`check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('check passed');
