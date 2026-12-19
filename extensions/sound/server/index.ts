import { defineServer, defineTool, ToolError } from '@cozy-extensions/sdk';
import { presets, type Offer, type Preset } from '../presets';

export default defineServer(ctx => {
  const views = new Map<string, { seen: number; focused: boolean; offer?: Offer }>();
  function current() {
    for (const [id, view] of views) if (Date.now() - view.seen > 35000) views.delete(id);
    return [...views.values()].sort((a,b) => Number(b.focused) - Number(a.focused) || b.seen - a.seen)[0];
  }
  return {
    tools: {
      sound_status: defineTool(() => {
        const view = current();
        return { open: !!view, pending: view?.offer?.preset ?? null };
      }),
      sound_enqueue: defineTool(input => {
        const preset = input.preset as Preset;
        if (Object.keys(input).length !== 1 || !presets.includes(preset))
          throw new ToolError('invalid_preset', 'Choose a Sound preset.');
        const view = current();
        if (!view) throw new ToolError('view_closed', 'Open Sound in Studio.', 409);
        if (view.offer) throw new ToolError('pending', 'Review the pending preset first.', 409);
        view.offer = { preset, id: crypto.randomUUID() };
        ctx.events.emit('queued', {});
        return { preset, needsUserReview: true };
      }),
    },
    routes: {
      async fetch(request) {
        const { pathname, searchParams } = new URL(request.url);
        if (request.method === 'GET' && pathname === '/workspaces')
          return Response.json(await ctx.catalog.workspaces());
        if (request.method === 'GET' && pathname === '/picture') {
          const id = searchParams.get('id');
          const workspaceId = searchParams.get('workspace');
          if (!id || !/^[\w.:-]{1,256}$/.test(id) || !workspaceId) return new Response(null, {status: 400});
          const image = await ctx.catalog.image(id);
          if (!image || image.workspaceId !== workspaceId) return new Response(null, {status: 404});
          return Response.json({ id, workspaceId, tags: image.tags, thumbnailUrl: image.thumbnailUrl },
            { headers: { 'Cache-Control': 'no-store' } });
        }
        if (request.method === 'POST' && pathname === '/view') {
          const { id, close, focused, reviewed } = await request.json().catch(() => null) ?? {};
          if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return new Response(null, {status: 400});
          current();
          const offer = views.get(id)?.offer;
          if (close) views.delete(id);
          else views.set(id, { seen: Date.now(), focused: !!focused, offer: offer?.id === reviewed ? undefined : offer });
          return Response.json(views.get(id)?.offer ?? null);
        }
        return new Response(null, {status: 404});
      },
    },
  };
});
