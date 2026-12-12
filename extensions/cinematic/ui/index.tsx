import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/cinematic.params.json';
import { cinematic } from '../shared/cinematic';
import en from './en.json';
import es from './es.json';
import css from './cinematic.css' with { type: 'text' };

const fields = schema.properties;

// Storyboard panels read best as landscape film frames.
const CINEMATIC_PANEL_ASPECT = 16 / 9;

/** Pick the rows x columns split whose panels come closest to a 16:9 film frame. */
function getCinematicGrid(frames: number, sheetAspect: number) {
  let best = { rows: 1, cols: frames };
  let bestScore = Infinity;
  for (let rows = 1; rows <= frames; rows += 1) {
    if (frames % rows !== 0) continue;
    const cols = frames / rows;
    const score = Math.abs(Math.log((sheetAspect * rows) / cols / CINEMATIC_PANEL_ASPECT));
    // On a tie, the later split has wider panels; keep it.
    if (score <= bestScore + 1e-9) {
      best = { rows, cols };
      bestScore = score;
    }
  }
  return best;
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, ReferencePreview } = createComponents(host);
  const { Button, ControlDropdown } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams, aspectRatio, references }: ExtensionWorkflowViewProps) {
    const [selected, setSelected] = useState(0);
    const hidden = useRef<Record<number, string>>({});
    const frames = Number(params.frames);
    const [w, h] = aspectRatio.split(':').map(Number);
    const ratio = w / h;
    const { rows, cols } = getCinematicGrid(frames, ratio);
    const shots = params.frameShots as Record<number, string>;
    const active = Math.min(selected, frames - 1);

    useEffect(() => {
      if (rows === params.rows && cols === params.cols && aspectRatio === params.aspectRatio) return;
      // Register derived controls after the slot registers the initial schema defaults.
      let current = true;
      queueMicrotask(() => {
        if (current) setParams({ ...params, rows, cols, aspectRatio });
      });
      return () => { current = false; };
    }, [params, setParams, rows, cols, aspectRatio]);

    function resize(count: number) {
      const all = { ...hidden.current, ...shots };
      hidden.current = Object.fromEntries(Object.entries(all).filter(([i]) => Number(i) >= count));
      const visible = Object.fromEntries(Object.entries(all).filter(([i]) => Number(i) < count));
      setParams({ ...params, frames: count, ...getCinematicGrid(count, ratio), aspectRatio, frameShots: visible });
    }
    function picker(key: 'time' | 'weather' | 'lighting' | 'genre' | 'tone' | 'movement' | 'lens') {
      return (
        <ControlDropdown
          title={t(key === 'movement' ? 'camera' : key)}
          value={String(params[key])}
          options={fields[key].enum.map((value) => ({ value, label: t(value) }))}
          onSelect={(value) => setParams({ ...params, [key]: value })}
        />
      );
    }
    const controls = (
      <>
        <style>{css}</style>
        <div className="cinematic-count">
          <span>{t('layout')}</span>
          <div>
            {fields.frames.enum.map((count) => (
              <Button key={count} type="button" variant="ghost" aria-pressed={count === frames}
                onClick={() => resize(count)}>{t('sceneCount', { count })}</Button>
            ))}
          </div>
        </div>
        {picker('time')}
        {picker('weather')}
        {picker('lighting')}
        <ControlDropdown
          title={t('sceneShot', { index: active + 1 })}
          value={shots[active] || 'Auto'}
          options={fields.frameShots.additionalProperties.enum.map((value) => ({ value, label: t(value) }))}
          onSelect={(value) => setParams({ ...params, frameShots: { ...shots, [active]: value } })}
        />
        <details className="cinematic-advanced">
          <summary>{t('advanced')}</summary>
          <div>
            {picker('genre')}
            {picker('tone')}
            {picker('movement')}
            {picker('lens')}
          </div>
        </details>
      </>
    );

    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="cinematic-stage" style={{ paddingTop: references ? 'calc(var(--control-height-sm) + 8px)' : 0 }}>
          <div className="cinematic-board" style={{ aspectRatio: ratio, width: `min(100cqw, ${ratio * 100}cqh)` }}>
            {references > 0 && <ReferencePreview removeLabel={t('removeReference')} />}
            <div style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }} className="cinematic-scenes">
              {Array.from({ length: frames }, (_, index) => (
                <button type="button" key={index}
                  aria-label={t('selectScene', { index: index + 1 })}
                  aria-pressed={index === active} onClick={() => setSelected(index)}>
                  <strong>{index === 0 ? t('start') : index === frames - 1 ? t('end') : t('scene', { index: index + 1 })}</strong>
                  <span>{t(shots[index] || 'Auto')}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </Layout>
    );
  }

  return { workflows: { cinematic: { View, buildSpec: cinematic.buildSpec } } };
});
