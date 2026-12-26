import type { RunStep, RunSnapshot } from '@cozy-extensions/sdk';
import { editorAction, stepState } from '../../shared/agentRun';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
} from '../shared/contract';
import { prepareHandoff, references } from '../ui/handoff';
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
      return {
        ...dimensions,
        columns: strips.length,
        rows: 1,
        strips,
        temporal: true,
        motion: motionPreset,
      };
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
              'images/' +
              encodeURIComponent(id) +
              '?workspaceId=' +
              encodeURIComponent(workspaceId),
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
      if (action === 'files' && frameId === 'gif')
        return image(await files.gifBytes(run), 'image/gif');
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
          check(
            input.expectedUpdatedAt === undefined || input.expectedUpdatedAt === frame.updatedAt,
            'The frame changed. Refresh the sequence before replacing it.',
          );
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
          return Response.json({
            run: result,
            export: result.exports[0],
            file,
            jobId: owner?.id ?? null,
          });
        }
        default:
          throw new ToolError('unknown_route', 'Unknown sequence operation.', 404);
      }
    });
  }
  runs.operate = async (input) => {
    const { workspaceId, action, selection } = input;
    const post = editorAction(handle, input);
    check(
      (await ctx.catalog.workspaces()).some((ws) => ws.id === workspaceId),
      'Choose an available workspace.',
    );
    if (action === 'list')
      return {
        steps: [],
        runs: (await store.list(workspaceId)).map((run) => ({
          runId: run.id,
          updatedAt: run.updatedAt,
          status: run.status,
        })),
      };
    const params = { ...input.settings, prompt: input.prompt };
    let id = input.runId;
    if (action === 'start') id = (await post('', params)).id;
    if (id && action !== 'start') {
      await post('reconcile');
      if (action === 'attach')
        await post('attach-frame', { frameId: input.stepId, catalogImageId: input.imageId });
    }
    if (id && ['start', 'cancel', 'continue', 'retry'].includes(action)) {
      await edit(async () => {
        const run = await store.load(id!, workspaceId);
        run.paused = action === 'cancel';
        if (selection && !run.agentSelection) run.agentSelection = selection;
        await store.save(run, false);
      });
    }
    const saved = id ? await store.load(id, workspaceId) : null;
    check(action === 'plan' || saved, 'Choose a saved run.');
    const contract = saved?.contract ?? createAnimationSequenceContract(params);
    const current = saved ? await jobs(saved) : [];
    const plan = saved?.framePlan ?? createAnimationSequenceFramePlan(contract);
    const steps = plan.generationOrder.map((key) => {
      const frame = plan.frames.find((f) => f.id === key)!;
      const step: RunStep = {
        id: key,
        dependsOn: references(plan, frame, [], false).required,
        images: contract.variantsPerFrame,
        state: 'pending',
      };
      const item = saved?.frames[frame.index];
      return item ? stepState(step, item, item.status === 'generated', current) : step;
    });
    const snapshot: RunSnapshot = {
      runId: id,
      steps,
      selection: saved?.agentSelection ?? selection,
      paused: saved?.paused,
      resultId: saved?.resultId,
    };
    if (!saved) return snapshot;
    if (action === 'export') {
      if (input.format === 'webm')
        return {
          ...snapshot,
          viewRequired: 'Open Animation Sequence in Create, choose this saved run and export WebM.',
        };
      check(!input.format || input.format === 'gif', 'Unsupported export format.');
      check(
        steps.every((step) => step.state === 'done'),
        'Finish every step first.',
      );
      if (saved.resultId) return snapshot;
      const { file, jobId } = await post('export-gif', { allowReduced: input.allowReduced });
      if (!file || !jobId)
        return {
          ...snapshot,
          viewRequired: 'Open this run in Create to download the export. No completed job owns it.',
        };
      return { ...snapshot, output: { file, jobId } };
    }
    const next = steps.find((step) => step.state !== 'done');
    if (next && (next.state === 'pending' || next.state === 'failed')) {
      const frame = plan.frames.find((f) => f.id === next.id)!;
      const handoff = prepareHandoff(view(saved), frame, frame.prompt, false);
      if (handoff)
        snapshot.handoff = {
          ...handoff,
          aspectRatio: contract.aspectRatio,
          imageSize: contract.imageSize,
        };
    }
    return snapshot;
  };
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
        const captured = await ctx.outputs.capture({ file });
        await edit(async () => {
          const latest = await store.load(offer.runId, offer.workspaceId);
          if (latest.exports.some((e) => e.path === latest.paths.runDir + '/exports/' + file)) {
            latest.resultId = captured.catalogId;
            await store.save(latest, false);
          }
        });
        return captured;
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
