import { useEffect, useState, useRef } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import type { PixelInput, PixelPreview, PixelSource } from './pixel';
import type { SourceCheck } from './pixelSource';
import { PixelViewer, SourceLine } from './PixelViewer';
import { downloadBlob } from './download';
import { Icon, IconAction, Info, Notice, Row, ViewHeader, viewCss } from './view';
import css from './pixel.css' with { type: 'text' };

type Semantics = PixelInput['semantics'];
type Sheet = { catalogImageId: string };
type Subject = {
  source: Sheet | Exclude<PixelSource, { catalogImageId: string }>;
  width: number;
  height: number;
  frames: number;
  title: string;
  thumbnail?: string;
  semantics: Semantics;
  fps?: number;
  loop?: boolean;
};
function gcd(x: number, y: number): number {
  return y ? gcd(y, x % y) : x;
}
function integer(value: number, max: number) {
  return Number.isInteger(value) && value >= 1 && value <= max;
}
const modes = {
  'still-assets': 'pixelStatic',
  variants: 'pixelVariants',
  animation: 'pixelAnimation',
  effects: 'pixelEffects',
} as const;
function temporal(value: Semantics) {
  return value === 'animation' || value === 'effects';
}

export function PixelEditor({
  host,
  workspaceId,
  subject,
  close,
}: {
  host: ExtensionUiHost;
  workspaceId: string;
  subject: Subject;
  close: () => void;
}) {
  const { Layout } = createComponents(host);
  const { Button, ControlDropdown } = uiComponents(host);
  const { t } = host;
  const { source, width, height, frames } = subject;
  const library = 'catalogImageId' in source;
  const [cols, setCols] = useState('1'),
    [lines, setLines] = useState('1');
  const [semantics, setMode] = useState(subject.semantics);
  const [target, setTarget] = useState<string | null>(null);
  const [palette, setColors] = useState('24');
  const [fpsInput, rate] = useState(subject.fps?.toString() ?? '');
  const [repeat, setRepeat] = useState(subject.loop === undefined ? '' : subject.loop ? 'loop' : 'once');
  const [withPivot, include] = useState(false),
    [pivotX, setX] = useState<string | null>(null),
    [pivotY, setY] = useState<string | null>(null);
  const [lock, setLock] = useState(false);
  const [check, setCheck] = useState<SourceCheck | null>(null);
  const [result, show] = useState<PixelPreview | null>(null);
  const [busy, work] = useState(false),
    [failure, fail] = useState('');
  const mounted = useRef(true);
  const requestEpoch = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The source check is advice. A failed or slow one changes nothing.
  const sourceKey = JSON.stringify(source);
  useEffect(() => {
    let current = true;
    requestEpoch.current++;
    work(false);
    show(null);
    fail('');
    setCheck(null);
    const body = 'catalogImageId' in source ? { ...source, columns: 1, rows: 1 } : source;
    host.api
      .fetch('pixel/inspect?' + new URLSearchParams({ workspaceId }), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: body }),
      })
      .then((res) => (res.ok ? res.json() : null))
      .then((found) => current && setCheck(found?.source ?? null))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [sourceKey, workspaceId]);
  const columns = library ? Number(cols) : frames,
    rows = library ? Number(lines) : 1;
  const grid =
    integer(columns, 64) &&
    integer(rows, 64) &&
    columns * rows <= 256 &&
    (!library || (!(width % columns) && !(height % rows)));
  const w = library && grid ? width / columns : width,
    h = library && grid ? height / rows : height;
  // A sprite usually stands on the middle of its lower edge.
  const x = pivotX ?? String(w / 2),
    y = pivotY ?? String(h);
  const step = w / gcd(w, h);
  const suggested = Math.max(1, Math.floor(Math.min(w, 64, (64 * w) / h) / step)) * step;
  // Preselect only when the blocks are certain and the output cell is a whole division of the source cell.
  const block = check?.kind === 'exact' ? check.cell : null;
  const matched =
    grid && block && !(w % block) && !(h % block) && integer(w / block, 1024) ? w / block : null;
  const cellWidth = target === null ? (matched ?? suggested) : Number(target);
  const cellHeight = (cellWidth * h) / w;
  const colors = Number(palette),
    fps = Number(fpsInput);
  const timed = temporal(semantics);
  // Only the frames of one animation share a root.
  const lockable = !library && semantics === 'animation';
  const pivot = withPivot || timed;
  const outputWidth = columns * cellWidth,
    outputHeight = rows * cellHeight;
  const issue = !grid
    ? 'pixelGridError'
    : w * h * columns * rows > 67108864
      ? 'pixelSourceLimit'
      : !integer(cellWidth, 1024) || !integer(cellHeight, 1024)
        ? 'pixelCellError'
        : outputWidth > 8192 || outputHeight > 8192 || outputWidth * outputHeight > 4194304
          ? 'pixelLimit'
          : !integer(colors, 256) || colors < 2
            ? 'pixelPaletteError'
            : timed && (!integer(fps, 60) || !repeat)
              ? 'pixelTimingError'
              : pivot && (!x || !y || !(+x >= 0 && +x <= w && +y >= 0 && +y <= h))
                ? 'pixelPivotError'
                : '';
  const input: PixelInput = {
    source: library ? { catalogImageId: source.catalogImageId, columns, rows } : source,
    cellWidth,
    cellHeight,
    colors,
    semantics,
    ...(pivot && { pivot: [Number(x), Number(y)] as [number, number] }),
    ...(timed && { fps, loop: repeat === 'loop' }),
    ...(lockable && { lock }),
  };
  function clear() {
    show(null);
    fail('');
  }
  function editGrid() {
    setTarget(null);
    setX(null);
    setY(null);
  }
  async function process(exporting: boolean) {
    if (busy || issue || (exporting && !result)) return;
    const epoch = ++requestEpoch.current;
    const current = () => mounted.current && requestEpoch.current === epoch;
    work(true);
    fail('');
    try {
      const url = 'pixel/' + (exporting ? 'export' : 'preview') + '?' + new URLSearchParams({ workspaceId });
      const response = await host.api.fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(exporting ? { ...input, sourceHash: result?.sourceHash } : input),
      });
      if (!response.ok) {
        const code = (await response.json().catch(() => null))?.code;
        if (current()) {
          show(null);
          fail(
            code === 'source'
              ? 'pixelSource'
              : code === 'changed'
                ? 'pixelChanged'
                : code === 'limit'
                  ? 'pixelLimit'
                  : 'pixelFailed',
          );
        }
      } else if (exporting) {
        const zip = await response.blob();
        if (current()) downloadBlob(zip, 'pixel-art.zip');
      } else {
        const preview: PixelPreview = await response.json();
        if (current()) show(preview);
      }
    } catch {
      if (current()) {
        show(null);
        fail('pixelFailed');
      }
    } finally {
      if (current()) work(false);
    }
  }
  const controls = (
    <div className="cv px-art-controls">
      {!library && <style>{viewCss + css}</style>}
      <ViewHeader
        icon={<Icon name="photo" size={18} />}
        title={t('pixel')}
        info={t('pixelTip')}
        tone={busy ? 'busy' : failure ? 'bad' : result ? 'good' : 'ready'}
        state={busy ? t('loading') : subject.title}
      >
        <IconAction
          icon="close"
          label={t(library ? 'pixelDifferent' : 'pixelBack')}
          disabled={busy}
          onClick={close}
        />
      </ViewHeader>
      <fieldset disabled={busy} onChange={clear}>
        {library && (
          <>
            <h3>{t('pixelGrid')}</h3>
            <div className="px-art-fields">
              <label>
                {t('pixelCols')}
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={cols}
                  onChange={(e) => {
                    editGrid();
                    setCols(e.target.value);
                  }}
                />
              </label>
              <label>
                {t('pixelRows')}
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={lines}
                  onChange={(e) => {
                    editGrid();
                    setLines(e.target.value);
                  }}
                />
              </label>
            </div>
          </>
        )}
        {grid && (
          <Row label={t('pixelCell')}>
            {w} × {h} px
          </Row>
        )}
        {check && <SourceLine check={check} t={t} />}
        <ControlDropdown
          title={t('pixelMode')}
          value={semantics}
          options={(Object.keys(modes) as Semantics[])
            .filter((m) => library || temporal(m) === temporal(subject.semantics))
            .map((m) => ({ value: m, label: t(modes[m]) }))}
          onSelect={(value) => {
            clear();
            setMode(value as Semantics);
          }}
        />
        <h3>
          {t('pixelGoal')} <Info text={t('pixelLimit')} label={t('pixelGoal')} />
        </h3>
        <div className="px-art-fields">
          <label>
            {t('pixelWidth')}
            <input
              type="number"
              min={step}
              max={1024}
              step={step}
              disabled={!grid}
              value={target ?? cellWidth}
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <label>
            {t('pixelHeight')}
            <input readOnly value={grid && integer(cellHeight, 1024) ? cellHeight : '—'} />
          </label>
        </div>
        <label>
          {t('pixelColors')}
          <input
            type="number"
            min={2}
            max={256}
            value={palette}
            onChange={(e) => setColors(e.target.value)}
          />
        </label>
        {timed ? (
          <>
            <div className="px-art-fields">
              <label>
                {t('pixelFps')}
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={fpsInput}
                  onChange={(e) => rate(e.target.value)}
                />
              </label>
              <ControlDropdown
                title={t('pixelLoop')}
                value={repeat}
                options={[
                  ...(repeat ? [] : [{ value: '', label: t('pixelChooseLoop') }]),
                  { value: 'loop', label: t('pixelRepeat') },
                  { value: 'once', label: t('pixelOnce') },
                ]}
                tooltip={t('pixelFlow')}
                onSelect={(value) => {
                  clear();
                  setRepeat(value);
                }}
              />
            </div>
            {lockable && (
              <label className="px-art-check" tabIndex={0} data-tooltip={t('pixelLockTip')}>
                <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} />
                {t('pixelLock')}
              </label>
            )}
          </>
        ) : (
          <label className="px-art-check">
            <input type="checkbox" checked={withPivot} onChange={(e) => include(e.target.checked)} />
            {t('pixelPivotOptional')}
          </label>
        )}
        {pivot && (
          <>
            <h3>
              {t('pixelPivot')} <Info text={t('pixelPivotHint')} label={t('pixelPivot')} />
            </h3>
            <div className="px-art-fields">
              <label>
                X
                <input
                  type="number"
                  min={0}
                  max={w}
                  step="any"
                  value={x}
                  onChange={(e) => setX(e.target.value)}
                />
              </label>
              <label>
                Y
                <input
                  type="number"
                  min={0}
                  max={h}
                  step="any"
                  value={y}
                  onChange={(e) => setY(e.target.value)}
                />
              </label>
            </div>
          </>
        )}
      </fieldset>
      {issue && <Notice tone="warning">{t(issue, { step, w, h })}</Notice>}
      {failure && <Notice>{t(failure)}</Notice>}
      <Button type="button" disabled={busy || !!issue} onClick={() => void process(!!result)}>
        {result && <Icon name="download" />}
        {t(busy ? 'loading' : result ? 'pixelDownload' : 'pixelShow')}
      </Button>
      {result && <p className="cv-hint">{t('pixelOutput')}</p>}
    </div>
  );
  const canvas = (
    <section className="cv px-art-canvas">
      {result ? (
        <PixelViewer result={result} input={input} t={t} />
      ) : (
        <>
          {subject.thumbnail && (
            <div className="px-art-source">
              <img src={subject.thumbnail} alt={subject.title} />
            </div>
          )}
          <p className="cv-hint">{t('pixelTip')}</p>
        </>
      )}
    </section>
  );
  return library ? (
    <div className="px-art-library">
      {controls}
      {canvas}
    </div>
  ) : (
    <Layout controls={controls} editorLabel={t('pixel')}>
      {canvas}
    </Layout>
  );
}
