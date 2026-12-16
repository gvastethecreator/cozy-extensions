import { useState, useEffect, useRef } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { Attach } from '../../shared/Attach';
import { gridPieceId, type GridInfo, type GridPiece } from '../shared/grid';
import type { Api } from './api';
import { downloadBlob } from '../../shared/download';
import { Icon, IconAction, Info, Notice, Row as Line, ViewHeader, viewCss } from '../../shared/view';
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
  const { Button, ControlDropdown, Input } = uiComponents(host);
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
  const size = sheet ? `${sheet.info.width} × ${sheet.info.height} px` : '';
  const controls = (
    <div className="cv sa-controls">
      <style>{viewCss + css}</style>
      <ViewHeader
        icon={<Icon name="sort" size={18} />}
        title={t('grid')}
        info={t('gridHint')}
        tone={busy ? 'busy' : sheet ? 'ready' : 'off'}
        state={busy ? t('working') : sheet ? t('sheetState', { size, n: count }) : t('noSheet')}
      >
        <IconAction icon="close" label={t('return')} disabled={busy} onClick={() => leave('close')} />
      </ViewHeader>
      <fieldset className="sa-pair" disabled={busy || !!sheet}>
        <label className="sa-field">
          <span>{t('columns')}</span>
          <Input type="number" min={1} max={64} value={columns} onChange={(e) => x(e.currentTarget.value)} />
        </label>
        <label className="sa-field">
          <span>{t('rows')}</span>
          <Input type="number" min={1} max={64} value={rows} onChange={(e) => y(e.currentTarget.value)} />
        </label>
      </fieldset>
      {sheet && (
        <>
          <Line label={t('cell')}>
            {sheet.info.cellWidth} × {sheet.info.cellHeight} px
          </Line>
          <Button type="button" disabled={busy} data-tooltip={t('exportHelp')} onClick={save}>
            <Icon name="download" />
            {t('exportCopy')}
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => leave('reset')}>
            {t('otherSheet')}
          </Button>
        </>
      )}
      {confirm && (
        <Notice
          tone="warning"
          action={
            <div className="sa-bar">
              <Button type="button" size="sm" variant="secondary" onClick={() => ask(null)}>
                {t('keepEditing')}
              </Button>
              <Button type="button" size="sm" variant="destructive" onClick={() => leave(confirm)}>
                {t('discard')}
              </Button>
            </div>
          }
        >
          {t('discardHelp')}
        </Notice>
      )}
      {(error || !valid) && <Notice>{t(!valid ? 'gridRange' : error)}</Notice>}
    </div>
  );
  return (
    <Layout controls={controls} editorLabel={t('grid')}>
      <div className="cv sa-editor">
        {!sheet ? (
          <section className="cv-card">
            <h3>
              {t('chooseSheet')} <Info text={t('gridSelect')} label={t('chooseSheet')} />
            </h3>
            <Attach
              host={host}
              api={api}
              onAttach={inspect}
              busy={busy || !valid}
              note={t('gridSelectShort')}
            />
          </section>
        ) : (
          <>
            <fieldset className="cv-card" disabled={busy}>
              <div className="sa-heading">
                <h3 role="status">{t('position', { id: piece.original + 1, n: index + 1, total: count })}</h3>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={!reordered}
                  onClick={() => set([...pieces].sort((a, b) => a.original - b.original))}
                >
                  {t('restoreOrder')}
                </Button>
              </div>
              <div className="sa-piece-controls">
                <Input
                  type="text"
                  value={piece.label}
                  maxLength={80}
                  aria-label={t('tags')}
                  placeholder={t('tagsPlaceholder')}
                  data-tooltip={t('tagHelp')}
                  onChange={(e) => {
                    const label = e.currentTarget.value;
                    set(pieces.map((item) => (item.id === selected ? { ...item, label } : item)));
                  }}
                />
                <IconAction
                  icon="left"
                  label={t('before')}
                  disabled={index === 0}
                  onClick={() => move(index - 1)}
                />
                <div className="cv-bare sa-move">
                  <ControlDropdown
                    title={t('moveTo')}
                    value={String(index)}
                    options={pieces.map((_, i) => ({ value: String(i), label: t('place', { n: i + 1 }) }))}
                    tooltip={t('moveTo')}
                    onSelect={(value) => move(Number(value))}
                  />
                </div>
                <IconAction
                  icon="right"
                  label={t('after')}
                  disabled={index === count - 1}
                  onClick={() => move(index + 1)}
                />
              </div>
            </fieldset>
            <div className="sa-grid-scroll">
              <div
                className="sa-piece-grid"
                role="group"
                aria-label={t('pieces')}
                style={{ gridTemplateColumns: 'repeat(' + cols + ',minmax(64px,1fr))' }}
              >
                {pieces.map((item, i) => (
                  <button
                    type="button"
                    key={item.id}
                    aria-pressed={selected === item.id}
                    disabled={busy}
                    onClick={() => pick(item.id)}
                    title={item.id}
                    aria-label={
                      t('position', { id: item.original + 1, n: i + 1, total: count }) + ' ' + item.label
                    }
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
                    <strong>{i + 1}</strong>
                    <span>{item.label || t('piece', { n: item.original + 1 })}</span>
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
