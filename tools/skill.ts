import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CodeExtensionManifest } from '#studio-extension-api';
import { resolveStudioDir } from './studio';

type Schema = { properties?: Record<string, { enum?: unknown[] }>; required?: string[] };

const studioTools = async () => {
  const file = path.join(resolveStudioDir().dir, 'packages/shared/src/studioMcp.ts');
  const { studioMcpTools } = await import(file);
  return new Map<string, Schema>(
    Object.entries(studioMcpTools).map(([name, tool]) => [
      name,
      (tool as { schema: { toJSONSchema(options: { io: "input" }): Schema } }).schema.toJSONSchema({ io: 'input' }),
    ]),
  );
};
let cached: ReturnType<typeof studioTools> | undefined;

/** Check the same operating guide that build copies to the archive root. */
export async function checkSkill(folder: string, manifest: CodeExtensionManifest) {
  const file = path.join(folder, 'SKILL.md');
  const { extensionUsageSchema, EXTENSION_GUIDE_BYTES } = await import(
    path.join(resolveStudioDir().dir, 'packages/shared/src/extensionUsage.ts')
  );
  for (const name of ['SKILL.md', 'usage.json']) {
    const info = await lstat(path.join(folder, name));
    if (!info.isFile() || info.nlink !== 1 || info.size > EXTENSION_GUIDE_BYTES)
      throw new Error(`${path.basename(folder)}/${name}: expected a small regular file without links`);
  }
  const usage = await readFile(path.join(folder, 'usage.json'));
  if (!extensionUsageSchema.safeParse(JSON.parse(usage.toString('utf8'))).success)
    throw new Error(`${path.basename(folder)}/usage.json: expected 2–4 short steps in English and Spanish`);
  const text = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
  const fail = (reason: string): never => {
    throw new Error(`${path.basename(folder)}/SKILL.md: ${reason}`);
  };
  const name = path.basename(folder);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64 ||
      !text.startsWith(`---\nname: ${name}\ndescription: `) ||
      !/^---\nname: .+\ndescription: "[^"\n]{1,1024}"\n---\n/.test(text)) fail('check name and description');
  for (const section of ['Requirements', 'Steps', 'Review']) {
    if (!text.includes(`\n## ${section}\n`)) fail(`missing ${section}`);
  }
  const steps = [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  if (!steps.length || steps.some((n, i) => n !== i + 1)) fail('number steps consecutively from 1');
  for (const [, step] of text.matchAll(/\bstep (\d+)/gi)) {
    if (!steps.includes(Number(step))) fail(`unknown step ${step}`);
  }
  const tools = new Map(await (cached ??= studioTools()));
  const schema = async (relative: string): Promise<Schema> =>
    JSON.parse(await readFile(path.join(folder, relative), 'utf8'));
  for (const tool of manifest.code.tools ?? []) tools.set(tool.name, await schema(tool.input));
  const workflows = manifest.code.contributes?.workflows ?? [];
  for (const workflow of workflows) tools.set(workflow.recipeId, await schema(workflow.parameters));
  const seen = new Set<string>();
  if ((text.match(/`/g)?.length ?? 0) % 2) fail('unclosed call');
  for (const [, token] of text.matchAll(/`([^`\n]+)`/g)) {
    const call = /^([\w./-]+)\(([^()]*)\)$/.exec(token);
    const [, key, args] = call ?? fail(`use name(fields) for ${token}`);
    if (key === 'studio_generate' && workflows.length && workflows.every((w) => w.mcp !== 'generate'))
      fail('direct generation unavailable');
    const spec = tools.get(key) ?? fail(`unknown tool or workflow ${key}`);
    seen.add(key);
    const fields = args ? args.split(', ') : [];
    for (const field of fields) {
      const [input, value, extra] = field.split('=');
      if (extra !== undefined || !input) fail(`invalid field ${field}`);
      if (!Object.hasOwn(spec.properties ?? {}, input)) fail(`unknown input ${key}.${input}`);
      if (input === 'task' && value && workflows.length &&
          !workflows.some((w) => w.tasks.supported.some((task) => task === value)))
        fail(`unsupported task ${value}`);
      const choices = spec.properties?.[input]?.enum;
      if (value !== undefined && !choices?.some((choice) => String(choice) === value))
        fail(`unknown choice ${field}`);
    }
    for (const required of spec.required ?? []) {
      if (!fields.some((field) => field.split('=')[0] === required)) fail(`missing ${key}.${required}`);
    }
  }
  for (const word of text.replace(/`[^`\n]+`/g, '').match(/\b[a-z]+_[a-z_]+\b/g) ?? []) {
    if (word.startsWith('studio_') || (manifest.code.mcpToolPrefix && word.startsWith(manifest.code.mcpToolPrefix)))
      fail(`use checked call notation for ${word}`);
  }
  if (manifest.code.tools?.length && !workflows.length &&
      !manifest.code.tools.some((tool) => seen.has(tool.name))) fail('include an extension call');
  if (!seen.size) fail('include a checked call');
  if (workflows.length && !workflows.some((w) => seen.has(w.recipeId))) fail('name the workflow');
  if (seen.has('studio_run') && !workflows.some((w) => w.runs?.agent)) fail('no agent run');
}
