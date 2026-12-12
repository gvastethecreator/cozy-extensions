import { useId, useState, type PointerEvent } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import {
  VISUAL_PERCEPTION_MASK_PALETTE as colors,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionAnnotation as Mark,
} from '../shared/contract';

type Position = { x: number; y: number };
type Props = { hasSource: boolean; marks: Mark[]; onChange: (next: Mark[]) => void };

function clamp(n: number) {
  return Math.round(Math.max(0, Math.min(n, 1000)));
}

function position(event: PointerEvent<HTMLButtonElement>): Position {
  const rect = event.currentTarget.getBoundingClientRect();
  return {
    x: clamp(((event.clientX - rect.left) * 1000) / rect.width),
    y: clamp(((event.clientY - rect.top) * 1000) / rect.height),
  };
}

function box(start: Position, end: Position): [number, number, number, number] {
  return [
    Math.min(start.y, end.y), Math.min(start.x, end.x),
    Math.max(start.y, end.y), Math.max(start.x, end.x),
  ];
}

function Rectangle({ bounds, color }: { bounds: number[]; color: string }) {
  const [top, left, bottom, right] = bounds;
  return (
    <rect x={left} y={top} width={right - left} height={bottom - top}
      stroke={color} strokeWidth={3} fill={color} fillOpacity={0.2} vectorEffect="non-scaling-stroke" />
  );
}

