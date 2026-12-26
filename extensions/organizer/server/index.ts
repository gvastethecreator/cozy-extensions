// The Organizer's server: plan and settings routes for its view and the organizer_* agent tools.
// Plans live in the extension's own SQLite file; every Library change goes through ctx.catalog.
import { ToolError, defineServer, defineTool } from '@cozy-extensions/sdk';
import {
  applyPlan,
  cancelPlan,
  confirmPlan,
  dismissPlan,
  getPlan,
  proposePlan,
  runningPlan,
  stopAnalyses,
  suggestPlan,
  undoPlan,
  type PlanContext,
} from './plans';
import { PLAN_DATABASE_FILE, openPlanStore } from './store';
import { parseSettingsPatch, readOrganizerSettings } from '../shared/settings';
import runtimeCatalog from '../runtime/catalog.json' with { type: 'json' };

type Input = Record<string, unknown>;

/** The size of the model Studio recommends, as the plan settings show it beside Download. */
const { model, mmproj } =
  runtimeCatalog.models.find((entry) => entry.recommended) ?? runtimeCatalog.models[0]!;
const downloadBytes = model.size + mmproj.size;

/** Errors as `{ error, code }`; a ToolError keeps its status, anything else is a 500. */
function errorResponse(error: unknown) {
  if (error instanceof ToolError)
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  const message = error instanceof Error ? error.message : 'The Organizer failed.';
  return Response.json({ error: message.slice(0, 500), code: 'internal' }, { status: 500 });
}

async function bodyOf(request: Request): Promise<Input> {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new ToolError('invalid_request', 'The request body must be a JSON object.');
  return body as Input;
}

export default defineServer((ctx) => {
  const store = openPlanStore(ctx.storage.file(PLAN_DATABASE_FILE));
  const getSettings = async () => readOrganizerSettings(await ctx.settings.get());
  async function settingsWithLists(query?: unknown) {
    const settings = await getSettings();
    if (query === undefined) return settings;
    if (typeof query !== 'string' || query.length > 200)
      throw new ToolError('invalid_request', 'wildcardQuery must be text of up to 200 characters.');
    if (!settings.useWildcardLists) return { ...settings, wildcardLists: [] };
    const result = await ctx.wildcards.search({ q: query, limit: 50 });
    const lists = [...result.forStyles, ...result.lists].filter((list) => list.kind === 'list');
    return {
      ...settings,
      wildcardLists: lists.map(({ id, title, entryCount }) => ({ id, title, entryCount })),
    };
  }
  const plans: PlanContext = {
    store,
    catalog: ctx.catalog,
    runtime: ctx.runtime,
    wildcards: ctx.wildcards,
    settings: getSettings,
    log: ctx.log,
  };
  // A patch must read the settings saved by the preceding tab or tool.
  let settingsWrite = Promise.resolve();
  function updateSettings(input: Input) {
    const pending = settingsWrite.then(() => saveSettings(input));
    settingsWrite = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }
  async function saveSettings(input: Input) {
    let patch: ReturnType<typeof parseSettingsPatch>;
    try {
      patch = parseSettingsPatch(input);
    } catch (error) {
      throw new ToolError(
        'invalid_request',
        error instanceof Error ? error.message : String(error),
      );
    }
    const current = await getSettings();
    const next = { ...current, ...patch };
    if (next.useWildcardLists && next.newTagLimit && patch.wildcardListIds) {
      for (const id of patch.wildcardListIds) {
        if (current.wildcardListIds.includes(id)) continue;
        const { list } = await ctx.wildcards.get(id, { limit: 1 });
        if (list.id !== id || list.kind !== 'list')
          throw new ToolError('invalid_request', 'Select a wildcard list by its exact id.');
      }
    }
    await ctx.settings.set({ ...next });
    return next;
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const method = request.method;
    if (parts[0] === 'settings' && parts.length === 1) {
      if (method === 'GET')
        return Response.json(
          await settingsWithLists(url.searchParams.get('wildcardQuery') ?? undefined),
        );
      if (method === 'PUT') return Response.json(await updateSettings(await bodyOf(request)));
    }
    if (parts[0] === 'vision-status' && parts.length === 1 && method === 'GET') {
      // The local model's state for the view: whether one is downloaded and its size, never paths.
      const status = await ctx.runtime.status().catch(() => null);
      return Response.json({
        available: status?.available ?? false,
        ready: status?.models.some((model) => model.installed) ?? false,
        downloadBytes,
      });
    }
    if (parts[0] === 'workspaces' && parts.length === 1 && method === 'GET')
      return Response.json({ workspaces: await ctx.catalog.workspaces() });
    if (parts[0] === 'images' && parts.length === 1 && method === 'POST') {
      // The view's image rows: prompt, tags and thumbnail for up to one plan of ids.
      const { ids } = await bodyOf(request);
      if (!Array.isArray(ids) || ids.length > 500 || ids.some((id) => typeof id !== 'string'))
        throw new ToolError('invalid_request', 'ids must be an array of up to 500 image ids.');
      const found = await Promise.all((ids as string[]).map((id) => ctx.catalog.image(id)));
      return Response.json({
        images: found.flatMap((image) =>
          image
            ? [
                {
                  id: image.id,
                  workspaceId: image.workspaceId,
                  prompt: image.prompt,
                  tags: image.tags,
                  thumbnailUrl: image.thumbnailUrl,
                },
              ]
            : [],
        ),
      });
    }
    if (parts[0] !== 'plans') return Response.json({ error: 'Not found' }, { status: 404 });
    if (parts.length === 1 && method === 'GET')
      return Response.json({ plans: store.list(20), running: runningPlan(plans) });
    if (parts.length === 2 && parts[1] === 'suggest' && method === 'POST')
      return Response.json(await suggestPlan(plans, await bodyOf(request)));
    if (parts.length === 2 && method === 'GET')
      return Response.json(getPlan(plans, { planId: parts[1] }));
    if (parts.length === 3 && method === 'POST') {
      const planId = parts[1];
      if (parts[2] === 'confirm') {
        const body = await bodyOf(request);
        const confirmed = await confirmPlan(
          plans,
          planId,
          body.groups === undefined ? undefined : { groups: body.groups },
        );
        return Response.json(
          body.apply === true ? await applyPlan(plans, confirmed.id, 'ui') : confirmed,
        );
      }
      if (parts[2] === 'undo') return Response.json(await undoPlan(plans, planId));
      if (parts[2] === 'dismiss') return Response.json(await dismissPlan(plans, planId));
      if (parts[2] === 'cancel') return Response.json(await cancelPlan(plans, planId));
    }
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  return {
    routes: {
      async fetch(request) {
        try {
          return await route(request as Request);
        } catch (error) {
          return errorResponse(error);
        }
      },
    },
    tools: {
      organizer_propose_plan: defineTool<Input>((args) => proposePlan(plans, args)),
      organizer_suggest_plan: defineTool<Input>((args) => suggestPlan(plans, args, 'agent')),
      organizer_get_plan: defineTool<Input>((args) => getPlan(plans, args)),
      organizer_apply_plan: defineTool<Input>((args) => applyPlan(plans, args.planId, 'agent')),
      organizer_undo_run: defineTool<Input>((args) => undoPlan(plans, args.planId)),
      organizer_get_settings: defineTool<Input>((args) => settingsWithLists(args.wildcardQuery)),
      organizer_update_settings: defineTool<Input>((args) => updateSettings(args)),
    },
    async stop() {
      await settingsWrite;
      await stopAnalyses();
      store.close();
    },
  };
});
