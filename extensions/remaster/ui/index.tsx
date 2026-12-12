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

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, Results } = createComponents(host);
  const { Button, Input, ControlDropdown } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams }: ExtensionWorkflowViewProps) {
    const matches = (preset: Record<string, unknown>) =>
      Object.entries(preset).every(([key, value]) => params[key] === value);
    const setFidelity = (value: number) => {
      if (Number.isFinite(value)) setParams({ ...params, fidelity: Math.max(0, Math.min(100, value)) });
    };
    function picker(key: Exclude<keyof typeof fields, 'fidelity'>, title: string) {
      return (
        <ControlDropdown
          title={t(title)}
          value={String(params[key])}
          options={fields[key].enum.map((value) => ({ value, label: t(value) }))}
          onSelect={(value) => setParams({ ...params, [key]: value })}
        />
      );
    }
    const controls = (
      <>
        <style>{css}</style>
        <div className="remaster-modes">
          <div>
            <Button type="button" variant="secondary" aria-pressed={matches(restore)}
              onClick={() => setParams({ ...restore })}>{t('restoreSafely')}</Button>
            <Button type="button" variant="secondary" aria-pressed={matches(reinterpret)}
              onClick={() => setParams({ ...params, ...reinterpret })}>{t('reinterpret')}</Button>
          </div>
          <p>
            {['anatomy', 'text', 'lighting', 'color', 'camera'].map((key) => t(String(params[key]))).join(' · ')}.
            {' '}{t('summaryHint')}
          </p>
        </div>
        <div className="remaster-fidelity">
          <div><span>{t('creativeFreedom')}</span><span>{t('faithful')}</span></div>
          <label>{t('fidelity')}
            <Input type="number" min={0} max={100} step={1} aria-label={t('fidelityValue')}
              value={Number(params.fidelity)} onChange={(event) => setFidelity(event.currentTarget.valueAsNumber)} />
          </label>
          <input type="range" min={0} max={100} step={1} aria-label={t('fidelity')}
            value={Number(params.fidelity)} onChange={(event) => setFidelity(event.currentTarget.valueAsNumber)} />
        </div>
        {picker('style', 'style')}
        <details className="remaster-advanced">
          <summary>{t('advanced')}</summary>
          <div>
            {picker('lighting', 'lighting')}
            {picker('anatomy', 'correction')}
            {picker('text', 'text')}
            {picker('color', 'color')}
            {picker('camera', 'detail')}
          </div>
        </details>
      </>
    );
    return <Layout controls={controls}><Results /></Layout>;
  }

  return { workflows: { remaster: { View, buildSpec: remaster.buildSpec } } };
});
