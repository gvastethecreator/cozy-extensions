import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { canvas } from '../../shared/pixels';
import { bannerBoxes, type BannerDraft, type BannerCell } from '../shared/banner';

function caption(ctx: CanvasRenderingContext2D, cell: BannerCell, w: number, h: number) {
  if (!cell.title.trim() && !cell.subtitle.trim()) return;
  const gradient = ctx.createLinearGradient(0, 0, 0, h * 0.44);
  gradient.addColorStop(0, cell.color === '#281932' ? '#fff1cbb3' : '#190e28b3');
  gradient.addColorStop(1, 'transparent');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h * 0.44);
  ctx.fillStyle = cell.color;
  ctx.textAlign = cell.align;
  ctx.textBaseline = 'top';
  const scale = Math.min(w / 1276, h / 960);
  for (const sub of [true, false]) {
    const text = (sub ? cell.subtitle : cell.title).trim();
    if (!text) continue;
    const font = (size: number) =>
      sub ? 'bold ' + size + 'px sans-serif' : 'italic bold ' + size + 'px Georgia, serif';
    const size = (sub ? 25 : 148) * scale;
    ctx.font = font(size);
    ctx.letterSpacing = (sub ? 6 : -2) * scale + 'px';
    ctx.font = font(size * Math.min(1, (w * 0.85) / ctx.measureText(text).width));
    ctx.fillText(
      text,
      w * (cell.align === 'left' ? 0.08 : cell.align === 'right' ? 0.92 : 0.5),
      h * (sub ? 0.074 : cell.subtitle ? 0.128 : 0.064),
      w * 0.86,
    );
  }
}

export function imageRoute(workspaceId: string, id: string) {
  return /^example-[012]$/.test(id)
    ? 'assets/' + id.slice(-1) + '.webp'
    : 'image?' + new URLSearchParams({ workspaceId, id });
}
export async function render(
  host: ExtensionUiHost,
  workspaceId: string,
  draft: BannerDraft,
  signal: AbortSignal,
) {
  const board = canvas(1920, 960),
    ctx = board.getContext('2d')!;
  ctx.fillStyle = '#18111a';
  ctx.fillRect(0, 0, board.width, board.height);
  const missing: number[] = [];
  const boxes = bannerBoxes(draft);
  for (const [i, c] of draft.cells.entries()) {
    if (!c.imageId) continue;
    signal.throwIfAborted();
    const { left, top, width: w, height: h } = boxes[i];
    ctx.save();
    try {
      const response = await host.api.fetch(imageRoute(workspaceId, c.imageId), { signal });
      if (!response.ok) throw Error('missing');
      const image = await createImageBitmap(await response.blob());
      const ratio = (c.fit === 'cover' ? Math.max : Math.min)(w / image.width, h / image.height);
      const iw = image.width * ratio,
        ih = image.height * ratio;
      ctx.translate(left, top);
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.clip();
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(
        image,
        (w - iw) * (c.focus === 'left' ? 0 : c.focus === 'right' ? 1 : 0.5),
        (h - ih) * (c.focus === 'top' ? 0 : c.focus === 'bottom' ? 1 : 0.5),
        iw,
        ih,
      );
      image.close();
      caption(ctx, c, w, h);
    } catch {
      signal.throwIfAborted();
      missing.push(i);
    } finally {
      ctx.restore();
    }
  }
  return { png: board.toDataURL('image/png').split(',')[1], missing };
}
