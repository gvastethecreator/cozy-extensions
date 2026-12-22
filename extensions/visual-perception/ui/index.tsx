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
import schema from '../schemas/perception.params.json';
import { createMaskView } from './MaskView';
import { perception, objectMask, relativeDepth } from '../shared/perception';
import { createAnnotator } from './Annotator';
import en from './en.json';
import es from './es.json';
import css from './perception.css' with { type: 'text' };

const modes: VisualPerceptionMode[] = ['normals', 'depth', 'segmentation', 'shader_sheet'];

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;
  const { SourceImage, dock } = createComponents(host);
  const { Layout, Group, ChoiceTiles, StageUpload, AdvancedGroup } = dock!;
  const icon = <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M2 12Q12-4 22 12Q12 28 2 12ZM12 8a4 4 0 1 0 .01 0" /></svg>;
  const { Button, ControlDropdown, Input } = uiComponents(host);
  const Annotator = createAnnotator(host);
  function View({ params, setParams, references, perception: provider }: ExtensionWorkflowViewProps) {
    const { annotations, ...saved } = params;
    const normalized = normalizeVisualPerceptionParams({
      ...saved,
      annotations: annotations ?? saved.annotationsJson,
    });
    const { mode, segmentationVariant: variant, annotations: marks = [] } = normalized;
    const [open, setOpen] = useState<boolean | null>(null);
    const canMark = mode === 'segmentation' && (variant === 'geometric' || variant === 'referring');
    const showMarks = canMark || marks.length > 0;
    const visible = showMarks && (open ?? (variant === 'geometric' || marks.length > 0));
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
              patch({ [field]: value });
            }} />
          {selected && <p>{t(prefix + selected[1] + 'Hint')}</p>}
        </div>
      );
    }

    function tiles(field: 'depthRange' | 'segmentationVariant' | 'shaderPreset',
      title: string, prefix: string, values: readonly string[]) {
      return (
        <Group name={t(title)}>
          <ChoiceTiles label={t(title)} value={normalized[field]}
            choices={values.map((id) => ({
              id, label: t(prefix + id), hint: t(prefix + id + 'Hint'),
              image: host.api.url('assets/' + id.replaceAll('_', '-') + '.webp'),
            }))}
            onChange={(value) => {
              if (field === 'segmentationVariant') setOpen(null);
              patch({ [field]: value });
            }} />
        </Group>
      );
    }

    const fields = mode === 'normals' ? ['occlusionRule', 'mirrorRule', 'mediumRule'] as const
      : mode === 'depth' ? ['transparentRule', 'depictedRule'] as const : [];
    const defaults = Object.fromEntries([...fields, 'targetFocus' as const].map((key) =>
      [key, schema.properties[key].default]));
    const advanced = (
      <AdvancedGroup title={t('step.options', { mode: t('mode.' + mode) })} icon={icon}>
        <div className="vp-controls">
          {mode === 'normals' && <>
            {choices('occlusionRule', 'normals.occluders', 'normals.occluders.',
              [['preserve', 'keep'], ['remove_occluder', 'remove']])}
            {choices('mirrorRule', 'normals.mirrors', 'normals.mirrors.',
              [['flat_plane', 'flat'], ['reflected_scene', 'reflection']])}
            {choices('mediumRule', 'artwork', 'normals.artwork.',
              [['physical_medium', 'flat'], ['depicted_3d', 'subject']])}
          </>}
          {mode === 'depth' && <>
            {choices('transparentRule', 'depth.glass', 'depth.glass.',
              [['through_glass', 'through'], ['first_surface', 'surface']])}
            {choices('depictedRule', 'artwork', 'depth.artwork.',
              [['flat_surface', 'flat'], ['depicted_scene', 'scene']])}
          </>}
          <label>{t('focus.label')}
            <Input value={String(params.targetFocus)} onChange={e => patch({ targetFocus: e.currentTarget.value })} />
          </label>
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
          <details>
            <summary>{t('instructions.show')}</summary>
            <pre>{buildVisualPerceptionPrompt(normalized)}</pre>
          </details>
        </div>
      </AdvancedGroup>
    );

    return (
      <Layout title={t('title')} icon={icon} advanced={advanced}
        changed={Object.keys(defaults).some((key) => params[key] !== defaults[key])}
        onReset={() => patch(defaults)}
        stage={<div className="vp-canvas">
          <style>{css}</style>
          {visible && references ? (
            <Annotator marks={marks} onChange={(next) => patch({
              annotationsJson: next.length ? serializeGeometricAnnotationsJson(next) : '',
            })} />
          ) : (
            <div className="vp-preview">
              <figure>
                {references ? <SourceImage alt={t('result.yours')} /> : <StageUpload title={t('add')} />}
                <figcaption>{t('result.yours')}</figcaption>
              </figure>
              <figure>
                <img alt={t('result.example')} src={host.api.url('assets/' + mode.replace('_', '-') + '-card.webp')} />
                <figcaption>{t('result.example')} · {t('result.' + mode)}</figcaption>
              </figure>
            </div>
          )}
        </div>}
        primary={<>
          <Group name={t('step.mode')}>
            <ChoiceTiles label={t('step.mode')} value={mode}
              choices={modes.map((id) => ({
                id, label: t('mode.' + id), hint: t('mode.' + id + 'Hint'),
                image: host.api.url('assets/' + id.replace('_', '-') + '-card.webp'),
              }))}
              onChange={(value) => { setOpen(null); patch({ mode: value }); }} />
          </Group>
          {mode === 'depth' && tiles('depthRange', 'depth.scale', 'depth.scale.', VISUAL_PERCEPTION_DEPTH_RANGES)}
          {mode === 'segmentation' && tiles('segmentationVariant', 'segmentation.variant', 'segmentation.', VISUAL_PERCEPTION_SEGMENTATION_VARIANTS)}
          {mode === 'shader_sheet' && tiles('shaderPreset', 'shader.presets', 'shader.', VISUAL_PERCEPTION_SHADER_PRESETS)}
        </>}
        controls={<Group>
          {showMarks && references > 0 && (
            <Button type="button" variant={visible ? 'default' : 'secondary'}
              aria-pressed={visible} onClick={() => setOpen(!visible)}>
              {t(visible ? 'annotator.hide' : marks.length ? 'annotator.openWithCount' : 'annotator.open',
                { count: marks.length })}
            </Button>
          )}
          <div className="vp-row">
            {t(!provider?.supported ? 'provider.unsupported' : provider.ready ? 'provider.ready' : 'provider.changed')}
            {provider?.supported && !provider.ready && provider.applyRecommended && (
              <Button type="button" size="sm" variant="secondary" onClick={provider.applyRecommended}>
                {t('provider.useRecommended')}
              </Button>
            )}
          </div>
        </Group>}
      />
    );
  }
  function Depth() {
    const SourceStage = dock!.SourceStage!;
    return <Layout title={t('relative.title')} icon={icon}
      stage={<div className="vp-guide"><style>{css}</style>
        <SourceStage title={t('add')} alt={t('result.yours')} />
        <div className="vp-scale"><span>{t('relative.near')}</span><i /><span>{t('relative.far')}</span></div>
      </div>}
      controls={<Group name={t('relative.title')}>{t('relative.hint')}</Group>} />;
  }
  return { workflows: {
    'visual-perception': { View, buildSpec: perception.buildSpec },
    'object-mask': { View: createMaskView(host), buildSpec: objectMask.buildSpec },
    'relative-depth': { View: Depth, buildSpec: relativeDepth.buildSpec },
  } };
});
