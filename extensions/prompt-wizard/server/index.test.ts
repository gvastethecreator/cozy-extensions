import { expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { z } from 'zod';
import manifest from '../extension.json';
import server from './index';
import { toolSchemas } from './toolSchemas';
import { createAnalysis } from './visual/analysis';
import { catalogAccess } from './local/cozyCatalog';
import { buildVisualAnalysisRequest } from '../shared/services/ai/analysisRequest';

it('reopens one extension library and shares revisions across the view and declared tools', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wizard-'));
  const revisions: number[] = [];
  let settings: Record<string, unknown> = {};
  const ctx = {
    permissions: manifest.code.permissions.filter((permission) => permission !== 'analysis.run'),
    catalog: {
      image: async (id: string) => (id === 'sample' ? { id, workspaceId: 'demo' } : null),
      imageBytes: async () => ({ mimeType: 'image/png', bytes: Uint8Array.of(1, 2) }),
      organize: async (input: unknown) => input,
    },
    storage: { file: (name: string) => path.join(dir, name) },
    settings: {
      get: async () => settings,
      set: async (value: Record<string, unknown>) => {
        settings = value;
      },
    },
    events: {
      emit: (name: string, data: { revision: number }) => {
        if (name === 'library_changed') revisions.push(data.revision);
      },
    },
  } as unknown as ExtensionServerContext;
  let app = await server(ctx);
  const route = async (url: string, body: object) =>
    app.routes!.fetch(
      new Request('https://example.invalid' + url, { method: 'POST', body: JSON.stringify(body) }),
    );
  const write = async (operation: string, input: object) => {
    const response = await route('/library', { operation, input });
    expect(response.status).toBe(200);
  };
  try {
    expect(Object.keys(app.tools!).sort()).toEqual(
      manifest.code.tools.map((tool) => tool.name).sort(),
    );
    for (const tool of manifest.code.tools) {
      const schema = toolSchemas[tool.name as keyof typeof toolSchemas];
      expect(await Bun.file(path.resolve(import.meta.dir, '..', tool.input)).json()).toEqual(
        z.toJSONSchema(schema, { io: 'input' }),
      );
    }
    const first = (await app.tools!.wizard_status({})) as { libraryId: string };
    expect(first).toMatchObject({
      revision: 0,
      workspaceCount: 0,
      trashCount: 0,
      location: 'extension',
    });
    const { libraryId } = first;
    await expect(Promise.resolve(app.tools!.wizard_status({ extra: true }))).rejects.toMatchObject({
      code: 'invalid_arguments',
    });
    expect((await route('/visual/prepare', {})).status).toBe(409);
    const read = (path: string) => app.routes!.fetch(new Request('https://example.invalid' + path));
    expect((await read('/images/missing')).status).toBe(404);
    const preview = await read('/images/sample');
    expect(preview.headers.get('Content-Type')).toBe('image/png');
    expect([...new Uint8Array(await preview.arrayBuffer())]).toEqual([1, 2]);
    expect(
      (await route('/tags', { imageIds: ['sample', 'other'], addTags: ['warm'] })).status,
    ).toBe(400);
    expect(
      await (
        await route('/tags', { workspaceId: 'other', imageIds: ['sample'], addTags: ['warm'] })
      ).json(),
    ).toMatchObject({ workspaceId: 'demo', source: 'ui', imageIds: ['sample'], addTags: ['warm'] });
    expect(
      (
        await route('/library', {
          operation: 'backup.import',
          input: { workspaces: [], trash: [] },
        })
      ).status,
    ).toBe(400);
    const { project } = (await app.tools!.wizard_create_project({ libraryId, name: 'Test' })) as {
      project: { id: string };
    };
    await write('chat.create', { title: 'A sketch', workspaceId: project.id });
    await write('chat.create', { title: 'Outside' });
    await app.tools!.wizard_save_prompts({ libraryId, prompts: [{ text: 'A lighthouse' }] });
    await Promise.all([
      write('settings.patch', { enableHighFidelity: false }),
      write('settings.patch', { analysisProviderId: 'manual' }),
    ]);
    expect(settings).toEqual({ enableHighFidelity: false, analysisProviderId: 'manual' });
    expect(revisions).toEqual([1, 2, 3, 4, 5, 6]);
    await app.stop!();
    app = await server(ctx);
    expect(await app.tools!.wizard_status({})).toMatchObject({
      libraryId,
      revision: 6,
      workspaceCount: 1,
    });
    expect(
      await app.tools!.wizard_chats({ libraryId, action: 'list', workspaceId: project.id }),
    ).toMatchObject({ chats: [{ title: 'A sketch' }] });
    expect(
      await app.tools!.wizard_chats({ libraryId, action: 'list', workspaceId: null }),
    ).toMatchObject({ chats: [{ title: 'Outside' }] });
    expect(await app.tools!.wizard_prompts({ libraryId })).toMatchObject({ total: 1 });
    const enhance = app.tools!.wizard_enhance_prompt;
    const prompt = 'A sign "Café" in @{place=Lima} with @{$color} and @{$color}';
    await expect(Promise.resolve(enhance({ prompt }))).rejects.toMatchObject({ code: 'not_ready' });
    const replies = [
      prompt.replace(' @{$color}', ''),
      prompt.replace('Lima', 'Rome'),
      prompt + ' in fog',
    ];
    Object.assign(ctx, {
      analysis: {
        list: async () => [
          {
            id: 'claude-code',
            text: 'supported',
            availability: 'detected',
            automaticAnalysis: true,
            authentication: 'succeeded',
          },
        ],
        requestText: async (input: { providerId: string; model: string }) => {
          expect([input.providerId, input.model]).toEqual(['claude-code', 'haiku']);
          return { ok: true, value: { prompt: replies.shift() } };
        },
      },
    });
    await write('settings.patch', {
      enhancer: { provider: 'claude-code', model: 'haiku', instruction: 'Keep it short' },
    });
    for (let i = 0; i < 2; i++)
      await expect(Promise.resolve(enhance({ prompt }))).rejects.toMatchObject({ code: 'tokens' });
    expect(await enhance({ prompt })).toEqual({ prompt: prompt + ' in fog' });
  } finally {
    await app.stop!();
    await rm(dir, { recursive: true, force: true });
  }
});

