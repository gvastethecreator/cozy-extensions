import { expect, test } from 'bun:test';
import { createSpriteAtlasContract, requiresIdleAnchor, type SpriteAtlasRunView } from '../shared/contract';
import { canCompose, canReview, prepareRow } from './handoff';

test('uses the saved contract and live idle anchor, and keeps fixture review separate', () => {
  const contract = createSpriteAtlasContract({ presetId: 'platformer-character', cellWidth: 96 });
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
  const request = prepareRow(run, 'run', 'One strip', 2)!;
  expect(request.referenceImageIds).toEqual(['image-idle']);
  expect(request.params).toMatchObject({ cellWidth: 96, aspectRatio: '21:9', runItemId: 'run' });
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
