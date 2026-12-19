import { expect, test } from 'bun:test';
import { perception } from '../shared/perception';

test('portable marks and structured marks describe the same registered mask', async () => {
  const marks = [{ point: [270, 610], mask_hex_color: '#FF0000', label: 'Wing' }];
  const input = {
    recipeId: 'visual-perception', prompt: 'Bird', negativePrompt: '', task: null,
    references: [{ id: 'example.source' }, { id: 'example.side' }],
  };
  const params = { mode: 'segmentation', segmentationVariant: 'referring', targetFocus: 'Wing' };
  const restored = await perception.buildSpec({
    ...input, params: { ...params, annotationsJson: JSON.stringify(marks) },
  });
  expect(restored).toEqual(await perception.buildSpec({
    ...input, params: { ...params, annotations: marks },
  }));
  expect(restored.task).toBe('image_edit');
  expect(restored.references?.map(({ role }) => role)).toEqual(['input', 'reference']);
  expect(JSON.parse(restored.directives.sections[0].directives[2].value)).toEqual(marks);
  expect(restored.quality?.constraints?.[0]).toContain('1:1 pixel alignment');
});
