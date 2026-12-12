import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { describe, IMAGE_TYPES, MAX_BYTES, MAX_PIXELS, removeColor, type Options } from '../cutout';
import { removeBackground } from './engine';

type API = ExtensionUiHost['api'];

export async function openImage(api: API, input: string | File) {
  let file: Blob;
  if (typeof input === 'string') {
    const response = await api.fetch('image?id=' + encodeURIComponent(input));
    if (!response.ok) throw new Error('image');
    file = await response.blob();
  } else file = input;
  if (file.size > MAX_BYTES || !IMAGE_TYPES.includes(file.type)) throw new Error('image');
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > MAX_PIXELS || Math.max(image.width, image.height) > 8192)
      throw new Error('image');
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return canvas;
  } finally {
    image.close();
  }
}

export function sample(canvas: HTMLCanvasElement, x: number, y: number) {
  const color = canvas.getContext('2d')!.getImageData(x, y, 1, 1).data;
  return '#' + Array.from(color.slice(0, 3), (c) => c.toString(16).padStart(2, '0')).join('');
}

export async function processImage(api: API, source: HTMLCanvasElement, options: Options, model: Uint8Array | null) {
  const { width, height } = source;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.drawImage(source, 0, 0);
  if (options.mode === 'model') {
    if (!model) throw new Error('gpu');
    await removeBackground(api, model, source, context);
  }
  const pixels = context.getImageData(0, 0, width, height);
  if (options.mode === 'color') {
    removeColor(pixels.data, options.color, options.tolerance);
    context.putImageData(pixels, 0, 0);
  }
  const { studio, aseprite } = describe(pixels.data, width, height, options);
  if (!studio.bounds) throw new Error('empty');
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('image')), 'image/png'));
  const json = (data: unknown) => new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  return { canvas, files: [png, json(studio), json(aseprite)] };
}
