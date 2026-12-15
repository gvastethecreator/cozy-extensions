import { createHash } from 'node:crypto';
import type { ExtensionServerContext, ExtensionImageFile, ExtensionImageCopy } from '@cozy-extensions/sdk';
import { archive } from './archive';
import { sampleNearest, type PixelInput, type PixelPreview, type PixelSource } from './pixel';
import { edgeScan, classifySource, mergeChecks } from './pixelSource';
import { measureCell, planRoot, shiftCell } from './pixelRoot';

type Code = 'invalid' | 'source' | 'changed' | 'limit' | 'processing';
const messages = {
  invalid: 'Check the grid, cell shape, palette, pivot and playback settings.',
  source: 'Choose one available source in this workspace.',
  changed: 'The source or settings changed. Preview again.',
  limit: 'Choose a smaller sheet, sequence or output.',
  processing: 'Could not convert this image.',
};
class PixelError extends Error {
  constructor(readonly code: Code) {
    super(messages[code]);
  }
}
function requireValue(value: unknown, code: Code = 'invalid'): asserts value {
  if (!value) throw new PixelError(code);
}
const range = (value: unknown, max: number, min = 1): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const id = (value: unknown): value is string => typeof value === 'string' && !!value && value.length <= 200;
const transfer = 4194304;
const sheetLimit = 16 * 1024 * 1024;
type Strip = { file: string; width: number; height: number; left?: number; top?: number };
export type PixelRun = {
  columns: number;
  rows: number;
  width: number;
  height: number;
  strips: Strip[];
  temporal: boolean;
  motion?: string;
  /** Set for frames that belong to one animation, which can share a root. */
  animation?: boolean;
};
type Access = {
  read: (file: string) => Promise<Buffer>;
  temporary: (image: ExtensionImageFile | ExtensionImageCopy) => Promise<() => Promise<void>>;
  catalog?: boolean;
  run: (source: Exclude<PixelSource, { catalogImageId: string }>, workspaceId: string) => Promise<PixelRun>;
};

function settings(input: PixelInput, layout: PixelRun) {
  const { semantics, pivot, fps, loop, colors, cellWidth, cellHeight, lock } = input;
  const { width: w, height: h, columns, rows } = layout;
  const temporal = semantics === 'animation' || semantics === 'effects';
  requireValue(temporal || semantics === 'variants' || semantics === 'still-assets');
  requireValue(temporal === layout.temporal);
  // Only frames of one animation share a root: not sheets chosen from the Library, not effects.
  requireValue(lock === undefined || (typeof lock === 'boolean' && (!lock || (semantics === 'animation' && layout.animation))));
  requireValue(
    temporal ? range(fps, 60) && typeof loop === 'boolean' && pivot : fps === undefined && loop === undefined,
  );
  requireValue(range(colors, 256, 2) && range(columns, 64) && range(rows, 64) && columns * rows <= 256);
  requireValue(
    range(w, 8192) &&
      range(h, 8192) &&
      range(cellWidth, 1024) &&
      range(cellHeight, 1024) &&
      w * cellHeight === h * cellWidth,
  );
  if (pivot !== undefined)
    requireValue(
      Array.isArray(pivot) &&
        pivot.length === 2 &&
        pivot.every((v, i) => Number.isFinite(v) && v >= 0 && v <= (i ? h : w)),
    );
  const width = cellWidth * columns,
    height = cellHeight * rows;
  requireValue(
    width <= 8192 &&
      height <= 8192 &&
      width * height <= transfer &&
      w * h * columns * rows <= 64 * 1024 * 1024,
    'limit',
  );
  requireValue(layout.strips.length > 0 && layout.strips.length <= columns, 'source');
  const outputPivot: [number, number] | null = pivot
    ? [(pivot[0] * cellWidth) / w, (pivot[1] * cellHeight) / h]
    : null;
  return { width, height, columns, rows, outputPivot };
}

