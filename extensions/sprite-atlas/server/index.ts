import type { RunStep, RunSnapshot } from '@cozy-extensions/sdk';
import { editorAction, stepState } from '../../shared/agentRun';
import { createSpriteAtlasContract, requiresIdleAnchor } from '../shared/contract';
import { prepareRow } from '../ui/handoff';
import { imported } from './store';
import { defineServer, defineTool, ToolError } from '@cozy-extensions/sdk';
import { RECIPE_ID, buildSpec } from '../shared/workflow';
import { check, hasAtlas, storage, view } from './store';
import { rowFiles, supported } from './rows';
import { atlasFiles, framePath } from './atlas';
import { gridFiles } from './grid';
import { isSpriteAtlasBlockedReasonKind } from '../shared/contract';
import { runService } from './runs';
import { pixelServer } from '../../shared/pixelServer';
import { atlasDimensions } from '../shared/contract';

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
  const files = rowFiles(ctx, store);
  const atlas = atlasFiles(ctx, store, files);
  const grid = gridFiles(ctx, store, files);
  const pixels = pixelServer(ctx, {
    read: store.read,
    temporary: files.temporary,
    catalog: true,
    async run(source, workspaceId) {
      check('rowId' in source && Object.keys(source).length === 3);
      const run = await store.load(source.runId, workspaceId);
      const { columns, rows, cell, frameSemantics } = run.contract;
      const idx = rows.findIndex((r) => r.id === source.rowId);
      check(
        idx >= 0 &&
          hasAtlas(run) &&
          view(run).compositionId === source.compositionId &&
          frameSemantics !== 'tiles',
      );
      const row = rows[idx];
      const shape = atlasDimensions(run.contract);
      check(shape.fits && Number.isInteger(columns) && columns > 0 && columns <= 64);
      const manifest = JSON.parse(
        (await store.read(run.paths.manifestPath, 1024 * 1024)).toString(),
      );
      const layout = manifest.frame_layout?.[idx];
      check(
        manifest.mode === 'generated_art' &&
          manifest.atlas?.width === shape.width &&
          manifest.atlas?.height === shape.height &&
          layout?.id === row.id &&
          layout.frames?.length === row.frames,
      );
      // A row may wrap. Only its real cells are sampled, skipping any padding before the next row.
      const first = rows.slice(0, idx).reduce((n, r) => n + Math.ceil(r.frames / columns), 0);
      const strips = [];
      for (let i = 0; i < row.frames; i++) {
        const frame = layout.frames[i];
        const top = (first + Math.floor(i / columns)) * cell.height;
        check(
          frame.x === (i % columns) * cell.width &&
            frame.y === top &&
            frame.width === cell.width &&
            frame.height === cell.height,
        );
        if (i % columns === 0)
          strips.push({
            file: run.paths.atlasPath,
            top,
            width: Math.min(columns, row.frames - i) * cell.width,
            height: cell.height,
          });
      }
      return {
        width: cell.width,
        height: cell.height,
        columns: row.frames,
        rows: 1,
        strips,
        temporal: frameSemantics === 'temporal',
        motion: row.motionPreset,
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
    const [kind, id, action, kindOrId, resource, frame] = parts;
    const workspaceId = url.searchParams.get('workspaceId');
    if (kind === 'pixel' && request.method === 'POST' && parts.length === 2) {
      const input = await body(request);
      return edit(() => pixels(id, workspaceId, input));
    }
    check(
      workspaceId && (await ctx.catalog.workspaces()).some((ws) => ws.id === workspaceId),
      'Choose an available workspace.',
    );
    if (kind === 'grid') {
      if (request.method === 'GET' && id === 'source' && action && parts.length === 3)
        return edit(() =>
          grid(workspaceId, 'source', {
            catalogImageId: action,
            sourceHash: url.searchParams.get('v'),
          }),
        );
      check(
        request.method === 'POST' && parts.length === 2 && (id === 'inspect' || id === 'export'),
      );
      const input = await body(request);
      check(input.workspaceId === undefined || input.workspaceId === workspaceId);
      return edit(() => grid(workspaceId, id, input));
    }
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

      if (action === 'rows' && resource === 'prompt') {
        const row = run.rows.find((r) => r.id === kindOrId);
        check(row);
        return Response.json({
          rowId: row.id,
          prompt: (await store.read(row.promptPath, 128 * 1024)).toString(),
        });
      }
      check(action === 'files');
      if (kindOrId === 'atlas' && hasAtlas(run))
        return image(await store.read(run.paths.atlasPath), 'image/png');
      if (kindOrId === 'manifest' && hasAtlas(run))
        return image(await store.read(run.paths.manifestPath), 'application/json');
      if (kindOrId === 'fixture' && run.fixture)
        return image(await store.read(run.fixture), 'image/png');
      const row = run.rows.find((r) => r.id === resource);
      check(row);
      if (kindOrId === 'frame')
        return image(await store.read(framePath(run, row, Number(frame))), 'image/png');
      if (kindOrId === 'layout-guide')
        return image(await store.read(row.layoutGuidePath), 'image/png');
      if (kindOrId === 'repeat' && run.repeats?.[row.id])
        return image(await store.read(run.repeats[row.id]), 'image/png');
      check(kindOrId === 'strip' && row.rawPath);
      const mime = /\.jpe?g$/i.test(row.rawPath)
        ? 'image/jpeg'
        : /\.webp$/i.test(row.rawPath)
          ? 'image/webp'
          : 'image/png';
      return image(await store.read(row.rawPath), mime);
    }
    check(request.method === 'POST');
    const input = await body(request);
    check(input.workspaceId === undefined || input.workspaceId === workspaceId);
    return edit(async () => {
      if (!id) {
        const run = await store.create(workspaceId, input);
        for (const row of run.rows) await files.guide(run, row);
        return Response.json(await store.save(run));
      }
      const run = await store.load(id, workspaceId);
      switch (action) {
        case 'import-row': {
          const row = run.rows.find((r) => r.id === input.rowId);
          check(row);
          check(
            input.expectedUpdatedAt === undefined || input.expectedUpdatedAt === row.updatedAt,
            'The row changed. Refresh the atlas before replacing it.',
          );
          if (input.blocked) {
            const { reasonKind, userMessage, suggestion } = input.blocked as Record<
              string,
              unknown
            >;
            check(
              typeof reasonKind === 'string' &&
                isSpriteAtlasBlockedReasonKind(reasonKind) &&
                typeof userMessage === 'string' &&
                typeof suggestion === 'string',
            );
            row.blocked = { status: 'blocked', reasonKind, userMessage, suggestion };
            row.status = 'blocked';
            row.updatedAt = new Date().toISOString();
            if (run.anchor?.rowId === row.id) run.anchor = null;
          } else {
            check(typeof input.catalogImageId === 'string' && input.catalogImageId);
            await files.attach(run, row, input.catalogImageId);
          }
          if (row.dispatch?.dispatchId) (run.superseded ??= []).push(row.dispatch.dispatchId);
          row.dispatch = null;
          row.jobId = null;
          return Response.json(await store.save(run));
        }
        case 'reconcile':
          await reconcile(run);
          return Response.json(view(run));
        case 'qa':
          await atlas.qa(run);
          break;
        case 'visual-review':
          check(
            hasAtlas(run) && input.compositionId === view(run).compositionId,
            'The atlas changed. Review the current composition before accepting it.',
          );
          run.visualReview = { status: 'accepted', acceptedAt: new Date().toISOString() };
          break;
        case 'compose-fixture':
          await atlas.compose(run, true);
          break;
        case 'compose': {
          const file = await atlas.compose(run);
          const result = await store.save(run, false);
          let jobId: string | null = null;
          for (const job of await jobs(run)) {
            if (
              job.status === 'completed' &&
              job.catalogId &&
              (await ctx.catalog.image(job.catalogId))?.workspaceId === workspaceId
            ) {
              jobId = job.id;
              offers.set(file, { jobId, runId: id, workspaceId });
              if (offers.size > 128) offers.delete(offers.keys().next().value!);
              break;
            }
          }
          return Response.json({ run: result, file, jobId });
        }
        default:
          throw new ToolError('unknown_route', 'Unknown atlas operation.', 404);
      }
      return Response.json(await store.save(run, false));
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
    const draft = input.runId ? null : createSpriteAtlasContract(params);
    const empty =
      'This preset has no rows. Choose a preset with rows, such as platformer-character.';
    if (draft) check(draft.rows.length, empty);
    const { variantsPerRow = 1 } = input.settings ?? {};
    check(
      typeof variantsPerRow === 'number' &&
        Number.isInteger(variantsPerRow) &&
        variantsPerRow >= 1 &&
        variantsPerRow <= 4,
      'Choose 1 to 4 variants per row.',
    );
    let id = input.runId;
    if (action === 'start') id = (await post('', params)).id;
    if (id && action !== 'start') {
      await post('reconcile');
      if (action === 'attach')
        await post('import-row', { rowId: input.stepId, catalogImageId: input.imageId });
    }
    if (id && ['start', 'cancel', 'continue', 'retry'].includes(action)) {
      await edit(async () => {
        const run = await store.load(id!, workspaceId);
        run.paused = action === 'cancel';
        if (action === 'start') run.agentVariantsPerRow = variantsPerRow;
        if (selection && !run.agentSelection) run.agentSelection = selection;
        await store.save(run, false);
      });
    }
    const saved = id ? await store.load(id, workspaceId) : null;
    check(action === 'plan' || saved, 'Choose a saved run.');
    const contract = saved?.contract ?? draft;
    check(contract?.rows.length, empty);
    const images = saved?.agentVariantsPerRow ?? variantsPerRow;
    const current = saved ? await jobs(saved) : [];
    const steps = contract.rows.map((row) => {
      const step: RunStep = {
        id: row.id,
        dependsOn: requiresIdleAnchor(contract, row.id) ? [contract.rows[0].id] : [],
        images,
        state: 'pending',
      };
      const item = saved?.rows.find((r) => r.id === row.id);
      return item ? stepState(step, item, imported(item), current) : step;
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
      check(!input.format || input.format === 'png', 'Unsupported export format.');
      check(
        steps.every((step) => step.state === 'done'),
        'Finish every step first.',
      );
      if (saved.resultId) return snapshot;
      const { file, jobId } = await post('compose');
      if (!file || !jobId)
        return {
          ...snapshot,
          viewRequired: 'Open this run in Create to download the export. No completed job owns it.',
        };
      return { ...snapshot, output: { file, jobId } };
    }
    const next = steps.find((step) => step.state !== 'done');
    if (next && (next.state === 'pending' || next.state === 'failed')) {
      const row = saved.rows.find((r) => r.id === next.id)!;
      const prompt = (await store.read(row.promptPath, 128 * 1024)).toString();
      const handoff = prepareRow(view(saved), row.id, prompt, images);
      if (handoff) snapshot.handoff = { ...handoff, aspectRatio: '21:9' };
    }
    return snapshot;
  };
  return {
    workflows: { [RECIPE_ID]: { buildSpec, runs } },
    tools: {
      atlas_capture: defineTool(async (args) => {
        const { file, jobId } = args;
        check(args.operation === 'outputs.capture' && typeof file === 'string');
        const offer = offers.get(file);
        check(offer && offer.jobId === jobId);
        const run = await store.load(offer.runId, offer.workspaceId);
        check(run.composition === file, 'Compose the updated atlas again.');
        const captured = await ctx.outputs.capture({ file });
        await edit(async () => {
          const latest = await store.load(offer.runId, offer.workspaceId);
          if (latest.composition === file) {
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
            { error: known ? error.message : 'The atlas operation could not be completed.' },
            { status: known ? error.status : 409 },
          );
        }
      },
    },
  };
});
