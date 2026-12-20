import { expect, test } from 'bun:test';
import { character } from '../shared/character';
import schema from '../schemas/character.params.json';

const defaults = Object.fromEntries(
  Object.entries(schema.properties).map(([key, field]) => [key, field.default]),
);

test('sheet instructions follow the layout, framing, style and attached identity', async () => {
  const input = {
    recipeId: 'character',
    task: null,
    prompt: 'A courier',
    negativePrompt: null,
    params: { ...defaults, hasReference: true },
    references: [],
  };
  const original = await character.buildSpec(input);
  expect(original.directives).toMatchObject({
    protocol: 'recipe-provider-directives/v1', recipeId: 'character', title: 'Character Sheet',
  });
  const identity = { ...input, references: [{ id: 'example.identity' }] };
  const expressions = await character.buildSpec({
    ...identity, params: { ...defaults, layout: 'Expression Sheet' },
  });
  expect(expressions.directives.sections[0].directives[0].value).toContain('2x3 grid');
  expect(expressions.directives.sections[2].directives.at(-1)?.value).toContain("reference image's art style");
  const fallback = await character.buildSpec({
    ...identity, params: { ...defaults, layout: 'unknown', style: 'Cyberpunk Neon' },
  });
  expect(fallback.directives.sections[0].directives[0].value).toContain('turnaround reference sheet');
  expect(fallback.directives.sections[2].directives[1].value).toContain('CYBERPUNK NEON');
  expect(original.task).toBe('image_generate');
  expect(original.directives.sections[1].directives.at(-1)?.label).toBe('Background');
  const cutout = await character.buildSpec({ ...input, outputBackground: 'transparent' });
  expect(cutout.directives.sections[1].directives.some(({ label }) => label === 'Background')).toBe(false);
  expect(original.directives.sections[0].directives[0].value).toContain('turnaround reference sheet');
  expect(original.directives.sections[2].directives).toEqual([
    { label: 'Style Instruction', value: 'Choose one cohesive art style that fits the prompt and keep it identical in every view.' },
  ]);

  const edit = await character.buildSpec({
    ...input,
    task: 'image_edit',
    params: {
      ...defaults,
      layout: 'Dynamic Sheet',
      focus: 'Facial Features',
      shot: 'Knee Up',
      style: 'Concept Art (Digital)',
      hasReference: false,
    },
    references: [{ id: 'example.identity' }, { id: 'example.details' }],
  });
  expect(edit.task).toBe('image_edit');
  expect(edit.references).toEqual([
    { role: 'reference', instruction: 'Identity source for the character on the sheet.' },
    { role: 'reference', instruction: 'Extra detail reference for the same character.' },
  ]);
  const [objective, sheet, art] = edit.directives.sections;
  expect(objective.directives[0].value).toContain('main, full-body dynamic action pose');
  expect(objective.directives[1].value).toContain('The reference image shows the character');
  expect(sheet.directives).toEqual([
    { label: 'Layout', value: 'Dynamic Sheet' },
    { label: 'Shot Framing', value: 'Knee Up. Use this crop for every view.' },
    { label: 'Design Focus', value: 'Give extra detail to Facial Features.' },
  ]);
  expect(objective.directives).toContainEqual({ label: 'Rules', value: 'No text, labels, captions, arrows, or watermarks.' });
  expect(art.directives[0]).toEqual({ label: 'Style', value: 'Concept Art (Digital)' });
  expect(art.directives[1].value).toContain('CONCEPT ART (DIGITAL)');
});
