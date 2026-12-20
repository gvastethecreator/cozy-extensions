import schema from '../schemas/remaster.params.json';
import { expect, test } from 'bun:test';
import { remaster } from '../shared/remaster';

test('restoration edits the first source while reinterpretation uses it as a reference', async () => {
  expect(Object.fromEntries(Object.entries(schema.properties).map(([key, field]) => [key, field.default])))
    .toEqual({
      style: 'Archive Restoration', lighting: 'Preserve Lighting', camera: 'Preserve Detail',
      anatomy: 'Preserve Geometry and Identity', text: 'Keep Original', color: 'Preserve Colors', fidelity: 100,
    });
  const input = {
    recipeId: 'remaster', task: null, prompt: 'Restore this photograph', negativePrompt: null,
    references: [{ id: 'example.source' }, { id: 'example.detail' }],
    params: {
      style: 'Oil Detail', lighting: 'Studio Lighting', camera: 'Texture Enhancement',
      anatomy: 'Fix Hands', text: 'Remove Text', color: 'Natural Colors', fidelity: 80,
    },
  };
  expect(() => remaster.buildSpec({ ...input, references: [] })).toThrow('source image');
  const original = await remaster.buildSpec(input);
  expect(original.task).toBe('image_edit');
  expect(original.prompt).toBe(input.prompt);
  expect(original.references?.map(({ role }) => role)).toEqual(['input', 'reference']);
  expect(original.directives).toMatchObject({
    protocol: 'recipe-provider-directives/v1', recipeId: 'remaster', title: 'Remaster',
  });
  const [objective, goals, control] = original.directives.sections;
  expect(objective.directives[0].value).toContain('Restore and remaster the input image');
  expect(goals.directives).toContainEqual({ label: 'Finish', value: 'Oil Detail' });
  expect(goals.directives.find(({ label }) => label === 'Text')?.value).toContain('Remove text and lettering');
  expect(control.directives[0].value).toContain('80/100. Stay very close to the source');
  const change = (fidelity: number) => remaster.buildSpec({ ...input, params: { ...input.params, fidelity } });
  expect((await change(50)).task).toBe('image_edit');
  const creative = await change(49);
  expect(creative.task).toBe('image_generate');
  const free = await change(0);
  expect(free.task).toBe('image_generate');
  expect(free.directives.sections[2].directives[0].value).toStartWith('0/100.');
  expect(creative.references?.map(({ role }) => role)).toEqual(['reference', 'reference']);
});
