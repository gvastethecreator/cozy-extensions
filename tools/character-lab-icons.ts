// Authoring only. Rebuild the two runtime atlases from local sheets into a new directory.
import { createHash } from 'node:crypto';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveStudioDir } from './studio';
import { CHARACTER_LAB_ICON_FRAMES as controls } from '../extensions/character-lab/shared/characterLabIconAtlas.generated';
import { CHARACTER_LAB_OPTION_ICON_FRAMES as options } from '../extensions/character-lab/shared/characterLabOptionIconAtlas.generated';

const [sourceRoot, destination] = process.argv.slice(2);
if (!sourceRoot || !destination)
  throw new Error('Usage: bun run tools/character-lab-icons.ts <sources> <new-output-directory>');
const root = await realpath(sourceRoot);
const output = path.join(
  await realpath(path.dirname(path.resolve(destination))),
  path.basename(path.resolve(destination)),
);
if (!path.relative(root, output).startsWith('..' + path.sep) && !path.isAbsolute(path.relative(root, output)))
  throw new Error('Choose an output directory outside the sources.');
const sharp = (await import(Bun.resolveSync('sharp', resolveStudioDir().dir))).default;
sharp.concurrency(1);
const size = 128;
const black = { r: 0, g: 0, b: 0, alpha: 1 };
const twoDigits = (n: number) => String(n).padStart(2, '0');

// The artist sheets use a black field. Erase only small four-connected components at the edge.
// Ratio outlines meet the edge intentionally and need a smaller cutoff.
function clean(data: Buffer, w: number, h: number, field: string) {
  const threshold = field ? 24 : 18;
  const visible = (i: number, t: number) =>
    data[i * 4 + 3] > 0 && Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > t;
  const margin = Math.max(2, Math.round(Math.min(w, h) * 0.012));
  const limit = w * h * (field === 'aspect-ratio' ? 0.00025 : 0.006);
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const remove: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !visible(start, 24)) continue;
    stack.push(start);
    seen[start] = 1;
    let left = w,
      right = -1,
      top = h,
      bottom = -1,
      count = 0;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w,
        y = Math.floor(i / w);
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
      count++;
      for (const n of [i - 1, i + 1, i - w, i + w]) {
        if (n < 0 || n >= w * h || seen[n] || Math.abs((n % w) - x) > 1 || !visible(n, 24)) continue;
        stack.push(n);
        seen[n] = 1;
      }
    }
    if (count > limit || Math.min(left, top, w - 1 - right, h - 1 - bottom) > margin) continue;
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const i = y * w + x;
        if (visible(i, 24)) remove.push(i);
      }
  }
  for (const i of remove) data.writeUInt32BE(255, 4 * i);
  let x1 = w,
    y1 = h,
    x2 = -1,
    y2 = -1;
  for (let i = 0; i < w * h; i++) {
    if (!visible(i, threshold)) continue;
    const x = i % w,
      y = Math.floor(i / w);
    x1 = Math.min(x1, x);
    x2 = Math.max(x2, x);
    y1 = Math.min(y1, y);
    y2 = Math.max(y2, y);
  }
  if (x2 < 0) return null;
  const padding = field ? 10 : 8;
  const left = Math.max(0, x1 - padding),
    top = Math.max(0, y1 - padding);
  return {
    left,
    top,
    width: Math.min(w, x2 + 1 + padding) - left,
    height: Math.min(h, y2 + 1 + padding) - top,
  };
}

async function render(kind: 'control' | 'option') {
  const entries = Object.entries(kind === 'control' ? controls : options);
  const counts = new Map<string, number>();
  const layers: { input: Buffer; left: number; top: number }[] = [];
  for (const [id, frame] of entries) {
    const field = kind === 'option' ? id.split(':')[1] : '';
    const index = counts.get(field) ?? 0;
    counts.set(field, index + 1);
    const grid = field ? 2 : 4;
    const sheet = twoDigits(Math.floor(index / (grid * grid)));
    const file = field
      ? 'option-icons-v1/character-lab-option-icons-' + field + '-' + sheet + '.png'
      : 'mannequin-v1-512/character-lab-icons-' + sheet + '.png';
    const image = sharp(path.join(root, file), { limitInputPixels: 4096 ** 2 });
    const meta = await image.metadata();
    const w = Math.floor(meta.width / grid),
      h = Math.floor(meta.height / grid);
    if (!w || !h || (!field && (w !== 512 || h !== 512))) throw new Error('Invalid sheet: ' + file);
    const data = await image
      .extract({ left: (index % grid) * w, top: (Math.floor(index / grid) % grid) * h, width: w, height: h })
      .ensureAlpha()
      .raw()
      .toBuffer();
    const bounds = clean(data, w, h, field);
    if (!bounds) continue;
    const scale = (field ? 116 : 112) / Math.max(bounds.width, bounds.height);
    const width = Math.max(1, Math.round(bounds.width * scale)),
      height = Math.max(1, Math.round(bounds.height * scale));
    const input = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
      .extract(bounds)
      .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toBuffer();
    layers.push({
      input,
      left: frame.x + Math.round((size - width) / 2),
      top: frame.y + Math.round((size - height) / 2),
    });
  }
  const bytes = await sharp({
    create: {
      width: 16 * size,
      height: Math.ceil(entries.length / 16) * size,
      channels: 4,
      background: black,
    },
  })
    .composite(layers)
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
  const name = 'character-lab-' + kind + '-atlas.webp';
  await writeFile(path.join(output, name), bytes, { flag: 'wx' });
  console.log(name, entries.length, createHash('sha256').update(bytes).digest('hex'));
}

await mkdir(output);
await render('control');
await render('option');
