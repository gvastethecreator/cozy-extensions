import { expect, test } from 'bun:test';
import { classifySource, edgeScan, mergeChecks } from './pixelSource';
import { measureCell, planRoot, shiftCell } from './pixelRoot';

/** Smooth blobs quantised to four colours, drawn at `size` logical pixels and scaled to `to` by nearest. */
function art(size: number, to: number, toHeight = to) {
  const rgba = new Uint8Array(to * toHeight * 4);
  const colors = [[20, 24, 40], [200, 60, 50], [240, 200, 80], [90, 120, 220]];
  for (let y = 0; y < toHeight; y++)
    for (let x = 0; x < to; x++) {
      const lx = Math.floor(((x + 0.5) * size) / to), ly = Math.floor(((y + 0.5) * size) / toHeight);
      const v = Math.sin(lx * 0.45 + 1) * Math.cos(ly * 0.38) + Math.sin((lx + ly) * 0.27);
      rgba.set([...colors[Math.min(3, Math.max(0, Math.floor((v / 4 + 0.5) * 4)))], 255], 4 * (y * to + x));
    }
  return rgba;
}
const check = (rgba: Uint8Array, w: number, h: number) => {
  const scan = edgeScan(w);
  scan.add(rgba, h);
  return classifySource(scan.done());
};

test('the source check finds an exact grid and its block size, tells uneven or blurred blocks and texture apart, and merges frames', () => {
  expect(check(art(15, 120), 120, 120)).toEqual({ kind: 'exact', cell: 8 });
  // The same art scaled by 7.9 and 8.1: blocks of 7 to 9 pixels, so no single grid fits.
  expect(check(art(15, 127, 121), 127, 121)).toEqual({ kind: 'pseudo', cell: null });
  let seed = 7;
  const noise = Uint8Array.from({ length: 120 * 120 * 4 }, (_, i) => (i % 4 === 3 ? 255 : ((seed = (seed * 1103515245 + 12345) >>> 0) >> 16) & 255));
  expect(check(noise, 120, 120)).toEqual({ kind: 'painterly', cell: null });
  expect(mergeChecks([{ kind: 'exact', cell: 8 }, null, { kind: 'exact', cell: 8 }])).toEqual({ kind: 'exact', cell: 8 });
  expect(mergeChecks([{ kind: 'exact', cell: 8 }, { kind: 'exact', cell: 4 }])).toEqual({ kind: 'exact', cell: null });
  expect(mergeChecks([{ kind: 'exact', cell: 8 }, { kind: 'painterly', cell: null }])?.kind).toBe('painterly');
});

test('the root lock moves drift and leaves a jump, an empty frame and an opaque frame alone, and never crops', () => {
  const [w, h] = [20, 20];
  // A 6 x 8 figure whose feet sit on `bottom`, centred on `x`, in its own cell of a strip.
  const strip = new Uint8Array(w * 5 * h * 4);
  const figure = (cell: number, x: number, bottom: number) => {
    for (let y = bottom - 8; y < bottom; y++)
      for (let i = x - 3; i < x + 3; i++) strip.set([255, 0, 0, 255], 4 * (y * w * 5 + cell * w + i));
  };
  figure(0, 10, 18);
  figure(1, 12, 19); // drift: 2 px right, 1 px down
  figure(2, 10, 8); // a jump, 10 px up
  figure(3, 10, 18);
  // Cell 4 stays empty.
  const measures = [0, 1, 2, 3, 4].map((i) => measureCell(strip, w * 5, i * w, 0, w, h));
  const plan = planRoot(measures, w, h);
  expect(plan.root).toEqual([10, 18]);
  expect(plan.frames.map((f) => f.state)).toEqual(['steady', 'drift', 'movement', 'steady', 'empty']);
  expect(plan.frames[1].shift).toEqual([-2, -1]);
  expect(plan.frames[2].shift).toEqual([0, 0]);
  shiftCell(strip, w * 5, w, 0, w, h, plan.frames[1].shift);
  expect(measureCell(strip, w * 5, w, 0, w, h)).toEqual({ state: 'box', box: { left: 7, top: 10, right: 13, bottom: 18 } });
  expect(measureCell(new Uint8Array(w * h * 4).fill(255), w, 0, 0, w, h)).toEqual({ state: 'opaque' });
});
