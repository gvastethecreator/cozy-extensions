import {
  defineServer, defineTool, ToolError,
  type ExtensionComfyInstall,
  type ExtensionComfyServer, type ExtensionComfyStartResult,
} from '@cozy-extensions/sdk';

export const PROFILES = ['default', 'lowvram', 'cpu'] as const;
export type Profile = (typeof PROFILES)[number];

/** Why a start did not work. Each has a fixed text, so no path and no log line leaves the host. */
const REASONS = {
  exited: 'ComfyUI closed while starting.',
  no_answer: 'ComfyUI did not answer in time.',
  program: 'The program of that install could not run.',
  other_running: 'Another ComfyUI is already running and Studio cannot tell which one it is.',
  python_not_found: 'That install has no Python of its own.',
  path_refused: 'A file of that install is outside its folder.',
  desktop_not_found: 'Studio did not find the Comfy Desktop app.',
  start_failed: 'ComfyUI did not start.',
} as const;
export type StartFailure = keyof typeof REASONS;

export interface LauncherStatus {
  installs: ExtensionComfyInstall[];
  servers: ExtensionComfyServer[];
  idleMinutes: number;
  /** The memory profile of the next start, also from Create and the ComfyUI status. */
  profile: Profile;
  /** A start that still waits for ComfyUI. */
  starting: { installId: string; seconds: number } | null;
  /** Why the last start did not work, until the next one. */
  failure: { installId: string; reason: StartFailure } | null;
}

function checkArgs(input: unknown, keys: string[]): asserts input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some((key) => !keys.includes(key)))
    throw new ToolError('argument_refused', 'Unexpected launcher arguments.');
}

function validMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 240;
}

const validProfile = (value: unknown): value is Profile => PROFILES.includes(value as Profile);

/** The host's code says what failed; for a failed start its message starts with how. */
function failureOf(error: unknown): StartFailure {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (code !== 'start_failed')
    return typeof code === 'string' && Object.hasOwn(REASONS, code) ? (code as StartFailure) : 'start_failed';
  const text = String(message);
  if (text.includes('start. It exited.')) return 'exited';
  if (text.includes('start. No answer within')) return 'no_answer';
  if (text.includes('start. Its program')) return 'program';
  return text.includes('start. A running ComfyUI') ? 'other_running' : 'start_failed';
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
  let profile: Profile = validProfile(saved.profile) ? saved.profile : 'default';
  let starting: { installId: string; since: number } | null = null;
  let failure: LauncherStatus['failure'] = null;
  const handles = new Map<string, string>();
  if (saved.handles && typeof saved.handles === 'object')
    for (const [id, handle] of Object.entries(saved.handles))
      if (typeof handle === 'string') handles.set(id, handle);
  let saving = Promise.resolve();
  const persist = () => {
    const write = saving.then(() => ctx.settings.set({ idleMinutes, profile, handles: Object.fromEntries(handles) }));
    saving = write.catch(() => {});
    return write;
  };
  const status = (args: unknown) => safe(async (): Promise<LauncherStatus> => {
    checkArgs(args, []);
    const [installs, servers] = await Promise.all([
      ctx.comfy.installs(),
      Promise.all([...handles.values()].map((handle) => ctx.comfy.status(handle))),
    ]);
    // It runs now, whoever started it: an old failure would only confuse.
    if (failure && installs.some((item) => item.running && item.installId === failure?.installId)) failure = null;
    return {
      installs,
      servers: servers.filter((server) => server !== null),
      idleMinutes,
      profile,
      starting: starting && {
        installId: starting.installId,
        seconds: Math.max(0, Math.round((Date.now() - starting.since) / 1000)),
      },
      failure,
    };
  });
  /** Keeps why, so every surface can say it until the next start. */
  const fail = (installId: string, error: unknown): never => {
    const code = (error as { code?: unknown } | null)?.code;
    // Not a failed start: another one runs, or the install went away.
    if (code === 'busy' || code === 'unknown_install' || code === 'launcher_unavailable') throw error;
    const reason = failureOf(error);
    failure = { installId, reason };
    throw new ToolError(reason, REASONS[reason], 409);
  };
  const start = (args: unknown) => safe(async (): Promise<ExtensionComfyStartResult> => {
    checkArgs(args, ['installId', 'profile']);
    // Create, the ComfyUI status and agents that name no profile use the saved one.
    const { installId, profile: chosen = profile } = args;
    if (!validProfile(chosen))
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
    failure = null;
    if (install.flavor === 'desktop') {
      const opened = await ctx.comfy.openDesktop(install.installId).catch((error: unknown) => fail(install.installId, error));
      if (opened.state === 'user_action_required') return opened;
      return { state: 'user_action_required', reason: 'desktop', requestId: null,
        message: 'Click Launch in Comfy Desktop, then check comfyui_status.' };
    }
    if (!install.startable && !install.running)
      throw new ToolError('python_not_found', 'Open this installation manually.', 409);
    // Two starts at once: the host refuses the second and the first keeps its time.
    const mine = starting ? null : { installId: install.installId, since: Date.now() };
    starting ??= mine;
    let result: ExtensionComfyStartResult;
    try {
      result = await ctx.comfy.start(install.installId, { profile: chosen, idleMinutes });
    } catch (error) {
      return fail(install.installId, error);
    } finally {
      if (mine && starting === mine) starting = null;
    }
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
            if (path === '/settings') {
              checkArgs(args, ['idleMinutes', 'profile']);
              const next = { idleMinutes, profile, ...args };
              if (!validMinutes(next.idleMinutes)) throw new ToolError('argument_refused', 'Use 1 to 240 minutes.');
              if (!validProfile(next.profile)) throw new ToolError('argument_refused', 'Use default, lowvram or cpu.');
              ({ idleMinutes, profile } = next as { idleMinutes: number; profile: Profile });
              await persist();
              return Response.json({ idleMinutes, profile });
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
