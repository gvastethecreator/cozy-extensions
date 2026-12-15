import type { RootFrame } from './pixelRoot';

export type PixelSource =
  | { catalogImageId: string; columns: number; rows: number }
  | { runId: string; rowId: string; compositionId: string | null }
  | { runId: string };

export interface PixelInput {
  source: PixelSource;
  cellWidth: number;
  cellHeight: number;
  colors: number;
  semantics: 'animation' | 'effects' | 'variants' | 'still-assets';
  pivot?: [number, number];
  fps?: number;
  loop?: boolean;
  /** Keep one scale and move drifting frames onto a common root. Only for frames of one animation. */
  lock?: boolean;
}

export interface PixelPreview {
  /** How steady the root of each frame is. Present for frames of one animation. */
  steady?: { root: [number, number] | null; locked: boolean; frames: RootFrame[] };
  sourceHash: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
  palette: string[];
  outputPivot: [number, number] | null;
  nearestPng: string;
  png: string;
}

/** Sample pixel centers directly in straight RGBA. A transparent pixel still has an RGB value.
 * Each call can cover a horizontal band of one image, with top relative to that image. */
export function sampleNearest(
  source: { width: number; height: number; rgba: Uint8Array },
  top: number,
  target: { width: number; rgba: Uint8Array },
  left: number,
  width: number,
  height: number,
  sourceHeight: number,
) {
  for (let y = 0; y < height; y++) {
    const fromY = Math.floor(((y + 0.5) * sourceHeight) / height) - top;
    if (fromY < 0 || fromY >= source.height) continue;
    for (let x = 0; x < width; x++) {
      const fromX = Math.floor(((x + 0.5) * source.width) / width);
      const src = 4 * (fromY * source.width + fromX);
      const dst = 4 * (y * target.width + left + x);
      target.rgba[dst] = source.rgba[src];
      target.rgba[dst + 1] = source.rgba[src + 1];
      target.rgba[dst + 2] = source.rgba[src + 2];
      target.rgba[dst + 3] = source.rgba[src + 3];
    }
  }
}
