/**
 * Grid geometry: the one place that converts between grid units and pixels.
 * Pure. No React or DOM imports.
 */

// Adapted from tiled-engine, src/utils/grid-geometry.ts. See LICENSE.

/** Grid units of one item. Any `LayoutItem` fits. */
export type GridBox = { x: number; y: number; w: number; h: number };

/** A point in pixels. */
export interface GridPoint {
  x: number;
  y: number;
}

/** An item box in pixels, relative to the grid container's content box. */
export interface GridRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A CSS length written as `percent% + px`. The percent is of the container width. */
export interface GridLinearLength {
  percent: number;
  px: number;
}

/**
 * An item box that does not depend on the container width: horizontal values are
 * `percent% + px`, vertical values are px. Evaluated at width W it is the unrounded
 * `itemRect` at width W.
 */
export interface GridLinearRect {
  left: GridLinearLength;
  top: number;
  width: GridLinearLength;
  height: number;
}

/** Inputs of `createGridGeometry`. */
export interface GridGeometryInput {
  /** Column count. Values below 1 count as 1. */
  cols: number;
  /** Container width in px. Only px results (`itemRect`, `cellAt`, `sizeAt`, `colWidth`) use it. */
  width: number;
  /** Row height in px. */
  rowHeight: number;
  /** Gap between cells as `[x, y]` px. */
  margin: [number, number];
  /** Container padding as `[x, y]` px. When absent it is equal to `margin`. */
  containerPadding?: [number, number] | null;
}

/** Grid geometry for one set of grid inputs. Create it with `createGridGeometry`. */
export interface GridGeometry {
  readonly cols: number;
  readonly width: number;
  readonly rowHeight: number;
  readonly margin: [number, number];
  /** Padding after the fallback to `margin`. */
  readonly containerPadding: [number, number];
  /** Width of one column in px. */
  readonly colWidth: number;
  /** Item box in px, each value rounded with `Math.round`. This is what `GridEngine` renders. */
  itemRect(item: GridBox): GridRect;
  /** Item box as `percent% + px` (horizontal) and px (vertical), for width-independent CSS. */
  itemLinearRect(item: GridBox): GridLinearRect;
  /**
   * Cell nearest to the top-left corner `point` (local px) of an item `w` columns wide.
   * `x` is kept in `[0, cols - w]` and `y` is at least 0.
   */
  cellAt(point: GridPoint, w: number): { x: number; y: number };
  /** Grid size nearest to a px size for an item at column `x`. `w` is kept in `[1, cols - x]`, `h` is at least 1. */
  sizeAt(size: { width: number; height: number }, x: number): { w: number; h: number };
  /** Container height in px that holds every item of `layout`, padding included. */
  containerHeight(layout: readonly GridBox[]): number;
  /**
   * Converts a viewport point (for example `PointerEvent.clientX/Y`) to local px of the
   * container content. `containerRect` is the container's `getBoundingClientRect()`,
   * `scale` is the CSS scale applied to the container (non-positive or non-finite counts
   * as 1), and `scroll` is the container's scroll offset.
   */
  clientToLocal(
    client: GridPoint,
    containerRect: { left: number; top: number },
    scale?: number,
    scroll?: { left: number; top: number },
  ): GridPoint;
}

const NO_SCROLL = { left: 0, top: 0 };

/** Padding rule used by every grid surface: no padding means padding equal to the margin. */
export const resolveGridPadding = (
  margin: [number, number],
  containerPadding?: [number, number] | null,
): [number, number] => containerPadding ?? margin;

const safeScale = (scale: number | undefined) =>
  typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1;

/**
 * Creates the pixel geometry of a grid. Every conversion between grid units, item
 * boxes, pointer positions, and container height goes through the returned object, so
 * the background, the tiles, the drop previews, and exported CSS stay aligned.
 */
export function createGridGeometry(input: GridGeometryInput): GridGeometry {
  const cols = Math.max(1, input.cols);
  const { width, rowHeight, margin } = input;
  const containerPadding = resolveGridPadding(margin, input.containerPadding);
  const [gapX, gapY] = margin;
  const [padX, padY] = containerPadding;
  const colWidth = (width - padX * 2 - gapX * (cols - 1)) / cols;
  const stepX = colWidth + gapX;
  const stepY = rowHeight + gapY;

  return {
    cols,
    width,
    rowHeight,
    margin,
    containerPadding,
    colWidth,
    itemRect: (item) => ({
      left: Math.round(padX + item.x * stepX),
      top: Math.round(padY + item.y * stepY),
      width: Math.round(item.w * colWidth + (item.w - 1) * gapX),
      height: Math.round(item.h * rowHeight + (item.h - 1) * gapY),
    }),
    itemLinearRect: (item) => ({
      left: {
        percent: (item.x / cols) * 100,
        px: padX * (1 - (2 * item.x) / cols) + gapX * (item.x / cols),
      },
      top: padY + item.y * stepY,
      width: {
        percent: (item.w / cols) * 100,
        px: (-2 * padX * item.w) / cols + gapX * (item.w / cols - 1),
      },
      height: item.h * rowHeight + Math.max(0, item.h - 1) * gapY,
    }),
    cellAt: (point, w) => ({
      x: Math.max(0, Math.min(Math.round((point.x - padX) / stepX), cols - w)),
      y: Math.max(0, Math.round((point.y - padY) / stepY)),
    }),
    sizeAt: (size, x) => ({
      w: Math.max(1, Math.min(Math.round((size.width + gapX) / stepX), cols - x)),
      h: Math.max(1, Math.round((size.height + gapY) / stepY)),
    }),
    containerHeight: (layout) => {
      let maxY = 0;
      for (const item of layout) {
        const bottom = item.y + item.h;
        if (bottom > maxY) maxY = bottom;
      }
      if (maxY === 0) return padY * 2;
      return maxY * rowHeight + (maxY - 1) * gapY + padY * 2;
    },
    clientToLocal: (client, containerRect, scale, scroll = NO_SCROLL) => {
      const s = safeScale(scale);
      return {
        x: (client.x - containerRect.left) / s + scroll.left,
        y: (client.y - containerRect.top) / s + scroll.top,
      };
    },
  };
}
