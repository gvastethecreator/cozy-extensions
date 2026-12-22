import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { IMAGE_TYPES, MAX_BYTES, MAX_PIXELS } from '../cutout';

export interface Source {
  file: Blob;
  url: string;
  width: number;
  height: number;
  /** The top left pixel: most often the background. */
  corner: string;
}

const hex = (rgba: Uint8ClampedArray) =>
  '#' + Array.from(rgba.slice(0, 3), (c) => c.toString(16).padStart(2, '0')).join('');

export async function openImage(api: ExtensionUiHost['api'], input: string | Blob): Promise<Source> {
  let file: Blob;
  if (typeof input === 'string') {
    const response = await api.fetch('image?id=' + encodeURIComponent(input));
    if (!response.ok) throw new Error('image');
    file = await response.blob();
  } else file = input;
  if (file.size > MAX_BYTES || !IMAGE_TYPES.includes(file.type)) throw new Error('image');
  const image = await createImageBitmap(file);
  try {
    const { width, height } = image;
    if (width * height > MAX_PIXELS || Math.max(width, height) > 8192) throw new Error('image');
    const pixel = document.createElement('canvas');
    pixel.width = pixel.height = 1;
    const context = pixel.getContext('2d')!;
    context.drawImage(image, 0, 0, 1, 1, 0, 0, 1, 1);
    const corner = hex(context.getImageData(0, 0, 1, 1).data);
    return { file, url: URL.createObjectURL(file), width, height, corner };
  } finally {
    image.close();
  }
}

/** Reads colors of a loaded picture; x and y go from 0 to 1. */
export function colorReader(image: HTMLImageElement) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const at = (value: number, size: number) => Math.min(size - 1, Math.max(0, Math.floor(value * size)));
  return (x: number, y: number) =>
    hex(context.getImageData(at(x, canvas.width), at(y, canvas.height), 1, 1).data);
}

export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
