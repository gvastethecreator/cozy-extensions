import { enhancement, enhancerSettings, textRequest, checkReply } from '../shared/enhance';
import { defineServer, defineTool, ToolError } from '@cozy-extensions/sdk';
import { catalogAccess } from './local/cozyCatalog';
import { LibraryError, libraryHttpStatus } from './local/errors';
import { openLibrary } from './local/library';
import { runLibraryOperation } from './local/operations';
import { MAX_RECORD_BYTES } from './local/validate';
import { WIZARD_TOOL_NAMES, runWizardTool } from './local/wizardTools';
import { parseStrictJson } from './strictJson';
import { toolSchemas } from './toolSchemas';
import { createAnalysis } from './visual/analysis';
import { AnalysisRequestError } from './visual/requestValidation';
import { MAX_ANALYSIS_REQUEST_BYTES } from '../shared/domain/analysis/limits';

function publicError(error: unknown): ToolError {
  if (error instanceof ToolError) return error;
  if (error instanceof LibraryError) {
    const status = libraryHttpStatus(error);
    return new ToolError(
      'library_' + error.code,
      error.message.slice(0, 500),
      status === 413 || status === 404 || status === 409 ? status : 400,
      { reason: error.reason, params: error.params },
    );
  }
  if (error instanceof AnalysisRequestError)
    return new ToolError(error.code, error.message, 400, { reason: error.reason });
  return new ToolError(
    'unavailable',
    'The operation failed. Check extension storage and permissions.',
    409,
  );
}

async function payload(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max)
    throw new ToolError('too_large', 'Request too large.', 413);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > max) throw new ToolError('too_large', 'Request too large.', 413);
  try {
    const data = parseStrictJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (data && typeof data === 'object' && !Array.isArray(data))
      return data as Record<string, unknown>;
  } catch {
    /* Reject invalid UTF-8, JSON and repeated keys alike. */
  }
  throw new ToolError('invalid_json', 'Expected a JSON object with unique keys.');
}

