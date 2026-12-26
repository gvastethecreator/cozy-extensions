import { lstat, mkdir, readFile, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';

import {
  atlasDimensions,
  createSpriteAtlasContract,
  motionInstruction,
  type SpriteAtlasRun as Run,
  type SpriteAtlasRowState as Row,
  type SpriteAtlasRunView,
} from '../shared/contract';
// The previous strip belongs to the pending dispatch, never to the public row view.
type StoredDispatch = NonNullable<Row['dispatch']> & {
  previousStrip?: Pick<
    Row,
    'rawPath' | 'sourceSha256' | 'normalization' | 'catalogImageId' | 'jobId'
  > & {
    anchor: Run['anchor'];
  };
};
export type StoredRow = Omit<Row, 'dispatch'> & { dispatch: StoredDispatch | null };
export type RecordOfRun = Omit<Run, 'rows'> & {
  rows: StoredRow[];
  agentVariantsPerRow?: number;
  agentSelection?: import('@cozy-extensions/sdk').RunSelection;
  paused?: boolean;
  resultId?: string;
  superseded?: string[];
  fixture?: string;
  composition?: string | null;
  repeats?: Record<string, string>;
};
export const now = () => new Date().toISOString();
export function check(
  value: unknown,
  message = 'Check the selected atlas and row.',
): asserts value {
  if (!value) throw new ToolError('invalid_atlas', message, 409);
}
export const imported = (row: Row) =>
  !!row.rawPath && (row.status === 'raw_imported' || row.status === 'extracted');
// Migrated atlases have files, but no capture offer. Null marks a superseded composition.
export function hasAtlas(run: RecordOfRun) {
  return (
    !!run.composition ||
    (run.composition === undefined &&
      !!run.paths.atlasPath &&
      !!run.paths.manifestPath &&
      (run.status === 'composed' || run.status === 'qa_passed'))
  );
}
function status(run: RecordOfRun): Run['status'] {
  if (run.rows.some((r) => r.status === 'blocked')) return 'blocked';
  if (run.qa?.ok) return 'qa_passed';
  if (hasAtlas(run)) return 'composed';
  if (run.rows.length && run.rows.every(imported)) return 'ready_to_extract';
  return run.rows.some((r) => r.status !== 'planned') ? 'waiting_for_rows' : 'prepared';
}
export function view(run: RecordOfRun): SpriteAtlasRunView {
  const { paths, superseded, fixture, composition, repeats, rows, agentVariantsPerRow, ...rest } =
    run;
  return {
    ...rest,
    hasAtlas: hasAtlas(run),
    compositionId: composition?.slice(6, -4) ?? null,
    hasFixture: !!fixture,
    rows: rows.map(({ promptPath, layoutGuidePath, rawPath, normalization, dispatch, ...row }) => {
      const jobs = dispatch && (({ previousStrip, ...rest }) => rest)(dispatch);
      const details = normalization && (({ sourcePath, ...rest }) => rest)(normalization);
      return {
        ...row,
        dispatch: jobs,
        hasStrip: !!rawPath,
        hasRepeat: !!repeats?.[row.id],
        normalization: details,
      };
    }),
  };
}
function createRowPrompt(run: Run, row: Row, basePrompt: string) {
  const contract = run.contract;
  const rowSpec = contract.rows.find((item) => item.id === row.id);
  return [
    `Row: ${row.id}`,
    `Action: ${rowSpec?.action || row.id}`,
    `Frames: ${row.frames}`,
    ...(rowSpec?.motionPreset ? [motionInstruction(rowSpec, contract.camera)] : []),
    `Base prompt: ${basePrompt || run.title}`,
    `Preset: ${contract.presetId}`,
    `Asset kind: ${contract.assetKind}`,
    `Workflow lane: ${contract.workflowLane}`,
    `Frame semantics: ${contract.frameSemantics}`,
    `Camera: ${contract.camera}`,
    `Style: ${contract.customStyle || contract.stylePreset}`,
    `Cell: ${contract.cell.width}x${contract.cell.height}`,
    !contract.transparent
      ? 'Background: maintain the background requested in the prompt or source image, including any existing alpha.'
      : contract.backgroundRemoval === 'chroma'
        ? `Background: legacy key color ${contract.chromaKey}. This is a key color for a later import, not transparent pixels.`
        : 'Background: native transparency. Do not paint a green, blue, cyan, or magenta backdrop.',
    '',
    'Generate exactly one horizontal row strip for this state.',
    'Keep the character or asset identity, scale, baseline, outline weight, and palette stable.',
    contract.frameSemantics === 'temporal'
      ? 'Frames are temporal phases in order. Preserve contact points and use a coherent motion arc.'
      : contract.frameSemantics === 'tiles'
        ? 'Frames are adjacent tile states. Preserve edge continuity, projection, and pivot.'
        : 'Frames are distinct items or variants. Do not imply animation between slots.',
    'Keep every frame upright at the requested camera and scale. Do not rotate or resize individual frames.',
    'Use clean slot separation. No text, labels, guide marks, watermarks, or merged atlas pages.',
    '',
    `Sprite Atlas Run: ${run.id}`,
  ].join('\n');
}

const validId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const state = (id: string) => 'runs/' + id + '/status.json';
export function storage(ctx: ExtensionServerContext) {
  const root = ctx.storage.dir;
  async function folder(dir: string, create = false) {
    let current = root;
    for (const name of ['', ...dir.split('/').filter(Boolean)]) {
      check(!name || /^[\w-]+$/.test(name));
      if (name) current = path.join(current, name);
      if (create && name)
        await mkdir(current).catch((e) => {
          if (e.code !== 'EEXIST') throw e;
        });
      const stat = await lstat(current);
      check(
        stat.isDirectory() &&
          !stat.isSymbolicLink() &&
          !path.relative(current, await realpath(current)),
      );
    }
    return current;
  }
  async function read(file: string, max = 32 * 1024 * 1024) {
    check(!file.includes('..') && /^[\w./-]+$/.test(file));
    if (file.includes('/')) await folder(path.posix.dirname(file));
    const absolute = ctx.storage.file(file);
    const stat = await lstat(absolute);
    check(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1 && stat.size <= max);
    return readFile(absolute);
  }
  async function load(id: string, workspaceId: string): Promise<RecordOfRun> {
    check(validId.test(id));
    const data = await read(state(id), 8 * 1024 * 1024).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    check(data);
    const run: RecordOfRun = JSON.parse(data.toString());

    const runDir = 'runs/' + id;
    check(
      run.id === id &&
        run.workspaceId === workspaceId &&
        run.rows.length === run.contract.rows.length &&
        run.rows.length <= 64,
    );
    const paths = run.paths;
    paths.runDir = runDir;
    check(paths.requestPath.startsWith(runDir + '/'));
    for (const [i, row] of run.rows.entries()) {
      check(
        validId.test(row.id) &&
          row.id === run.contract.rows[i].id &&
          row.frames === run.contract.rows[i].frames &&
          row.frames > 0 &&
          row.frames <= 64,
      );
      const previous = row.dispatch?.previousStrip;
      for (const file of [
        row.rawPath,
        row.normalization?.sourcePath,
        row.promptPath,
        row.layoutGuidePath,
        previous?.rawPath,
        previous?.normalization?.sourcePath,
      ])
        if (file) check(file.startsWith(runDir + '/'));
    }
    if (hasAtlas(run))
      for (const file of [
        paths.framesDir,
        paths.atlasPath,
        paths.manifestPath,
        ...Object.values(run.repeats ?? {}),
      ])
        check(file.startsWith(runDir + '/'));
    if (run.fixture) check(run.fixture.startsWith(runDir + '/'));
    return run;
  }
  async function list(workspaceId: string) {
    const runs: SpriteAtlasRunView[] = [];
    for (const entry of await readdir(await folder('runs', true), { withFileTypes: true })) {
      if (!entry.isDirectory() || !validId.test(entry.name)) continue;
      const run = await load(entry.name, workspaceId).catch(() => null);
      if (run) runs.push(view(run));
    }
    return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async function save(run: RecordOfRun, invalidate = true) {
    if (invalidate) {
      delete run.resultId;
      run.composition = null;
      delete run.repeats;
      run.visualReview = { status: 'pending', acceptedAt: null };
      run.qa = null;
    }
    run.updatedAt = now();
    run.status = status(run);
    await folder('runs/' + run.id, true);
    const file = ctx.storage.file(state(run.id));
    const temp = file + '-' + crypto.randomUUID();
    const json = JSON.stringify(run);
    check(Buffer.byteLength(json) <= 8 * 1024 * 1024, 'Atlas data exceeds the limit.');
    await writeFile(temp, json, { flag: 'wx' });
    await rename(temp, file);
    ctx.events.emit('updated', { workspaceId: run.workspaceId, runId: run.id });
    return view(run);
  }

  async function write(file: string, data: Uint8Array | string) {
    await folder(path.posix.dirname(file), true);
    await writeFile(ctx.storage.file(file), data, { flag: 'wx' });
  }
  async function create(workspaceId: string, input: Record<string, unknown>) {
    const contract = createSpriteAtlasContract(input);
    const { cell, columns } = contract;
    check(
      cell.width <= 512 && cell.height <= 512 && columns <= 16 && atlasDimensions(contract).fits,
      'Reduce the cell dimensions to fit the atlas limits.',
    );
    check(/^#[\da-f]{6}$/i.test(contract.chromaKey), 'Choose a six-digit key color.');
    const id = 'atlas-' + crypto.randomUUID();
    const runDir = 'runs/' + id;
    const paths = {
      runDir,
      statusPath: state(id),
      requestPath: runDir + '/sprite-request.json',
      promptsDir: runDir + '/prompts',
      layoutGuidesDir: runDir + '/references/layout-guides',
      rawDir: runDir + '/raw',
      framesDir: runDir + '/frames',
      atlasPath: '',
      manifestPath: '',
      qaReportPath: '',
    };
    const createdAt = now();
    const run: RecordOfRun = {
      id,
      workspaceId,
      title:
        typeof input.title === 'string' && input.title.trim()
          ? input.title.trim().slice(0, 200)
          : contract.presetId + ' atlas',
      createdAt,
      updatedAt: createdAt,
      status: 'prepared',
      paths,
      contract,
      anchor: null,
      qa: null,
      visualReview: { status: 'pending', acceptedAt: null },
      rows: contract.rows.map(({ id, frames }) => ({
        id,
        frames,
        status: 'planned',
        promptPath: paths.promptsDir + '/' + id + '.txt',
        layoutGuidePath: paths.layoutGuidesDir + '/' + id + '.png',
        rawPath: null,
        sourceSha256: null,
        normalization: null,
        catalogImageId: null,
        jobId: null,
        dispatch: null,
        blocked: null,
        updatedAt: createdAt,
      })),
    };
    const prompt = typeof input.prompt === 'string' ? input.prompt : '';
    await write(paths.requestPath, JSON.stringify({ version: 1, prompt, contract }));
    await folder(paths.layoutGuidesDir, true);
    for (const row of run.rows) await write(row.promptPath, createRowPrompt(run, row, prompt));
    return run;
  }
  return { create, list, save, load, read, folder, write };
}
export type Store = ReturnType<typeof storage>;
