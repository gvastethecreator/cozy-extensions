import { expect, test } from 'bun:test';
import {
  createRowPrompt,
  createSpriteAtlasContract,
  createSpriteAtlasContractParams,
  motionInstruction,
  requiresIdleAnchor,
  type SpriteAtlasRunView,
} from '../shared/contract';
import { atlasForOutput, buildSpec, RECIPE_ID } from '../shared/workflow';
import { canCompose, canReview, prepareRow, rowInput } from './handoff';

test('uses the saved contract and live idle anchor, and keeps fixture review separate', async () => {
  const contract = createSpriteAtlasContract({
    presetId: 'platformer-character',
    cellWidth: 96,
    rows: {},
    formats: 'webp, png',
  });
  expect(contract.formats).toEqual(['webp', 'png']);
  expect(createSpriteAtlasContract({ stylePreset: 'Ink on paper' })).toMatchObject({
    stylePreset: 'custom', customStyle: 'Ink on paper',
  });
  const run: SpriteAtlasRunView = {
    id: 'example.run',
    workspaceId: 'fixture',
    contract,
    title: 'Example',
    createdAt: '',
    updatedAt: '',
    status: 'ready_to_extract',
    anchor: { rowId: 'idle', sha256: 'source' },
    hasAtlas: false,
    compositionId: null,
    hasFixture: true,
    visualReview: { status: 'pending', acceptedAt: null },
    qa: null,
    rows: contract.rows.map(({ id, frames }) => ({
      id,
      frames,
      status: 'raw_imported',
      hasStrip: true,
      hasRepeat: false,
      catalogImageId: 'image-' + id,
      normalization: null,
      sourceSha256: 'source',
      jobId: null,
      dispatch: null,
      blocked: null,
      updatedAt: '',
    })),
  };
  expect(canCompose(run)).toBe(true);
  expect(canReview(run)).toBe(false);
  const planned = { ...run, basePrompt: 'Robot' };
  const row = run.rows.find((item) => item.id === 'run')!;
  const saved = createRowPrompt(run.id, contract, row, planned.basePrompt);
  const reviewed = rowInput(planned, row, saved);
  expect(reviewed.prompt).toBe('Robot');
  expect(prepareRow(planned, row.id, saved, 2)?.prompt).toBe(reviewed.prompt);
  const request = prepareRow(run, 'run', 'One strip', 2)!;
  expect(request.referenceImageIds).toEqual(['image-idle']);
  expect(request.outputBackground).toBe('transparent');
  expect(request.params).toMatchObject({
    runId: run.id, rowId: 'run', runItemId: 'run', cellWidth: 96, aspectRatio: '21:9', formats: ['webp', 'png'],
  });
  expect(request.params).not.toHaveProperty('rows');
  expect(createSpriteAtlasContract(request.params)).toEqual(contract);
  expect(request.params.background).toBe('transparent');
  const keyed: SpriteAtlasRunView = { ...run, contract: { ...contract, backgroundRemoval: 'chroma' } };
  const keyRow = prepareRow(keyed, 'idle', 'Idle', 1)!;
  expect(keyRow.outputBackground).toBe('workflow');
  expect(keyRow.params).toMatchObject({ background: 'opaque', backgroundRemoval: 'chroma', transparent: true });
  const plain = atlasForOutput(keyRow.params, 'auto');
  expect(plain.transparent).toBe(false);
  expect(prepareRow({ ...run, contract: plain }, 'idle', 'Idle', 1)).toMatchObject({
    outputBackground: 'workflow', params: { background: 'preserve', transparent: false },
  });
  const input = {
    recipeId: RECIPE_ID, task: null, prompt: 'Idle', negativePrompt: null, params: keyRow.params, references: [],
  };
  const matte = await buildSpec({ ...input, outputBackground: 'opaque' });
  expect(matte.quality?.color).toBe(contract.chromaKey);
  const alpha = await buildSpec({ ...input, outputBackground: 'transparent' });
  expect(alpha.quality?.color).toBeUndefined();
  expect(JSON.stringify(alpha.directives)).toContain('Native transparency.');
  expect(prepareRow(run, 'idle', 'Idle', 1)?.referenceImageIds).toEqual([]);
  run.rows[0].sourceSha256 = 'different';
  expect(prepareRow(run, 'run', 'One strip', 2)).toBeNull();
  run.anchor = null;
  expect(prepareRow(run, 'run', 'One strip', 2)).toBeNull();
  const directional = createSpriteAtlasContract({ presetId: 'topdown-character' });
  expect(requiresIdleAnchor(directional, 'idle-left')).toBe(false);
  expect(requiresIdleAnchor(directional, 'walk-left')).toBe(true);
  expect(requiresIdleAnchor({ ...contract, rows: contract.rows.slice(1) }, 'run')).toBe(false);
  expect(requiresIdleAnchor(createSpriteAtlasContract({ presetId: 'texture-pack' }), 'stone')).toBe(false);
});

test('stores motion by temporal row and requests chronological cells in the original view', () => {
  const presetId = 'topdown-character';
  const base = createSpriteAtlasContract({ presetId });
  const input = base.rows.map((r) => (r.id === 'walk-down' ? 'sideview-walk' : 'free'));
  const stored = createSpriteAtlasContract({ presetId, motionByRow: input });
  const rebuilt = createSpriteAtlasContract(createSpriteAtlasContractParams(stored));
  expect(rebuilt).toEqual(stored);
  const row = rebuilt.rows.find((r) => r.id === 'walk-down')!;
  expect(row).toMatchObject({ motionPreset: 'sideview-walk', frames: 6, fps: 6, loop: true });
  const prompt = motionInstruction(row, rebuilt.camera);
  expect(prompt).toContain('topdown camera, facing down');
  expect(prompt).toMatch(/1\. Left heel.*2\. Load.*3\. Lift.*4\. Right heel/);
  expect(createSpriteAtlasContractParams(base)).not.toHaveProperty('motionByRow');
  expect(createSpriteAtlasContract({ presetId: 'texture-pack', motionByRow: input })).toEqual(
    createSpriteAtlasContract({ presetId: 'texture-pack' }),
  );
});
