// Packs built extensions (dist/<id>/) into release archives in packs/: one zip per extension with
// a forward-slash sha256 list inside, and both release indexes.
//
//   bun run pack            build and pack the approved release set
//   bun run pack hello      one extension, by folder name
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import type { CodeExtensionManifest } from '#studio-extension-api';
import type { ExtensionReleaseEntry, ExtensionReleaseSignature } from '#studio-extensions';
import { buildExtension } from './build';
import { REPO_ROOT, resolveStudioDir } from './studio';

/** Studio's name for the sha256 list inside a code extension archive. */
const CHECKSUMS_FILE = 'sha256sums.json';
const PACKS_DIR = path.join(REPO_ROOT, 'packs');
// Release policy lives here, outside the extension's own manifest (ADR 0019).
const RELEASE_SET = new Map([
  ['remaster', 'default'],
  ['character-sheet', 'default'],
  ['camera', 'default'],
  ['sprite-sheet', 'default'],
  ['timeline', 'default'],
  ['visual-perception', 'default'],
  ['relight', 'default'],
  ['sprite-atlas', 'on-demand'],
  ['animation-sequence', 'on-demand'],
  ['character-lab', 'on-demand'],
  ['cinematic', 'on-demand'],
  ['prompt-wizard', 'standalone'],
  ['organizer', 'standalone'],
  ['cutout', 'standalone'],
  ['image-search', 'standalone'],
  ['comfyui', 'standalone'],
]);
/** A fixed timestamp keeps the archive bytes the same for the same files. */
const FIXED_DATE = new Date('2026-01-01T00:00:00Z');

/**
 * Signs a release entry. Ed25519 signing is reserved (ADR 0016 → Trust and signing): the key store
 * is not decided yet, so `--sign` refuses until a signer is set up here. Until then the archive
 * sha256 in the release index and the user's trust are the gate.
 */
type ReleaseSigner = (entry: ExtensionReleaseEntry) => Promise<ExtensionReleaseSignature>;
const signer: ReleaseSigner | null = null;

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function listFiles(root: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`${relative}: symbolic links cannot be packed`);
      return entry.isDirectory() ? listFiles(root, relative) : [relative];
    }),
  );
  return nested.flat().sort();
}

async function packExtension(name: string, sign: boolean): Promise<ExtensionReleaseEntry> {
  const built = await buildExtension(name);
  const files = await listFiles(built.out);
  const zip = new JSZip();
  const sums: Record<string, string> = {};
  for (const file of files) {
    const bytes = new Uint8Array(await readFile(path.join(built.out, file)));
    sums[file] = sha256(bytes);
    // No folder entries: they would carry the current time and change the archive's sha256.
    zip.file(file, bytes, { date: FIXED_DATE, createFolders: false });
  }
  const checksums = `${JSON.stringify({ schemaVersion: 1, files: sums }, null, 2)}\n`;
  zip.file(CHECKSUMS_FILE, checksums, { date: FIXED_DATE });
  const archive = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    platform: 'UNIX',
  });
  const manifest: CodeExtensionManifest = JSON.parse(
    await readFile(path.join(built.out, 'extension.json'), 'utf8'),
  );
  const { contributes } = manifest.code;
  const icon =
    (contributes?.librarySearch ? 'photo-search' : undefined) ??
    contributes?.rail?.icon ??
    contributes?.workflows?.[0]?.icon ??
    (contributes?.comfyLauncher ? 'comfy' : undefined);
  const archiveName = `${built.id}-${built.version}.zip`;
  await writeFile(path.join(PACKS_DIR, archiveName), archive);
  const entry: ExtensionReleaseEntry = {
    id: built.id,
    version: built.version,
    title: manifest.title,
    // What Studio shows before install.
    ...(manifest.description && { description: manifest.description }),
    ...(manifest.labels && { labels: manifest.labels }),
    ...(icon && { icon }),
    tag: `${built.id}-v${built.version}`,
    archive: archiveName,
    sha256: sha256(archive),
    bytes: archive.byteLength,
    kind: 'code',
  };
  const offer = RELEASE_SET.get(name);
  if (offer && built.id !== `cozy.${name}`)
    throw new Error(`${name}: unexpected release id ${built.id}`);
  if (offer && offer !== 'standalone') {
    const workflows = manifest.code.contributes?.workflows;
    if (!workflows?.length) throw new Error(`${built.id} has no workflows to offer`);
    if (offer === 'default') entry.default = true;
    entry.workflowOffer = {
      recipeIds: workflows.map(({ recipeId }) => recipeId),
      permissions: manifest.code.permissions,
    };
  }
  if (sign) {
    if (!signer)
      throw new Error('Signing is not set up yet; releases are checked by sha256 until a signer is set up.');
    entry.signature = await signer(entry);
  }
  return entry;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const sign = args.includes('--sign');
  const names = args.filter((arg) => !arg.startsWith('--'));
  await rm(PACKS_DIR, { recursive: true, force: true });
  await mkdir(PACKS_DIR, { recursive: true });
  const entries: ExtensionReleaseEntry[] = [];
  for (const name of names.length > 0 ? names : RELEASE_SET.keys()) {
    entries.push(await packExtension(name, sign));
  }
  const shared = (await import(
    path.join(resolveStudioDir().dir, 'packages', 'shared', 'src', 'extensions.ts')
  )) as typeof import('#studio-extensions');
  const catalog = shared.OFFICIAL_CODE_INDEX;
  const legacy = await readFile(path.join(REPO_ROOT, 'index.json'));
  // Seed the first versioned catalog with existing releases. Later partial builds
  // replace only the entries they pack, leaving unrelated releases in place.
  const published = Bun.file(path.join(REPO_ROOT, catalog));
  const base = await published.exists() ? await published.json() : JSON.parse(legacy.toString('utf8'));
  const parsed = shared.parseExtensionReleaseIndex(base);
  if (!parsed.ok) throw new Error(`Published index: ${parsed.issues.join('; ')}`);
  const releases = new Map(parsed.index.extensions.map((entry) => [entry.id, entry]));
  for (const entry of entries) releases.set(entry.id, entry);
  const index = { schemaVersion: 1 as const, extensions: [...releases.values()] };
  const candidate = shared.parseExtensionReleaseIndex(index);
  if (!candidate.ok) throw new Error(`${catalog}: ${candidate.issues.join('; ')}`);
  const starters = index.extensions.filter((entry) => entry.default);
  if (starters.length > 32 || starters.reduce((bytes, entry) => bytes + entry.bytes, 0) > 32 * 1024 * 1024)
    throw new Error('Starter workflows exceed Studio’s first-run limit of 32 archives or 32 MiB.');
  await writeFile(path.join(PACKS_DIR, 'index.json'), legacy);
  await writeFile(path.join(PACKS_DIR, catalog), `${JSON.stringify(index, null, 2)}\n`);
  for (const entry of entries)
    console.log(`packed ${entry.archive} ${entry.bytes} bytes sha256 ${entry.sha256}`);
}
