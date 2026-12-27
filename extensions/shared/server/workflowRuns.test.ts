import { afterEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExtensionImageRequest, ExtensionRunJob, ExtensionServerContext } from '@cozy-extensions/sdk';
import sequence from '../../animation-sequence/server';
import type { AnimationSequenceRunView } from '../../animation-sequence/shared/contract';
import { prepareHandoff } from '../../animation-sequence/ui/handoff';
import atlas from '../../sprite-atlas/server';
import type { SpriteAtlasRunView } from '../../sprite-atlas/shared/contract';
import { prepareRow } from '../../sprite-atlas/ui/handoff';

const workspaceId = 'studio';
const roots: string[] = [];
afterEach(async () => {
  for (const dir of roots.splice(0)) await rm(dir, { recursive: true, force: true });
});

// Only the host services are simulated. The servers read and write their own run folders.
async function fixture() {
  const dir = await mkdtemp(path.join(tmpdir(), 'workflow-'));
  roots.push(dir);
  const file = (name: string) => path.join(dir, name);
  const jobs: ExtensionRunJob[] = [];
  const captured: string[] = [];
  const sizes = new Map<string, { width: number; height: number }>();
  // Return file headers for the extension's QA checks. Studio tests the image codecs.
  async function process(input: ExtensionImageRequest) {
    const gif = input.op === 'encode' && input.format === 'gif';
    let size;
    if (gif) {
      const first = input.frames[0].source;
      if ('file' in first) {
        const png = await readFile(file(first.file));
        size = { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
      }
    } else if ((input.op === 'encode' && 'source' in input) || input.op === 'copy') {
      if ('imageId' in input.source) size = sizes.get(input.source.imageId);
      else if ('rgba' in input.source) size = input.source;
    } else if (input.op === 'crop') size = input.region;
    else if (input.op === 'resize') size = input;
    else if (input.op === 'readRgba' && input.region)
      return { rgba: new Uint8Array(input.region.width * input.region.height * 4) };
    else if (input.op === 'composite' && 'columns' in input)
      size = { width: input.columns * input.cellWidth, height: Math.ceil(input.sources.length / input.columns) * input.cellHeight };
    if (!size) throw new Error('Unexpected image request: ' + input.op);
    const { width, height } = size;
    const bytes = Buffer.alloc(24);
    if (gif) {
      bytes.write('GIF89a');
      bytes.writeUInt16LE(width, 6);
      bytes.writeUInt16LE(height, 8);
      bytes[23] = 59;
    } else {
      bytes.write('PNG', 1);
      bytes.writeUInt32BE(width, 16);
      bytes.writeUInt32BE(height, 20);
    }
    const name = 'image-' + crypto.randomUUID() + (gif ? '.gif' : '.png');
    await writeFile(file(name), bytes);
    return { file: name, width, height, bytes: bytes.length, mimeType: gif ? 'image/gif' : 'image/png',
      sha256: createHash('sha256').update(bytes).digest('hex') };
  }
  const ctx = {
    storage: { dir, file },
    wildcards: {
      resolve: async (text: string) => ({
        issues: [],
        results: [{ text: text.replace('{red|blue}', 'red'), picks: [{ value: 'red' }] }],
      }),
    },
    catalog: {
      workspaces: async () => [{ id: workspaceId }, { id: 'other' }],
      image: async (id: string) => sizes.has(id) ? { workspaceId, mimeType: 'image/png' } : null,
    },
    events: { emit() {} },
    images: { process },
    jobs: { list: async () => ({ jobs }) },
    outputs: { capture: async (output: { file: string }) => captured.push(output.file) },
  } as unknown as ExtensionServerContext;
  return { ctx, jobs, sizes, captured, file };
}

async function open(define: typeof sequence, ctx: ExtensionServerContext) {
  const server = await define(ctx);
  const recipeId = define === sequence ? 'animation-sequence' : 'sprite-atlas';
  const workflow = server.workflows![recipeId];
  const capture = server.tools![define === sequence ? 'animation_capture' : 'atlas_capture'];
  const request = async (route: string, body?: object, workspace = workspaceId) =>
    server.routes!.fetch(new Request('http://example.test/runs' + route + '?workspaceId=' + workspace,
      body && { method: 'POST', body: JSON.stringify(body) }));
  async function json(route: string, body?: object) {
    const response = await request(route, body);
    if (!response.ok) throw new Error(route + ': ' + await response.text());
    return response.json();
  }
  return { recipeId, runs: workflow.runs!, request, json, capture };
}

test('sequence validates handoffs, recovers siblings and binds capture to a current export', async () => {
  const { ctx, sizes, jobs, captured } = await fixture();
  const { recipeId, runs, request, json } = await open(sequence, ctx);
  const run: AnimationSequenceRunView = await json('', { prompt: 'A lantern pulses', identityAnchor: '{red|blue} lantern', frameCount: 2 });
  const base = '/' + run.id;
  const [first, last] = run.frames;
  const listed = await runs.operate!({ action: 'list', workspaceId });
  expect(listed.runs?.map((entry) => entry.runId)).toContain(run.id);
  const saved = await runs.operate!({ action: 'status', workspaceId, runId: run.id });
  expect(saved.steps[1].dependsOn).toEqual([first.id]);
  expect(saved.handoff?.params.runItemId).toBe(first.id);
  expect(run).not.toHaveProperty('paths');
  expect(first).not.toHaveProperty('promptPath');
  expect((await request(base, undefined, 'other')).status).toBe(409);
  expect(await json(base + '/frames/' + first.id + '/prompt')).toMatchObject({ frameId: first.id });
  expect((await request(base + '/export-gif', { force: true })).status).toBe(409);
  const { params } = prepareHandoff(run, run.framePlan.frames[0], 'A lantern pulses', false)!;
  const scope = { workspaceId, recipeId, runId: run.id, providerId: null };
  const dispatch = { ...scope, task: 'image_generate' as const, params };
  expect(await runs.validateDispatch(dispatch)).toBeNull();
  expect(await runs.validateDispatch({ ...dispatch, runId: 'missing' })).toBeString();
  expect(await runs.validateDispatch({ ...dispatch, params: { ...params, frameId: last.id } })).toBeString();
  const job: ExtensionRunJob = { ...scope, id: 'first', runItemId: first.id, attempt: 1,
    status: 'queued', dispatchId: params.dispatchId, catalogId: null };
  const sibling = { ...job, id: 'second' };
  await runs.onJobsAccepted([job, sibling]);
  await runs.onJobsAccepted([job, sibling]);
  await runs.onJobSettled({ ...job, status: 'failed' });
  expect((await json(base)).frames[0]).toMatchObject({ status: 'generating', dispatch: { jobIds: ['first', 'second'] } });
  await runs.onJobSettled({ ...sibling, status: 'failed' });
  expect((await json(base)).frames[0].status).toBe('blocked');
  await runs.onJobsAccepted([{ ...job, attempt: 2 }, { ...sibling, attempt: 2 }]);
  expect(await runs.onJobSettled({ ...job, status: 'failed' })).toBe(false);
  sizes.set('wide', { width: 120, height: 32 });
  sizes.set('square', run.contract.dimensions);
  await runs.onJobSettled({ ...job, attempt: 2, status: 'completed', catalogId: 'wide' });
  expect((await json(base)).frames[0].blocked.reasonKind).toBe('geometry_mismatch');
  jobs.push({ ...sibling, attempt: 2, status: 'completed', catalogId: 'square' });
  const restarted = await open(sequence, ctx);
  const recovered = await restarted.json(base + '/reconcile', {});
  expect(recovered.instructionTemplates).toEqual({ identityAnchor: '{red|blue} lantern' });
  expect(recovered.framePlan.frames.map((frame: { prompt: string }) => frame.prompt)).toEqual([
    expect.stringContaining('red lantern'), expect.stringContaining('red lantern'),
  ]);
  expect(prepareHandoff(recovered, recovered.framePlan.frames[0], 'Fix the glow', true)?.params.identityAnchor)
    .toBe('red lantern');
  expect(recovered.frames[0]).toMatchObject({ status: 'generated', catalogImageId: 'square' });
  const next = prepareHandoff(recovered, recovered.framePlan.frames[1], 'A glow', false)!;
  expect(await runs.validateDispatch({ ...dispatch, params: next.params })).toBeNull();
  expect(await runs.validateDispatch({
    ...dispatch, params: { ...next.params, dispatchId: params.dispatchId },
  })).toBeString();
  expect((await request(base + '/export-gif', {})).status).toBe(409);
  expect(await json(base + '/export-gif', { force: true })).toMatchObject({
    run: { status: 'waiting_for_frame' }, export: { frameCount: 1 },
  });
  const correction = { ...job, id: 'edit', correctionMode: true, dispatchId: 'edit' };
  await restarted.runs.onJobsAccepted([correction]);
  expect((await json(base)).frames[0]).toMatchObject({ status: 'correcting', catalogImageId: 'square' });
  const attach = { frameId: first.id, catalogImageId: 'square' };
  expect((await request(base + '/attach-frame', { ...attach, catalogImageId: 'foreign' })).status).toBe(409);
  await restarted.json(base + '/attach-frame', attach);
  expect(await restarted.runs.onJobSettled({ ...correction, status: 'completed', catalogId: 'wide' })).toBe(false);
  jobs.push({ ...job, runItemId: last.id, id: 'last', dispatchId: 'last', status: 'completed', catalogId: 'square' });
  expect((await restarted.json(base + '/reconcile', {})).status).toBe('ready_for_review');
  const variants = ['left', 'right'].map((id) => ({
    ...job, id, dispatchId: 'alternates', runItemId: last.id,
  }));
  await restarted.runs.onJobsAccepted(variants);
  await Promise.all(variants.map((variant, i) => restarted.runs.onJobSettled({
    ...variant, status: 'completed', catalogId: i ? 'wide' : 'square',
  })));
  expect((await json(base)).frames[1]).toMatchObject({ status: 'generated', catalogImageId: 'square' });
  const result = await restarted.json(base + '/export-gif', { fps: 10, loop: false });
  expect(result.export).toMatchObject({ frameCount: 2, fps: 10, loop: false });
  expect(result.export).not.toHaveProperty('path');
  expect((await request(base + '/files/gif')).headers.get('content-type')).toBe('image/gif');
  expect((await json(base + '/qa', {})).qa.ok).toBe(true);
  const offer = { operation: 'outputs.capture', file: result.file, jobId: sibling.id };
  await expect(restarted.capture({ ...offer, jobId: 'wrong' })).rejects.toThrow();
  await restarted.capture(offer);
  await restarted.json(base + '/attach-frame', attach);
  await expect(restarted.capture(offer)).rejects.toThrow();
  expect(captured).toEqual([result.file]);
});

test('atlas validates rows and anchors, recovers a missed dispatch and invalidates stale captures', async () => {
  const { ctx, jobs, sizes, captured, file } = await fixture();
  const { recipeId, runs, json, request } = await open(atlas, ctx);
  const settings = {
    presetId: 'platformer-character',
    cellWidth: 16,
    cellHeight: 16,
    variantsPerRow: 2,
  };
  const preview = await runs.operate!({ action: 'plan', workspaceId, settings });
  expect(preview.steps[0].images).toBe(2);
  const started = await runs.operate!({ action: 'start', workspaceId, settings });
  const base = '/' + started.runId;
  const run: SpriteAtlasRunView = await json(base);
  const [idle, next] = run.rows;
  expect(preview.steps[1].dependsOn).toEqual([idle.id]);
  const saved = await runs.operate!({ action: 'status', workspaceId, runId: run.id });
  expect(saved.steps[0].images).toBe(2);
  expect(saved.handoff?.params.runItemId).toBe(idle.id);
  await expect(
    runs.operate!({ action: 'plan', workspaceId, settings: { presetId: 'custom-atlas' } }),
  ).rejects.toThrow('This preset has no rows');
  expect(run).not.toHaveProperty('paths');
  expect((await request(base, undefined, 'other')).status).toBe(409);
  expect((await json(base + '/rows/idle/prompt')).prompt).toStartWith('Row: idle\nAction: idle');
  expect((await request(base + '/files/layout-guide/idle')).ok).toBe(true);
  expect((await request(base + '/visual-review', {})).status).toBe(409);
  expect((await request(base + '/compose', {})).status).toBe(409);
  expect(await json(base + '/compose-fixture', {})).toMatchObject({ hasFixture: true, hasAtlas: false });
  expect((await json(base + '/qa', {})).qa.ok).toBe(false);
  const { params } = prepareRow(run, idle.id, 'A fox', 1)!;
  const scope = { workspaceId, recipeId, runId: run.id, providerId: null };
  const dispatch = { ...scope, task: 'sprite_sheet' as const, params };
  expect(await runs.validateDispatch(dispatch)).toBeNull();
  expect(await runs.validateDispatch({ ...dispatch, runId: 'missing' })).toBeString();
  expect(await runs.validateDispatch({ ...dispatch, params: { ...params, rowId: 'missing' } })).toBeString();
  expect(await runs.validateDispatch({ ...dispatch, params: { ...params, cellWidth: 32 } })).toBeString();
  const walk = { ...dispatch, params: { ...params, runItemId: next.id, rowId: next.id, dispatchId: 'walk' } };
  expect(await runs.validateDispatch(walk)).toBeString();
  const job: ExtensionRunJob = { ...scope, id: 'idle', runItemId: idle.id, attempt: 1,
    dispatchId: params.dispatchId, status: 'completed', catalogId: 'tiny' };
  sizes.set('tiny', { width: 4, height: 4 });
  sizes.set('large', { width: idle.frames * 32, height: 32 });
  jobs.push(job, { ...job, id: 'variant', status: 'running', catalogId: null });
  const restarted = await open(atlas, ctx);
  expect((await restarted.json(base + '/reconcile', {})).rows[0].blocked.reasonKind).toBe('geometry_mismatch');
  jobs[1] = { ...job, id: 'variant', catalogId: 'large' };
  const recovered = await restarted.json(base + '/reconcile', {});
  expect(recovered.rows[0]).toMatchObject({ hasStrip: true, catalogImageId: 'large',
    normalization: { normalized: true, fit: 'scale', kernel: 'nearest' } });
  expect(recovered.rows[0].normalization).not.toHaveProperty('sourcePath');
  expect(await restarted.runs.validateDispatch(walk)).toBeNull();
  expect(await restarted.runs.onJobSettled({ ...job, dispatchId: 'obsolete' })).toBe(false);
  const queued = { ...job, id: 'walk', dispatchId: 'walk', runItemId: next.id, status: 'queued' as const, catalogId: null };
  const sibling = { ...queued, id: 'walk-again' };
  await restarted.runs.onJobsAccepted([queued, sibling]);
  await restarted.runs.onJobSettled({ ...queued, status: 'failed' });
  expect((await json(base)).rows[1].status).toBe('generating');
  await restarted.runs.onJobSettled({ ...sibling, status: 'needs_review' });
  expect((await json(base)).rows[1].blocked.reasonKind).toBe('runner_failed');
  await restarted.runs.onJobsAccepted([{ ...queued, attempt: 2 }]);
  expect((await json(base)).rows[1].status).toBe('generating');
  for (const row of run.rows.slice(1)) {
    sizes.set(row.id, { width: row.frames * 16, height: 16 });
    await restarted.json(base + '/import-row', { rowId: row.id, catalogImageId: row.id });
  }
  expect(await restarted.runs.onJobSettled({
    ...queued, attempt: 2, status: 'completed', catalogId: 'tiny',
  })).toBe(false);
  const result = await restarted.json(base + '/compose', {});
  expect(result.run).toMatchObject({ status: 'composed', hasAtlas: true });
  const manifest = await json(base + '/files/manifest');
  expect(manifest.atlas).toEqual({ file: 'atlas.png', width: 128, height: run.rows.length * 16 });
  expect(manifest.frame_layout[0]).toMatchObject({ id: 'idle', normalized: true, kernel: 'nearest' });
  expect(manifest.frame_layout[1].frames[1]).toMatchObject({ x: 16, y: 16, width: 16, height: 16 });
  expect(manifest.frame_layout.at(-1).loop).toBe(false);
  expect((await request(base + '/files/frame/idle/0')).ok).toBe(true);
  expect((await request(base + '/files/frame/idle/' + idle.frames)).status).toBe(409);
  expect((await json(base + '/qa', {})).qa.ok).toBe(true);
  expect((await request(base + '/visual-review', { compositionId: 'older' })).status).toBe(409);
  const { compositionId } = await json(base);
  expect((await json(base + '/visual-review', { compositionId })).visualReview.status).toBe('accepted');
  const offer = { operation: 'outputs.capture', file: result.file, jobId: result.jobId };
  await expect(restarted.capture({ ...offer, file: 'other.png' })).rejects.toThrow();
  await restarted.capture(offer);
  const stored = JSON.parse(await readFile(file('runs/' + run.id + '/status.json'), 'utf8'));
  await writeFile(file(stored.rows[0].normalization.sourcePath), 'changed');
  expect((await json(base + '/qa', {})).qa.ok).toBe(false);
  expect((await request(base + '/compose', {})).status).toBe(409);
  await restarted.json(base + '/import-row', { rowId: idle.id, catalogImageId: 'large' });
  await expect(restarted.capture(offer)).rejects.toThrow();
  expect(captured).toEqual([result.file]);
});

test('irregular items cannot compose and tile outputs keep their repeat previews', async () => {
  const { ctx, sizes } = await fixture();
  const { request, json } = await open(atlas, ctx);
  const empty = await json('', { presetId: 'custom-atlas' });
  expect((await request('/' + empty.id + '/compose', {})).status).toBe(409);
  for (const presetId of ['tileset-topdown', 'texture-pack']) {
    const run: SpriteAtlasRunView = await json('', { presetId, cellWidth: 16, cellHeight: 16 });
    const base = '/' + run.id;
    for (const row of run.rows) {
      sizes.set(row.id, { width: row.frames * 16, height: 16 });
      await json(base + '/import-row', { rowId: row.id, catalogImageId: row.id });
    }
    expect((await json(base + '/compose', {})).jobId).toBeNull();
    expect((await json(base + '/qa', {})).qa.ok).toBe(true);
    expect((await request(base + '/files/repeat/' + run.rows[0].id)).ok).toBe(true);
  }
});
