import { useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/spritesheet.params.json';
import { parseSpritesheetGrid, spritesheet } from '../shared/spritesheet';
import en from './en.json';
import es from './es.json';
import css from './spritesheet.css' with { type: 'text' };

const fields = schema.properties;
const fills: Record<string, string> = {
  'Dark Grey': '#27272a', White: '#ffffff', Black: '#000000', 'Chroma Green': '#00ff00',
};
const lines: Record<string, string> = {
  'Red Lines': '#ef4444', 'Blue Lines': '#3b82f6', 'Black Lines': '#000000', 'White Lines': '#ffffff',
};

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout } = createComponents(host);
  const { Button, ControlDropdown, Input } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams, aspectRatio, outputBackground }: ExtensionWorkflowViewProps) {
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
      const visible = Object.entries(prompts).filter(([index]) => Number(index) < cols * rows);
      setEditing(null);
      setParams({ ...params, grid, cellPrompts: Object.fromEntries(visible) });
    }

    function picker(key: 'view' | 'style' | 'grid' | 'background' | 'dividers') {
      return (
        <ControlDropdown
          title={t(key === 'grid' ? 'layout' : key)}
          value={String(params[key])}
          options={fields[key].enum.map((value) => ({ value, label: t(value) }))}
          onSelect={(value) => key === 'grid' ? chooseGrid(value) : setParams({ ...params, [key]: value })}
        />
      );
    }

    const controls = (
      <>
        <style>{css}</style>
        <div className="spritesheet-source">
          <div>
            <Button type="button" variant="secondary"
              onClick={() => setParams({ ...params, view: 'Front View', style: 'Pixel Art (16-bit)' })}>
              {t('fromPrompt')}
            </Button>
            <Button type="button" variant="secondary"
              onClick={() => setParams({ ...params, view: 'Match Source', style: 'Preserve Style' })}>
              {t('useSource')}
            </Button>
          </div>
          <label>
            <input type="checkbox" checked={guides} onChange={(event) => setGuides(event.currentTarget.checked)} />
            {t('showGuides')}
          </label>
        </div>
        {picker('view')}
        {picker('style')}
        {picker('grid')}
        <details className="spritesheet-advanced">
          <summary>{t('advanced')}</summary>
          <div>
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
            {picker('dividers')}
          </div>
        </details>
      </>
    );

    return (
      <Layout controls={controls} editorLabel={t('sheetDesign')}>
        <div className="spritesheet-stage">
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
      </Layout>
    );
  }

  return { workflows: { spritesheet: { View, buildSpec: spritesheet.buildSpec } } };
});
