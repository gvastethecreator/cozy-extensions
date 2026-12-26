import { expect, test } from 'bun:test';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { match } from '../presets';
import define from './index';

test('one workspace-scoped picture can suggest a sound, and only a live view receives offers', async () => {
  const image = { id: 'fixture.image', workspaceId: 'a', tags: ['moneda'] };
  const parts = await define({
    catalog: { image: async (id: string) => id === image.id ? image : null },
    events: { emit() {} },
  } as unknown as ExtensionServerContext);
  const get = (query: string) => parts.routes!.fetch(new Request('http://example.test/picture?' + query));
  expect((await get('id=fixture.image&workspace=b')).status).toBe(404);
  expect((await get('id=missing&workspace=a')).status).toBe(404);
  const result = await (await get('id=fixture.image&workspace=a')).json() as typeof image;
  expect(match(result.tags.join(' ')).preset).toBe('coin');
  expect(match('moneda aguda corta')).toEqual({ ...match('short bright coin'), reason: 'moneda' });
  expect(match('short bright coin')).toMatchObject({ pitch: 3, seconds: 0.35, ignored: [] });
  expect(match('short bright wind').ignored).toEqual(['short', 'bright']);
  expect(match('lluvia larga grave').ignored).toEqual(['larga', 'grave']);
  expect(match('notes high long').ignored).toEqual(['high', 'long']);
  expect(match('distant bell').ignored).toEqual(['distant','bell']);
  expect(match('').preset).toBeUndefined();

  const { sound_enqueue: enqueue, sound_status: status } = parts.tools!;
  const id = crypto.randomUUID();
  const sync = (options = {}) => parts.routes!.fetch(new Request('http://example.test/view', {
    method: 'POST', body: JSON.stringify({ id, ...options }),
  }));
  expect(() => enqueue({ preset:'coin' })).toThrow('Open Sound');
  await sync();
  expect(() => enqueue({ preset:'coin', path:'fixture.wav' })).toThrow('preset');
  expect(enqueue({preset:'coin'})).toMatchObject({ needsUserReview: true });
  expect(() => enqueue({preset:'hit'})).toThrow('pending');
  const request = await (await sync()).json() as { id: string };
  await sync({ reviewed: request.id });
  expect(status({})).toEqual({ open:true, pending:null });
  await sync({ close:true });
  expect(status({})).toEqual({ open:false, pending:null });
});
