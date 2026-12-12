import { defineServer, defineTool, ToolError } from '@cozy-extensions/sdk';
import { RECIPE_ID, buildSpec } from '../shared/workflow';
import { check, storage, view } from './store';
import { frameFiles, supported } from './frames';
import { runService } from './runs';
import { pixelServer } from '../../shared/pixelServer';

function image(bytes: Uint8Array, type: string) {
  return new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Disposition': 'inline' },
  });
}

async function body(request: Request) {
  const text = await request.text();
  check(text.length <= 65536);
  const data: unknown = JSON.parse(text || '{}');
  check(data && typeof data === 'object' && !Array.isArray(data));
  return data as Record<string, unknown>;
}

export default defineServer((ctx) => {
  const store = storage(ctx);
  const files = frameFiles(ctx, store);
  const pixels = pixelServer(ctx, {
    read: store.read,
    temporary: files.temporary,
    async run(source, workspaceId) {
      check(Object.keys(source).length === 1);
      const run = await store.load(source.runId, workspaceId);
      const { dimensions, motionPreset } = run.contract;
      const strips = run.frames.map((frame, index) => {
        check(frame.index === index && frame.status === 'generated' && frame.framePath);
        return { file: frame.framePath, ...dimensions };
      });
      return { ...dimensions, columns: strips.length, rows: 1, strips, temporal: true, motion: motionPreset };
    },
  });
  const { runs, edit, reconcile, jobs } = runService(ctx, store, files);
  // A job id and a file must come from the same export. Studio separately checks
  // the user's action, process lifetime, content digest, job ownership and workspace.
  const offers = new Map<string, { jobId: string; runId: string; workspaceId: string }>();
  async function handle(request: Request) {
    const url = new URL(request.url);
    const parts = url.pathname.slice(1).split('/').map(decodeURIComponent);
    const [kind, id, action, frameId, resource] = parts;
    const workspaceId = url.searchParams.get('workspaceId');
    if (kind === 'pixel' && request.method === 'POST' && parts.length === 2) {
      const input = await body(request);
      return edit(() => pixels(id, workspaceId, input));
    }
    check(
      workspaceId && (await ctx.catalog.workspaces()).some((ws) => ws.id === workspaceId),
      'Choose an available workspace.',
    );
    if (request.method === 'GET' && kind === 'images') {
      if (!id) {
        const page = await ctx.catalog.page({
          workspaceId,
          cursor: url.searchParams.get('cursor') ?? undefined,
          limit: 32,
        });
        const images = page.images
          .filter((item) => item.workspaceId === workspaceId && supported(item.mimeType))
          .map(({ id, width, height }) => ({
            id,
            width,
            height,
            thumbnailUrl:
              'images/' + encodeURIComponent(id) + '?workspaceId=' + encodeURIComponent(workspaceId),
          }));
        return Response.json({ images, nextCursor: page.nextCursor });
      }
      const item = await ctx.catalog.image(id);
      check(item?.workspaceId === workspaceId && supported(item.mimeType));
      const preview = await ctx.catalog.imageBytes(id, { maxEdge: 192 });
      check(preview);
      return image(preview.bytes, preview.mimeType);
    }
    check(kind === 'runs');
    if (request.method === 'GET') {
      if (!id) return Response.json({ runs: await store.list(workspaceId) });
      const run = await store.load(id, workspaceId);
      if (!action) return Response.json(view(run));
      if (action === 'files' && frameId === 'gif') return image(await files.gifBytes(run), 'image/gif');
      const frame = run.frames.find((f) => f.id === frameId);
      check(action === 'frames' && frame);
      if (resource === 'prompt') {
        const prompt = (
          await store.read(run.paths.runDir + '/prompts/' + frame.id + '.txt', 128 * 1024)
        ).toString();
        return Response.json({ frameId, prompt });
      }
      check(resource === 'image' && frame.framePath);
      return image(await store.read(frame.framePath), 'image/png');
    }
    check(request.method === 'POST');
    const input = await body(request);
    check(input.workspaceId === undefined || input.workspaceId === workspaceId);
    return edit(async () => {
      if (!id) return Response.json(await store.create(workspaceId, input));
      const run = await store.load(id, workspaceId);
      switch (action) {
        case 'attach-frame': {
          const frame = run.frames.find((f) => f.id === input.frameId);
          check(frame && typeof input.catalogImageId === 'string' && input.catalogImageId);
          await files.attach(run, frame, input.catalogImageId);
          if (frame.dispatch?.dispatchId) (run.superseded ??= []).push(frame.dispatch.dispatchId);
          frame.dispatch = null;
          frame.jobId = null;
          return Response.json(await store.save(run));
        }
        case 'reconcile': {
          await reconcile(run);
          return Response.json(view(run));
        }
        case 'qa': {
          await files.qa(run);
          return Response.json(await store.save(run, false));
        }
        case 'export-gif': {
          let owner;
          for (const job of await jobs(run)) {
            if (
              job.status === 'completed' &&
              job.catalogId &&
              (await ctx.catalog.image(job.catalogId))?.workspaceId === workspaceId
            ) {
              owner = job;
              break;
            }
          }
          const file = await files.gif(run, input);
          const result = await store.save(run, false);
          if (owner) {
            offers.set(file, { jobId: owner.id, runId: id, workspaceId });
            if (offers.size > 128) offers.delete(offers.keys().next().value!);
          }
          return Response.json({ run: result, export: result.exports[0], file, jobId: owner?.id ?? null });
        }
        default:
          throw new ToolError('unknown_route', 'Unknown sequence operation.', 404);
      }
    });
  }
  return {
    workflows: { [RECIPE_ID]: { buildSpec, runs } },
    tools: {
      animation_capture: defineTool(async (args) => {
        const { file, jobId } = args;
        check(args.operation === 'outputs.capture' && typeof file === 'string');
        const offer = offers.get(file);
        check(offer && offer.jobId === jobId);
        const run = await store.load(offer.runId, offer.workspaceId);
        check(
          run.exports.some((e) => e.path === run.paths.runDir + '/exports/' + file),
          'Export the updated sequence again.',
        );
        return ctx.outputs.capture({ file });
      }),
    },
    routes: {
      async fetch(request) {
        try {
          return await handle(request);
        } catch (error) {
          const known = error instanceof ToolError;
          return Response.json(
            { error: known ? error.message : 'The sequence operation could not be completed.' },
            { status: known ? error.status : 409 },
          );
        }
      },
    },
  };
});
