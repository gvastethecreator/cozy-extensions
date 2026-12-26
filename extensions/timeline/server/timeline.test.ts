import { describe, expect, it } from 'bun:test';
import { createTimelineRecipeParams, getTimelineTimeDeltaValue, timeline } from '../shared/timeline';

describe('timeline recipe', () => {
  it('maps timeline labels into durable recipe params', () => {
    expect(getTimelineTimeDeltaValue('Hours')).toBe('DAY_NIGHT_CYCLE');
    const input = {
      currentRefIndex: 4,
      sequenceIndices: [0, 4],
      sequenceId: 'origin',
      sourceFrameId: 'frame-4',
      direction: 'backward',
      timeDeltaLabel: 'Minutes',
      cameraMode: 'dynamic',
      motionAmount: 'Cinematic',
      lightingMode: 'Evolving',
      isAnchored: true,
    } as const;
    expect(createTimelineRecipeParams(input)).toEqual({
      nextIndex: 3,
      sequenceId: 'origin',
      sourceFrameId: 'frame-4',
      direction: 'backward',
      timeDeltaValue: 'MEDIUM_TERM_PROGRESSION',
      timeDeltaLabel: 'Minutes',
      cameraMode: 'dynamic',
      motionAmount: 'Cinematic',
      lightingMode: 'Evolving',
      isAnchored: true,
    });
    // An existing neighbor means the new frame goes past the end of the sequence.
    expect(createTimelineRecipeParams({ ...input, sequenceIndices: [0, 1, 3, 4] }).nextIndex).toBe(
      -1,
    );
    expect(
      createTimelineRecipeParams({
        ...input,
        direction: 'forward',
        sequenceIndices: [0, 4, 5, 6],
      }).nextIndex,
    ).toBe(7);
    expect(createTimelineRecipeParams({ ...input, currentRefIndex: null }).nextIndex).toBeNull();
  });

  it('keeps the current frame and the identity reference distinct when moving backward', async () => {
    const input = {
      recipeId: 'timeline', task: null, prompt: 'An orange kite', negativePrompt: null,
      references: [{ id: 'example.frame' }, { id: 'example.start', anchor: true }],
      params: {
        nextIndex: 4, direction: 'backward', timeDeltaLabel: 'Minutes', cameraMode: 'dynamic',
        motionAmount: 'High Action', lightingMode: 'Evolving', isAnchored: true,
      },
    };
    const { directives, references } = await timeline.buildSpec(input);
    expect(directives).toMatchObject({
      protocol: 'recipe-provider-directives/v1', recipeId: 'timeline', title: 'Timeline Frame',
    });
    const [objective, continuity] = directives.sections;
    expect(objective.directives[0].value).toContain('the previous frame of the same scene: the same moment seen a few minutes earlier.');
    expect(objective.directives[1].value).toContain('The Anchor image sets identity and style only.');
    expect(continuity.directives[1].value).toContain('The camera may move a little to follow the action.');
    expect(references?.[0].instruction).toContain('current state');
    expect(references?.[1].instruction).toContain('identity and style only');
    const fromIds = await timeline.buildSpec({
      ...input,
      references: input.references.map(({ id }) => ({ id })),
    });
    expect(fromIds.references).toEqual(references);
    expect(() => timeline.buildSpec({ ...input, params: { ...input.params, nextIndex: null } })).toThrow('Wait for the selected frame');
  });
});
