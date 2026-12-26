import { expect, test } from 'bun:test';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  type AnimationSequenceRunView,
} from '../shared/contract';
import { buildSpec, RECIPE_ID, selectFrame } from '../shared/workflow';
import { frameInput, prepareHandoff } from './handoff';

test('restores a valid selection and sends only earlier references with a fresh dispatch per handoff', async () => {
  const contract = createAnimationSequenceContract({
    frameCount: 5,
    variantsPerFrame: 3,
    method: 'recursive',
  });
  const framePlan = createAnimationSequenceFramePlan(contract);
  const frame = selectFrame(framePlan, 'frame-0003');
  expect(frame.index).toBe(2);
  expect(selectFrame(framePlan, undefined, 2)).toBe(frame);
  expect(selectFrame(framePlan, 'frame-9999', 2)).toBe(frame);
  expect(selectFrame(framePlan, frame.id, 0)).toBe(frame);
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
  const reviewed = frameInput(run, middle, middle.prompt);
  expect(reviewed.prompt).toBe(contract.prompt);
  expect(prepareHandoff(run, middle, middle.prompt, false)?.prompt).toBe(reviewed.prompt);
  const initial = prepareHandoff(run, middle, 'Motion', false)!;
  expect(initial.referenceImageIds).toEqual(['image-0', 'image-4']);
  expect(initial.variants).toBe(3);
  expect(initial.outputBackground).toBe('workflow');
  expect(initial.params.background).toBe('preserve');
  const solid = { ...contract, background: 'solid' as const, matteColor: '#d0c0a0' };
  expect(prepareHandoff({ ...run, contract: solid }, middle, 'Motion', false)).toMatchObject({
    outputBackground: 'workflow',
    params: { background: 'solid', matteColor: solid.matteColor },
  });
  const edit = prepareHandoff(
    { ...run, contract: { ...contract, background: 'transparent' } },
    middle,
    'Motion',
    true,
  )!;
  expect(edit.outputBackground).toBe('transparent');
  expect(edit.referenceImageIds).toEqual(['image-2', 'image-0', 'image-4']);
  expect(edit.params).toMatchObject({
    runId: run.id,
    runItemId: frame.id,
    frameId: frame.id,
    task: 'image_edit',
    correctionMode: true,
    background: 'transparent',
  });
  expect(initial.params.dispatchId).not.toBe(edit.params.dispatchId);
  const correction = await buildSpec({
    recipeId: RECIPE_ID, task: null, prompt: edit.prompt, negativePrompt: null, params: edit.params,
    references: edit.referenceImageIds.map((id) => ({ id })),
  });
  expect(correction.task).toBe('image_edit');
  expect(correction.prompt).toBe('Motion');
  expect(correction.directives.sections[0].directives[0].value).toContain('Correct frame 3 of 5');
  run.frames[2].catalogImageId = null;
  expect(prepareHandoff(run, middle, 'Motion', true)).toBeNull();
  run.frames[0].catalogImageId = null;
  expect(prepareHandoff(run, middle, 'Motion', false)).toBeNull();
});

test('walk plans keys ahead of playback and brackets transitions with earlier drawing steps', () => {
  const contract = createAnimationSequenceContract({
    motionPreset: 'sideview-walk',
    frameCount: 9,
    fps: 11,
    cyclic: false,
  });
  const plan = createAnimationSequenceFramePlan(contract);
  expect([contract.frameCount, contract.fps, contract.cyclic]).toEqual([6, 6, true]);
  expect(plan.generationOrder.map((id) => selectFrame(plan, id).ordinal)).toEqual([1, 6, 4, 2, 3, 5]);
  expect(plan.frames.filter((f) => f.isKeyframe).map((f) => f.ordinal)).toEqual([1, 4, 6]);
  const third = plan.frames[2];
  expect(third.referenceFrameIds).toEqual([plan.frames[0].id, plan.frames[1].id, plan.frames[3].id]);
  expect(plan.frames[3].prompt).toContain('Right heel ahead');
});
