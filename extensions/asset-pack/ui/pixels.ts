import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { framing, type Pack } from '../shared/assetPack';
import { archive, ico } from './archive';

function canvas(width: number, height = width) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

function png(cell: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    cell.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('unavailable'))), 'image/png'),
  );
}

function inspect(data: Uint8ClampedArray, width: number, height: number, diameter = 0) {
  let l = width,
    r = -1,
    t = height,
    b = -1,
    visible = 0,
    outside = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (!data[i]) continue;
    const p = i >>> 2,
      x = p % width,
      y = Math.floor(p / width);
    l = Math.min(l, x);
    r = Math.max(r, x);
    t = Math.min(t, y);
    b = Math.max(b, y);
    visible++;
    // Include the farthest corner of every partially visible pixel, not just its center.
    if (
      diameter &&
      (Math.abs(x + 0.5 - width / 2) + 0.5) ** 2 + (Math.abs(y + 0.5 - height / 2) + 0.5) ** 2 >
        (diameter / 2) ** 2
    )
      outside++;
  }
  return {
    l,
    t,
    w: r - l + 1,
    h: b - t + 1,
    visible,
    margin: Math.min(l, t, width - r - 1, height - b - 1),
    outside,
  };
}

export type Source = Awaited<ReturnType<typeof readSource>>;
async function pixels(host: ExtensionUiHost, workspaceId: string, id: string) {
  const res = await host.api.fetch('pixels?' + new URLSearchParams({ workspaceId, imageId: id }));
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'unavailable');
  const body = await res.arrayBuffer();
  const view = new DataView(body);
  const w = view.getUint32(0),
    h = view.getUint32(4);
  if (!w || !h || w * h > 4194304 || body.byteLength !== 8 + w * h * 4) throw new Error('large');
  return { w, h, body, digest: new Uint8Array(await crypto.subtle.digest('SHA-256', body)) };
}

export async function readSource(host: ExtensionUiHost, workspaceId: string, id: string) {
  const { w, h, body, digest } = await pixels(host, workspaceId, id);
  const raw = new Uint8ClampedArray(body, 8);
  const bounds = inspect(raw, w, h);
  if (!bounds.visible) throw new Error('empty');
  const isolated = bounds.margin > 0;
  const image = canvas(w, h);
  image.getContext('2d')!.putImageData(new ImageData(raw, w, h), 0, 0);
  // Keep at most one 1024² working canvas per selection, even for a large original.
  const box = isolated ? bounds : { l: 0, t: 0, w, h };
  const ratio = Math.min(1, 1024 / Math.max(box.w, box.h));
  const source = canvas(Math.max(1, Math.round(box.w * ratio)), Math.max(1, Math.round(box.h * ratio)));
  const ctx = source.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, box.l, box.t, box.w, box.h, 0, 0, source.width, source.height);
  image.width = 0;
  const thumb = canvas(96);
  const scale = 84 / Math.max(source.width, source.height);
  thumb
    .getContext('2d')!
    .drawImage(
      source,
      (96 - source.width * scale) / 2,
      (96 - source.height * scale) / 2,
      source.width * scale,
      source.height * scale,
    );
  return {
    id,
    w,
    h,
    isolated,
    source,
    thumb: thumb.toDataURL(),
    digest,
  };
}

function compose(item: Source, size: number, margin = 0, diameter = 0, bottom = false, background?: string) {
  const cell = canvas(size),
    ctx = cell.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, size, size);
  }
  const { width, height } = item.source;
  const fit = (size - 2 * margin) / Math.max(width, height);
  const scale = diameter ? Math.min(fit, (diameter - 3) / Math.hypot(width, height)) : fit;
  const w = Math.max(1, Math.floor(width * scale)),
    h = Math.max(1, Math.floor(height * scale));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    item.source,
    Math.floor((size - w) / 2),
    bottom && !diameter ? size - margin - h : Math.floor((size - h) / 2),
    w,
    h,
  );
  return cell;
}

function measure(cell: HTMLCanvasElement, diameter: number) {
  const size = cell.width;
  const { visible, margin, outside } = inspect(
    cell.getContext('2d')!.getImageData(0, 0, size, size).data,
    size,
    size,
    diameter,
  );
  return { occupancy: (visible * 100) / (size * size), margin, outside };
}

export function review(item: Source, pack: Pack) {
  const { diameter, bottom } = framing(pack);
  const cell = item.isolated
    ? compose(item, pack.size, pack.margin, diameter, bottom)
    : compose(item, pack.size);
  const { occupancy, margin, outside } = measure(cell, diameter);
  const issue = !item.isolated
    ? 'needsCutout'
    : margin < pack.margin
      ? 'badMargin'
      : outside
        ? 'outside'
        : occupancy < 1 || occupancy > 95
          ? 'occupancyWarning'
          : null;
  return { cell, occupancy, margin, outside, issue };
}