export function pixelServer(ctx: ExtensionServerContext, access: Access) {
  const process = ctx.images.process;
  async function selection(input: Record<string, unknown>, workspace: string | null) {
    const ids = input.imageIds;
    requireValue(
      access.catalog &&
        Array.isArray(ids) &&
        ids.length >= 1 &&
        ids.length <= 32 &&
        new Set(ids).size === ids.length &&
        ids.every(id),
      'source',
    );
    const images = [];
    let workspaceId = workspace;
    for (const imageId of ids) {
      const item = await ctx.catalog.image(imageId);
      requireValue(
        item &&
          item.workspaceId &&
          item.id === imageId &&
          ['image/png', 'image/jpeg', 'image/webp'].includes(item.mimeType),
        'source',
      );
      workspaceId ??= item.workspaceId;
      requireValue(item.workspaceId === workspaceId, 'source');
      images.push({
        id: imageId,
        width: item.width,
        height: item.height,
        thumbnailUrl:
          'images/' + encodeURIComponent(imageId) + '?workspaceId=' + encodeURIComponent(workspaceId),
      });
    }
    requireValue(
      (await ctx.catalog.workspaces()).some((ws) => ws.id === workspaceId),
      'source',
    );
    return Response.json({ workspaceId, images });
  }
  /** Read one strip in horizontal bands. `top` is the band's first line within the strip. */
  async function readStrip(
    strip: Strip,
    layout: PixelRun,
    rows: number,
    each: (pixels: { width: number; height: number; rgba: Uint8Array }, top: number) => void,
  ) {
    const { file, width: w, height: h } = strip;
    requireValue(
      range(w, 8192) && h === layout.height * rows && w % layout.width === 0 && w * h <= sheetLimit,
      'source',
    );
    const lines = Math.floor(transfer / w);
    for (let y = 0; y < h; y += lines) {
      const band = Math.min(h - y, lines);
      const full = strip.left === undefined && strip.top === undefined && h === band;
      const region = { left: strip.left ?? 0, top: (strip.top ?? 0) + y, width: w, height: band };
      const pixels = await process({ op: 'readRgba', source: { file }, ...(full ? {} : { region }) });
      requireValue(pixels.width === w && pixels.height === band, 'source');
      each(pixels, y);
    }
  }
  /** Classify the source locally. It never changes a conversion. */
  async function inspect(layout: PixelRun, rows: number) {
    const checks = [];
    for (const strip of layout.strips) {
      const scan = edgeScan(strip.width);
      await readStrip(strip, layout, rows, (pixels) => scan.add(pixels.rgba, pixels.height));
      checks.push(classifySource(scan.done()));
    }
    const check = mergeChecks(checks);
    return Response.json(
      { source: check, cellWidth: layout.width, cellHeight: layout.height },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  async function convert(input: PixelInput, workspace: string, layout: PixelRun, expected?: string) {
    const { width, height, columns, rows, outputPivot } = settings(input, layout);
    const { colors, cellWidth, cellHeight, semantics, pivot, fps, loop, lock } = input;
    const target = { width, height, rgba: new Uint8Array(width * height * 4) };
    // Bind the reviewed grid, playback settings and source pixels to this export.
    const hash = createHash('sha256').update(
      JSON.stringify([
        workspace,
        input.source,
        layout.width,
        layout.height,
        layout.motion,
        colors,
        cellWidth,
        cellHeight,
        semantics,
        pivot,
        fps,
        loop,
        lock,
      ]),
    );
    let offset = 0;
    for (const strip of layout.strips) {
      const partWidth = (strip.width / layout.width) * cellWidth;
      requireValue(offset + partWidth <= width, 'source');
      await readStrip(strip, layout, rows, (pixels, y) => {
        hash.update(pixels.rgba);
        sampleNearest(pixels, y, target, offset, partWidth, height, strip.height);
      });
      offset += partWidth;
    }
    requireValue(offset === width, 'source');
    // The root of every frame, measured on the output cells. Reported for animations and moved only on request.
    let steady: PixelPreview['steady'];
    if (layout.animation && semantics === 'animation') {
      const cells = Array.from({ length: rows * columns }, (_, i) => [
        (i % columns) * cellWidth,
        Math.floor(i / columns) * cellHeight,
      ]);
      const plan = planRoot(
        cells.map(([x, y]) => measureCell(target.rgba, width, x, y, cellWidth, cellHeight)),
        cellWidth,
        cellHeight,
      );
      if (lock)
        plan.frames.forEach((frame, i) =>
          shiftCell(target.rgba, width, cells[i][0], cells[i][1], cellWidth, cellHeight, frame.shift),
        );
      steady = { root: plan.root, locked: !!lock, frames: plan.frames };
    }
    const sourceHash = hash.digest('hex');
    requireValue(expected === undefined || sourceHash === expected, 'changed');
    const nearest = await process({ op: 'encode', source: target, format: 'png' });
    const release = await access.temporary(nearest);
    try {
      const result = await process({ op: 'quantize', source: { file: nearest.file }, colors });
      const done = await access.temporary(result);
      try {
        const palette = result.palette;
        if (!expected) {
          const url = async (file: string) =>
            'data:image/png;base64,' + (await access.read(file)).toString('base64');
          const preview: PixelPreview = {
            sourceHash,
            width,
            height,
            columns,
            rows,
            outputPivot,
            palette,
            png: await url(result.file),
            nearestPng: await url(nearest.file),
            ...(steady && { steady }),
          };
          return Response.json(preview, { headers: { 'Cache-Control': 'no-store' } });
        }
        const zip = archive();
        const add = async (name: string, file: string) =>
          zip.add(name, new Blob([new Uint8Array(await access.read(file))]));
        await add('sheet.png', result.file);
        const frames = [];
        const pixels = await process({ op: 'readRgba', source: { file: result.file } });
        for (let i = 0; i < rows * columns; i++) {
          const left = (i % columns) * cellWidth,
            top = Math.floor(i / columns) * cellHeight;
          const file = 'frames/frame-' + String(i + 1).padStart(3, '0') + '.png';
          const rgba = new Uint8Array(cellWidth * cellHeight * 4);
          for (let y = 0; y < cellHeight; y++) {
            const start = ((top + y) * width + left) * 4;
            rgba.set(pixels.rgba.subarray(start, start + cellWidth * 4), y * cellWidth * 4);
          }
          const frame = await process({
            op: 'encode',
            source: { width: cellWidth, height: cellHeight, rgba },
            format: 'png',
          });
          const cleanup = await access.temporary(frame);
          try {
            await add(file, frame.file);
          } finally {
            await cleanup();
          }
          frames.push({ file, index: i, x: left, y: top, width: cellWidth, height: cellHeight });
        }
        const manifest = {
          version: 1,
          mode: 'pixel-art',
          sourceHash,
          sourceCell: [layout.width, layout.height],
          sheet: { file: 'sheet.png', width, height },
          columns,
          rows,
          cell: [cellWidth, cellHeight],
          palette,
          colors,
          semantics,
          pivot,
          outputPivot,
          fps,
          loop,
          motionPreset: layout.motion,
          ...(steady?.locked && {
            rootLock: { root: steady.root, shifts: steady.frames.map((f) => f.shift) },
          }),
          frames,
        };
        await zip.add('manifest.json', new Blob([JSON.stringify(manifest, null, 2)]));
        return new Response(zip.finish(), {
          headers: {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="pixel-art.zip"',
            'Cache-Control': 'no-store',
          },
        });
      } finally {
        await done();
      }
    } finally {
      await release();
    }
  }

  /** Resolve either kind of source to its layout, and release any copy afterwards. */
  async function withSource(
    input: Record<string, unknown>,
    workspace: string,
    use: (layout: PixelRun, rows: number) => Promise<Response>,
  ) {
    const source = input.source as PixelSource;
    requireValue(source && typeof source === 'object' && !Array.isArray(source), 'source');
    if ('catalogImageId' in source) {
      const { catalogImageId, columns, rows } = source;
      requireValue(access.catalog && id(catalogImageId) && Object.keys(source).length === 3, 'source');
      requireValue(range(columns, 64) && range(rows, 64) && columns * rows <= 256);
      const live = async () =>
        requireValue((await ctx.catalog.image(catalogImageId))?.workspaceId === workspace, 'source');
      await live();
      const copy = await process({
        op: 'copy',
        source: { imageId: catalogImageId, workspaceId: workspace },
      });
      const release = await access.temporary(copy);
      try {
        requireValue(copy.width % columns === 0 && copy.height % rows === 0);
        const result = await use(
          {
            columns,
            rows,
            width: copy.width / columns,
            height: copy.height / rows,
            temporal: input.semantics === 'animation' || input.semantics === 'effects',
            strips: [copy],
          },
          rows,
        );
        await live();
        return result;
      } finally {
        await release();
      }
    }
    requireValue(id(source.runId), 'source');
    const run = await access.run(source, workspace).catch(() => null);
    requireValue(run, 'source');
    return use({ ...run, animation: true }, 1);
  }

  return async (action: string, workspace: string | null, body: Record<string, unknown>) => {
    try {
      requireValue(!Object.hasOwn(body, 'workspaceId') || body.workspaceId === workspace, 'source');
      if (action === 'selection') return await selection(body, workspace);
      requireValue(action === 'preview' || action === 'export' || action === 'inspect');
      requireValue(workspace && (await ctx.catalog.workspaces()).some((ws) => ws.id === workspace), 'source');
      if (action === 'inspect') return await withSource(body, workspace, (layout, rows) => inspect(layout, rows));
      const expected =
        action === 'export' && typeof body.sourceHash === 'string' ? body.sourceHash : undefined;
      requireValue(action === 'preview' || (expected && /^[a-f0-9]{64}$/.test(expected)), 'changed');
      const input = body as unknown as PixelInput;
      return await withSource(body, workspace, (layout) => convert(input, workspace, layout, expected));
    } catch (e) {
      const code = e instanceof PixelError ? e.code : 'processing';
      return Response.json({ code, error: messages[code] }, { status: 409 });
    }
  };
}
