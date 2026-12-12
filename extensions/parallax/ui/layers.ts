import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { archive } from '../../shared/archive';
import { pixels, canvas, png } from '../../shared/pixels';
import { frameDelay, views, framePixels } from '../shared/preview';
import { planIssue, type Layer, type Plan } from '../shared/parallax';

export type Source = Awaited<ReturnType<typeof readLayer>>;
export async function readLayer(host: ExtensionUiHost, workspace: string, id: string, remaining: number) {
  const { w, h, body, digest } = await pixels(host, workspace, id);
  if (w * h > remaining) throw new Error('memory');
  const rgba = new Uint8ClampedArray(body, 8);
  let difference = 0,
    opaque = true,
    visible = false;
  for (let row = 0; row < h; row++) {
    const first = row * w * 4,
      last = first + 4 * (w - 1);
    for (let c = 0; c < 4; c++) difference += Math.abs(rgba[first + c] - rgba[last + c]);
    for (let a = first + 3; a <= last + 3; a += 4) {
      if (rgba[a] !== 255) opaque = false;
      if (rgba[a]) visible = true;
    }
  }
  if (!visible) throw new Error('empty');
  const image = canvas(w, h);
  const ctx = image.getContext('2d')!;
  ctx.putImageData(new ImageData(rgba, w, h), 0, 0);
  // A canvas can round partially transparent colors. Check both source and export edges.
  const first = ctx.getImageData(0, 0, 1, h).data;
  const last = ctx.getImageData(w - 1, 0, 1, h).data;
  let rendered = 0;
  for (let i = 0; i < first.length; i++) rendered += Math.abs(first[i] - last[i]);
  return { id, image, digest, opaque, seam: Math.max(difference, rendered) / (h * 4 * 255) };
}

export function issue(sources: (Source | null)[], plan: Plan, index: number) {
  const item = sources[index],
    base = sources[0];
  if (!item) return 'missing';
  if (base && (base.image.width !== item.image.width || base.image.height !== item.image.height))
    return 'dimensions';
  if (!index && !item.opaque) return 'baseAlpha';
  if (index && item.opaque) return 'opaqueOverlay';
  if (plan.layers[index].repeat_x && item.seam > 0.03) return 'badSeam';
  return null;
}

function blend(mode: Layer['blend_mode']): GlobalCompositeOperation {
  if (mode === 'add') return 'lighter';
  if (mode === 'multiply' || mode === 'screen') return mode;
  return 'source-over';
}

// A fixed inset in the moving preview allows the camera to pan without revealing a gap.
// Only horizontally repeatable layers wrap. The exported still is always the full frame.
export function draw(target: HTMLCanvasElement, sources: (Source | null)[], plan: Plan, position?: number) {
  const ctx = target.getContext('2d')!;
  const { width, height } = target;
  ctx.clearRect(0, 0, width, height);
  const dx = position === undefined ? 0 : Math.floor(width * 0.1),
    dy = position === undefined ? 0 : Math.floor(height * 0.1);
  const w = width + 2 * dx,
    h = height + 2 * dy;
  const travel = plan.layers.every((layer) => layer.repeat_x) ? 3 * dx : dx;
  sources.forEach((item, i) => {
    if (!item) return;
    const layer = plan.layers[i];
    const left = -dx - Math.round((position ?? 0) * layer.parallax_x * travel);
    const top = -dy - Math.round((position ?? 0) * layer.parallax_y * dy);
    ctx.globalCompositeOperation = i ? blend(layer.blend_mode) : 'source-over';
    ctx.drawImage(item.image, left, top, w, h);
    if (layer.repeat_x && (left > 0 || left + w < width))
      ctx.drawImage(item.image, left + (left > 0 ? -w : w), top, w, h);
  });
  ctx.globalCompositeOperation = 'source-over';
}

function previewSize({ width, height }: HTMLCanvasElement) {
  const scale = Math.min(1, 512 / Math.max(width, height), Math.sqrt(framePixels / (width * height)));
  return canvas(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
}

async function preview(host: ExtensionUiHost, items: Source[], plan: Plan) {
  const frame = previewSize(items[0].image);
  const { width, height } = frame;
  const bytes = new Uint8Array(8 + views * width * height * 4);
  const header = new DataView(bytes.buffer);
  header.setUint32(0, width);
  header.setUint32(4, height);
  const ctx = frame.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < views; i++) {
    draw(frame, items, plan, -Math.cos((Math.PI * i) / (views - 1)));
    bytes.set(ctx.getImageData(0, 0, width, height).data, 8 + i * 4 * width * height);
  }
  const res = await host.api.fetch('preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
  if (!res.ok) throw new Error('gifError');
  return { bytes: new Blob([await res.arrayBuffer()], { type: 'image/gif' }), width, height };
}

export async function exportLayers(
  host: ExtensionUiHost,
  workspace: string,
  sources: (Source | null)[],
  plan: Plan,
  check: (index?: number) => void,
) {
  const problem = planIssue(plan);
  if (problem) throw new Error(problem);
  const zip = archive(),
    layers = [],
    items: Source[] = [];
  for (const [i, layer] of plan.layers.entries()) {
    check(i);
    const error = issue(sources, plan, i);
    if (error) throw new Error(error);
    const item = sources[i]!;
    const { digest } = await pixels(host, workspace, item.id);
    if (!digest.every((v, j) => item.digest[j] === v)) throw new Error('changed');
    const file = 'layers/' + String(i + 1).padStart(2, '0') + '-' + layer.role + '.png';
    await zip.add(file, await png(item.image));
    layers.push({
      file,
      role: layer.role,
      depth: layer.depth,
      parallax_x: layer.parallax_x,
      parallax_y: layer.parallax_y,
      repeat_x: layer.repeat_x,
      blend_mode: i ? (layer.blend_mode ?? 'normal') : 'normal',
      mean_rgba_difference: item.seam,
      opaque: item.opaque,
    });
    items.push(item);
  }
  check();
  const { width, height } = items[0].image;
  const full = canvas(width, height);
  draw(full, items, plan);
  await zip.add('composite.png', await png(full));
  full.width = 0;
  check();
  const gif = await preview(host, items, plan);
  check();
  await zip.add('scroll.gif', gif.bytes);
  const manifest = {
    kind: 'parallax-background',
    version: 1,
    width,
    height,
    horizon_y: plan.horizon_y,
    focal_safe_zone: plan.focal_safe_zone,
    layers,
    composite: 'composite.png',
    preview: {
      file: 'scroll.gif',
      width: gif.width,
      height: gif.height,
      frames: 2 * views - 2,
      delay_ms: frameDelay * 10,
    },
  };
  await zip.add('manifest.json', new Blob([JSON.stringify(manifest, null, 2)]));
  return zip.finish();
}
