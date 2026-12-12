import { expect, test } from 'bun:test';
import schema from '../schemas/parallax.params.json';
import { parallax } from '../shared/parallax';

test('builds exactly the selected plane and rejects an inconsistent stack before generation', async () => {
  const fields = schema.properties;
  const params = {
    selected: 0, layers: fields.layers.default,
    horizon_y: fields.horizon_y.default, focal_safe_zone: fields.focal_safe_zone.default,
  };
  const input = {
    recipeId: 'parallax-backgrounds', task: null, prompt: 'A sunlit valley', negativePrompt: null,
    references: [{ id: 'example.guide' }], params,
  };
  const base = await parallax.buildSpec(input);
  expect(base.references?.[0].role).toBe('reference');
  expect(base.directives.sections[0].directives.some((d) => d.value.includes('Opaque base'))).toBe(true);
  expect(() => parallax.buildSpec({ ...input, outputBackground: 'transparent' })).toThrow('Turn off');
  const overlay = { ...input, outputBackground: 'transparent' as const, params: { ...params, selected: 2 } };
  expect(() => parallax.buildSpec({ ...overlay, outputBackground: 'auto' })).toThrow('Turn on');
  const result = await parallax.buildSpec(overlay);
  expect(result.task).toBe('image_generate');
  const directions = result.directives.sections[0].directives.map((d) => d.value).join(' ');
  expect(directions).toContain('Only layer 3 of 4');
  expect(directions).toContain('Transparent PNG');
  expect(directions).toContain('seamless horizontal tile');
  for (const key of ['depth', 'parallax_x', 'parallax_y']) {
    const layers = params.layers.map((layer, i) => i === 3 ? { ...layer, [key]: 0 } : layer);
    expect(() => parallax.buildSpec({ ...input, params: { ...params, layers } })).toThrow('increase');
  }
  const outside = { ...params.focal_safe_zone, x: 0.8 };
  expect(() => parallax.buildSpec({ ...input, params: { ...params, focal_safe_zone: outside } })).toThrow('inside');
  expect(() => parallax.buildSpec({ ...input, params: { ...params, selected: 4 } })).toThrow('existing');
});
