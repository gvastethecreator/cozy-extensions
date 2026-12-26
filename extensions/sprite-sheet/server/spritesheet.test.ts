import manifest from '../extension.json';
import { expect, test } from 'bun:test';
import {
  createSpritesheetCellDirectives,
  getSpritesheetBackgroundDirective,
  getSpritesheetDividerState,
  parseSpritesheetGrid,
  spritesheet,
} from '../shared/spritesheet';
import schema from '../schemas/spritesheet.params.json';

test('the visible sprite grid determines cell order, separation and output fill', async () => {
  expect(parseSpritesheetGrid('1x6 Strip')).toEqual({ gridCols: 6, gridRows: 1 });
  expect(parseSpritesheetGrid('bad')).toEqual({ gridCols: 2, gridRows: 2 });
  expect(getSpritesheetDividerState('Red Lines')).toEqual({
    hasDividers: true, dividerColor: 'RED', cellSeparation: 'VISIBLE_RED_LINES',
  });
  expect(getSpritesheetBackgroundDirective('Custom', '#abc123')).toBe('SOLID_COLOR_#ABC123');
  expect(createSpritesheetCellDirectives({ 9: 'stale', 0: 'idle', 2: 'run', 3: '' }, 4))
    .toEqual(['Cell 1: idle', 'Cell 3: run']);

  expect(manifest.code.contributes.workflows[0].tasks.default).toBe('sprite_sheet');
  expect(schema.properties.grid.enum).toContain('4x2');
  expect(schema.properties.grid.enum).not.toContain('13x13');
  const defaults = Object.fromEntries(Object.entries(schema.properties).map(([key, field]) => [key, field.default]));
  const input = {
    recipeId: 'spritesheet', task: null,
    prompt: 'small fantasy hero idle and run poses, readable game sprite silhouettes',
    negativePrompt: 'text, watermark, cropped limbs, inconsistent character',
    params: { ...defaults, view: 'Side Scroll', style: 'Pixel Art (32-bit)', grid: '4x2',
      background: 'Chroma Green', dividers: 'Blue Lines',
      cellPrompts: { 0: 'idle frame 1', 1: 'idle frame 2', 2: 'run contact', 3: 'run passing' } },
    references: [],
  };
  expect(() => spritesheet.buildSpec({ ...input, params: defaults })).toThrow('source image');
  for (const key of ['style', 'view']) {
    const params = { ...input.params, [key]: defaults[key] };
    expect(() => spritesheet.buildSpec({ ...input, params })).toThrow('source image');
    await spritesheet.buildSpec({ ...input, params, references: [{ id: 'example.source' }] });
  }
  const sheet = await spritesheet.buildSpec(input);
  expect(sheet).toMatchObject({ task: 'sprite_sheet', prompt: input.prompt, negativePrompt: input.negativePrompt });
  expect(sheet.directives).toMatchObject({
    protocol: 'recipe-provider-directives/v1', recipeId: 'spritesheet', title: 'Sprite Sheet',
  });
  const [objective, grid, style, cells] = sheet.directives.sections;
  expect(objective.directives[0].value).toContain('4 columns by 2 rows, 8 equal cells');
  expect(grid.directives[0].value).toBe('Thin blue divider lines between cells.');
  expect(style.directives[2].value).toContain('SOLID_GREEN_#00FF00');
  expect(style.directives[0].value).toBe('Side Scroll');
  expect(cells.directives[0].value)
    .toBe('Cell 1: idle frame 1; Cell 2: idle frame 2; Cell 3: run contact; Cell 4: run passing');
  const transparent = await spritesheet.buildSpec({
    ...input, outputBackground: 'transparent', references: [{ id: 'example.character' }],
  });
  expect(transparent.directives.sections[2].directives[2].value)
    .toBe('NATIVE_TRANSPARENT_ALPHA_NO_PAINTED_CHECKERBOARD');
  expect(input.params.background).toBe('Chroma Green');
});
