export type Options =
  | { mode: 'color'; color: string; tolerance: number }
  | { mode: 'model' };
export type Mode = Options['mode'];
export type Job = { jobId: string; imageId: string; options: Options };
export const IMAGE_TYPES = ['image/png', 'image/webp', 'image/jpeg'];
export const MAX_BYTES = 32 * 1024 * 1024;
export const MAX_PIXELS = 16 * 1024 * 1024;
export const MODEL_BYTES = 114836806;
export const MODEL_SHA = 'e160611566665fc2b6c60026d1a284aea5435afab938a4459eca117f7c1eed5f';

/** Automatic is the start for every image. Only a computer that cannot run it starts in Flat color. */
export const startMode = (gpu: boolean | null): Mode => (gpu === false ? 'color' : 'model');

/** The part of an image that decides whether the model cuts it next. */
export interface Waiting {
  key: string;
  mode: Mode;
  agent: boolean;
  done: boolean;
}
/**
 * The open image goes first, then the others the user picked, in order. An agent's request waits
 * until the user opens it.
 */
export function nextCut<Item extends Waiting>(items: readonly Item[], open: string | null) {
  const waits = (item: Item) => item.mode === 'model' && !item.done;
  return (
    items.find((item) => item.key === open && waits(item)) ?? items.find((item) => !item.agent && waits(item))
  );
}

// Max channel difference in sRGB, with a narrow matte ramp outside the selected range.
// Unmix the selected background from translucent pixels to reduce colored fringes.
export function removeColor(data: Uint8ClampedArray, color: string, tolerance: number) {
  const rgb = [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16));
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const distance = Math.max(
      Math.abs(data[i] - rgb[0]), Math.abs(data[i + 1] - rgb[1]), Math.abs(data[i + 2] - rgb[2]),
    );
    const opacity = Math.max(0, Math.min(1, (distance - tolerance) / 12));
    if (opacity === 1) continue;
    for (let c = 0; c < 3; c++)
      data[i + c] = opacity ? rgb[c] + (data[i + c] - rgb[c]) / opacity : 0;
    data[i + 3] *= opacity;
  }
}

export function describe(data: Uint8ClampedArray, width: number, height: number, options: Options) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0, i = 3; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (!data[i]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const bounds = right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  const size = { w: width, h: height };
  const full = { x: 0, y: 0, ...size };
  const image = 'cutout.png';
  return {
    studio: {
      schemaVersion: 1, kind: 'cutout', image, width, height, bounds,
      options: options.mode === 'model' ? { ...options, modelSha256: MODEL_SHA } : options,
    },
    aseprite: {
      frames: [{ filename: image, frame: full, rotated: false, trimmed: false,
        spriteSourceSize: full, sourceSize: size, duration: 100 }],
      meta: { app: 'Cozy Studio Cutout', image, format: 'RGBA8888', size, scale: '1' },
    },
  };
}
