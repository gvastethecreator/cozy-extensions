import { constants } from 'node:fs';
import { lstat, open, realpath, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { frameDelay, framePixels, views } from '../shared/preview';

// Only outputs returned by this encoding call can be temporary files. Never accept file
// names from the request. Leave anything with an uncertain or changed identity untouched.
async function temporary(ctx: ExtensionServerContext, result: { file: string; bytes: number }) {
  const absolute = ctx.storage.file(result.file);
  const root = ctx.storage.dir;
  const current = async () => {
    const info = await lstat(absolute, { bigint: true });
    if (
      path.dirname(absolute) !== root ||
      !info.isFile() ||
      info.nlink !== 1n ||
      !info.ino ||
      info.size !== BigInt(result.bytes) ||
      path.relative(await realpath(root), await realpath(absolute)) !== result.file
    )
      throw new Error();
    return info;
  };
  const identity = await current();
  const same = (stat: typeof identity) =>
    stat.dev === identity.dev &&
    stat.ino === identity.ino &&
    stat.ctimeNs === identity.ctimeNs &&
    stat.size === identity.size &&
    stat.nlink === 1n;
  return {
    async read() {
      const handle = await open(absolute, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        if (!same(await handle.stat({ bigint: true }))) throw new Error();
        const bytes = Buffer.alloc(result.bytes);
        for (let at = 0; at < bytes.length;) {
          const { bytesRead } = await handle.read(bytes, at, bytes.length - at, at);
          if (!bytesRead) throw new Error();
          at += bytesRead;
        }
        if (!same(await current())) throw new Error();
        return bytes;
      } finally {
        await handle.close();
      }
    },
    async discard() {
      if (same(await current())) await unlink(absolute);
    },
  };
}

async function parse(request: Request) {
  if (request.headers.get('content-type') !== 'application/octet-stream' || !request.body) throw new Error();
  const limit = 8 + views * 4 * framePixels;
  const data = new Uint8Array(limit);
  let length = 0;
  for await (const part of request.body) {
    if (length + part.byteLength > limit) throw new Error();
    data.set(part, length);
    length += part.byteLength;
  }
  const header = new DataView(data.buffer);
  const width = header.getUint32(0),
    height = header.getUint32(4);
  const stride = width * height * 4;
  if (!width || !height || width > 512 || height > 512 || length !== 8 + views * stride) throw new Error();
  return { width, height, frame: (i: number) => data.subarray(8 + i * stride, 8 + (i + 1) * stride) };
}

export function previewRoute(ctx: ExtensionServerContext) {
  let busy = false;
  return async (request: Request) => {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    if (busy) return new Response(null, { status: 409 });
    busy = true;
    const pending: Awaited<ReturnType<typeof temporary>>[] = [];
    try {
      const { width, height, frame } = await parse(request);
      const forward = [];
      for (let i = 0; i < views; i++) {
        const png = await ctx.images.process({
          op: 'encode',
          format: 'png',
          source: { width, height, rgba: frame(i) },
        });
        pending.push(await temporary(ctx, png));
        forward.push({ source: { file: png.file }, delayCentiseconds: frameDelay });
      }
      const gif = await ctx.images.process({
        op: 'encode',
        format: 'gif',
        frames: [...forward, ...forward.slice(1, -1).reverse()],
        loop: true,
      });
      const output = await temporary(ctx, gif);
      pending.push(output);
      return new Response(await output.read(), {
        headers: { 'Cache-Control': 'no-store', 'Content-Type': 'image/gif' },
      });
    } catch {
      return new Response(null, { status: 400 });
    } finally {
      for (const file of pending) await file.discard().catch(() => undefined);
      busy = false;
    }
  };
}
