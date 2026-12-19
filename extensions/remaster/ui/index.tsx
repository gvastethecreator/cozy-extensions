import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/remaster.params.json';
import { remaster } from '../shared/remaster';
import en from './en.json';
import es from './es.json';
import css from './remaster.css' with { type: 'text' };

const fields = schema.properties;
const restore = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.default]));
// Keep the user's text policy when changing the look.
const reinterpret = {
  style: 'Realistic Reconstruction',
  lighting: 'Lighting Correction',
  camera: 'Texture Enhancement',
  anatomy: 'Fix Anatomy',
  color: 'Color Correction',
  fidelity: 35,
};

const finishes = [
  ['Archive Restoration', 'archive'], ['Realistic Reconstruction', 'realistic'],
  ['Cinematic Rendering', 'cinematic'], ['Pro Digital Art', 'digital'],
  ['Analog Film', 'film'], ['Oil Detail', 'oil'],
];
const advanced = ['anatomy', 'text', 'lighting', 'color', 'camera'] as const;

function glyph(path: string, size = 14) {
  return <svg width={size} height={size} viewBox="0 0 24 24" stroke="currentColor"
    strokeWidth="2" fill="none" strokeLinecap="round" aria-hidden="true"><path d={path} /></svg>;
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { dock, SourceImage } = createComponents(host);
  const { Layout, Group, ChoiceTiles, AdvancedGroup, AdvancedRow, OptionList, StageUpload } = dock!;
  const { Input } = uiComponents(host);
  const { t } = host;
  const sample = (name: string) => host.api.url('assets/' + name + '.webp');

  function View({ params, setParams, references }: ExtensionWorkflowViewProps) {
    const update = (patch: Record<string, unknown>) => setParams({ ...params, ...patch });
    const fidelity = Number(params.fidelity);
    const goal = fidelity < 50 ? 'reinterpret' : 'restore';
    const automatic = goal === 'restore' ? restore : { ...restore, ...reinterpret };
    const band = fidelity >= 80 ? 'close' : fidelity >= 50 ? 'moderate' : 'free';
    const setFidelity = (value: number) => {
      if (Number.isFinite(value)) update({ fidelity: Math.min(100, Math.max(0, Math.round(value))) });
    };

    function row(key: typeof advanced[number], name: string = key) {
      const active = params[key] === automatic[key];
      return (
        <AdvancedRow label={t(name)} hint={t(name + '.hint')} stack>
          <div className="remaster-choice">
            <OptionList label={t(name)} value={String(params[key])}
              options={fields[key].enum.map((id) => ({ id, label: t(id) }))}
              onChange={(value) => update({ [key]: value })} />
            <button type="button" className="dock-auto" aria-pressed={active}
              aria-label={t(name) + ' · ' + t('auto')} data-tooltip={t(active ? 'auto.on' : 'auto.back')}
              onClick={() => update({ [key]: automatic[key] })}>{t('auto')}</button>
          </div>
        </AdvancedRow>
      );
    }

    return (
      <Layout title={t('title')} icon={glyph('M3 18L16 5l3 3L6 21zM13 8l3 3M5 3v6M2 6h6M19 14v6M16 17h6', 17)}
        stage={<>
          <style>{css}</style>
          {references ? <SourceImage className="remaster-picture" alt={t('picture')} /> : (
            <div className="workflow-empty">
              <div className="workflow-empty-art"><img alt="" src={sample('remaster')} /></div>
              <StageUpload title={t('empty')} />
            </div>
          )}
        </>}
        primary={<>
          <Group name={t('goal')}>
            <ChoiceTiles label={t('goal')} value={goal} choices={[
              { id: 'restore', label: t('goal.restore'), hint: t('goal.restoreHint'), image: sample('restore') },
              { id: 'reinterpret', label: t('reinterpret'), hint: t('goal.reinterpretHint'), image: sample('reinterpret') },
            ]} onChange={(id) => update(id === 'restore' ? restore : reinterpret)} />
          </Group>
          <Group name={t('style')}>
            <ChoiceTiles label={t('style')} value={String(params.style)}
              choices={finishes.map(([id, look]) => ({
                id, label: t('style.' + look), hint: t(id), image: sample(look),
              }))} onChange={(style) => update({ style })} />
          </Group>
        </>}
        controls={
          <Group>
            <span className="dock-name" data-tooltip={t('fidelity.hint')}>{t('fidelity')}</span>
            <div className="dock-range remaster-range">
              <input type="range" min={0} max={100} step={1} aria-label={t('fidelity')} value={fidelity}
                onChange={(event) => setFidelity(event.currentTarget.valueAsNumber)} />
              <Input type="number" min={0} max={100} step={1} aria-label={t('fidelityValue')} value={fidelity}
                onChange={(event) => setFidelity(event.currentTarget.valueAsNumber)} />
            </div>
            <span className="dock-word">
              {['close', 'moderate', 'free'].map((id) => (
                <span key={id} data-on={id === band || undefined} aria-hidden={id !== band}>
                  {t('fidelity.' + id)}
                </span>
              ))}
            </span>
          </Group>
        }
        changed={advanced.some((key) => params[key] !== automatic[key])}
        onReset={() => update(Object.fromEntries(advanced.map((key) => [key, automatic[key]])))}
        advanced={<>
          <AdvancedGroup title={t('group.likeness')} icon={glyph('M8 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M5 21v-2q0-5 7-5t7 5v2')}>
            {row('anatomy', 'correction')}{row('text')}
          </AdvancedGroup>
          <AdvancedGroup title={t('group.look')} icon={glyph('M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12l2 2M4 20l2-2M18 6l2-2')}>
            {row('lighting')}{row('color')}
          </AdvancedGroup>
          <AdvancedGroup title={t('group.detail')} icon={glyph('M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0M15 15l6 6M7 10h6m-3-3v6')}>
            {row('camera', 'detail')}
          </AdvancedGroup>
        </>}
      />
    );
  }

  return { workflows: { remaster: { View, buildSpec: remaster.buildSpec } } };
});
