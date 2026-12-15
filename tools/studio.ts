import { existsSync } from 'node:fs';
import path from 'node:path';

/** This repository's root folder. */
export const REPO_ROOT = path.resolve(import.meta.dir, '..');

/**
 * The Cozy Studio checkout that owns the Extension API contract. It is the sibling folder
 * `../cozy-studio` unless `COZY_STUDIO_DIR` names another one (for example a Studio worktree).
 */
export function resolveStudioDir() {
  const configured = process.env.COZY_STUDIO_DIR?.trim();
  const dir = configured ? path.resolve(configured) : path.resolve(REPO_ROOT, '..', 'cozy-studio');
  const api = path.join(dir, 'packages', 'shared', 'src', 'extensionApi', 'index.ts');
  if (!existsSync(api)) {
    throw new Error(
      `No Cozy Studio checkout with the Extension API at ${dir}. Clone cozy-studio next to this repository, or set COZY_STUDIO_DIR.`,
    );
  }
  return { dir, api, isDefault: !configured };
}

/** Studio's manifest, runtime and provider preset parsers and API version, from one checkout. */
export async function loadStudioContract() {
  const { dir } = resolveStudioDir();
  const manifest = (await import(
    path.join(dir, 'packages', 'shared', 'src', 'extensionApi', 'manifest.ts')
  )) as typeof import('#studio-extension-api');
  const runtime = (await import(
    path.join(dir, 'packages', 'shared', 'src', 'extensionApi', 'runtime.ts')
  )) as typeof import('#studio-extension-api');
  const presets = (await import(
    path.join(dir, 'packages', 'shared', 'src', 'extensionApi', 'providerPresets.ts')
  )) as typeof import('#studio-extension-api');
  return {
    apiVersion: manifest.STUDIO_EXTENSION_API_VERSION,
    parseManifest: manifest.parseCodeExtensionManifest,
    parseRuntimeCatalog: runtime.parseRuntimeCatalog,
    parseRuntimeFilesCatalog: runtime.parseRuntimeFilesCatalog,
    parseModelCatalog: presets.parseComfyModelCatalog,
    parseProviderPreset: presets.parseProviderPresetFile,
    isSafePath: manifest.isSafeExtensionPath,
  };
}
