import type { ExtensionServerContext, ExtensionImageFile } from '@cozy-extensions/sdk';
import { archive } from '../../shared/archive';
import { gridPieceId, type GridInfo, type GridPiece } from '../shared/grid';
import { check, type Store } from './store';
import { supported, type rowFiles } from './rows';
const maxPixels = 4 * 1024 * 1024;

const edge = (n: unknown): n is number => Number.isInteger(n) && typeof n === 'number' && n >= 1 && n <= 64;
function piecesOf(value: unknown, total: number) {
  check(Array.isArray(value) && value.length === total);
  const indexes = new Map(Array.from({ length: total }, (_, i) => [gridPieceId(i), i]));
  return value.map((item) => {
    check(item && typeof item === 'object' && !Array.isArray(item));
    const { id, label } = item as GridPiece;
    const index = indexes.get(id);
    check(
      index !== undefined &&
        typeof label === 'string' &&
        label.length <= 80 &&
        !/[\u0000-\u001f\u007f-\u009f]/.test(label),
    );
    indexes.delete(id);
    return { id, label, index };
  });
}

function reorder(info: GridInfo, columns: number, ordered: ReturnType<typeof piecesOf>, source: Uint8Array) {
  const { cellWidth, cellHeight, width } = info;
  const rgba = new Uint8Array(source.length);
  function point(i: number) {
    return { x: (i % columns) * cellWidth, y: Math.floor(i / columns) * cellHeight };
  }
  const pieces = ordered.map(({ id, label, index }, i) => {
    const from = point(index),
      to = point(i);
    for (let line = 0; line < cellHeight; line++) {
      const start = ((from.y + line) * width + from.x) * 4;
      rgba.set(source.subarray(start, start + cellWidth * 4), ((to.y + line) * width + to.x) * 4);
    }
    const tags = [
      ...new Set(
        label
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
      ),
    ];
    return { id, label, tags, source: from, ...to, width: cellWidth, height: cellHeight };
  });
  return { rgba, pieces };
}

export function gridFiles(ctx: ExtensionServerContext, store: Store, files: ReturnType<typeof rowFiles>) {
  async function bytes(image: ExtensionImageFile) {
    const done = await files.temporary(image);
    try {
      return new Uint8Array(await store.read(image.file));
    } finally {
      await done();
    }
  }
  return async (workspaceId: string, action: string, input: Record<string, unknown>) => {
    const { catalogImageId, sourceHash, columns, rows } = input;
    check(typeof catalogImageId === 'string' && catalogImageId);
    if (action !== 'inspect') check(typeof sourceHash === 'string' && /^[0-9a-f]{64}$/.test(sourceHash));
    const entry = await ctx.catalog.image(catalogImageId);
    check(entry?.workspaceId === workspaceId && supported(entry.mimeType));
    if (entry.width && entry.height)
      check(entry.width * entry.height <= maxPixels, 'The sheet must fit within 4,194,304 pixels.');
    const source = { imageId: catalogImageId, workspaceId };
    const copy = await ctx.images.process({ op: 'copy', source });
    const done = await files.temporary(copy);
    try {
      const { width, height, file } = copy;
      check(width * height <= maxPixels, 'The sheet must fit within 4,194,304 pixels.');
      if (action !== 'inspect')
        check(sourceHash === copy.sha256, 'The source has changed. Select the sheet again.');
      if (action === 'source') {
        const png = await ctx.images.process({ op: 'encode', source: { file }, format: 'png' });
        const body = await bytes(png);
        check((await ctx.catalog.image(catalogImageId))?.workspaceId === workspaceId);
        return new Response(body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } });
      }
      check(
        edge(columns) &&
          edge(rows) &&
          columns * rows >= 2 &&
          columns * rows <= 256 &&
          width % columns === 0 &&
          height % rows === 0,
        'Choose a regular grid of 2 to 256 cells with equal dimensions.',
      );
      const info: GridInfo = {
        sourceHash: copy.sha256,
        width,
        height,
        cellWidth: width / columns,
        cellHeight: height / rows,
      };
      if (action === 'inspect') return Response.json(info);
      check(action === 'export');
      const order = piecesOf(input.pieces, columns * rows);
      const original = await ctx.images.process({ op: 'readRgba', source: { file } });
      const { rgba, pieces } = reorder(info, columns, order, original.rgba);
      const png = await ctx.images.process({ op: 'encode', format: 'png', source: { width, height, rgba } });
      const zip = archive();
      await zip.add('atlas.png', new Blob([await bytes(png)]));
      const manifest = {
        version: 1,
        mode: 'regular_grid',
        atlas: { file: 'atlas.png', width, height },
        sourceHash: info.sourceHash,
        columns,
        rows,
        pieces,
      };
      await zip.add('manifest.json', new Blob([JSON.stringify(manifest, null, 2)]));
      check((await ctx.catalog.image(catalogImageId))?.workspaceId === workspaceId);
      return new Response(zip.finish(), {
        headers: {
          'Content-Type': 'application/zip',
          'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="sprite-grid.zip"',
        },
      });
    } finally {
      await done();
    }
  };
}
