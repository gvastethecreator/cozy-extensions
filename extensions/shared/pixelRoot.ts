/** Root and scale lock for the frames of one animation. Pure functions on straight RGBA. */
export interface Bounds {
  left: number;
  top: number;
  /** Exclusive. */
  right: number;
  bottom: number;
}
/** What a frame offers for measuring: its visible box, or the reason it has none. */
export type Measure = { state: 'box'; box: Bounds } | { state: 'opaque' | 'empty' };
export type RootState = 'steady' | 'drift' | 'movement' | 'opaque' | 'empty';
export interface RootFrame {
  state: RootState;
  /** Where the root (bottom centre) sits against the common root, in output pixels. Right and down are positive. */
  dx: number;
  dy: number;
  /** The move that puts a drifting frame on the common root. Zero for every other state. */
  shift: [number, number];
}
export interface RootPlan {
  /** Median root of the measurable frames, or null when fewer than two could be measured. */
  root: [number, number] | null;
  frames: RootFrame[];
}

const VISIBLE = 8;
/** Drift: a root off by more than this share of the cell, and at least 1 px. */
const TOLERANCE = 0.02;
/** Movement: a root off by more than this share of the cell is a pose, such as a jump, and stays. */
const MOVEMENT = 0.1;

/** Visible box of one cell inside an image that is `stride` pixels wide. */
export function measureCell(
  rgba: Uint8Array,
  stride: number,
  left: number,
  top: number,
  width: number,
  height: number,
): Measure {
  let x0 = width,
    x1 = -1,
    y0 = height,
    y1 = -1,
    seethrough = false;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const a = rgba[4 * ((top + y) * stride + left + x) + 3];
      if (a < 255) seethrough = true;
      if (a > VISIBLE) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        y1 = y;
      }
    }
  if (y1 < 0) return { state: 'empty' };
  if (!seethrough) return { state: 'opaque' };
  return { state: 'box', box: { left: x0, top: y0, right: x1 + 1, bottom: y1 + 1 } };
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Separate drift from movement by size alone. The common root is the median root, which a few
 * jumping frames cannot pull. A root within 2% of the cell is steady, up to 10% it is drift and is
 * moved back, and beyond that it is a pose and stays exactly as drawn. A hop smaller than 10% of
 * the cell is therefore flattened; the lock is off by default for that reason.
 */
export function planRoot(measures: Measure[], cellWidth: number, cellHeight: number): RootPlan {
  const boxes = measures.flatMap((m) => (m.state === 'box' ? [m.box] : []));
  const none = (state: RootState): RootFrame => ({ state, dx: 0, dy: 0, shift: [0, 0] });
  if (boxes.length < 2)
    return { root: null, frames: measures.map((m) => none(m.state === 'box' ? 'steady' : m.state)) };
  const root: [number, number] = [
    median(boxes.map((b) => (b.left + b.right) / 2)),
    median(boxes.map((b) => b.bottom)),
  ];
  const small = [Math.max(1, TOLERANCE * cellWidth), Math.max(1, TOLERANCE * cellHeight)];
  const large = [Math.max(small[0] + 1, MOVEMENT * cellWidth), Math.max(small[1] + 1, MOVEMENT * cellHeight)];
  return {
    root,
    frames: measures.map((m): RootFrame => {
      if (m.state !== 'box') return none(m.state);
      const { box } = m;
      const dx = Math.round((box.left + box.right) / 2 - root[0]);
      const dy = Math.round(box.bottom - root[1]);
      const off = [Math.abs(dx), Math.abs(dy)];
      if (off[0] > large[0] || off[1] > large[1]) return { state: 'movement', dx, dy, shift: [0, 0] };
      if (off[0] <= small[0] && off[1] <= small[1]) return { state: 'steady', dx, dy, shift: [0, 0] };
      // A move never pushes visible pixels out of the cell.
      const fit = (by: number, low: number, high: number) => Math.min(high, Math.max(low, by));
      return {
        state: 'drift',
        dx,
        dy,
        shift: [fit(-dx, -box.left, cellWidth - box.right), fit(-dy, -box.top, cellHeight - box.bottom)],
      };
    }),
  };
}

/** Move the content of one cell. What it leaves behind is transparent. Nothing is resized. */
export function shiftCell(
  rgba: Uint8Array,
  stride: number,
  left: number,
  top: number,
  width: number,
  height: number,
  shift: [number, number],
) {
  const [sx, sy] = shift;
  if (!sx && !sy) return;
  const copy = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = 4 * ((top + y) * stride + left);
    copy.set(rgba.subarray(from, from + 4 * width), 4 * y * width);
    rgba.fill(0, from, from + 4 * width);
  }
  for (let y = Math.max(0, sy); y < Math.min(height, height + sy); y++)
    for (let x = Math.max(0, sx); x < Math.min(width, width + sx); x++) {
      const to = 4 * ((top + y) * stride + left + x);
      const at = 4 * ((y - sy) * width + x - sx);
      rgba.set(copy.subarray(at, at + 4), to);
    }
}
