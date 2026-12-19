import { colors, type BannerDraft } from './bannerSchema';
export {
  colors,
  bannerLayout,
  bannerDraft,
  type BannerCell,
  type BannerDraft,
  type BannerPreview,
} from './bannerSchema';
import { createGridGeometry } from './vendor/tiled-engine/grid-geometry';

export const layouts = [
  [
    [0, 0, 8, 6],
    [8, 0, 4, 3],
    [8, 3, 4, 3],
  ],
  [
    [0, 0, 4, 6],
    [4, 0, 4, 6],
    [8, 0, 4, 6],
  ],
  [
    [4, 0, 8, 6],
    [0, 0, 4, 3],
    [0, 3, 4, 3],
  ],
  [
    [0, 0, 6, 6],
    [6, 0, 6, 3],
    [6, 3, 6, 3],
  ],
  [
    [3, 0, 6, 6],
    [0, 0, 3, 6],
    [9, 0, 3, 6],
  ],
] as const;
export function blankBanner(): BannerDraft {
  return {
    schema: 1,
    revision: 0,
    grid: 0,
    gap: 12,
    cells: Array.from({ length: 3 }, () => ({
      imageId: null,
      prompt: '',
      title: '',
      subtitle: '',
      align: 'center',
      color: colors[0],
      fit: 'cover',
      focus: 'centre',
    })),
  };
}
export function gridItems({ layout, grid }: BannerDraft) {
  return layout ?? layouts[grid].map(([x, y, w, h]) => ({ x, y, w, h }));
}
export function bannerBoxes(draft: BannerDraft) {
  const { gap } = draft;
  const geometry = createGridGeometry({
    cols: 12,
    width: 1920,
    rowHeight: (960 - 5 * gap) / 6,
    margin: [gap, gap],
    containerPadding: [0, 0],
  });
  return gridItems(draft).map((item) => geometry.itemRect(item));
}
