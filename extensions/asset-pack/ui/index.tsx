import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/asset-pack.params.json';
import { assetPack, framing, RECIPE_ID, selectedSubject, type Pack } from '../shared/assetPack';
import ExportPanel from './ExportPanel';
import en from './en.json';
import es from './es.json';
import css from './assetPack.css' with { type: 'text' };

const fields = schema.properties;
const lowerEdge = { app: 80, inventory: 84, ability: 86, pickup: 80, prop: 77 };
const glyphs = {
  app: 'M 32 20 H 68 Q 80 20 80 32 V 68 Q 80 80 68 80 H 32 Q 20 80 20 68 V 32 Q 20 20 32 20 Z M 50 31 L 69 50 L 50 69 L 31 50 Z',
  ability: 'M 58 14 L 23 55 H 46 L 39 86 L 77 42 H 54 Z',
  inventory: 'M 50 15 L 79 30 V 67 L 50 84 L 21 67 V 30 Z M 21 30 L 50 47 L 79 30 M 50 47 V 84 M 36 23 L 65 39 V 51',
  pickup: 'M 15 41 L 30 22 H 70 L 85 41 L 50 80 Z M 15 41 H 85 M 30 22 L 50 80 L 70 22 M 36 41 L 50 22 L 64 41',
  prop: 'M 23 23 H 77 V 77 H 23 Z M 31 31 H 69 V 69 H 31 Z M 31 31 L 69 69 M 31 69 L 69 31',
};

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, ReferencePreview } = createComponents(host);
  const { ControlDropdown, Button } = uiComponents(host);
  const { t } = host;

  function View({
    params, setParams, references, aspectRatio, outputBackground, prompt, workspaceId,
  }: ExtensionWorkflowViewProps) {
    const [exporting, setExporting] = useState(false);
    const pack = params as unknown as Pack;
    const { subjects, selected, size, margin } = pack;
    const { inner, diameter, bottom, pivot } = framing(pack);
    const [guides, showGuides] = useState(true);
    const inputs = useRef<(HTMLInputElement | null)[]>([]);
    const nextFocus = useRef<number | null>(null);
    const addButton = useRef<HTMLDivElement>(null);
    const name = selectedSubject(pack, prompt) || t(subjects.length ? 'untitled' : 'prompt');
    const inset = 100 * margin / size;
    const anchor = bottom ? 100 : 50;
    // Every symbol, including its stroke, fits a radius of 44 in the 100-unit cell.
    // A bottom pivot anchors the cell. Keep the mark itself inside any icon mask.
    const radius = diameter * 50 / size;
    const shift = bottom ? (radius ? radius * 0.1 : 100 - lowerEdge[pack.use] - inset - 0.625) : 0;
    const scale = radius ? (radius - shift) / 44 : 1;
    const full = subjects.length === fields.subjects.maxItems;
    const empty = subjects.findIndex((subject) => !subject.trim());

    useEffect(() => {
      if (nextFocus.current === null) return;
      const focus = inputs.current[nextFocus.current] ?? addButton.current?.querySelector('button');
      focus?.focus();
      nextFocus.current = null;
    }, [subjects, selected]);

    function add() {
      if (empty >= 0) {
        inputs.current[empty]?.focus();
        return;
      }
      if (full) return;
      nextFocus.current = subjects.length;
      setParams({ ...params, subjects: [...subjects, ''], selected: subjects.length });
    }

    function remove(index: number) {
      const next = subjects.filter((_, i) => i !== index);
      const active = selected > index ? selected - 1 : Math.max(0, Math.min(selected, next.length - 1));
      nextFocus.current = active;
      setParams({ ...params, subjects: next, selected: active });
    }

    function picker(key: 'use' | 'pivot' | 'margin' | 'size' | 'safeZone') {
      const pixels = key === 'size' || key === 'margin';
      return (
        <ControlDropdown
          title={t(key)}
          value={String(pack[key])}
          options={fields[key].enum.map((v) => ({ value: String(v), label: pixels ? `${v} px` : t(String(v)) }))}
          onSelect={(value) => setParams({ ...params, [key]: pixels ? Number(value) : value })}
        />
      );
    }

    const controls = (
      <>
        <style>{css}</style>
        <Button
          type="button"
          variant="secondary"
          disabled={!workspaceId && !exporting}
          onClick={() => setExporting(!exporting)}
        >
          {t(exporting ? 'backPlan' : 'export')}
        </Button>
        {picker('use')}
        {picker('size')}
        {picker('margin')}
        {picker('pivot')}
        {picker('safeZone')}
        <div className="asset-pack-source">
          <strong>{t('style')}</strong>
          {references > 0 && <div className="asset-pack-preview"><ReferencePreview removeLabel={t('removeReference')} /></div>}
          <p>{t(references > 1 ? 'refWarning' : references ? 'refActive' : 'refHint')}</p>
        </div>
      </>
    );

    return (
      <Layout controls={controls} editorLabel={t('title')}>
        <div className="asset-pack-editor">
          {exporting && workspaceId ? (
            <ExportPanel key={workspaceId} host={host} pack={pack} workspaceId={workspaceId} />
          ) : <div className="asset-pack-content">
            <section className="asset-pack-list" aria-label={t('subjects')}>
              <header><strong>{t('subjects')}</strong><span>{subjects.length} / {fields.subjects.maxItems}</span></header>
              <p>{t(subjects.length ? 'share' : 'single')}</p>
              <div className="asset-pack-rows">
                {subjects.map((subject, i) => (
                  <div className="asset-pack-row" key={i} data-selected={i === selected}>
                    <button type="button" aria-pressed={i === selected} aria-label={t('select', { n: i + 1 })}
                      onClick={() => setParams({ ...params, selected: i })}>{String(i + 1).padStart(2, '0')}</button>
                    <input ref={(el) => { inputs.current[i] = el; }} value={subject}
                      aria-label={t('item', { n: i + 1 })} placeholder={t('placeholder')} maxLength={fields.subjects.items.maxLength}
                      onFocus={() => { if (selected !== i) setParams({ ...params, selected: i }); }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        event.stopPropagation();
                        if (i < subjects.length - 1) inputs.current[i + 1]?.focus();
                        else add();
                      }}
                      onChange={(event) => {
                        const edited = subjects.slice();
                        edited[i] = event.currentTarget.value;
                        setParams({ ...params, selected: i, subjects: edited });
                      }}
                    />
                    <button type="button" aria-label={t('remove', { n: i + 1 })} onClick={() => remove(i)}>
                      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                        <path d="M4 4L12 12M12 4L4 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
              <div ref={addButton}>
                <Button variant="secondary" type="button" onClick={add} disabled={full}>
                  <span aria-hidden="true">+</span>{t(full ? 'max' : 'add')}
                </Button>
              </div>
            </section>
            <section className="asset-pack-guide" aria-label={t('guide')}>
              <header>
                <strong>{t('guide')}</strong>
                <label><input type="checkbox" checked={guides} onChange={(e) => showGuides(e.currentTarget.checked)} />{t('guideToggle')}</label>
              </header>
              <div className="asset-pack-board">
                <svg role="img" aria-label={t('preview', { item: name, size, margin, pivot })} viewBox="-4 -4 108 108">
                  <rect width="100" height="100" className="asset-pack-cell" />
                  {guides && <>
                    <rect x={inset} y={inset} width={100-2*inset} height={100-2*inset} className="asset-pack-inset" />
                    <path d={`M0 ${anchor}H100M50 0V100`} className="asset-pack-axis" />
                  </>}
                  <path key={pack.use} d={glyphs[pack.use]} className="asset-pack-symbol" transform={`translate(50 ${50 + shift}) scale(${scale}) translate(-50 -50)`} />
                  {guides && <>
                    {diameter > 0 && <circle cx="50" cy="50" r={radius} className="asset-pack-safe" />}
                    <g className="asset-pack-pivot" transform={`translate(50 ${anchor})`}>
                      <circle r="2.3" /><path d="M-4 0H4M0 -4V4" />
                    </g>
                  </>}
                </svg>
              </div>
              <strong className="asset-pack-name" title={name}>{name}</strong>
              <dl>
                <div><dt>{t('target')}</dt><dd>{size} × {size} px</dd></div>
                <div><dt>{t('area')}</dt><dd>{inner} × {inner} px</dd></div>
                <div><dt>{t('pivot')}</dt><dd>{pivot}</dd></div>
                {diameter > 0 && <div><dt>{t('safeZone')}</dt><dd>Ø {Number(diameter.toFixed(1))} px</dd></div>}
              </dl>
              <p>{guides && diameter > 0 && t('safeHint') + ' '}{t(aspectRatio === '1:1' ? 'notQA' : 'reframe')}</p>
              <p>{t('output', { ratio: aspectRatio, background: t(outputBackground === 'transparent' ? 'alpha' : 'opaque') })}</p>
            </section>
          </div>}
        </div>
      </Layout>
    );
  }
  return {
    workflows: {
      [RECIPE_ID]: {
        View,
        buildSpec: assetPack.buildSpec,
        generationIssue: ({ params, prompt }) =>
          selectedSubject(params as unknown as Pack, prompt) ? null : t('untitled'),
      },
    },
  };
});
