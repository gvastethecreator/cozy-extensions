import { defineServer, defineTool, ToolError } from '@cozy-extensions/sdk';
import { IMAGE_TYPES, MAX_BYTES, type Job, type Options } from '../cutout';

type State = 'queued' | 'running' | 'preview' | 'failed' | 'dismissed' | 'closed';
const idPattern = /^[\w.:-]{1,256}$/;
const token = /^[a-f0-9-]{36}$/;

function requestOptions(input: Record<string, unknown>): Options {
  if (input.mode === 'model' && Object.keys(input).length === 2) return { mode: 'model' };
  if (input.mode === 'color' && Object.keys(input).length === 4 &&
      typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color) &&
      typeof input.tolerance === 'number' && Number.isInteger(input.tolerance) &&
      input.tolerance >= 0 && input.tolerance <= 255)
    return { mode: 'color', color: input.color, tolerance: input.tolerance };
  throw new ToolError('invalid_options', 'Use model alone or color with #RRGGBB and tolerance 0–255.');
}

export default defineServer((ctx) => {
  // A request belongs to one live view. Never move it to another tab if the first one leaves.
  const views = new Map<string, { seen: number; model: boolean; visible: boolean; focused: boolean }>();
  const pending = new Map<string, { job: Job; view: string; state: State }>();
  const recent = new Map<string, State>();
  function finish(id: string, state: State) {
    pending.delete(id);
    recent.set(id, state);
    if (recent.size > 20) recent.delete(recent.keys().next().value!);
  }
  function close(view: string) {
    views.delete(view);
    for (const [id, item] of pending) if (item.view === view) finish(id, 'closed');
  }
  function available() {
    return Array.from(views).filter(([, v]) => v.visible)
      .sort(([, a], [, b]) => Number(b.focused) - Number(a.focused) || b.seen - a.seen);
  }
  function expire() {
    for (const [key, view] of views) if (Date.now() - view.seen > 45_000) close(key);
  }

  return {
    tools: {
      cutout_status: defineTool(({ jobId }) => {
        expire();
        if (jobId !== undefined && (typeof jobId !== 'string' || !token.test(jobId)))
          throw new ToolError('invalid_job', 'Pass the jobId returned by cutout_enqueue.');
        return {
          open: available().length > 0, modelReady: available().some(([, view]) => view.model),
          pending: pending.size,
          ...(typeof jobId === 'string' && { state: pending.get(jobId)?.state ?? recent.get(jobId) ?? 'unknown' }),
        };
      }),
      cutout_enqueue: defineTool((input) => {
        expire();
        const imageId = input.imageId;
        if (typeof imageId !== 'string' || !idPattern.test(imageId))
          throw new ToolError('invalid_image', 'Pass a Library imageId.');
        const options = requestOptions(input);
        if (!available().length) throw new ToolError('view_closed', 'Open Cutout in Studio.', 409);
        const view = available().find(([, v]) => options.mode === 'color' || v.model)?.[0];
        if (!view) throw new ToolError('model_unavailable', 'Select the verified model in a WebGPU view.', 409);
        if (pending.size >= 4) throw new ToolError('queue_full', 'Review pending requests first.', 409);
        const job = { jobId: crypto.randomUUID(), imageId, options };
        pending.set(job.jobId, { job, view, state: 'queued' });
        ctx.events.emit('queued', {});
        return { jobId: job.jobId, state: 'queued', needsUserReview: true };
      }),
    },
    routes: {
      async fetch(request) {
        const url = new URL(request.url);
        if (request.method === 'GET' && url.pathname === '/engine.wasm') {
          return new Response(Bun.file(import.meta.dir + '/ort-wasm-simd-threaded.asyncify.wasm'), {
            headers: { 'Content-Type': 'application/wasm', 'Cache-Control': 'no-cache' },
          });
        }
        if (request.method === 'GET' && url.pathname === '/image') {
          const id = url.searchParams.get('id');
          if (!id || !idPattern.test(id)) return new Response(null, { status: 400 });
          const file = await ctx.catalog.imageBytes(id);
          if (!file) return new Response(null, { status: 404 });
          if (!IMAGE_TYPES.includes(file.mimeType) || file.bytes.length > MAX_BYTES)
            return new Response(null, { status: 415 });
          return new Response(file.bytes as Uint8Array<ArrayBuffer>, {
            headers: { 'Content-Type': file.mimeType, 'Cache-Control': 'no-store' },
          });
        }
        // The workspace a result goes to by default: the source image's, else the first one.
        if (request.method === 'GET' && url.pathname === '/workspace') {
          const id = url.searchParams.get('id');
          if (id && !idPattern.test(id)) return new Response(null, { status: 400 });
          const image = id ? await ctx.catalog.image(id) : null;
          const workspaceId = image?.workspaceId ?? (await ctx.catalog.workspaces())[0]?.id;
          return workspaceId ? Response.json({ workspaceId, name: image?.name ?? null }) : new Response(null, { status: 404 });
        }
        if (request.method === 'POST' && url.pathname === '/view') {
          expire();
          const body = await request.json().catch(() => null);
          const { view, action, jobId } = body ?? {};
          if (typeof view !== 'string' || !token.test(view)) return new Response(null, { status: 400 });
          if (action === 'close') {
            close(view);
            return Response.json([]);
          }
          if (action === 'sync' && typeof body.model === 'boolean') {
            if (!views.has(view) && views.size >= 8) return new Response(null, { status: 409 });
            views.set(view, { model: body.model, seen: Date.now(), visible: body.visible === true, focused: body.focused === true });
          } else {
            const item = pending.get(jobId);
            if (!item || item.view !== view) return new Response(null, { status: 409 });
            if (action === 'running' && item.state === 'queued') item.state = 'running';
            else if (action === 'dismissed' && item.state === 'queued') finish(jobId, action);
            else if ((action === 'preview' || action === 'failed') && item.state === 'running')
              finish(jobId, action);
            else return new Response(null, { status: 409 });
          }
          return Response.json(Array.from(pending.values())
            .filter((item) => item.view === view && item.state === 'queued')
            .map((item) => item.job));
        }
        return new Response(null, { status: 404 });
      },
    },
  };
});
