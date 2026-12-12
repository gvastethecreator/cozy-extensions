import {
  defineTool,
  ToolError,
  type ExtensionServerContext,
  type ExtensionCatalogImage,
} from '@cozy-extensions/sdk';

const valid = (id: unknown): id is string => typeof id === 'string' && /^[\w.:-]{1,256}$/.test(id);
const headers = { 'Cache-Control': 'no-store' };
const summary = ({ id, thumbnailUrl, width, height }: ExtensionCatalogImage) => ({
  id,
  thumbnailUrl,
  width,
  height,
});

export function libraryRoutes(
  ctx: ExtensionServerContext,
  selection: { name: string; min: number; max: number; next: string },
) {
  const proposals = new Map<string, { ids: string[]; expires: number }>();
  async function requireImage(workspaceId: string, id: string) {
    const entry = await ctx.catalog.image(id);
    if (!entry || entry.workspaceId !== workspaceId || entry.id !== id)
      throw new ToolError('unavailable', 'Choose live images in this workspace.', 404);
    if (!['image/png', 'image/webp', 'image/jpeg'].includes(entry.mimeType))
      throw new ToolError('format', 'Choose static PNG, JPEG or WebP images.');
    if ((entry.width ?? 0) * (entry.height ?? 0) > 4 * 1024 * 1024)
      throw new ToolError('large', 'Choose images with at most 4,194,304 pixels.');
    return summary(entry);
  }
  return {
    tools: {
      [selection.name]: defineTool(async ({ workspaceId, imageIds, ...rest }) => {
        if (
          !valid(workspaceId) ||
          Object.keys(rest).length ||
          !Array.isArray(imageIds) ||
          imageIds.length < selection.min ||
          imageIds.length > selection.max ||
          !imageIds.every(valid) ||
          new Set(imageIds).size !== imageIds.length
        )
          throw new ToolError(
            'invalid_selection',
            'Pass a workspaceId and ' + selection.min + '–' + selection.max + ' different imageIds.',
          );
        for (const id of imageIds) await requireImage(workspaceId, id);
        for (const [key, item] of proposals) if (item.expires <= Date.now()) proposals.delete(key);
        if (!proposals.has(workspaceId) && proposals.size >= 8)
          throw new ToolError('busy', 'Review pending selections first.', 409);
        proposals.set(workspaceId, { ids: imageIds.slice(), expires: Date.now() + 300000 });
        return {
          count: imageIds.length,
          workspaceId,
          needsUserReview: true,
          next: selection.next,
        };
      }),
    },
    routes: {
      async fetch(request: Request) {
        const { pathname, searchParams } = new URL(request.url);
        const workspaceId = searchParams.get('workspaceId');
        if (request.method !== 'GET' || !valid(workspaceId)) return new Response(null, { status: 400 });
        try {
          if (pathname === '/images') {
            const cursor = searchParams.get('cursor') || undefined;
            if (cursor && cursor.length > 2048) return new Response(null, { status: 400 });
            const page = await ctx.catalog.page({ workspaceId, cursor, limit: 18 });
            return Response.json(
              {
                images: page.images.filter((image) => image.workspaceId === workspaceId).map(summary),
                nextCursor: page.nextCursor,
              },
              { headers },
            );
          }
          if (pathname === '/proposal') {
            const item = proposals.get(workspaceId);
            if (!item || item.expires <= Date.now()) return Response.json({ images: [] }, { headers });
            const images = [];
            for (const id of item.ids) images.push(await requireImage(workspaceId, id));
            return Response.json({ images }, { headers });
          }
          const imageId = searchParams.get('imageId');
          if (pathname === '/pixels' && valid(imageId)) {
            await requireImage(workspaceId, imageId);
            const { rgba, width, height } = await ctx.images.process({
              op: 'readRgba',
              source: { imageId, workspaceId },
            });
            const body = new Uint8Array(8 + rgba.length);
            const view = new DataView(body.buffer);
            view.setUint32(0, width);
            view.setUint32(4, height);
            body.set(rgba, 8);
            return new Response(body, {
              headers: { ...headers, 'Content-Type': 'application/octet-stream' },
            });
          }
          return new Response(null, { status: 404 });
        } catch (error) {
          return Response.json(
            { error: error instanceof ToolError ? error.code : 'unavailable' },
            { status: 400, headers },
          );
        }
      },
    },
  };
}
