import { useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { PixelInput, PixelPreview } from './pixel';
import { usePlayback } from './usePlayback';

export function PixelViewer({
  t,
  result,
  input,
}: {
  t: ExtensionUiHost['t'];
  result: PixelPreview;
  input: PixelInput;
}) {
  const [zoom, scale] = useState(1);
  const { columns, rows, nearestPng, png, palette, width, height, outputPivot } = result;
  const count = columns * rows;
  const { frame, playing, container, setFrame, toggle } = usePlayback({
    frames: count,
    fps: input.fps ?? 1,
    loop: input.loop ?? false,
  });
  const w = input.cellWidth * zoom,
    h = input.cellHeight * zoom;
  const x = (frame % columns) * w,
    y = Math.floor(frame / columns) * h;
  const label = t('pixelStep', { n: frame + 1, count });
  return (
    <div className="px-art-view" ref={container}>
      <div className="px-art-row">
        <strong>{label}</strong>
        <div className="px-art-row" role="group" aria-label={t('pixelScale')}>
          {[1, 4].map((z) => (
            <button type="button" key={z} aria-pressed={zoom === z} onClick={() => scale(z)}>
              {z}×
            </button>
          ))}
        </div>
      </div>
      <div className="px-art-pair">
        {[
          [nearestPng, 'pixelBefore'],
          [png, 'pixelAfter'],
        ].map(([url, key]) => (
          <figure key={key}>
            <figcaption>{t(key)}</figcaption>
            <div className="px-art-pan" tabIndex={0} aria-label={t(key)}>
              <div style={{ width: w, height: h }} className="px-art-cell">
                <img
                  alt={t(key) + ' · ' + label}
                  src={url}
                  style={{ width: width * zoom, height: height * zoom, left: -x, top: -y }}
                />
              </div>
            </div>
          </figure>
        ))}
      </div>
      {count > 1 && (
        <div className="px-art-row">
          {input.fps !== undefined && (
            <button type="button" onClick={toggle}>
              {t(playing ? 'pixelPause' : 'pixelPlay')}
            </button>
          )}
          <button type="button" onClick={() => setFrame((frame + count - 1) % count)}>
            {t('previous')}
          </button>
          <input
            type="range"
            min={1}
            max={count}
            value={frame + 1}
            aria-label={label}
            aria-valuetext={label}
            onChange={(e) => setFrame(e.target.valueAsNumber - 1)}
          />
          <button type="button" onClick={() => setFrame((frame + 1) % count)}>
            {t('next')}
          </button>
        </div>
      )}
      <p>
        {t('pixelSummary', { n: palette.length, w: width, h: height })}
        {outputPivot && ' · ' + t('pixelPivotResult') + ' (' + outputPivot.join(', ') + ')'}
      </p>
      <div className="px-art-palette">
        {palette.map((color) => (
          <span key={color} title={color} style={{ backgroundColor: color }} />
        ))}
      </div>
      <p>{t('pixelTip')}</p>
    </div>
  );
}