function contacts(count: number) {
  const columns = Math.min(6, Math.ceil(Math.sqrt(count)));
  return ['checker', 'black', 'white'].map((color) => {
    const sheet = canvas(columns * 128, Math.ceil(count / columns) * 128);
    const ctx = sheet.getContext('2d')!;
    ctx.fillStyle = color === 'checker' ? '#cccccc' : color;
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    if (color === 'checker') {
      ctx.fillStyle = '#999999';
      for (let y = 0; y < sheet.height; y += 8)
        for (let x = y % 16 ? 8 : 0; x < sheet.width; x += 16) ctx.fillRect(x, y, 8, 8);
    }
    return {
      sheet,
      color,
      place(cell: HTMLCanvasElement, i: number) {
        ctx.drawImage(cell, (i % columns) * 128, Math.floor(i / columns) * 128, 128, 128);
      },
    };
  });
}

// The platform icon is selected explicitly. Only a checked, isolated mark gets mask exports.
async function platforms(zip: ReturnType<typeof archive>, item: Source, background: string) {
  const put = async (name: string, cell: HTMLCanvasElement) => zip.add(name, await png(cell));
  await put('play/icon-512.png', compose(item, 512, item.isolated ? 4 : 0, 0, false, background));
  const web = [];
  for (const size of [192, 512]) {
    for (const purpose of item.isolated ? ['any', 'maskable'] : ['any']) {
      const diameter = purpose === 'maskable' ? size * 0.8 : 0;
      const cell = compose(item, size, item.isolated ? 4 : 0, diameter);
      if (diameter) {
        checkMask(cell, diameter);
        const context = cell.getContext('2d')!;
        context.globalCompositeOperation = 'destination-over';
        context.fillStyle = background;
        context.fillRect(0, 0, size, size);
      }
      const src = 'icon-' + size + '-' + purpose + '.png';
      await put('pwa/' + src, cell);
      web.push({ src, sizes: size + 'x' + size, type: 'image/png', purpose });
    }
  }
  await zip.add('pwa/icons.json', new Blob([JSON.stringify({ icons: web }, null, 2)]));
  if (item.isolated) {
    const foreground = compose(item, 432, 0, 264);
    checkMask(foreground, 264);
    const back = canvas(432);
    const ctx = back.getContext('2d')!;
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, 432, 432);
    await put('android/foreground.png', foreground);
    await put('android/background.png', back);
  }
  const frames = [];
  for (const size of [16, 24, 32, 48, 256]) {
    const icon = compose(item, size, item.isolated ? Math.min(4, Math.floor(size / 8)) : 0);
    frames.push({ size, blob: await png(icon) });
  }
  await zip.add('windows/icon.ico', ico(frames));
}

function checkMask(cell: HTMLCanvasElement, diameter: number) {
  const result = measure(cell, diameter);
  if (result.outside) throw new Error('outside');
  if (result.occupancy < 1 || result.occupancy > 95) throw new Error('occupancyWarning');
}

export async function buildPack(
  host: ExtensionUiHost,
  workspaceId: string,
  items: Source[],
  icon: Source,
  pack: Pack,
  background: string,
  check: (position?: number) => void,
) {
  const zip = archive(),
    sheets = contacts(items.length);
  const entries = [];
  for (const [index, item] of items.entries()) {
    check(index + 1);
    const { digest } = await pixels(host, workspaceId, item.id);
    if (!digest.every((byte, i) => byte === item.digest[i])) throw new Error('changed');
    const { cell, issue, margin, occupancy, outside } = review(item, pack);
    if (issue && item.isolated) throw new Error(issue);
    const file = 'assets/asset-' + String(index + 1).padStart(2, '0') + '.png';
    await zip.add(file, await png(cell));
    for (const sheet of sheets) sheet.place(cell, index);
    entries.push({
      file,
      measuredMargin: margin,
      occupancyPercent: occupancy,
      maskOutsidePixels: item.isolated && pack.safeZone !== 'none' ? outside : null,
      issue,
    });
    cell.width = 0;
  }
  check();
  for (const { color, sheet } of sheets) await zip.add('contact/' + color + '.png', await png(sheet));
  check(items.indexOf(icon) + 1);
  await platforms(zip, icon, background);
  check();
  const { bottom } = framing(pack);
  const manifest = {
    size: pack.size,
    use: pack.use,
    margin: pack.margin,
    pivot: [0.5, bottom ? 1 : 0.5],
    safeZone: pack.safeZone,
    background,
    platformIcon: entries[items.indexOf(icon)].file,
    adaptiveAndMaskable: icon.isolated,
    entries,
  };
  await zip.add('pack.json', new Blob([JSON.stringify(manifest, null, 2)]));
  check();
  return zip.finish();
}