export function createAnnotator(host: ExtensionUiHost) {
  const { Input, Button } = uiComponents(host);
  const { SourceImage } = createComponents(host);
  const { t } = host;

  return function Annotator({ hasSource, marks, onChange }: Props) {
    const help = useId();
    const [tool, setTool] = useState<'point' | 'box'>('point');
    const [color, setColor] = useState<string>(colors[0]);
    const [start, setStart] = useState<Position | null>(null);
    const [cursor, setCursor] = useState<Position>({ x: 500, y: 500 });
    // Normalization trims saved labels. Keep the pending space while the user types the next word.
    const [editing, setEditing] = useState<{ id: string; label: string } | null>(null);
    const [copy, setCopy] = useState<'copied' | 'copyFailed' | null>(null);
    const full = marks.length >= 32;
    const json = serializeGeometricAnnotationsJson(marks);

    function change(next: Mark[]) {
      setCopy(null);
      setStart(null);
      onChange(next);
    }

    function place(at: Position) {
      if (full) return;
      const item = { id: 'ann-' + (marks.length + 1), mask_hex_color: color };
      if (tool === 'point') {
        change([...marks, { ...item, kind: 'point', point: [at.y, at.x] }]);
      } else if (!start) {
        setStart(at);
        return;
      } else {
        setStart(null);
        const bounds = box(start, at);
        if (bounds[2] - bounds[0] < 12 || bounds[3] - bounds[1] < 12) return;
        change([...marks, { ...item, kind: 'box_2d', box_2d: bounds }]);
      }
      setColor(colors[(marks.length + 1) % colors.length]);
    }

    return (
      <section className="vp-annotator" aria-label={t('annotator.title')}>
        <div className="vp-row">
          {(['point', 'box'] as const).map((key) => (
            <Button key={key} type="button" variant={key === tool ? 'default' : 'secondary'}
              aria-pressed={key === tool} onClick={() => { setTool(key); setStart(null); }}>
              {t('annotator.' + key)}
            </Button>
          ))}
          <div className="vp-palette" role="group" aria-label={t('annotator.mask')}>
            {colors.map((hex) => (
              <button key={hex} type="button" aria-label={t('annotator.mask') + ' ' + hex}
                aria-pressed={hex === color} style={{ backgroundColor: hex }} onClick={() => setColor(hex)} />
            ))}
          </div>
          <Button type="button" variant="secondary" disabled={!marks.length}
            onClick={() => change(marks.slice(0, -1))}>{t('annotator.undo')}</Button>
          <Button type="button" variant="ghost" disabled={!marks.length}
            onClick={() => change([])}>{t('annotator.clear')}</Button>
        </div>
        {hasSource ? (
          <>
            <p id={help} role="status">{t(full ? 'annotator.full' : 'annotator.hint')}</p>
            <div className="vp-frame">
              <button type="button" className="vp-surface" aria-label={t('annotator.title')}
                aria-describedby={help} disabled={full}
                onPointerDown={(event) => {
                  if (event.button !== 0 || !event.isPrimary) return;
                  const at = position(event);
                  setCursor(at);
                  if (tool === 'point') place(at);
                  else {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setStart(at);
                  }
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) setCursor(position(event));
                }}
                onPointerUp={(event) => {
                  if (start && event.currentTarget.hasPointerCapture(event.pointerId)) place(position(event));
                }}
                onLostPointerCapture={() => setStart(null)}
                onBlur={() => setStart(null)}
                onKeyDown={(event) => {
                  const step = event.shiftKey ? 1 : 10;
                  const { x, y } = cursor;
                  switch (event.key) {
                    case 'ArrowLeft': setCursor({ x: clamp(x - step), y }); break;
                    case 'ArrowRight': setCursor({ x: clamp(x + step), y }); break;
                    case 'ArrowUp': setCursor({ y: clamp(y - step), x }); break;
                    case 'ArrowDown': setCursor({ y: clamp(y + step), x }); break;
                    case 'Escape': setStart(null); break;
                    case 'Enter':
                    case ' ': if (!event.repeat) place(cursor); break;
                    default: return;
                  }
                  event.preventDefault();
                }}
                onClick={(event) => { if (event.detail === 0) place(cursor); }}>
                <SourceImage className="vp-source" alt={t('result.yours')} />
                <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
                  {marks.map((mark) => mark.kind === 'box_2d' ?
                    <Rectangle key={mark.id} bounds={mark.box_2d} color={mark.mask_hex_color} /> :
                    <circle key={mark.id} cx={mark.point[1]} cy={mark.point[0]} r={13}
                      fill={mark.mask_hex_color} stroke="white" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                  )}
                  {start && <Rectangle bounds={box(start, cursor)} color={color} />}
                </svg>
                {marks.map((mark, i) => {
                  const [y, x] = mark.kind === 'point' ? mark.point : mark.box_2d;
                  return <span key={mark.id} aria-hidden="true" className="vp-number"
                    style={{ left: 'clamp(0px, ' + x / 10 + '% + 6px, 100% - 22px)',
                      top: 'max(0px, ' + y / 10 + '% - 18px)' }}>{i + 1}</span>;
                })}
                <span className="vp-cursor" style={{ left: cursor.x / 10 + '%', top: cursor.y / 10 + '%' }}
                  aria-live="polite">{t('annotator.cursor', cursor)}</span>
              </button>
            </div>
          </>
        ) : <p>{t('result.noReference')}</p>}
        {marks.map((mark, i) => (
          <div className="vp-mark" key={mark.id}>
            <span className="vp-dot" style={{ backgroundColor: mark.mask_hex_color }} />
            <code>#{i + 1} [{(mark.kind === 'box_2d' ? mark.box_2d : mark.point).join(', ')}]</code>
            <Input aria-label={t('annotator.label', { index: i + 1 })} placeholder={t('annotator.optional')}
              value={editing?.id === mark.id ? editing.label : mark.label ?? ''} maxLength={80}
              onBlur={() => setEditing(null)} onChange={(event) => {
                const label = event.currentTarget.value;
                setEditing({ id: mark.id, label });
                change(marks.map((m, j) => i === j ? { ...m, label: label.trim() } : m));
              }} />
            <Button type="button" variant="ghost" aria-label={t('annotator.remove', { index: i + 1 })}
              onClick={() => change(marks.filter((_, j) => i !== j))}>×</Button>
          </div>
        ))}
        {marks.length > 0 && (
          <details>
            <summary>{t('annotator.json', { count: marks.length })}</summary>
            <pre>{json}</pre>
            <div className="vp-row">
              <Button variant="secondary" type="button" onClick={async () => {
                try { await navigator.clipboard.writeText(json); setCopy('copied'); }
                catch { setCopy('copyFailed'); }
              }}>{t('annotator.copy')}</Button>
              {copy && <span role="status">{t('annotator.' + copy)}</span>}
            </div>
          </details>
        )}
      </section>
    );
  };
}
