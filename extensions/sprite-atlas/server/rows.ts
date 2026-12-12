import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, unlink } from 'node:fs/promises';
import {
  ToolError,
  type ExtensionServerContext as Context,
  type ExtensionImageCopy,
  type ExtensionImageFile,
} from '@cozy-extensions/sdk';
import {
  isSpriteAtlasIdleRow,
  type SpriteAtlasRowState as Row,
  type SpriteAtlasRowNormalization as Normalization,
} from '../shared/contract';
import { check, now, type Store, type RecordOfRun as Run } from './store';

export const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const supported = (mimeType: string) => ['image/png', 'image/webp', 'image/jpeg'].includes(mimeType);

export function rowFiles(ctx: Context, store: Store) {
  const process = ctx.images.process;
  // Only retire a newly returned host file, and only while its identity still matches.
  async function temporary(image: ExtensionImageFile | ExtensionImageCopy) {
    check(/^image-[a-f0-9-]{36}\.(png|jpeg|webp)$/.test(image.file));
    const path = ctx.storage.file(image.file);
    const stat = await lstat(path, { bigint: true });
    check(stat.isFile() && stat.nlink === 1n && stat.size === BigInt(image.bytes));
    return async () => {
      const latest = await lstat(path, { bigint: true }).catch(() => null);
      if (
        latest?.isFile() &&
        latest.nlink === 1n &&
        latest.dev === stat.dev &&
        latest.ino === stat.ino &&
        latest.ctimeNs === stat.ctimeNs
      )
        await unlink(path);
    };
  }
  async function keep(image: ExtensionImageFile | ExtensionImageCopy, destination: string) {
    const release = await temporary(image);
    await copyFile(ctx.storage.file(image.file), ctx.storage.file(destination), constants.COPYFILE_EXCL);
    await release();
  }

  async function guide(run: Run, row: Row) {
    const cell = run.contract.cell;
    const width = cell.width * row.frames,
      height = cell.height;
    check(width > 0 && height > 0 && width <= 8192 && width * height <= 4 * 1024 * 1024);
    const rgba = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const edge = x % cell.width < 2 || x === width - 1 || y === 0 || y === height - 1;
        const value = edge ? 114 : 24;
        const offset = (y * width + x) * 4;
        rgba[offset] = rgba[offset + 1] = rgba[offset + 2] = value;
        rgba[offset + 3] = 255;
      }
    await keep(
      await process({ op: 'encode', format: 'png', source: { width, height, rgba } }),
      row.layoutGuidePath,
    );
  }

  // Keep every column. A flat background or transparent letterboxing may surround the strip.
  async function contentBand({ file, width, height }: ExtensionImageCopy) {
    const rows = Math.floor((4 * 1024 * 1024) / width);
    let first: Uint8Array | undefined,
      top = height,
      bottom = -1;
    for (let y = 0; y < height; y += rows) {
      const region = { left: 0, top: y, width, height: Math.min(rows, height - y) };
      const { rgba } = await process({ op: 'readRgba', source: { file }, region });
      first ??= rgba.slice(0, 4);
      for (let line = 0; line < region.height; line++) {
        for (let i = line * width * 4, end = i + width * 4; i < end; i += 4) {
          // Preserve even isolated pixels and faint alpha edges. Only exact matte pixels count as empty.
          if (
            rgba[i + 3] === first[3] &&
            (!rgba[i + 3] || (rgba[i] === first[0] && rgba[i + 1] === first[1] && rgba[i + 2] === first[2]))
          )
            continue;
          top = Math.min(top, y + line);
          bottom = y + line;
          break;
        }
      }
    }
    return bottom < 0 ? { top: 0, height } : { top, height: bottom - top + 1 };
  }

  async function normalize(run: Run, row: Row, original: ExtensionImageCopy) {
    const { width, height } = run.contract.cell;
    const band = await contentBand(original);
    const slot = original.width / row.frames;
    const ratio = (slot * height) / (band.height * width);
    const coverage = Math.min(ratio, 1 / ratio);
    if (slot < 8 || band.height < 8 || coverage < 0.5)
      throw new ToolError(
        'geometry_mismatch',
        'Choose a horizontal strip with ' +
          row.frames +
          ' slots for ' +
          width +
          '×' +
          height +
          ' cells. Each slot must be at least 8 pixels across and fill at least half of each side.',
        409,
      );
    const kernel = run.contract.stylePreset === 'pixel-art' ? 'nearest' : 'lanczos3';
    const fit = 1 - coverage <= 0.02 ? 'scale' : 'contain';
    const sources: { file: string }[] = [];
    const release: (() => Promise<void>)[] = [];
    try {
      for (let i = 0; i < row.frames; i++) {
        const left = Math.round(i * slot);
        const region = { ...band, left, width: Math.round((i + 1) * slot) - left };
        const cropped = await process({ op: 'crop', source: { file: original.file }, region });
        const done = await temporary(cropped);
        try {
          const scale = Math.min(width / region.width, height / region.height);
          const resized = await process({
            op: 'resize',
            source: { file: cropped.file },
            kernel: kernel === 'nearest' ? 'nearest' : 'lanczos',
            width: fit === 'scale' ? width : Math.round(region.width * scale),
            height: fit === 'scale' ? height : Math.round(region.height * scale),
          });
          release.push(await temporary(resized));
          sources.push({ file: resized.file });
        } finally {
          await done();
        }
      }
      const strip = await process({
        op: 'composite',
        columns: row.frames,
        cellWidth: width,
        cellHeight: height,
        sources,
      });
      return { strip, fit, kernel } as const;
    } finally {
      for (const done of release) await done();
    }
  }
  async function attach(run: Run, row: Row, catalogImageId: string) {
    const cell = run.contract.cell;
    check(
      cell.width * row.frames <= 8192 && cell.height <= 512 && cell.width <= 512,
      'This row is too large to replace. Its original is still available.',
    );
    const workspaceId = run.workspaceId;
    const original = await process({ op: 'copy', source: { imageId: catalogImageId, workspaceId } });
    const release = await temporary(original);
    const dir = run.paths.runDir + '/raw/' + row.id + '-' + crypto.randomUUID();
    const sourcePath = dir + '/original.' + original.mimeType.slice(6);
    const sourceSha256 = original.sha256;
    const { width: w, height: h } = original;
    const normalized = w !== run.contract.cell.width * row.frames || h !== run.contract.cell.height;
    const normalization: Normalization = {
      normalized,
      sourceSize: { w, h },
      kernel: null,
      fit: null,
      sourcePath,
      sourceSha256,
    };
    let rawPath = sourcePath;
    try {
      const result = normalized ? await normalize(run, row, original) : null;
      await store.folder(dir, true);
      await copyFile(ctx.storage.file(original.file), ctx.storage.file(sourcePath), constants.COPYFILE_EXCL);
      check(hash(await store.read(sourcePath)) === sourceSha256);
      if (result) {
        rawPath = dir + '/strip.png';
        await keep(result.strip, rawPath);
        normalization.kernel = result.kernel;
        normalization.fit = result.fit;
      }
    } finally {
      await release();
    }
    const digest = normalized ? hash(await store.read(rawPath)) : sourceSha256;
    check(
      (await ctx.catalog.image(catalogImageId))?.workspaceId === workspaceId,
      'This image is no longer available in the workspace.',
    );
    Object.assign(row, {
      rawPath,
      sourceSha256: digest,
      normalization,
      catalogImageId,
      status: 'raw_imported',
      blocked: null,
      updatedAt: now(),
    });
    if (isSpriteAtlasIdleRow(row.id) && (!run.anchor || run.anchor.rowId === row.id))
      run.anchor = { rowId: row.id, sha256: digest };
  }
  return { attach, guide, keep, temporary };
}
