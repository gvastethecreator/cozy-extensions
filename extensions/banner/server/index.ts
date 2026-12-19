import { defineServer, ToolError } from '@cozy-extensions/sdk';
import { bannerDraft } from '../shared/banner';
import { workflow } from '../shared/workflow';
import { generation } from './generation';
import { agentTools } from './tools';
import { store } from './store';

export default defineServer((ctx) => {
  const drafts = store(ctx);
  const { runs, read } = generation(ctx, drafts);
  const { tools, receive } = agentTools(ctx, drafts, read);
  return {
    tools,
    workflows: { banner: { ...workflow, runs } },
    routes: {
      async fetch(request: Request) {
        const { pathname, searchParams: q } = new URL(request.url);
        try {
          const workspaceId = await drafts.workspace(q.get('workspaceId'));
          if (pathname === '/render' && request.method === 'POST')
            return receive(request, workspaceId, q);
          if (pathname === '/draft' && request.method === 'PUT') {
            const parsed = bannerDraft.safeParse(await request.json());
            if (!parsed.success) throw new ToolError('invalid', 'Check the banner fields.');
            return Response.json(await drafts.update(workspaceId, () => parsed.data));
          }
          if (request.method !== 'GET') return new Response(null, { status: 405 });
          if (pathname === '/draft') return Response.json(await read(workspaceId));
          if (pathname === '/images') {
            let cursor = q.get('cursor') || undefined;
            const term = (q.get('q') || '').trim().toLowerCase();
            const images = [];
            for (let page = 0; page < 12; page++) {
              const result = await ctx.catalog.page({
                workspaceId,
                cursor,
                limit: 4 - images.length,
              });
              for (const {
                id,
                workspaceId: space,
                prompt,
                name,
                thumbnailUrl,
                tags,
              } of result.images) {
                if (
                  space === workspaceId &&
                  [name, prompt, ...tags].join(' ').toLowerCase().includes(term)
                )
                  images.push({ id, prompt: prompt || name, thumbnailUrl });
              }
              cursor = result.nextCursor || undefined;
              if (!cursor || images.length === 4) break;
            }
            return Response.json({ images, cursor: cursor ?? null });
          }
          if (pathname === '/image') {
            const id = q.get('id') || '';
            const info = await ctx.catalog.image(id);
            if (
              !info ||
              info.workspaceId !== workspaceId ||
              (info.width ?? 0) * (info.height ?? 0) > 16777216
            )
              throw new ToolError('missing', 'Choose another image.', 404);
            const asset = await ctx.catalog.imageBytes(
              id,
              info.mimeType === 'image/svg+xml' ? { maxEdge: 2048 } : undefined,
            );
            if (!asset || !['image/png', 'image/jpeg', 'image/webp'].includes(asset.mimeType))
              throw new ToolError('format', 'Use a static image.');
            return new Response(new Uint8Array(asset.bytes), {
              headers: { 'Content-Type': asset.mimeType, 'Cache-Control': 'private, no-store' },
            });
          }
          return new Response(null, { status: 404 });
        } catch (e) {
          if (e instanceof ToolError) return Response.json({ error: e.code }, { status: e.status });
          throw e;
        }
      },
    },
  };
});
