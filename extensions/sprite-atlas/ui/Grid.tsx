import { useState, useEffect, useRef } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { Attach } from '../../shared/Attach';
import { gridPieceId, type GridInfo, type GridPiece } from '../shared/grid';
import type { Api } from './api';
import { downloadBlob } from '../../shared/download';
import css from './atlas.css' with { type: 'text' };

type Sheet = { info: GridInfo; catalogImageId: string; source: HTMLImageElement };

function Tile({ sheet, index, columns }: { sheet: Sheet; index: number; columns: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { cellWidth: w, cellHeight: h } = sheet.info;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx?.clearRect(0, 0, w, h);
    ctx?.drawImage(sheet.source, (index % columns) * w, Math.floor(index / columns) * h, w, h, 0, 0, w, h);
  }, [sheet, index, columns, w, h]);
  return <canvas ref={ref} width={w} height={h} aria-hidden="true" />;
}

export function Grid({ host, api, close }: { host: ExtensionUiHost; api: Api; close: () => void }) {
  const { t } = host;
  const { Layout } = createComponents(host);
  const { Button } = uiComponents(host);
  const [columns, x] = useState('4'),
    [rows, y] = useState('2');
  const cols = Number(columns),
    height = Number(rows),
    count = cols * height;
  const valid =
    [cols, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 64) && count >= 2 && count <= 256;
  const [sheet, open] = useState<Sheet | null>(null);
  const [pieces, set] = useState<(GridPiece & { original: number })[]>([]);
  const [selected, pick] = useState('');
  const [busy, work] = useState(false);
  const [error, fail] = useState('');
  const [confirm, ask] = useState<'close' | 'reset' | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const index = pieces.findIndex((piece) => piece.id === selected);
  const piece = pieces[index];
  const reordered = pieces.some((item, i) => item.id !== gridPieceId(i));
  const dirty = reordered || pieces.some((item) => !!item.label);
  function leave(action: 'close' | 'reset') {
    if (dirty && confirm !== action) {
      ask(action);
      return;
    }
    if (action === 'close') close();
    else {
      open(null);
      set([]);
      ask(null);
      fail('');
    }
  }
  async function inspect(catalogImageId: string) {
    if (busy || !valid) return;
    work(true);
    fail('');
    try {
      const info = await api.inspect(catalogImageId, cols, height);
      if (!active.current) return;
      const source = new Image();
      source.src = api.source(catalogImageId, info.sourceHash);
      await source.decode();
      if (source.naturalWidth !== info.width || source.naturalHeight !== info.height) throw new Error();
      if (!active.current) return;
      set(Array.from({ length: count }, (_, i) => ({ id: gridPieceId(i), original: i, label: '' })));
      pick(gridPieceId(0));
      open({ catalogImageId, info, source });
    } catch {
      if (active.current) fail('gridFailed');
    } finally {
      if (active.current) work(false);
    }
  }
  function move(to: number) {
    if (to < 0 || to >= count || to === index) return;
    const next = pieces.slice();
    next.splice(index, 1);
    next.splice(to, 0, piece);
    set(next);
  }
  async function save() {
    if (!sheet || busy) return;
    work(true);
    fail('');
    ask(null);
    try {
      const response = await api.exportGrid(
        sheet.catalogImageId,
        sheet.info.sourceHash,
        cols,
        height,
        pieces.map(({ id, label }) => ({ id, label })),
      );
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      if (active.current) downloadBlob(blob, 'sprite-grid.zip');
    } catch {
      if (active.current) fail('gridChanged');
    } finally {
      if (active.current) work(false);
    }
  }
  const controls = (
    <div className="sa-controls sa-stack">
      <style>{css}</style>
      <button type="button" disabled={busy} onClick={() => leave('close')}>
        {t('return')}
      </button>
      <strong>{t('grid')}</strong>
      <p>{t('gridHint')}</p>
      <fieldset className="sa-grid-size" disabled={busy || !!sheet}>
        <label>
          {t('columns')}
          <input type="number" min={1} max={64} value={columns} onChange={(e) => x(e.currentTarget.value)} />
        </label>
        <label>
          {t('rows')}
          <input type="number" min={1} max={64} value={rows} onChange={(e) => y(e.currentTarget.value)} />
        </label>
      </fieldset>
      {sheet && (
        <>
          <span>
            {sheet.info.width} × {sheet.info.height} px · {count} {t('pieces')}
          </span>
          <button type="button" disabled={busy} onClick={() => leave('reset')}>
            {t('otherSheet')}
          </button>
          <Button type="button" disabled={busy} onClick={save}>
            {t('exportCopy')}
          </Button>
          <p>{t('exportHelp')}</p>
        </>
      )}
      {confirm && (
        <div role="alert" className="sa-stack">
          <p>{t('discardHelp')}</p>
          <button type="button" onClick={() => leave(confirm)}>
            {t('discard')}
          </button>
          <button type="button" onClick={() => ask(null)}>
            {t('keepEditing')}
          </button>
        </div>
      )}
      {(error || !valid) && <p role="alert">{t(!valid ? 'gridRange' : error)}</p>}
    </div>
  );
  return (
    <Layout controls={controls} editorLabel={t('grid')}>
      <div className="sa-editor sa-stack">
        {!sheet ? (
          <Attach host={host} api={api} onAttach={inspect} busy={busy || !valid} note={t('gridSelect')} />
        ) : (
          <>
            <div className="sa-heading">
              <h3>{t('grid')}</h3>
              <span>
                {t('cell')} · {sheet.info.cellWidth} × {sheet.info.cellHeight} px
              </span>
            </div>
            <fieldset className="sa-stack sa-report" disabled={busy}>
              <div className="sa-heading">
                <strong role="status">{t('position', { id: piece.id, n: index + 1, total: count })}</strong>
                <button
                  type="button"
                  disabled={!reordered}
                  onClick={() => set([...pieces].sort((a, b) => a.original - b.original))}
                >
                  {t('restoreOrder')}
                </button>
              </div>
              <div className="sa-bar sa-piece-controls">
                <label>
                  {t('tags')}
                  <input
                    type="text"
                    value={piece.label}
                    maxLength={80}
                    aria-describedby="sa-tag-help"
                    onChange={(e) => {
                      const label = e.currentTarget.value;
                      set(pieces.map((item) => (item.id === selected ? { ...item, label } : item)));
                    }}
                  />
                </label>
                <button type="button" disabled={index === 0} onClick={() => move(index - 1)}>
                  {t('before')}
                </button>
                <button type="button" disabled={index === count - 1} onClick={() => move(index + 1)}>
                  {t('after')}
                </button>
                <label>
                  {t('moveTo')}
                  <select value={index} onChange={(e) => move(Number(e.currentTarget.value))}>
                    {pieces.map((_, i) => (
                      <option value={i} key={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p id="sa-tag-help">{t('tagHelp')}</p>
            </fieldset>
            <div className="sa-grid-scroll">
              <div
                className="sa-piece-grid"
                role="group"
                aria-label={t('pieces')}
                style={{ gridTemplateColumns: 'repeat(' + cols + ',minmax(76px,1fr))' }}
              >
                {pieces.map((item, i) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={selected === item.id}
                    disabled={busy}
                    onClick={() => pick(item.id)}
                    title={item.id}
                    aria-label={t('position', { id: item.id, n: i + 1, total: count }) + ' ' + item.label}
                    onKeyDown={(e) => {
                      const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
                      if (!offset) return;
                      e.preventDefault();
                      const target = e.currentTarget.parentElement?.children.item(i + offset);
                      if (target instanceof HTMLButtonElement) {
                        target.focus();
                        target.click();
                      }
                    }}
                  >
                    <Tile sheet={sheet} index={item.original} columns={cols} />
                    <span>
                      {i + 1} · {item.label || item.id}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
