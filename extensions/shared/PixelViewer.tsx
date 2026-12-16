import { useState, type CSSProperties } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { PixelInput, PixelPreview } from './pixel';
import type { SourceCheck } from './pixelSource';
import { usePlayback } from './usePlayback';
import { IconAction, Segments } from './view';

/** One short line about the source, with the reason in a tooltip. It advises and never blocks. */
export function SourceLine({ check, t }: { check: SourceCheck; t: ExtensionUiHost['t'] }) {
  const key = check.kind === 'exact' ? (check.cell === 1 ? 'pixelSourceNative' : 'pixelSourceExact') : check.kind === 'pseudo' ? 'pixelSourcePseudo' : 'pixelSourcePainterly';
  const values = { n: check.cell ?? 0 };
  const line = t(key, values),
    tip = t(key + 'Tip', values);
  return (
    <p className="px-art-note" tabIndex={0} data-tooltip={tip} aria-label={line + '. ' + tip}>
      {line}
    </p>
  );
}

/** Which frames drift from the common root, which are kept as movement, which could not be measured. */
function RootNotes({ steady, t }: { steady: NonNullable<PixelPreview['steady']>; t: ExtensionUiHost['t'] }) {
  const named = (state: string) =>
    steady.frames.flatMap((f, i) => (f.state === state ? [String(i + 1)] : [])).join(', ');
  const skipped = steady.frames
    .flatMap((f, i) => (f.state === 'opaque' || f.state === 'empty' ? [`${i + 1} (${t(f.state === 'empty' ? 'pixelEmpty' : 'pixelOpaque')})`] : []))
    .join(', ');
  const lines = [
    [steady.locked ? 'pixelMoved' : 'pixelDrift', named('drift'), steady.locked ? 'pixelDriftFixed' : 'pixelDriftTip'],
    ['pixelMovement', named('movement'), 'pixelMovementTip'],
    ['pixelSkipped', skipped, 'pixelSkippedTip'],
  ].filter(([, list]) => list);
  if (!steady.root) return null;
  return (
    <>
      {lines.length === 0 && (
        <p className="px-art-note" tabIndex={0} data-tooltip={t('pixelSteadyTip')}>
          {t('pixelSteady')}
        </p>
      )}
      {lines.map(([key, list, tip]) => (
        <p key={key} className="px-art-note" tabIndex={0} data-tooltip={t(tip)} aria-label={t(key, { list }) + '. ' + t(tip)}>
          {t(key, { list })}
        </p>
      ))}
    </>
  );
}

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
        <Segments
          label={t('pixelScale')}
          value={String(zoom)}
          options={['1', '4'].map((value) => ({ value, label: value + '×' }))}
          onChange={(value) => scale(Number(value))}
        />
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
            <IconAction
              icon={playing ? 'pause' : 'play'}
              label={t(playing ? 'pixelPause' : 'pixelPlay')}
              onClick={toggle}
            />
          )}
          <IconAction
            icon="left"
            label={t('previous')}
            onClick={() => setFrame((frame + count - 1) % count)}
          />
          <input
            type="range"
            min={1}
            max={count}
            value={frame + 1}
            aria-label={label}
            aria-valuetext={label}
            style={{ '--cv-fill': (100 * frame) / (count - 1) + '%' } as CSSProperties}
            onChange={(e) => setFrame(e.target.valueAsNumber - 1)}
          />
          <IconAction icon="right" label={t('next')} onClick={() => setFrame((frame + 1) % count)} />
        </div>
      )}
      <p className="cv-hint">
        {t('pixelSummary', { n: palette.length, w: width, h: height })}
        {outputPivot && ' · ' + t('pixelPivotResult') + ' (' + outputPivot.join(', ') + ')'}
      </p>
      {result.steady && <RootNotes steady={result.steady} t={t} />}
      <div className="px-art-palette">
        {palette.map((color) => (
          <span key={color} title={color} style={{ backgroundColor: color }} />
        ))}
      </div>
    </div>
  );
}
