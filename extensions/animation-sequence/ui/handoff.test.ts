import { expect, test } from 'bun:test';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  type AnimationSequenceRunView,
} from '../shared/contract';
import { prepareHandoff, selectFrame } from './handoff';

test('restores a valid selection and sends only earlier references with a fresh dispatch per handoff', () => {
  const contract = createAnimationSequenceContract({
    frameCount: 5,
    variantsPerFrame: 3,
    method: 'recursive',
  });
  const framePlan = createAnimationSequenceFramePlan(contract);
  const frame = selectFrame(framePlan, 'frame-0003');
  expect(frame.index).toBe(2);
  expect(selectFrame(framePlan, 'frame-9999').index).toBe(0);
  const run: AnimationSequenceRunView = {
    id: 'example.run',
    workspaceId: 'example',
    title: 'Motion',
    createdAt: '',
    updatedAt: '',
    status: 'planned',
    contract,
    framePlan,
    qa: null,
    exports: [],
    frames: framePlan.frames.map(({ id, index, ordinal }) => ({
      id,
      index,
      ordinal,
      status: 'generated',
      catalogImageId: 'image-' + index,
      jobId: null,
      dispatch: null,
      width: null,
      height: null,
      blocked: null,
      updatedAt: '',
    })),
  };
  const middle = { ...frame, referenceFrameIds: [...frame.referenceFrameIds, framePlan.frames[1].id] };
  const initial = prepareHandoff(run, middle, 'Motion', false)!;
  expect(initial.referenceImageIds).toEqual(['image-0', 'image-4']);
  expect(initial.variants).toBe(3);
  const edit = prepareHandoff(run, middle, 'Motion', true)!;
  expect(edit.referenceImageIds).toEqual(['image-2', 'image-0', 'image-4']);
  expect(edit.params).toMatchObject({
    runId: run.id,
    runItemId: frame.id,
    frameId: frame.id,
    task: 'image_edit',
    correctionMode: true,
  });
  expect(initial.params.dispatchId).not.toBe(edit.params.dispatchId);
  run.frames[2].catalogImageId = null;
  expect(prepareHandoff(run, middle, 'Motion', true)).toBeNull();
  run.frames[0].catalogImageId = null;
  expect(prepareHandoff(run, middle, 'Motion', false)).toBeNull();
});
