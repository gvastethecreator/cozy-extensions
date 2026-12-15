/** Local check of what kind of image a pixel art conversion starts from. Deterministic: no model, no provider. */
export type SourceKind = 'exact' | 'pseudo' | 'painterly';
export interface SourceCheck {
  kind: SourceKind;
  /** Side of one logical pixel in source pixels. Set only when the grid is certain and starts at the corner. */
  cell: number | null;
}
/** Where colour changes sit along rows and columns. Index x holds the change between pixel x - 1 and x. */
export interface EdgeScan {
  width: number;
  height: number;
  /** Lines that change at each position, by any visible amount. */
  hitsX: Float64Array;
  hitsY: Float64Array;
  /** Lines that change at each position by a lot, so that noise and soft blends do not count. */
  strongX: Float64Array;
  strongY: Float64Array;
  /** Distinct visible colours, counted up to `FEW_COLORS + 1`. */
  colors: number;
}

const NOISE = 8;
const STRONG = 48;
const FEW_COLORS = 32;
const MAX_CELL = 64;

function change(a: Uint8Array, i: number, b: Uint8Array, j: number) {
  const x = a[i + 3],
    y = b[j + 3];
  if (!x && !y) return 0;
  return Math.max(
    Math.abs(a[i] - b[j]),
    Math.abs(a[i + 1] - b[j + 1]),
    Math.abs(a[i + 2] - b[j + 2]),
    Math.abs(x - y),
  );
}

/** Feed an image in horizontal bands, top to bottom, all `width` pixels wide. */
export function edgeScan(width: number) {
  const hitsX = new Float64Array(width),
    strongX = new Float64Array(width);
  const hitsY: number[] = [],
    strongY: number[] = [];
  const colors = new Set<number>();
  let previous: Uint8Array | null = null;
  let height = 0;
  return {
    add(rgba: Uint8Array, rows: number) {
      for (let y = 0; y < rows; y++) {
        const row = rgba.subarray(4 * y * width, 4 * (y + 1) * width);
        let hit = 0,
          strong = 0;
        for (let x = 0; x < width; x++) {
          const i = 4 * x;
          if (colors.size <= FEW_COLORS && row[i + 3])
            colors.add((((row[i] << 16) | (row[i + 1] << 8) | row[i + 2]) >>> 0) * 256 + row[i + 3]);
          if (x) {
            const d = change(row, i - 4, row, i);
            if (d > NOISE) hitsX[x]++;
            if (d > STRONG) strongX[x]++;
          }
          if (previous) {
            const d = change(previous, i, row, i);
            if (d > NOISE) hit++;
            if (d > STRONG) strong++;
          }
        }
        hitsY[height + y] = hit;
        strongY[height + y] = strong;
        previous = row.slice();
      }
      height += rows;
    },
    done(): EdgeScan {
      const fill = (v: number[]) => Float64Array.from({ length: height }, (_, i) => v[i] ?? 0);
      return { width, height, hitsX, hitsY: fill(hitsY), strongX, strongY: fill(strongY), colors: colors.size };
    },
  };
}

const sum = (v: Float64Array) => v.reduce((s, x) => s + x, 0);
const positions = (v: Float64Array) => v.reduce((n, x) => n + (x > 0 ? 1 : 0), 0);

/** Share of all change that stands clear of the level most positions have. Blocks give ~1, texture ~0. */
function peakShare(profile: Float64Array) {
  const total = sum(profile);
  if (!total) return 0;
  const base = Array.from(profile).sort((a, b) => a - b)[profile.length >> 1];
  let peak = 0;
  for (const v of profile) peak += Math.max(0, v - 1.5 * base - 1);
  return peak / total;
}

/** The side of the logical pixel that every change falls on, and whether the blocks start at the corner. */
function blockSide(scan: EdgeScan) {
  const axes = [scan.hitsX, scan.hitsY].filter((v) => positions(v) > 0);
  if (!axes.length || axes.some((v) => positions(v) < 3)) return null;
  const limit = Math.min(MAX_CELL, scan.width >> 2, scan.height >> 2);
  for (let n = limit; n >= 2; n--) {
    const fits = axes.map((v) => {
      const total = sum(v);
      const onGrid = new Float64Array(n);
      v.forEach((x, i) => (onGrid[i % n] += x));
      const phase = onGrid.indexOf(Math.max(...onGrid));
      return { phase, share: onGrid[phase] / total };
    });
    if (fits.every((f) => f.share >= 0.99)) return { n, aligned: fits.every((f) => f.phase === 0) };
  }
  return null;
}

/** Classify one scanned image. Null when it has no structure to judge, such as a single flat colour. */
export function classifySource(scan: EdgeScan): SourceCheck | null {
  const edges = positions(scan.hitsX) + positions(scan.hitsY);
  if (!edges && scan.colors <= 1) return null;
  const block = blockSide(scan);
  if (block) return { kind: block.aligned ? 'exact' : 'pseudo', cell: block.aligned ? block.n : null };
  // Hard changes that cluster on a repeating lattice, but not on an even one, still read as pixel art.
  const lattice = Math.min(peakShare(scan.strongX), peakShare(scan.strongY));
  if (lattice >= 0.6) return { kind: 'pseudo', cell: null };
  // Few colours with hard edges and no blocks: already drawn at one pixel per pixel.
  if (scan.colors <= FEW_COLORS && edges && sum(scan.strongX) + sum(scan.strongY) > 0)
    return { kind: 'exact', cell: 1 };
  return { kind: 'painterly', cell: null };
}

const rank: Record<SourceKind, number> = { painterly: 0, pseudo: 1, exact: 2 };
/** One verdict for several images. The weakest one decides, and a cell size must agree across all of them. */
export function mergeChecks(checks: (SourceCheck | null)[]): SourceCheck | null {
  const real = checks.filter((c): c is SourceCheck => !!c);
  if (!real.length) return null;
  const kind = real.reduce((k, c) => (rank[c.kind] < rank[k] ? c.kind : k), real[0].kind);
  const cell = real.every((c) => c.cell === real[0].cell) ? real[0].cell : null;
  return { kind, cell: kind === 'exact' ? cell : null };
}
