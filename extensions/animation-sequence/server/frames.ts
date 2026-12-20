import { constants } from 'node:fs';
import { copyFile, lstat, unlink } from 'node:fs/promises';
import type { ExtensionImageFile, ExtensionServerContext as Context } from '@cozy-extensions/sdk';
import {
  gifDimensions,
  type AnimationSequenceFrameState as Frame,
  type AnimationSequenceRun as Run,
  type ExportAnimationSequenceGifRequest,
} from '../shared/contract';
import { check, now, type Store } from './store';

export function block(
  frame: Frame,
  reasonKind: NonNullable<Frame['blocked']>['reasonKind'],
  userMessage: string,
) {
  frame.status = 'blocked';
  frame.blocked = {
    status: 'blocked',
    reasonKind,
    userMessage,
    suggestion: 'Retry this frame or attach a matching Library image.',
  };
  frame.updatedAt = now();
}

export const supported = (mimeType: string) => ['image/png', 'image/webp', 'image/jpeg'].includes(mimeType);

export function frameFiles(ctx: Context, store: Store) {
  const process = ctx.images.process;
  // Only retire a newly returned host file, and only while its identity still matches.
  async function temporary(image: Pick<ExtensionImageFile, 'file' | 'bytes'>) {
    check(/^image-[a-f0-9-]{36}\.png$/.test(image.file));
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
  async function keep(image: ExtensionImageFile, destination: string) {
    const release = await temporary(image);
    await copyFile(ctx.storage.file(image.file), ctx.storage.file(destination), constants.COPYFILE_EXCL);
    await release();
  }
  async function background(run: Run, file: string) {
    const { width, height } = run.contract.dimensions;
    if (run.contract.background === 'transparent') {
      const rows = Math.floor(4194304 / width);
      for (let top = 0; top < height; top += rows) {
        const { rgba } = await process({
          op: 'readRgba',
          source: { file },
          region: { left: 0, top, width, height: Math.min(height - top, rows) },
        });
        for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return { file, warning: null };
      }
      return {
        file,
        warning:
          'Transparent output was requested, but this frame is opaque. The original frame is preserved.',
      };
    }
    if (run.contract.background !== 'solid') return { file, warning: null };
    const color = Number.parseInt(run.contract.matteColor.slice(1), 16);
    const pixels = Uint8Array.of(color >> 16, color >> 8, color, 255);
    const matte = await process({
      op: 'encode',
      format: 'png',
      source: { width: 1, height: 1, rgba: pixels },
    });
    const releaseMatte = await temporary(matte);
    let releaseCanvas;
    try {
      const canvas = await process({
        op: 'resize',
        source: { file: matte.file },
        width,
        height,
        kernel: 'nearest',
      });
      releaseCanvas = await temporary(canvas);
      const flat = await process({
        op: 'composite',
        width,
        height,
        layers: [
          { source: { file: canvas.file }, left: 0, top: 0 },
          { source: { file }, left: 0, top: 0 },
        ],
      });
      return { file: flat.file, flat, warning: null };
    } finally {
      await releaseMatte();
      await releaseCanvas?.();
    }
  }
  async function attach(run: Run, frame: Frame, imageId: string) {
    const { workspaceId } = run;
    const image = await ctx.catalog.image(imageId);
    check(
      image?.workspaceId === workspaceId && supported(image.mimeType),
      'Choose a PNG, JPEG or WebP image in this workspace.',
    );
    const { width, height } = run.contract.dimensions;
    const nonce = frame.id + '-' + crypto.randomUUID() + '.png';
    await store.folder(run.paths.runDir + '/raw', true);
    await store.folder(run.paths.runDir + '/frames', true);
    const raw = await process({ op: 'encode', format: 'png', source: { imageId, workspaceId } });
    const rawPath = run.paths.runDir + '/raw/' + nonce;
    await keep(raw, rawPath);
    if (Math.abs(raw.width / raw.height - width / height) > (0.01 * width) / height) {
      Object.assign(frame, {
        rawPath,
        framePath: null,
        catalogImageId: imageId,
        width: raw.width,
        height: raw.height,
      });
      block(
        frame,
        'geometry_mismatch',
        'This frame is ' +
          raw.width +
          '×' +
          raw.height +
          '. The sequence needs ' +
          width +
          '×' +
          height +
          '.',
      );
      return;
    }
    const scaled =
      raw.width !== width || raw.height !== height
        ? await process({ op: 'resize', source: { file: rawPath }, width, height, kernel: 'lanczos' })
        : null;
    const { file, warning, flat } = await background(run, scaled?.file ?? rawPath);
    const framePath = run.paths.runDir + '/frames/' + nonce;
    if (file === rawPath)
      await copyFile(ctx.storage.file(file), ctx.storage.file(framePath), constants.COPYFILE_EXCL);
    else await keep(flat ?? scaled!, framePath);
    if (scaled && scaled.file !== file) await (await temporary(scaled))();
    Object.assign(frame, {
      rawPath,
      framePath,
      catalogImageId: imageId,
      width,
      height,
      status: 'generated',
      warning,
      blocked: null,
      updatedAt: now(),
    });
  }

  async function gif(run: Run, input: ExportAnimationSequenceGifRequest) {
    const dimensions = gifDimensions(run.contract);
    check(
      !dimensions.reduced || input.allowReduced === true,
      'Confirm the smaller GIF dimensions before exporting.',
    );
    const fps = input.fps ?? run.contract.fps;
    const loop = input.loop ?? run.contract.cyclic;
    check(Number.isInteger(fps) && fps >= 1 && fps <= 30 && typeof loop === 'boolean');
    const ready = run.frames.filter((f) => f.status === 'generated' && f.framePath);
    check(
      ready.length > 0 && (ready.length === run.frames.length || input.force === true),
      'Finish every frame first.',
    );
    const cleanup: (() => Promise<void>)[] = [];
    const frames = [];
    try {
      for (const [index, frame] of ready.entries()) {
        let file = frame.framePath!;
        if (dimensions.reduced) {
          const resized = await process({
            op: 'resize',
            source: { file },
            width: dimensions.width,
            height: dimensions.height,
            kernel: 'lanczos',
          });
          file = resized.file;
          cleanup.push(await temporary(resized));
        }
        frames.push({
          source: { file },
          delayCentiseconds: Math.round(((index + 1) * 100) / fps) - Math.round((index * 100) / fps),
        });
      }
      const output = await process({
        op: 'encode',
        format: 'gif',
        frames,
        loop,
        transparent: run.contract.background !== 'solid',
        matteColor: run.contract.matteColor,
      });
      await store.folder(run.paths.runDir + '/exports', true);
      const path = run.paths.runDir + '/exports/' + output.file;
      await copyFile(ctx.storage.file(output.file), ctx.storage.file(path), constants.COPYFILE_EXCL);
      run.exports = [
        {
          format: 'gif',
          path,
          ...dimensions,
          frameCount: frames.length,
          publicUrl: null,
          createdAt: now(),
          fps,
          loop,
          fileSizeBytes: output.bytes,
        },
      ];
      run.paths.gifPath = path;
      run.qa = null;
      return output.file;
    } finally {
      for (const release of cleanup) await release();
    }
  }
  async function gifBytes(run: Run) {
    const item = run.exports.find((e) => e.format === 'gif');
    check(item && item.path.startsWith(run.paths.runDir + '/') && /^[\w./-]+\.gif$/.test(item.path));
    return store.read(item.path);
  }
  async function qa(run: Run) {
    const issues: string[] = [];
    const { width, height } = run.contract.dimensions;
    for (const frame of run.frames) {
      const png =
        frame.framePath && frame.status === 'generated'
          ? await store.read(frame.framePath).catch(() => null)
          : null;
      if (
        !png ||
        png.length < 24 ||
        png.toString('ascii', 1, 4) !== 'PNG' ||
        png.readUInt32BE(16) !== width ||
        png.readUInt32BE(20) !== height
      )
        issues.push(frame.id + ': missing or incorrect dimensions.');
    }
    const item = run.exports.find((e) => e.format === 'gif');
    if (item) {
      const bytes = await gifBytes(run).catch(() => null);
      if (
        !bytes ||
        bytes.length < 13 ||
        bytes.toString('ascii', 0, 3) !== 'GIF' ||
        bytes.readUInt16LE(6) !== (item.width ?? width) ||
        bytes.readUInt16LE(8) !== (item.height ?? height) ||
        bytes.at(-1) !== 59 ||
        bytes.length !== item.fileSizeBytes
      )
        issues.push('The GIF is missing or damaged.');
    } else issues.push('Export a GIF to check the sequence.');
    run.qa = {
      ok: issues.length === 0,
      issues,
      checkedAt: now(),
      summary: issues.length ? 'Review the sequence.' : 'All frames and the GIF passed.',
    };
  }
  return { attach, gif, gifBytes, qa, temporary };
}
