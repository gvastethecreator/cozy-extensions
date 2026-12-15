import { expect, test } from 'bun:test';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { describe, removeColor } from '../cutout';
import define from './index';

test('flat color softens the matte without restoring transparency and both exports describe the same uncropped image', () => {
  const pixels = new Uint8ClampedArray([
    0, 255, 255, 255,   6, 255, 255, 120,   255, 0, 0, 255,
    0, 255, 255, 255,   0, 255, 255, 255,   255, 0, 0, 0,
  ]);
  removeColor(pixels, '#00ffff', 0);
  expect(Array.from(pixels.filter((_, i) => i % 4 === 3))).toEqual([0, 60, 255, 0, 0, 0]);
  const { studio, aseprite } = describe(pixels, 3, 2, { mode: 'color', color: '#00ffff', tolerance: 0 });
  expect(studio.bounds).toEqual({ x: 1, y: 0, w: 2, h: 1 });
  expect(aseprite.meta.image).toBe(studio.image);
  expect(aseprite.frames[0]).toMatchObject({ trimmed: false, frame: { x: 0, y: 0, w: 3, h: 2 } });
});

test('a live capable tab must accept its own request exactly once before reporting a preview', async () => {
  const parts = await define({ events: { emit() {} } } as unknown as ExtensionServerContext);
  const { cutout_enqueue: enqueue, cutout_status: status } = parts.tools!;
  const sync = (view: string, action: string, model: boolean, jobId?: string, visible = true) =>
    parts.routes!.fetch(new Request('http://example.test/view', {
      method: 'POST', body: JSON.stringify({ view, action, model, jobId, visible, focused: view === second }),
    }));
  const first = crypto.randomUUID(), second = crypto.randomUUID();
  const args = { imageId: 'example.image', mode: 'model' };
  expect(() => enqueue(args)).toThrow('Open Cutout');
  await sync(first, 'sync', false);
  expect(() => enqueue(args)).toThrow('WebGPU');
  expect(() => enqueue({ ...args, mode: 'color', color: '#123456', tolerance: -1 })).toThrow('tolerance');
  await sync(second, 'sync', true, undefined, false);
  expect(() => enqueue(args)).toThrow('WebGPU');
  await sync(first, 'sync', true);
  await sync(second, 'sync', true);
  const { jobId } = enqueue(args) as { jobId: string };
  expect((await sync(first, 'running', false, jobId)).status).toBe(409);
  expect((await sync(second, 'preview', true, jobId)).status).toBe(409);
  expect((await sync(second, 'running', true, jobId)).ok).toBe(true);
  expect((await sync(second, 'running', true, jobId)).status).toBe(409);
  await sync(second, 'preview', true, jobId);
  expect(status({ jobId })).toMatchObject({ state: 'preview', pending: 0 });
  const next = enqueue(args) as { jobId: string };
  await sync(first, 'sync', false);
  await sync(second, 'close', false);
  expect(status(next)).toMatchObject({ state: 'closed', modelReady: false, pending: 0 });
});

test('a saved result defaults to its source image\'s workspace, else the first one', async () => {
  const catalog = {
    image: async (id: string) => (id === 'example.image' ? { workspaceId: 'second', name: 'still-life' } : null),
    workspaces: async () => [{ id: 'first', name: 'First' }],
  };
  const parts = await define({ events: { emit() {} }, catalog } as unknown as ExtensionServerContext);
  const ask = async (query: string) =>
    parts.routes!.fetch(new Request('http://example.test/workspace' + query));
  expect(await (await ask('?id=example.image')).json()).toEqual({ workspaceId: 'second', name: 'still-life' });
  expect(await (await ask('')).json()).toEqual({ workspaceId: 'first', name: null });
  expect(await (await ask('?id=gone')).json()).toEqual({ workspaceId: 'first', name: null });
  expect((await ask('?id=../x')).status).toBe(400);
});
