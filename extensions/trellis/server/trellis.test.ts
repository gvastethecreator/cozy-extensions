import { expect, test } from 'bun:test';
import { trellis } from '../shared/trellis';

test('one source becomes a prompt-free model request', async () => {
  const input = {
    recipeId: 'cozy.trellis/model', task: null, prompt: '', negativePrompt: null, params: {},
    references: [{ id: 'example-image' }],
  };
  expect(await trellis.buildSpec(input)).toMatchObject({
    task: 'model_generate', prompt: '', references: [{ role: 'input' }],
  });
  expect(() => trellis.buildSpec({ ...input, references: [] })).toThrow('one source');
});
