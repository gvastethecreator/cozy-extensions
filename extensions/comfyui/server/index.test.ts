import { expect, test } from 'bun:test';
import type { ExtensionComfyInstall, ExtensionComfyServer, ExtensionServerContext } from '@cozy-extensions/sdk';
import define from './index';

test('Create, Settings and tools share grants, preferences and the host-owned server across child restarts', async () => {
  const install: ExtensionComfyInstall = {
    installId: 'ci_aaaaaaaaaaaaaaaa', label: 'Example', granted: false, flavor: 'portable',
    version: null, startable: true, running: null,
  };
  const url = 'http://127.0.0.1:8188';
  const handle = 'cs_example';
  let saved: Record<string, unknown> = { handles: { ci_bbbbbbbbbbbbbbbb: 'cs_expired' } };
  let server: ExtensionComfyServer | null = null;
  let broken: Error | null = null;
  const ctx = {
    settings: { get: async () => saved, set: async (value: Record<string, unknown>) => { saved = value; } },
    comfy: {
      installs: async () => [install],
      start: async (installId, options) => {
        if (!install.granted) return { state: 'user_action_required', reason: 'grant', requestId: 'pending', message: 'Allow?' };
        if (broken) throw broken;
        server = { installId, url, handle, startedAt: '2026-01-01', profile: options!.profile!, idleMinutes: options!.idleMinutes! };
        install.running = { url, owner: 'extension' };
        return { state: 'running', url, handle, attached: false };
      },
      status: async (id) => server?.handle === id ? server : null,
      stop: async (id) => {
        if (server?.handle !== id) throw Object.assign(new Error('private diagnostic'), { code: 'not_owned' });
        server = null;
        install.running = null;
      },
      openDesktop: async () => ({ state: 'opened' }),
    },
  } satisfies { comfy: ExtensionServerContext['comfy']; settings: unknown };
  const load = () => define(ctx as unknown as ExtensionServerContext);
  const parts = await load();
  expect(await parts.comfyLauncher!.start({})).toMatchObject({ reason: 'grant' });
  await expect(parts.tools!.comfyui_start({ profile: 'custom' })).rejects.toMatchObject({ code: 'argument_refused' });
  install.granted = true;
  const change = (settings: object) => parts.routes!.fetch(new Request('http://example.test/settings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings),
  }));
  expect((await change({ idleMinutes: 7 })).ok).toBe(true);
  expect((await change({ profile: 'custom' })).ok).toBe(false);
  expect((await change({ profile: 'cpu' })).ok).toBe(true);

  // A failed start says why until the next one, without the log Studio adds for the local user.
  broken = Object.assign(new Error('ComfyUI did not start. It exited. Log tail: private diagnostic'), { code: 'start_failed' });
  await expect(parts.comfyLauncher!.start({})).rejects.toMatchObject({
    code: 'exited', message: 'ComfyUI closed while starting.',
  });
  expect(await parts.tools!.comfyui_status({})).toMatchObject({
    starting: null, failure: { installId: install.installId, reason: 'exited' },
  });
  broken = null;

  // Create names no profile, so its start uses the saved one.
  expect(await parts.comfyLauncher!.start({})).toMatchObject({ handle });
  expect(await parts.tools!.comfyui_status({})).toMatchObject({ failure: null });
  const tools = (await load()).tools!;
  install.granted = false;
  expect(await tools.comfyui_status({})).toMatchObject({ servers: [{ handle, profile: 'cpu', idleMinutes: 7 }] });
  await expect(tools.comfyui_stop({ handle: 'other' })).rejects.toMatchObject({
    code: 'not_owned', message: 'This extension does not own that server.',
  });
  await tools.comfyui_stop({ handle });
  expect(await tools.comfyui_status({})).toMatchObject({ servers: [] });
  install.flavor = 'desktop';
  expect(await tools.comfyui_start({})).toMatchObject({ state: 'user_action_required', reason: 'desktop' });
  install.running = { url, owner: 'other' };
  expect(await tools.comfyui_start({})).toEqual({ state: 'running', handle: null, url, attached: true });
});
