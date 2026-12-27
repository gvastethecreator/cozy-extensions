import { nextRunUpdate } from '../../shared/runList';
import { resolveRunInstructions } from '../../shared/server/runInstructions';
import manifest from '../extension.json';
import { lstat, mkdir, readFile, readdir, realpath, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  type AnimationSequenceRun as Run,
  type AnimationSequenceRunView,
  type CreateAnimationSequenceRunRequest,
} from '../shared/contract';

export type RecordOfRun = Run & {
  agentSelection?: import('@cozy-extensions/sdk').RunSelection;
  paused?: boolean;
  resultId?: string;
  superseded?: string[];
};
export const now = () => new Date().toISOString();
export function check(value: unknown, message = 'Unknown sequence or frame.'): asserts value {
  if (!value) throw new ToolError('invalid_sequence', message, 409);
}

function status(run: Run): Run['status'] {
  const has = (state: Run['frames'][number]['status']) =>
    run.frames.some((f) => f.status === state);
  if (has('blocked')) return 'blocked';
  if (run.qa?.ok) return 'qa_passed';
  if (run.exports.some((item) => item.frameCount === run.frames.length)) return 'exported';
  if (run.frames.every((f) => f.status === 'generated')) return 'ready_for_review';
  if (has('generating')) return 'generating';
  if (has('correcting')) return 'correcting';
  return has('generated') ? 'waiting_for_frame' : 'planned';
}

export function view(run: RecordOfRun): AnimationSequenceRunView {
  const { paths, superseded, frames, exports, ...rest } = run;
  return {
    ...rest,
    frames: frames.map(({ promptPath, rawPath, framePath, ...f }) => f),
    exports: exports.map(({ path, ...item }) => ({
      ...item,
      publicUrl: null,
      width: item.width ?? run.contract.dimensions.width,
      height: item.height ?? run.contract.dimensions.height,
      reduced: item.reduced ?? false,
    })),
  };
}

const validId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const state = (id: string) => 'runs/' + id + '/animation-sequence-run.json';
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
    await folder(file.includes('/') ? path.posix.dirname(file) : '');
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
    check(
      run.id === id &&
        run.workspaceId === workspaceId &&
        run.frames.length === run.contract.frameCount &&
        run.frames.length >= 2 &&
        run.frames.length <= 48,
    );
    for (const frame of run.frames) {
      check(/^frame-\d{4}$/.test(frame.id) && run.framePlan.frames[frame.index]?.id === frame.id);
      if (frame.framePath)
        check(
          frame.framePath.startsWith('runs/' + id + '/frames/') &&
            /^[\w-]+\.png$/.test(frame.framePath.slice(('runs/' + id + '/frames/').length)),
        );
    }
    run.paths.runDir = 'runs/' + id;
    return run;
  }
  async function list(workspaceId: string) {
    const runs: AnimationSequenceRunView[] = [];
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
      run.exports = [];
      run.qa = null;
    }
    run.updatedAt = nextRunUpdate(run.updatedAt);
    run.status = status(run);
    await folder('runs/' + run.id, true);
    const file = ctx.storage.file(state(run.id));
    const temp = file + '-' + crypto.randomUUID();
    const json = JSON.stringify(run);
    check(Buffer.byteLength(json) <= 8 * 1024 * 1024, 'Sequence data exceeds the limit.');
    await writeFile(temp, json, { flag: 'wx' });
    await rename(temp, file);
    ctx.events.emit('updated', { workspaceId: run.workspaceId, runId: run.id });
    return view(run);
  }
  async function create(workspaceId: string, input: CreateAnimationSequenceRunRequest) {
    const { resolved, instructionTemplates } = await resolveRunInstructions(
      ctx, input, manifest.code.contributes.workflows[0].instructionFields,
    );
    const contract = createAnimationSequenceContract(resolved);
    check(/^#[0-9a-f]{6}$/i.test(contract.matteColor), 'Choose a six-digit matte color.');
    const id = 'anim-' + crypto.randomUUID();
    const framePlan = createAnimationSequenceFramePlan(contract);
    const createdAt = now();
    const runDir = 'runs/' + id;
    const paths = {
      runDir,
      statusPath: state(id),
      requestPath: runDir + '/request.json',
      framePlanPath: runDir + '/frame-plan.json',
      promptsDir: runDir + '/prompts',
      framesDir: runDir + '/frames',
      rawDir: runDir + '/raw',
      referencesDir: runDir + '/references',
      exportsDir: runDir + '/exports',
      gifPath: runDir + '/exports/animation.gif',
      qaReportPath: runDir + '/qa.json',
    };
    await folder(paths.promptsDir, true);
    const frames = framePlan.frames.map(({ id, index, ordinal }) => ({
      id,
      index,
      ordinal,
      status: 'prompt_ready' as const,
      promptPath: paths.promptsDir + '/' + id + '.txt',
      rawPath: null,
      framePath: null,
      catalogImageId: null,
      jobId: null,
      dispatch: null,
      width: null,
      height: null,
      blocked: null,
      updatedAt: createdAt,
    }));
    await writeFile(ctx.storage.file(paths.requestPath), JSON.stringify({ version: 1, contract }), {
      flag: 'wx',
    });
    await writeFile(ctx.storage.file(paths.framePlanPath), JSON.stringify(framePlan), {
      flag: 'wx',
    });
    for (const frame of frames)
      await writeFile(ctx.storage.file(frame.promptPath), framePlan.frames[frame.index].prompt, {
        flag: 'wx',
      });
    return save({
      id,
      workspaceId,
      title: input.title?.trim().slice(0, 200) || contract.frameCount + '-frame animation',
      createdAt,
      updatedAt: createdAt,
      status: 'planned',
      contract,
      instructionTemplates,
      framePlan,
      paths,
      frames,
      exports: [],
      qa: null,
    });
  }
  return { create, list, save, load, read, folder };
}
export type Store = ReturnType<typeof storage>;
