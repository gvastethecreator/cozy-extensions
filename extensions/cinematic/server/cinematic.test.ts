import manifest from '../extension.json';
import { expect, test } from 'bun:test';
import { SAMPLE, splitShots } from '../ui/storyboard';
import {
  cinematic,
  createCinematicFrameDirectives,
  createCinematicLayoutInstruction,
  getCinematicGrid,
} from '../shared/cinematic';

test('a storyboard uses only visible shots and scales the panel shape to the sheet', async () => {
  expect(createCinematicLayoutInstruction(6, 2, 3)).toBe('Create a 6-frame storyboard grid (2 rows by 3 columns).');
  expect(createCinematicFrameDirectives({ 6: 'Wide', 0: 'Wide', 1: 'Auto', 2: 'Close-Up' }, 3))
    .toEqual(['Frame 1: Wide Shot', 'Frame 3: Close-Up Shot']);
  const { trackedAction } = manifest.code.contributes.workflows[0].composer;
  expect(trackedAction.en).toMatchObject({ single: 'Generate board', many: 'Generate boards', edit: 'Write' });
  expect(trackedAction.es.single).toBe('Generar guion');
  const picks = Object.fromEntries(SAMPLE.map((shot, index) => [index, shot]));
  const { visible, hidden } = splitShots({ ...picks, 8: 'Close-Up' }, 3);
  expect(visible).toEqual({ 0: 'Extreme Wide', 1: 'Full', 2: 'Medium' });
  expect(splitShots({ ...hidden, ...visible }, 9).visible).toEqual({ ...picks, 8: 'Close-Up' });
  expect(getCinematicGrid(9, 16 / 9)).toEqual({ rows: 3, cols: 3 });
  // Both six-scene arrangements are valid at 16:9. Reopening the job must keep its panel order.
  const saved = { rows: 2, cols: 3 };
  expect(getCinematicGrid(6, 16 / 9, saved)).toEqual(saved);
  expect(getCinematicGrid(9, 16 / 9, saved)).toEqual({ rows: 3, cols: 3 });
  expect(getCinematicGrid(3, 9 / 16)).toEqual({ rows: 3, cols: 1 });
  const input = {
    recipeId: 'cinematic', task: null, prompt: 'Courier', negativePrompt: null,
    references: [{ id: 'example.reference' }],
    params: {
      frames: 6,
      ...saved,
      frameShots: { 0: 'Wide', 1: 'Close-Up', 7: 'Over the Shoulder' },
      genre: 'Noir', tone: 'High Contrast', lighting: 'Practical', movement: 'Static Tripod',
      lens: '50mm Portrait', time: 'Auto-Detect', weather: 'Auto-Detect',
    },
  };
  const spec = await cinematic.buildSpec({
    ...input,
    params: { ...input.params, aspectRatio: '16:9' },
  });
  expect(spec.directives).toMatchObject({
    protocol: 'recipe-provider-directives/v1', recipeId: 'cinematic', title: 'Cinematic Storyboard',
  });
  const [, layout, direction] = spec.directives.sections;
  expect(layout.directives[0].value).toContain('Create a 6-frame storyboard grid');
  expect(layout.directives[2].value).toBe('Each panel is about 1.19:1 (landscape).');
  expect(layout.directives[3].value).toBe('Frame 1: Wide Shot; Frame 2: Close-Up Shot');
  expect(direction.directives).toContainEqual({ label: 'Genre', value: 'Noir' });
  expect(direction.directives.some(({ value }) => value === 'Auto-Detect')).toBe(false);
  expect(spec.references?.[0].instruction).toBe(
    'Cast, setting, and look reference for every panel.',
  );
  const partial = await cinematic.buildSpec({
    ...input,
    params: { ...input.params, rows: 3, cols: 3 },
  });
  const board = partial.directives.sections[1].directives;
  expect(board[0].value).toContain('3 rows by 2 columns');
  expect(board.some(({ label }) => label === 'Sheet Aspect Ratio')).toBe(false);
});
