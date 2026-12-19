import { defineTool, ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';
import { z } from 'zod';
import { writeFile } from 'node:fs/promises';
import type { store } from './store';
import { bannerDraft, type BannerDraft } from '../shared/banner';

const scope = z.strictObject({ workspaceId: z.string().min(1).max(128) });
const revision = scope.extend({ revision: z.int().nonnegative() });
const save = scope.extend({ draft: bannerDraft });
const prepare = revision.extend({ cell: z.int().min(1).max(3) });
function parse<T>(schema: z.ZodType<T>, input: unknown) {
  const out = schema.safeParse(input);
  if (!out.success) throw new ToolError('invalid', out.error.issues[0].message);
  return out.data;
}
function current(draft: BannerDraft, expected: number) {
  if (draft.revision !== expected) throw new ToolError('stale', 'Read the latest revision.', 409);
  if (draft.cells.some((c) => c.receipt?.state === 'running'))
    throw new ToolError('busy', 'Finish the pending picture first.', 409);
}

// The page supplies pixels from the same renderer as Download, only for the requested revision.
export function agentTools(
  ctx: ExtensionServerContext,
  drafts: ReturnType<typeof store>,
  read: (ws: string) => Promise<BannerDraft>,
) {
  const pending = new Map<
    string,
    { token: string; revision: number; finish: (png: Buffer | null) => void }
  >();
  function publish(workspaceId: string, draft: BannerDraft) {
    ctx.events.emit('updated', { workspaceId, revision: draft.revision });
    return draft;
  }
  const tools = {
    banner_read: defineTool(async (input) =>
      read(await drafts.workspace(parse(scope, input).workspaceId)),
    ),
    banner_save: defineTool(async (input) => {
      const { workspaceId, draft } = parse(save, input);
      await drafts.workspace(workspaceId);
      for (const c of draft.cells) {
        if (
          c.imageId &&
          !/^example-[012]$/.test(c.imageId) &&
          (await ctx.catalog.image(c.imageId))?.workspaceId !== workspaceId
        )
          throw new ToolError('missing', 'Use images from this workspace.', 404);
        delete c.receipt;
      }
      return publish(
        workspaceId,
        await drafts.update(workspaceId, (old) => {
          current(old, draft.revision);
          return draft;
        }),
      );
    }),
    banner_prepare: defineTool(async (input) => {
      const { workspaceId, revision, cell } = parse(prepare, input);
      await drafts.workspace(workspaceId);
      const requestId = 'batch-' + crypto.randomUUID();
      const draft = await drafts.update(workspaceId, (old) => {
        current(old, revision);
        const target = old.cells[cell - 1];
        if (!target.prompt.trim()) throw new ToolError('empty', 'Save a picture prompt first.');
        target.receipt = { requestId, state: 'running', jobId: null };
        return { ...old };
      });
      publish(workspaceId, draft);
      return {
        revision: draft.revision,
        requestId,
        workspaceId,
        recipeId: 'banner',
        count: 1,
        prompt: draft.cells[cell - 1].prompt,
        recipeParams: { runId: 'canvas', runItemId: 'cell-' + cell, dispatchId: requestId },
      };
    }),
    banner_export: defineTool(async (input) => {
      const { workspaceId, revision: rev } = parse(revision, input);
      await drafts.workspace(workspaceId);
      const draft = await read(workspaceId);
      current(draft, rev);
      if (!draft.cells.every((c) => c.imageId))
        throw new ToolError('empty', 'Fill all three cells.');
      if (pending.has(workspaceId))
        throw new ToolError('busy', 'An export is already running.', 409);
      const token = crypto.randomUUID();
      const png = await new Promise<Buffer | null>((resolve) => {
        const timer = setTimeout(() => finish(null), 4500);
        function finish(data: Buffer | null) {
          clearTimeout(timer);
          pending.delete(workspaceId);
          resolve(data);
        }
        pending.set(workspaceId, { token, revision: rev, finish });
        ctx.events.emit('render', { workspaceId, revision: rev, token });
      });
      if (!png)
        throw new ToolError(
          'editor_required',
          'Open Banners in this workspace and check all three images.',
          409,
        );
      current(await drafts.read(workspaceId), rev);
      const filePath = ctx.storage.file('banner-' + token + '.png');
      await writeFile(filePath, png, { flag: 'wx' });
      return { filePath, width: 1920, height: 960, revision: rev };
    }),
  };
  async function receive(request: Request, workspaceId: string, q: URLSearchParams) {
    const job = pending.get(workspaceId);
    if (!job || job.token !== q.get('token') || String(job.revision) !== q.get('revision'))
      throw new ToolError('stale', 'No pending export.', 409);
    const size = Number(request.headers.get('Content-Length'));
    if (!size || size > 8 * 1024 * 1024) throw new ToolError('size', 'Invalid image size.');
    const png = Buffer.from(await request.arrayBuffer());
    if (
      png.length !== size ||
      size < 32 ||
      png.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      png.readUInt32BE(16) !== 1920 ||
      png.readUInt32BE(20) !== 960
    )
      throw new ToolError('invalid', 'Invalid image.');
    job.finish(png);
    return new Response(null, { status: 204 });
  }
  return { tools, receive };
}
