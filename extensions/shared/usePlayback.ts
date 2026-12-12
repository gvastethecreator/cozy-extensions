import { useState, useEffect, useRef } from 'react';

// Keep the first frame still on entry and end the preview whenever the editor becomes hidden.
export function usePlayback(row: { frames: number; fps: number; loop: boolean }) {
  const [frame, seek] = useState(0);
  const [playing, play] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  function setFrame(value: number) {
    play(false);
    seek(value);
  }
  function toggle() {
    if (!playing && frame === row.frames - 1 && !row.loop) seek(0);
    play(!playing);
  }
  useEffect(() => {
    if (!playing) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => play(false);
    const start = performance.now();
    let timer = 0;
    function advance() {
      if (document.hidden || !container.current?.getClientRects().length) {
        stop();
        return;
      }
      const elapsed = performance.now() - start;
      const steps = Math.floor((elapsed * row.fps) / 1000);
      if (!row.loop && frame + steps >= row.frames) {
        seek(row.frames - 1);
        stop();
        return;
      }
      seek((frame + steps) % row.frames);
      timer = window.setTimeout(advance, Math.ceil(((steps + 1) * 1000) / row.fps - elapsed));
    }
    advance();
    document.addEventListener('visibilitychange', stop);
    reduce.addEventListener('change', stop);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', stop);
      reduce.removeEventListener('change', stop);
    };
  }, [playing, row.fps, row.frames, row.loop]);
  return { container, frame, playing, toggle, setFrame };
}