it('separates authorization from execution and cancels only the active grant', async () => {
  const calls: string[] = [];
  let done!: () => void;
  let finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const reply = {
    say: 'One option',
    cards: [
      { kind: 'prompt', title: 'Rain', text: 'Sea in the rain', axis: '', format: 'natural' },
    ],
  };
  const ctx = {
    permissions: ['analysis.run'],
    events: { emit: () => done() },
    analysis: {
      run: async (id: string) => {
        calls.push(id);
        if (id === 'first') await waiting;
        return { ok: true, value: reply };
      },
      cancel: async (id: string) => {
        calls.push('cancel ' + id);
        release();
      },
    },
  } as unknown as ExtensionServerContext;
  const call = buildVisualAnalysisRequest({
    providerId: 'claude-code',
    scope: 'compose',
    language: 'en',
    chat: { message: 'Rain' },
  });
  const queue = createAnalysis(ctx, catalogAccess(ctx));
  expect(await queue.prepare(call)).toMatchObject({ kind: 'chat', providerId: 'claude-code' });
  expect(calls).toEqual([]);
  expect(() => queue.start(call, undefined)).toThrow();
  expect(() => queue.start({ ...call, confirmCredits: true }, 'first')).toThrow();
  const { id } = queue.start(call, 'first');
  expect(() => queue.start(call, 'second')).toThrow();
  expect(queue.cancel('unrelated').cancelled).toBe(false);
  queue.cancel(id);
  await finished;
  expect(queue.read(id)).toEqual({ ok: false, code: 'analysis_cancelled' });
  finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const next = queue.start(call, 'second');
  await finished;
  expect(queue.read(next.id)).toEqual({ ok: true, report: reply });
  expect(calls).toEqual(['first', 'cancel first', 'second']);
  queue.stop();
});
