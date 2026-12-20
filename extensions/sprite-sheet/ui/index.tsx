import { useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/spritesheet.params.json';
import { parseSpritesheetGrid, spritesheet } from '../shared/spritesheet';
import en from './en.json';
import es from './es.json';
import css from './spritesheet.css' with { type: 'text' };

const fields = schema.properties;
const samples: Record<string, string> = {
  Isometric: 'view-isometric', 'Top Down': 'view-top-down', 'Side Scroll': 'view-side',
  'Front View': 'view-front', 'Back View': 'view-back', '3/4 View': 'view-three-quarter',
  'Pixel Art (16-bit)': 'pixel-16', 'Pixel Art (32-bit)': 'pixel-32', 'Vector Flat': 'vector',
  'Hand Drawn': 'hand-drawn', Voxel: 'voxel', 'Low Poly 3D': 'low-poly',
};
const auto = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 61"><rect width="100" height="61" fill="#3b3434"/><path d="M50 10Q52 30 71 31Q52 33 50 52Q48 33 29 31Q48 30 50 10M69 8L71 15L78 17L71 19L69 26L67 19L60 17L67 15Z" fill="#ffe3ba"/></svg>'
);
const fills: Record<string, string> = {
  'Dark Grey': '#27272a', White: '#ffffff', Black: '#000000', 'Chroma Green': '#00ff00',
};
const lines: Record<string, string> = {
  'Red Lines': '#ef4444', 'Blue Lines': '#3b82f6', 'Black Lines': '#000000', 'White Lines': '#ffffff',
};

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { SourceImage, dock } = createComponents(host);
  const { Layout, Group, ChoiceTiles, OptionList, AdvancedGroup } = dock!;
  const icon = <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18" /></svg>;
  const { Button, ControlDropdown, Input } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams, aspectRatio, outputBackground, references }: ExtensionWorkflowViewProps) {
    const parked = useRef<{ grid: string; prompts: Record<number, string> }>({ grid: '', prompts: {} });
    const [guides, setGuides] = useState(true);
    const [editing, setEditing] = useState<number | null>(null);
    const [hex, setHex] = useState<string | null>(null);
    const restore = useRef<number | null>(null);
    const { gridCols, gridRows } = parseSpritesheetGrid(String(params.grid));
    const [w, h] = aspectRatio.split(':').map(Number);
    const transparent = outputBackground === 'transparent';
    const fill = fills[String(params.background)] ?? String(params.customColor);
    const line = lines[String(params.dividers)];
    const prompts = params.cellPrompts as Record<number, string>;

    function chooseGrid(grid: string) {
      const { gridCols: cols, gridRows: rows } = parseSpritesheetGrid(grid);
      const hidden = parked.current.grid === params.grid ? parked.current.prompts : {};
      const cells = Object.entries({ ...hidden, ...prompts });
      const visible = cells.filter(([index]) => Number(index) < cols * rows);
      parked.current = {
        grid, prompts: Object.fromEntries(cells.filter(([index]) => Number(index) >= cols * rows)),
      };
      setEditing(null);
      setParams({ ...params, grid, cellPrompts: Object.fromEntries(visible) });
    }

    function pictures(key: 'view' | 'style') {
      return (
        <Group name={t(key)}>
          <ChoiceTiles label={t(key)} value={String(params[key])}
            choices={fields[key].enum.map((id) => id === fields[key].default
              ? { id, label: t('auto'), hint: t(id), image: auto }
              : { id, label: key === 'style' ? t('style.' + samples[id]) : t(id),
                  hint: key === 'style' ? t(id) : t('view.hint'), image: host.api.url('assets/' + samples[id] + '.webp') })}
            onChange={(value) => {
              const next = { ...params, [key]: value };
              if (!references && key === 'view' && next.style === fields.style.default)
                next.style = 'Pixel Art (16-bit)';
              if (!references && key === 'style' && next.view === fields.view.default)
                next.view = 'Front View';
              setParams(next);
            }} />
        </Group>
      );
    }

    function picker(key: 'background' | 'dividers') {
      return (
        <ControlDropdown
          title={t(key)}
          value={String(params[key])}
          tooltip={key === 'dividers' ? t('dividers.hint') : undefined}
          options={fields[key].enum.map((value) => ({ value, label: t(value) }))}
          onSelect={(value) => setParams({ ...params, [key]: value })}
        />
      );
    }

    const controls = (
      <>
        {pictures('view')}
        <Group>
          <span className="dock-name">{t('layout')}</span>
          <OptionList label={t('layout')} value={String(params.grid)} onChange={chooseGrid}
            options={fields.grid.enum.map((id) => {
              const size = parseSpritesheetGrid(id);
              return { id, label: t('grid.option', { cols: size.gridCols, rows: size.gridRows }) };
            })} />
        </Group>
      </>
    );

    const advanced = (
      <AdvancedGroup title={t('advanced')} icon={icon}>
        <div className="spritesheet-advanced">
          <fieldset aria-label={t('background')} disabled={transparent}>
            {picker('background')}
            {params.background === 'Chroma Green' && !transparent && <p>{t('chromaHint')}</p>}
            {params.background === 'Custom' && (
              <div className="spritesheet-hex">
                <input type="color" aria-label={t('background')} value={fill}
                  onChange={(event) => setParams({ ...params, customColor: event.currentTarget.value })} />
                <Input value={hex ?? fill} maxLength={7} aria-label={t('hex')}
                  onBlur={() => setHex(null)}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setHex(value);
                    if (/^#[0-9a-f]{6}$/i.test(value)) setParams({ ...params, customColor: value });
                  }} />
              </div>
            )}
          </fieldset>
          {transparent && <p>{t('background.off')}</p>}
          {picker('dividers')}
        </div>
      </AdvancedGroup>
    );

    return (
      <Layout title={t('sheetDesign')} icon={icon} controls={controls}
        primary={pictures('style')}
        stageActions={
          <div className="spritesheet-source">
            <div>
              <Button type="button" variant="secondary"
                onClick={() => setParams({ ...params, view: 'Front View', style: 'Pixel Art (16-bit)' })}>
                {t('fromPrompt')}
              </Button>
              <Button type="button" variant="secondary" disabled={!references}
                onClick={() => setParams({ ...params, view: 'Match Source', style: 'Preserve Style' })}>
                {references > 0 && <SourceImage alt="" className="spritesheet-reference" />}
                {t('useSource')}
              </Button>
            </div>
            <Button type="button" size="sm" variant="ghost" disabled={!Object.values(prompts).some((text) => text.trim())}
              onClick={() => {
                parked.current = { grid: '', prompts: {} };
                setParams({ ...params, cellPrompts: {} });
              }}>{t('cells.clear')}</Button>
            <label data-tooltip={t('guides.hint')}>
              <input type="checkbox" checked={guides} onChange={(event) => setGuides(event.currentTarget.checked)} />
              {t('showGuides')}
            </label>
          </div>
        }
        advanced={advanced}
        changed={params.background !== fields.background.default || params.dividers !== fields.dividers.default ||
          params.customColor !== fields.customColor.default}
        onReset={() => {
          setHex(null);
          setParams({ ...params, background: fields.background.default, dividers: fields.dividers.default,
            customColor: fields.customColor.default });
        }}
        stage={
          <div className="spritesheet-stage">
            <style>{css}</style>
            <div className="spritesheet-canvas">
              <div className="spritesheet-grid" style={{
                aspectRatio: w / h, width: `min(100cqw, ${(100 * w) / h}cqh)`,
                gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${gridRows}, minmax(0, 1fr))`,
                backgroundColor: line, gap: line ? 1 : 0,
              }}>
                {Array.from({ length: gridCols * gridRows }, (_, index) => (
                  <div key={index} className="spritesheet-cell" data-guides={guides}
                    style={{ background: transparent ? undefined : fill }}>
                    {editing === index ? (
                      <textarea
                        autoFocus
                        value={prompts[index] ?? ''}
                        aria-label={t('cellPrompt', { number: index + 1 })}
                        placeholder={t('cell', { number: index + 1 })}
                        onChange={(event) => setParams({ ...params,
                          cellPrompts: { ...prompts, [index]: event.currentTarget.value } })}
                        onBlur={() => setEditing(null)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape' ||
                            (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing)) {
                            event.preventDefault();
                            restore.current = index;
                            setEditing(null);
                          }
                        }}
                      />
                    ) : (
                      <button type="button" aria-label={t('editCellPrompt', { number: index + 1 })}
                        ref={(node) => {
                          if (node && restore.current === index) {
                            restore.current = null;
                            node.focus({ preventScroll: true });
                          }
                        }}
                        onClick={() => setEditing(index)}>
                        {guides && <strong>{index + 1}</strong>}
                        {prompts[index] && <span>{prompts[index]}</span>}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="spritesheet-caption">
              <strong>{t('canvas', { ratio: aspectRatio })}</strong>
              <span>{t('gridSummary', { cols: gridCols, rows: gridRows, dividers: t(String(params.dividers)) })}</span>
            </div>
          </div>
        }
      />
    );
  }

  return { workflows: { spritesheet: { View, buildSpec: spritesheet.buildSpec } } };
});
