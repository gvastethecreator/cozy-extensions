import { useEffect, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import {
  CAMERA_SPACE_NORMAL_LEGEND,
  VISUAL_PERCEPTION_DEPTH_RANGES,
  VISUAL_PERCEPTION_SEGMENTATION_VARIANTS,
  VISUAL_PERCEPTION_SHADER_PRESETS,
  buildVisualPerceptionPrompt,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionMode,
} from '../shared/contract';
import { perception } from '../shared/perception';
import { createAnnotator } from './Annotator';
import en from './en.json';
import es from './es.json';
import css from './perception.css' with { type: 'text' };

const modes: VisualPerceptionMode[] = ['normals', 'depth', 'segmentation', 'shader_sheet'];

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;
  const { Layout, Results, SourceImage } = createComponents(host);
  const { Button, ControlDropdown, Input } = uiComponents(host);
  const Annotator = createAnnotator(host);
  const art = (mode: VisualPerceptionMode, kind: 'icon' | 'card') =>
    host.api.url('assets/' + mode.replace('_', '-') + '-' + kind + '.webp');

  function View({ params, setParams, references, perception: provider }: ExtensionWorkflowViewProps) {
    const { annotations, ...saved } = params;
    const normalized = normalizeVisualPerceptionParams({
      ...saved,
      annotations: annotations ?? saved.annotationsJson,
    });
    const { mode, segmentationVariant: variant, annotations: marks = [] } = normalized;
    const [open, setOpen] = useState<boolean | null>(null);
    const canMark = mode === 'segmentation' && (variant === 'geometric' || variant === 'referring');
    const visible = canMark && (open ?? (variant === 'geometric' || marks.length > 0));
    // Like the built-in view, read structured marks but save only one portable representation.
    const patch = (changes: Record<string, unknown>) => setParams({
      ...saved,
      ...(annotations !== undefined && {
        annotationsJson: marks.length ? serializeGeometricAnnotationsJson(marks) : '',
      }),
      ...changes,
    });
    useEffect(() => {
      if (annotations === undefined) return;
      let current = true;
      queueMicrotask(() => { if (current) patch({}); });
      return () => { current = false; };
    }, [params, setParams]);

    function choices(field: string, title: string, prefix: string, values: [string, string][]) {
      const selected = values.find(([value]) => params[field] === value);
      return (
        <div className="vp-options">
          <ControlDropdown title={t(title)} value={String(params[field])}
            options={values.map(([value, label]) => ({ value, label: t(prefix + label) }))}
            onSelect={(value) => {
              if (field === 'segmentationVariant') setOpen(null);
              patch({ [field]: value });
            }} />
          {selected && <p>{t(prefix + selected[1] + 'Hint')}</p>}
        </div>
      );
    }

    const controls = (
      <div className="vp-controls">
        <style>{css}</style>
        <section>
          <h4><span>1</span>{t('step.mode')}</h4>
          <div className="vp-modes" role="group" aria-label={t('step.mode')}>
            {modes.map((item) => (
              <button type="button" key={item} aria-pressed={item === mode}
                onClick={() => patch({ mode: item })}>
                <img alt="" src={art(item, 'icon')} />
                <strong>{t('mode.' + item)}</strong>
                <span>{t('mode.' + item + 'Hint')}</span>
              </button>
            ))}
          </div>
        </section>
        <section>
          <h4><span>2</span>{t('step.result')}</h4>
          <div className="vp-preview">
            <figure>
              {references ? <SourceImage className="vp-reference" alt={t('result.yours')} /> :
                <p>{t('result.noReference')}</p>}
              <figcaption>{t('result.yours')}</figcaption>
            </figure>
            <figure>
              <img alt={t('result.example')} src={art(mode, 'card')} />
              <figcaption>{t('result.example')}</figcaption>
            </figure>
          </div>
          <p>{t('result.' + mode)}</p>
          <details>
            <summary>{t('result.more')}</summary>
            {mode === 'normals' ? (
              <>
                <p>{t('result.normalsLegend')}</p>
                {CAMERA_SPACE_NORMAL_LEGEND.map(({ axis, hex, rgb }, i) => (
                  <div key={axis} className="vp-row">
                    <span className="vp-dot" style={{ backgroundColor: hex }} />
                    {axis} {t('result.angles').split('|')[i]} · RGB({rgb.join(', ')})
                  </div>
                ))}
              </>
            ) : <p>{t('result.info')}</p>}
          </details>
        </section>
        <section>
          <h4><span>3</span>{t('step.options', { mode: t('mode.' + mode) })}</h4>
          {mode === 'normals' && <>
            {choices('occlusionRule', 'normals.occluders', 'normals.occluders.',
              [['preserve', 'keep'], ['remove_occluder', 'remove']])}
            {choices('mirrorRule', 'normals.mirrors', 'normals.mirrors.',
              [['flat_plane', 'flat'], ['reflected_scene', 'reflection']])}
            {choices('mediumRule', 'artwork', 'normals.artwork.',
              [['physical_medium', 'flat'], ['depicted_3d', 'subject']])}
          </>}
          {mode === 'depth' && <>
            {choices('depthRange', 'depth.scale', 'depth.scale.', VISUAL_PERCEPTION_DEPTH_RANGES.map(v => [v, v]))}
            {choices('transparentRule', 'depth.glass', 'depth.glass.',
              [['through_glass', 'through'], ['first_surface', 'surface']])}
            {choices('depictedRule', 'artwork', 'depth.artwork.',
              [['flat_surface', 'flat'], ['depicted_scene', 'scene']])}
          </>}
          {mode === 'segmentation' && choices('segmentationVariant', 'segmentation.variant',
            'segmentation.', VISUAL_PERCEPTION_SEGMENTATION_VARIANTS.map(v => [v, v]))}
          {canMark && (
            <Button type="button" variant={visible ? 'default' : 'secondary'}
              aria-pressed={visible} onClick={() => setOpen(!visible)}>
              {t(visible ? 'annotator.hide' : marks.length ? 'annotator.openWithCount' : 'annotator.open',
                { count: marks.length })}
            </Button>
          )}
          {mode === 'shader_sheet' && (
            <div className="vp-sheets" role="group" aria-label={t('shader.presets')}>
              {VISUAL_PERCEPTION_SHADER_PRESETS.map((item) => (
                <button type="button" key={item} aria-pressed={normalized.shaderPreset === item}
                  onClick={() => patch({ shaderPreset: item })}>
                  <strong>{t('shader.' + item)}</strong>
                  <span>{t('shader.' + item + 'Hint')}</span>
                </button>
              ))}
            </div>
          )}
          <label>{t('focus.label')}
            <Input value={String(params.targetFocus)} onChange={e => patch({ targetFocus: e.currentTarget.value })} />
          </label>
          <div className="vp-row">
            {t(!provider?.supported ? 'provider.unsupported' : provider.ready ? 'provider.ready' : 'provider.changed')}
            {provider?.supported && !provider.ready && provider.applyRecommended && (
              <Button type="button" size="sm" variant="secondary" onClick={provider.applyRecommended}>
                {t('provider.useRecommended')}
              </Button>
            )}
          </div>
          <details>
            <summary>{t('instructions.show')}</summary>
            <pre>{buildVisualPerceptionPrompt(normalized)}</pre>
          </details>
        </section>
      </div>
    );

    return (
      <Layout controls={controls}>
        {visible ? (
          <div className="vp-canvas">
            <Annotator hasSource={references > 0} marks={marks} onChange={(next) => patch({
              annotationsJson: next.length ? serializeGeometricAnnotationsJson(next) : '',
              ...(next.length && { segmentationVariant: 'geometric' }),
            })} />
            <div className="vp-output"><Results /></div>
          </div>
        ) : <Results />}
      </Layout>
    );
  }
  return { workflows: { 'visual-perception': { View, buildSpec: perception.buildSpec } } };
});
