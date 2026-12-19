import { useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import { bannerLayout, gridItems, type BannerDraft } from '../shared/banner';

type Drag = {
  index: number;
  startX: number;
  startY: number;
  width: number;
  height: number;
  resize: boolean;
};
export function useBannerLayout(
  draft: BannerDraft,
  select: (index: number) => void,
  update: (next: BannerDraft) => void,
) {
  const drag = useRef<Drag | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [preview, setPreview] = useState<BannerDraft>();
  function propose(i: number, dx: number, dy: number, resize: boolean) {
    const items = gridItems(draft).map((box) => ({ ...box })),
      item = items[i];
    if (resize) {
      item.w += dx;
      item.h += dy;
    } else {
      item.x += dx;
      item.y += dy;
    }
    const valid = bannerLayout.safeParse(items);
    setInvalid(!valid.success);
    return valid.success ? { ...draft, layout: valid.data } : undefined;
  }
  function start(e: PointerEvent<HTMLButtonElement>, i: number) {
    if (e.button !== 0 || !e.isPrimary) return;
    const target = e.currentTarget;
    const board = target.parentElement!.getBoundingClientRect();
    target.setPointerCapture(e.pointerId);
    select(i);
    setInvalid(false);
    drag.current = {
      index: i,
      startX: e.clientX,
      startY: e.clientY,
      width: board.width,
      height: board.height,
      resize: (e.target as Element).hasAttribute('data-resize'),
    };
  }
  function move(e: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const d = drag.current;
    if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const dx = Math.round(((e.clientX - d.startX) * 12) / d.width),
      dy = Math.round(((e.clientY - d.startY) * 6) / d.height);
    const next = dx || dy ? propose(d.index, dx, dy, d.resize) : undefined;
    if (finish) {
      drag.current = null;
      setPreview(undefined);
      if (next) update(next);
    } else setPreview(next);
  }
  function key(e: KeyboardEvent, i: number) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    select(i);
    const next = propose(
      i,
      Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
      Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'),
      e.shiftKey,
    );
    if (next) update(next);
  }
  function handlers(i: number) {
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => start(e, i),
      onPointerMove: (e: PointerEvent<HTMLButtonElement>) => move(e, false),
      onPointerUp: (e: PointerEvent<HTMLButtonElement>) => move(e, true),
      onLostPointerCapture: () => {
        drag.current = null;
        setPreview(undefined);
      },
      onKeyDown: (e: KeyboardEvent) => key(e, i),
    };
  }
  return { handlers, preview, invalid, clear: () => setInvalid(false) };
}
