import { z } from 'zod';
export const colors = ['#fff1cb', '#ffffff', '#ffbf5b', '#281932'] as const;
export const bannerCell = z.strictObject({
  imageId: z
    .string()
    .min(1)
    .max(180)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .nullable(),
  receipt: z
    .strictObject({
      requestId: z
        .string()
        .regex(/^batch-[a-zA-Z0-9-]{2,122}$/)
        .max(128),
      jobId: z.string().max(180).nullable(),
      state: z.enum(['running', 'failed', 'review', 'done']),
    })
    .optional(),
  prompt: z.string().max(2000),
  title: z.string().max(36),
  subtitle: z.string().max(48),
  align: z.enum(['left', 'center', 'right']),
  color: z.enum(colors),
  fit: z.enum(['cover', 'contain']),
  focus: z.enum(['centre', 'left', 'right', 'top', 'bottom']),
});
const box = z.strictObject({
  x: z.int().min(0).max(11),
  y: z.int().min(0).max(5),
  w: z.int().min(1).max(12),
  h: z.int().min(1).max(6),
});
export const bannerLayout = z
  .array(box)
  .length(3)
  .refine(
    (items) =>
      items.every(
        (a, i) =>
          a.x + a.w <= 12 &&
          a.y + a.h <= 6 &&
          items.every(
            (b, j) =>
              i === j ||
              a.x + a.w <= b.x ||
              b.x + b.w <= a.x ||
              a.y + a.h <= b.y ||
              b.y + b.h <= a.y,
          ),
      ),
    'Keep cells inside the grid and separate.',
  );

export const bannerDraft = z.strictObject({
  schema: z.literal(1),
  revision: z.int().nonnegative(),
  grid: z.int().min(0).max(4),
  gap: z.int().min(0).max(40),
  layout: bannerLayout
    .optional()
    .describe(
      'Optional grid boxes in cell order. Use integer coordinates from the top left, 12 columns and 6 rows. Omit to apply the preset.',
    ),
  cells: z
    .array(bannerCell)
    .length(3)
    .refine((cells) => {
      const requests = cells.flatMap((c) => (c.receipt ? [c.receipt.requestId] : []));
      return (
        new Set(requests).size === requests.length &&
        cells.filter((c) => c.receipt?.state === 'running').length <= 1
      );
    }, 'Use distinct cell request IDs and run only one picture at a time.'),
});
export type BannerDraft = z.infer<typeof bannerDraft>;
export type BannerCell = z.infer<typeof bannerCell>;
export type BannerPreview = { png: string; missing: number[] };
