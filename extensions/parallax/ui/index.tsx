import { useState } from 'react';
import ExportLayers from './ExportLayers';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/parallax.params.json';
import { axes, layerIssue, parallax, planIssue, type Layer, type Plan } from '../shared/parallax';
import en from '../shared/en.json';
import es from '../shared/es.json';
import { controlsCss, Range } from '../../shared/controls';
import css from './parallax.css' with { type: 'text' };
import { Diagram } from './Diagram';

const fields = schema.properties.layers.items.properties;
const percent = (n: number) => Math.round(n * 100);

function downloadPlan(plan: Plan, scene: string, aspect: string) {
  const file = {
    kind: 'parallax-background-plan',
    version: 1,
    recipeId: 'parallax-backgrounds',
    prompt: scene,
    aspectRatio: aspect,
    recipeParams: plan,
  };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
  link.download = 'parallax-plan.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Share({ label, value, min = 0, max = 1, onChange }: {
  label: string; value: number; min?: number; max?: number; onChange: (n: number) => void;
}) {
  return (
    <label className="pb-range">
      <span>{label}</span><span>{percent(value)}%</span>
      <Range aria-label={label} aria-valuetext={percent(value) + '%'}
        min={percent(min)} max={percent(max)} value={percent(value)}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber / 100)} />
    </label>
  );
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, ReferencePreview } = createComponents(host);
  const { Button, ControlDropdown, InstructionEditor } = uiComponents(host);
  const { t } = host;
  const options = (values: string[]) => values.map((value) => ({ value, label: t(value) }));

  function View({ params, setParams, prompt, aspectRatio, outputBackground, references, workspaceId }: ExtensionWorkflowViewProps) {
    const [exporting, setExporting] = useState(false);
    const plan = params as Plan;
    const { layers, selected, focal_safe_zone: zone } = plan;
    const layer = layers[selected];
    const error = planIssue(plan);
    const issue = layerIssue(plan, prompt, outputBackground === 'transparent');
    const update = (change: Partial<Plan>) => setParams({ ...plan, ...change });
    function edit(change: Partial<Layer>) {
      update({ layers: layers.map((item, i) => i === selected ? { ...item, ...change } : item) });
    }
    function insert() {
      const next = layers[selected + 1] ?? { depth: 1, parallax_x: 1, parallax_y: 1 };
      const middle = (key: typeof axes[number]) => (layer[key] + next[key]) / 2;
      const added: Layer = {
        role: 'near', depth: middle('depth'), parallax_x: middle('parallax_x'),
        parallax_y: middle('parallax_y'), repeat_x: layer.repeat_x,
      };
      update({ layers: layers.toSpliced(selected + 1, 0, added), selected: selected + 1 });
    }
    function remove() {
      update({ layers: layers.toSpliced(selected, 1), selected: Math.max(0, selected - 1) });
    }
    const controls = layer && (
      <div className="pb-controls">
        <Button type="button" variant="secondary" disabled={!workspaceId && !exporting} onClick={() => setExporting(!exporting)}>
          {t(exporting ? 'back' : 'export')}
        </Button>
        <div className="pb-heading">
          <strong>{t('count', { index: selected + 1, total: layers.length })}</strong>
          <span>{t(selected ? 'transparent' : 'opaque')}</span>
        </div>
        <ControlDropdown title={t('role')} value={layer.role} options={options(fields.role.enum)}
          onSelect={(role) => edit({ role })} />
        <label className="pb-brief">{t('brief')}
          <InstructionEditor key={selected} label={t('brief')} rows={2} value={layer.brief ?? ''} maxLength={fields.brief.maxLength}
            placeholder={t('placeholder')} onChange={(brief) => edit({ brief })} />
        </label>
        <div className="pb-axes">
          {axes.map((key) => <Share key={key} label={t(key)} value={layer[key]} onChange={(n) => edit({ [key]: n })} />)}
          <p>{t('limit')}</p>
        </div>
        <label className="pb-check">
          <input type="checkbox" checked={layer.repeat_x} onChange={(e) => edit({ repeat_x: e.currentTarget.checked })} />
          {t('repeat_x')}
        </label>
        {selected > 0 && <ControlDropdown title={t('blend')} value={layer.blend_mode ?? 'normal'}
          options={options(fields.blend_mode.enum)} onSelect={(blend_mode) => edit({ blend_mode })} />}
        <div className="pb-actions">
          <Button variant="secondary" size="sm" type="button" onClick={insert}
            disabled={exporting || layers.length >= schema.properties.layers.maxItems}>{t('insert')}</Button>
          <Button variant="ghost" size="sm" type="button" onClick={remove}
            disabled={exporting || layers.length <= schema.properties.layers.minItems}>{t('remove')}</Button>
        </div>
        <details>
          <summary>{t('view')}</summary>
          <Share label={t('horizon')} value={plan.horizon_y} onChange={(horizon_y) => update({ horizon_y })} />
          <strong>{t('safe')}</strong>
          <p>{t('safeHelp')}</p>
          {(['x', 'y', 'width', 'height'] as const).map((key) => (
            <Share key={key} label={t(key === 'x' ? 'left' : key === 'y' ? 'top' : key)} value={zone[key]}
              min={key === 'width' || key === 'height' ? 0.01 : 0}
              onChange={(value) => update({ focal_safe_zone: { ...zone, [key]: value } })} />
          ))}
        </details>
        {references > 0 && <div className="pb-reference">
          <div><ReferencePreview removeLabel={t('removeReference')} /></div>
          <p>{t('reference')}</p>
        </div>}
        <p>{t('planHint')}</p>
        <Button variant="secondary" type="button" disabled={!!error || !prompt.trim()}
          onClick={() => downloadPlan(plan, prompt, aspectRatio)}>{t('download')}</Button>
      </div>
    );

    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <style>{controlsCss + css}</style>
        <div className="pb-editor">
          {exporting && workspaceId ? <ExportLayers host={host} plan={plan} workspace={workspaceId}
            key={workspaceId + ':' + layers.length} choose={(selected) => update({ selected })} /> : <>
          <div className="pb-heading">
            <strong>{t('order')}</strong>
            <span>{aspectRatio}</span>
          </div>
          <div className="pb-stack" role="group" aria-label={t('order')}>
            {layers.map((item, index) => (
              <button key={index} type="button" aria-pressed={selected === index}
                onClick={() => update({ selected: index })}>
                <span>{index + 1}</span>{t(item.role)}
              </button>
            ))}
          </div>
          <p className={issue ? 'pb-feedback pb-warning' : 'pb-feedback'} role="status">
            {issue ? t(issue) : t('hint')}
          </p>
          <Diagram plan={plan} aspectRatio={aspectRatio} t={t} />
          {layer?.repeat_x && (
            <details className="pb-note">
              <summary>{t('checkSeam')}</summary>
              <p>{t('seams')}</p>
            </details>
          )}
          </>}
        </div>
      </Layout>
    );
  }

  return {
    workflows: {
      'parallax-backgrounds': {
        View,
        buildSpec: parallax.buildSpec,
        generationIssue: ({ params, prompt, outputBackground }) =>
          layerIssue(params as Plan, prompt, outputBackground === 'transparent') ? t('checkLayer') : null,
      },
    },
  };
});
