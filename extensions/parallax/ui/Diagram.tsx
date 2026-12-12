import { useState, type CSSProperties } from 'react';
import type { Plan } from '../shared/parallax';

type Translate = (key: string) => string;

// A geometric movement guide only. Each contour repeats at the width of the example canvas.
function contour(index: number) {
  const heights = [0, -46, 14, -65, 5, -22, 13, -60, 0];
  const tile = Array.from({ length: 8 }, (_, x) => heights[(x + index * 3) % 8]);
  return Array.from({ length: 25 }, (_, x) => (x - 8) * 125 + ',' + tile[x % 8]).join(' ');
}

export function Diagram({ plan, aspectRatio, t }: { plan: Plan; aspectRatio: string; t: Translate }) {
  const [playing, play] = useState<boolean | null>(null);
  const [guides, show] = useState(true);
  const [x, pan] = useState(0);
  const [y, tilt] = useState(0);
  const [w, h] = aspectRatio.split(':').map(Number);
  const ratio = w / h;
  const { layers, selected, horizon_y, focal_safe_zone: zone } = plan;
  return (
    <figure className="pb-diagram">
      <figcaption className="pb-heading">
        <strong>{t('diagram')}</strong>
        <label className="pb-check"><input type="checkbox" checked={guides}
          onChange={(e) => show(e.currentTarget.checked)} />{t('guides')}</label>
      </figcaption>
      <div className="pb-canvas" style={{ aspectRatio: ratio, '--ratio': ratio } as CSSProperties}>
        <svg viewBox="0 0 1000 560" preserveAspectRatio="none" aria-hidden="true">
          {layers.map((layer, index) => {
            const top = 560 * horizon_y + (layer.depth - 0.4) * 250;
            const style = {
              animationPlayState: playing ? 'running' : 'paused',
              '--travel': -12 * layer.parallax_x + '%',
              '--rise': -7 * layer.parallax_y + '%',
              transform: `translate(${-1.2 * x * layer.parallax_x}px,${-0.4 * y * layer.parallax_y}px)`,
            } as CSSProperties;
            return (
              <g key={index} className={playing !== null ? 'pb-moving' : ''} style={style}>
                <g transform={`translate(0 ${top})`}>
                  {index === 0 && <rect x="-1000" y="-1000" width="3000" height="2000" fill="#e2b787" />}
                  <polygon points={contour(index) + ' 2000,1000 -1000,1000'}
                    fill={`hsl(${26 - index * 4} 26% ${70 - 52 * (index + 1) / layers.length}%)`}
                    stroke={index === selected ? '#fff2c4' : '#ffffff44'} strokeWidth={index === selected ? 5 : 1}
                    vectorEffect="non-scaling-stroke" />
                </g>
              </g>
            );
          })}
        </svg>
        {guides && <>
          <span className="pb-horizon" style={{ top: horizon_y * 100 + '%' }} />
          <span className="pb-zone" style={{ left: zone.x * 100 + '%', top: zone.y * 100 + '%',
            width: zone.width * 100 + '%', height: zone.height * 100 + '%' }} />
        </>}
      </div>
      <div className="pb-heading">
        <span>{t('position')}</span>
        <button type="button" aria-pressed={!!playing} onClick={() => play(!playing)}>{t(playing ? 'pause' : 'play')}</button>
      </div>
      <div className="pb-pan">
        <label>X<input type="range" min={-100} max={100} value={x}
          style={{ '--pb-progress': (x + 100) / 2 + '%' } as CSSProperties} aria-label={t('position') + ' X'}
          onChange={(e) => { play(null); pan(e.currentTarget.valueAsNumber); }} /></label>
        <label>Y<input type="range" min={-100} max={100} value={y}
          style={{ '--pb-progress': (y + 100) / 2 + '%' } as CSSProperties} aria-label={t('position') + ' Y'}
          onChange={(e) => { play(null); tilt(e.currentTarget.valueAsNumber); }} /></label>
      </div>
      <p className="pb-note">{t('motion')} {t('diagramHint')}</p>
    </figure>
  );
}
