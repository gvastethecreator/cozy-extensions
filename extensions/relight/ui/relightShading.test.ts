import { describe, expect, it } from 'bun:test';
import {
  buildRelightPrompt,
  normalizeRelightParams,
  relightNoteFromPrompt,
  withRelightNote,
} from '../shared/light';
import { editRequest } from './edit';
import { relight } from '../shared/workflow';
import { normalsFromDepth, shadeRelight } from './relightShading';

describe('relight shading', () => {
  it('brightens the side that faces the light and tints it with the light color', () => {
    const width = 21;
    const height = 21;
    // A dome: nearest at the center, so its left half faces left.
    const depth = new Float32Array(width * height);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1)
        depth[y * width + x] = Math.max(0, 1 - Math.hypot(x - 10, y - 10) / 10);
    const rgba = new Uint8ClampedArray(width * height * 4).fill(128);
    const light = normalizeRelightParams({
      preset: 'custom',
      lightX: -1,
      lightY: 0,
      color: '#4080ff',
      softness: 'hard',
      intensity: 'high',
    });

    for (const normals of [
      normalsFromDepth(depth, width, height),
      normalsFromDepth(null, width, height),
    ]) {
      const out = shadeRelight({ rgba, width, height, normals, light });
      const at = (x: number, channel: number) => out[(10 * width + x) * 4 + channel];
      expect(at(4, 2)).toBeGreaterThan(at(16, 2));
      expect(at(4, 2)).toBeGreaterThan(at(4, 0));
    }

    // The prompt says the direction and color in words, never the preview's numbers alone.
    const prompt = buildRelightPrompt(light);
    expect(prompt).toContain('blue light (#4080ff) from the left, at eye level');
    // A reloaded run gives back only the note, so the instruction is not sent twice.
    expect(relightNoteFromPrompt(withRelightNote(prompt, ' keep the lamp '))).toBe('keep the lamp');
    expect(relightNoteFromPrompt(prompt)).toBe('');
    expect(relightNoteFromPrompt('keep the lamp')).toBeNull();
  });
});

it('keeps one saved guide, the note and the light settings across a reviewed edit', async () => {
  const input = {
    id: 'example.input',
    read: async () => {
      throw new Error('Unexpected read');
    },
  };
  const saved = { ...input, id: 'example.guide' };
  const preview = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) };
  const light = normalizeRelightParams({ preset: 'custom', guide: true });
  const prompt = withRelightNote(buildRelightPrompt(light), 'keep the lamp');
  const request = editRequest(input, light, 2, prompt, preview, saved);
  expect(request.guide).toEqual({ restoredId: saved.id });
  expect(request.prompt).toBe(prompt);
  expect(request.params).not.toHaveProperty('mood');
  expect(request.params).not.toHaveProperty('relief');
  const moved = normalizeRelightParams({ ...light, lightX: 1, mood: 'rim', relief: 0 });
  const next = editRequest(input, moved, 2, prompt, preview);
  expect(next.guide).toEqual({ width: 1, height: 1, rgba: preview.data });
  expect(next.params).toMatchObject({ mood: 'rim', relief: 0, variants: 2 });
  expect(next.prompt).toBe(withRelightNote(buildRelightPrompt(moved), 'keep the lamp'));
  expect(
    editRequest(input, { ...light, guide: false }, 1, prompt, preview, saved),
  ).not.toHaveProperty('guide');

  const spec = await relight.buildSpec({
    recipeId: 'relight',
    params: request.params,
    prompt: request.prompt,
    negativePrompt: null,
    task: null,
    references: [{ id: input.id }, { id: saved.id }],
  });
  expect(spec.task).toBe('image_edit');
  expect(spec.prompt).toBe(prompt);
  expect(spec.references?.map((ref) => ref.role)).toEqual(['input', 'reference']);
});
