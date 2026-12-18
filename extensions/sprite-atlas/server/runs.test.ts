import { expect, test } from 'bun:test';
import type { ExtensionServerContext, ExtensionRunJob } from '@cozy-extensions/sdk';
import { createSpriteAtlasContract, type SpriteAtlasRowState } from '../shared/contract';
import { RECIPE_ID } from '../shared/workflow';
import { runService } from './runs';
import { view, type RecordOfRun } from './store';
import type { rowFiles } from './rows';

test('a replacement hides the old strip and retires it only on success', async () => {
  const contract = createSpriteAtlasContract({ presetId: 'platformer-character' });
  const spec = contract.rows[0]!;
  const row: SpriteAtlasRowState = {
    id: spec.id,
    frames: spec.frames,
    status: 'raw_imported',
    promptPath: 'runs/example/prompts/' + spec.id + '.txt',
    layoutGuidePath: 'runs/example/references/layout-guides/' + spec.id + '.png',
    rawPath: 'runs/example/raw/strip.png',
    sourceSha256: 'source',
    normalization: null,
    catalogImageId: 'example.image',
    jobId: 'old-job',
    dispatch: { dispatchId: 'old-dispatch', jobIds: ['old-job'], jobs: [], dispatchedAt: '' },
    blocked: null,
    updatedAt: '',
  };
  const run: RecordOfRun = {
    id: 'example',
    workspaceId: 'default',
    title: 'Example',
    status: 'ready_to_extract',
    createdAt: '',
    updatedAt: '',
    contract,
    paths: {
      runDir: 'runs/example',
      requestPath: 'runs/example/sprite-request.json',
      statusPath: 'runs/example/status.json',
      promptsDir: 'runs/example/prompts',
      layoutGuidesDir: 'runs/example/references/layout-guides',
      rawDir: 'runs/example/raw',
      framesDir: 'runs/example/frames',
      atlasPath: '',
      manifestPath: '',
      qaReportPath: '',
    },
    rows: [row],
    qa: null,
    visualReview: { status: 'pending', acceptedAt: null },
    anchor: { rowId: row.id, sha256: 'source' },
    superseded: [],
  };
  let invalidated: boolean | undefined;
  const store = {
    load: async () => run,
    save: async (_run: RecordOfRun, invalidate = true) => {
      invalidated = invalidate;
    },
  };
  const service = runService(
    { catalog: { image: async () => ({ workspaceId: run.workspaceId, mimeType: 'image/png' }) } } as unknown as ExtensionServerContext,
    store as never,
    {
      async attach(atlas: RecordOfRun, target: SpriteAtlasRowState, catalogImageId: string) {
        Object.assign(target, {
          status: 'raw_imported', rawPath: 'runs/example/raw/new.png', sourceSha256: 'new', catalogImageId,
        });
        atlas.anchor = { rowId: target.id, sha256: 'new' };
      },
    } as ReturnType<typeof rowFiles>,
  );
  const job: ExtensionRunJob = {
    id: 'new-job',
    attempt: 1,
    workspaceId: run.workspaceId,
    recipeId: RECIPE_ID,
    runId: run.id,
    status: 'queued',
    providerId: 'example',
    catalogId: null,
    runItemId: row.id,
    dispatchId: 'new-dispatch',
  };

  await service.runs.onJobsAccepted?.([job]);

  expect(row).toMatchObject({
    status: 'generating',
    rawPath: null,
    sourceSha256: null,
    normalization: null,
    catalogImageId: null,
    jobId: 'new-job',
  });
  expect(invalidated).toBe(true);
  expect(view(run).rows[0]?.hasStrip).toBe(false);
  expect(JSON.stringify(view(run))).not.toContain('example.image');
  expect(run.anchor).toBeNull();

  await service.runs.onJobSettled?.({ ...job, status: 'failed' });
  expect(row).toMatchObject({
    status: 'raw_imported', rawPath: 'runs/example/raw/strip.png',
    sourceSha256: 'source', catalogImageId: 'example.image',
  });
  expect(run.anchor).toEqual({ rowId: row.id, sha256: 'source' });
  expect(view(run).rows[0]?.hasStrip).toBe(true);

  const retry = { ...job, id: 'retry', dispatchId: 'retry-dispatch' };
  const variant = { ...retry, id: 'variant' };
  await service.runs.onJobsAccepted?.([retry, variant]);
  await service.runs.onJobSettled?.({ ...retry, status: 'completed' });
  expect(view(run).rows[0]?.hasStrip).toBe(false);
  await service.runs.onJobSettled?.({ ...variant, status: 'completed', catalogId: 'example.new' });
  expect(row.catalogImageId).toBe('example.new');
  expect(run.anchor).toEqual({ rowId: row.id, sha256: 'new' });
  expect(JSON.stringify(run)).not.toContain('example.image');
});
