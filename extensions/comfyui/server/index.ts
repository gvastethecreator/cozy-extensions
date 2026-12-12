import {
  defineServer, defineTool, ToolError,
  type ExtensionComfyInstall,
  type ExtensionComfyServer, type ExtensionComfyStartResult,
} from '@cozy-extensions/sdk';

export interface LauncherStatus {
  installs: ExtensionComfyInstall[];
  servers: ExtensionComfyServer[];
  idleMinutes: number;
}

function checkArgs(input: unknown, keys: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !keys.includes(key)))
    throw new ToolError('argument_refused', 'Unexpected launcher arguments.');
}

function validMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 240;
}

// Host errors can include diagnostics meant for the local user. Keep them out of tool replies.
async function safe<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ToolError) throw error;
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'not_owned') throw new ToolError(code, 'This extension does not own that server.', 409);
    if (code === 'busy') throw new ToolError(code, 'ComfyUI is already starting. Check its status.', 409);
    throw new ToolError('launcher_unavailable', 'Check ComfyUI in Settings → Extensions.', 409);
  }
}

export default defineServer(async (ctx) => {
  // The child can go idle while Studio still owns a server. Revalidate opaque handles on each read.
  const saved = await ctx.settings.get();
  let idleMinutes = validMinutes(saved.idleMinutes) ? saved.idleMinutes : 15;
  const handles = new Map<string, string>();
  if (saved.handles && typeof saved.handles === 'object')
    for (const [id, handle] of Object.entries(saved.handles))
      if (typeof handle === 'string') handles.set(id, handle);
  let saving = Promise.resolve();
  const persist = () => {
    const write = saving.then(() => ctx.settings.set({ idleMinutes, handles: Object.fromEntries(handles) }));
    saving = write.catch(() => {});
    return write;
  };
  const status = (args: unknown) => safe(async (): Promise<LauncherStatus> => {
    checkArgs(args, []);
    const [installs, servers] = await Promise.all([
      ctx.comfy.installs(),
      Promise.all([...handles.values()].map((handle) => ctx.comfy.status(handle))),
    ]);
    return { installs, servers: servers.filter((server) => server !== null), idleMinutes };
  });
  const start = (args: unknown) => safe(async (): Promise<ExtensionComfyStartResult> => {
    checkArgs(args, ['installId', 'profile']);
    const { installId, profile = 'default' } = args;
    if (profile !== 'default' && profile !== 'lowvram' && profile !== 'cpu')
      throw new ToolError('argument_refused', 'Use default, lowvram or cpu.');
    const installs = await ctx.comfy.installs();
    const available = installs.filter((item) => item.startable || item.flavor === 'desktop');
    const install = installId !== undefined
      ? installs.find((item) => item.installId === installId)
      : installs.find((item) => item.running) ?? available.find((item) => item.granted)
        ?? available.find((item) => item.startable) ?? available[0];
    if (!install) throw new ToolError('unknown_install', 'No matching ComfyUI install. Check comfyui_status.', 404);
    if (install.running?.owner === 'other')
      return { state: 'running', url: install.running.url, attached: true, handle: null };
    if (install.flavor === 'desktop') {
      const opened = await ctx.comfy.openDesktop(install.installId);
      if (opened.state === 'user_action_required') return opened;
      return { state: 'user_action_required', reason: 'desktop', requestId: null,
        message: 'Click Launch in Comfy Desktop, then check comfyui_status.' };
    }
    if (!install.startable && !install.running)
      throw new ToolError('python_not_found', 'Open this installation manually.', 409);
    const result = await ctx.comfy.start(install.installId, { profile, idleMinutes });
    if (result.state === 'running' && result.handle) {
      handles.set(install.installId, result.handle);
      await persist();
    }
    return result;
  });
  const stop = (args: unknown) => safe(async () => {
    checkArgs(args, ['handle']);
    const { handle } = args;
    if (typeof handle !== 'string' || !handle)
      throw new ToolError('argument_refused', 'Provide a server handle from comfyui_status.');
    await ctx.comfy.stop(handle);
    for (const [id, owned] of handles) if (handle === owned) handles.delete(id);
    await persist();
    return { state: 'stopped' };
  });
  return {
    comfyLauncher: { start },
    tools: {
      comfyui_status: defineTool(status),
      comfyui_start: defineTool(start),
      comfyui_stop: defineTool(stop),
    },
    routes: {
      async fetch(request) {
        const path = new URL(request.url).pathname;
        try {
          if (request.method === 'GET' && path === '/status') return Response.json(await status({}));
          if (request.method === 'POST' && request.headers.get('content-type')?.split(';')[0] === 'application/json') {
            const args: unknown = await request.json();
            if (path === '/start') return Response.json(await start(args));
            if (path === '/stop') return Response.json(await stop(args));
            if (path === '/idle') {
              checkArgs(args, ['idleMinutes']);
              if (!validMinutes(args.idleMinutes)) throw new ToolError('argument_refused', 'Use 1 to 240 minutes.');
              idleMinutes = args.idleMinutes;
              await persist();
              return Response.json({ idleMinutes });
            }
          }
          return Response.json({ error: 'Not found' }, { status: 404 });
        } catch (error) {
          if (error instanceof ToolError)
            return Response.json({ error: error.message, code: error.code }, { status: error.status });
          return Response.json({ error: 'Could not complete this request.' }, { status: 400 });
        }
      },
    },
  };
});