export default defineServer((ctx) => {
  const catalog = catalogAccess(ctx);
  const library = openLibrary(ctx.storage.file('library.sqlite'), ctx.settings);
  const analysis = createAnalysis(ctx, catalog);

  // Tool and view writes share one revision stream, including asynchronous settings changes.
  let tail = Promise.resolve();
  function transact(work: () => Promise<unknown>) {
    const next = tail.then(async () => {
      const before = library.revision();
      const result = await work();
      const revision = library.revision();
      if (revision !== before) {
        try {
          ctx.events.emit('library_changed', { revision });
        } catch {
          /* A missed notification cannot undo a write. The view can poll the revision. */
        }
      }
      return { revision, result };
    });
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  const tools = Object.fromEntries(
    WIZARD_TOOL_NAMES.map((name) => [
      name,
      defineTool(async (args) => {
        const parsed = toolSchemas[name].safeParse(args);
        if (!parsed.success)
          throw new ToolError('invalid_arguments', 'Check the arguments against the tool schema.');
        try {
          return (await transact(() => runWizardTool(library, name, parsed.data, catalog))).result;
        } catch (error) {
          throw publicError(error);
        }
      }),
    ]),
  );
  tools.wizard_enhance_prompt = defineTool(async (args) => {
    const input = enhancement.safeParse(args);
    if (!input.success)
      throw new ToolError('invalid_arguments', 'Supply a prompt of 1 to 4000 characters.');
    const settings = enhancerSettings.safeParse((await library.readSettings()).enhancer);
    const request =
      settings.success && textRequest(input.data, settings.data, await ctx.analysis.list());
    if (!request)
      throw new ToolError(
        'not_ready',
        'Choose a ready provider and model in Prompt Wizard settings.',
        409,
      );
    const result = await ctx.analysis.requestText(request);
    if (!result.ok)
      throw new ToolError(
        result.code,
        'The text request failed. Check the configured provider.',
        409,
      );
    const checked = checkReply(input.data.prompt, result.value);
    if (checked.error)
      throw new ToolError(
        checked.error,
        'No change applied. The reply was unchanged, invalid or changed protected text.',
        409,
      );
    return checked;
  });

  async function route(request: Request) {
    const path = new URL(request.url).pathname;
    if (request.method === 'GET') {
      if (path === '/recent') {
        const recent: Awaited<ReturnType<typeof ctx.catalog.page>>['images'] = [];
        for (const workspace of await ctx.catalog.workspaces()) {
          const page = await ctx.catalog.page({ workspaceId: workspace.id, limit: 20 });
          recent.push(...page.images);
        }
        return {
          images: recent.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20),
        };
      }
      const image = /^\/(image|images)\/([A-Za-z0-9][A-Za-z0-9_-]{0,127})$/.exec(path);
      if (image) {
        const id = image[2];
        const file = await ctx.catalog.image(id);
        if (!file) throw new ToolError('image_missing', 'Image not found.', 404);
        if (image[1] === 'image') return file;
        const source = await ctx.catalog.imageBytes(id);
        if (!source || !/^image\/(png|jpeg|webp|gif)$/.test(source.mimeType))
          throw new ToolError('image_missing', 'Image not available.', 404);
        return new Response(new Uint8Array(source.bytes), {
          headers: {
            'Content-Type': source.mimeType,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      if (path === '/library/revision') return { schemaVersion: 1, revision: library.revision() };
      if (path === '/library/analyzed-catalog-ids')
        return { schemaVersion: 1, imageIds: library.listAnalyzedCatalogIds() };
      if (path === '/visual/providers') return analysis.providers();
      if (path.startsWith('/visual/result/'))
        return analysis.read(path.slice('/visual/result/'.length));
    }
    if (request.method === 'POST') {
      if (path === '/tags') {
        const { imageIds, addTags } = await payload(request, 8192);
        if (
          !Array.isArray(imageIds) ||
          imageIds.length !== 1 ||
          typeof imageIds[0] !== 'string' ||
          !Array.isArray(addTags) ||
          !addTags.length ||
          addTags.length > 24 ||
          addTags.some((t) => typeof t !== 'string' || t.length > 60 || !t.trim())
        )
          throw new ToolError('invalid_request', 'Choose one image and its tags.');
        const image = await ctx.catalog.image(imageIds[0]);
        if (!image) throw new ToolError('image_missing', 'Image not found.', 404);
        return ctx.catalog.organize({
          source: 'ui',
          workspaceId: image.workspaceId,
          imageIds: [image.id],
          addTags,
        });
      }
      if (path === '/library') {
        const { operation, input, ...extra } = await payload(request, MAX_RECORD_BYTES);
        if (typeof operation !== 'string' || Object.keys(extra).length)
          throw new ToolError('invalid_request', 'Expected a library operation.');
        return {
          schemaVersion: 1,
          ...(await transact(() => runLibraryOperation(library, operation, input, catalog))),
        };
      }
      if (path === '/enhance' || path === '/enhance/cancel') {
        const { id } = await payload(request, 256);
        if (typeof id !== 'string' || !id)
          throw new ToolError('invalid_arguments', 'Missing authorization.');
        if (path === '/enhance/cancel') {
          await ctx.analysis.cancel(id);
          return { ok: true };
        }
        const outcome = await ctx.analysis.run(id);
        return outcome.ok ? outcome : { ok: false, code: outcome.code };
      }
      if (path === '/visual/prepare')
        return analysis.prepare(await payload(request, MAX_ANALYSIS_REQUEST_BYTES));
      if (path === '/visual/analyze') {
        const {
          request: call,
          grantId,
          ...extra
        } = await payload(request, MAX_ANALYSIS_REQUEST_BYTES);
        if (Object.keys(extra).length)
          throw new ToolError('invalid_request', 'Unexpected analysis fields.');
        return analysis.start(call, grantId);
      }
      if (path.startsWith('/visual/cancel/'))
        return analysis.cancel(path.slice('/visual/cancel/'.length));
    }
    throw new ToolError('not_found', 'Unknown route.', 404);
  }
  return {
    tools,
    routes: {
      async fetch(request) {
        try {
          const answer = await route(request);
          return answer instanceof Response ? answer : Response.json(answer);
        } catch (error) {
          const { code, message, status, details } = publicError(error);
          return Response.json({ schemaVersion: 1, code, error: message, ...details }, { status });
        }
      },
    },
    async stop() {
      analysis.stop();
      await tail;
      library.close();
    },
  };
});
