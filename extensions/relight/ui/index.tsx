import { useEffect, useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { DepthModelPanel, useDepthModelStatus } from '../../shared/depth/DepthModelPanel';
import { depthToRgba } from '../../shared/depth/depthImage';
import { registerDepthMessages } from '../../shared/depth/messages';
import {
  RELIGHT_DEFAULT_PRESET,
  RELIGHT_INTENSITY,
  RELIGHT_PRESETS,
  RELIGHT_PRESET_IDS,
  RELIGHT_SOFTNESS,
  countRelightCalls,
  normalizeRelightParams,
  relightLightZone,
  relightNoteFromPrompt,
  relightParamsFromPreset,
  type RelightParams,
  type RelightPresetId,
  type RelightRelief,
} from '../shared/light';
import { relight } from '../shared/workflow';
import { relightEn } from './en';
import { relightEs } from './es';
import { Glyph } from './Glyph';
import { LightPad, type LightPosition } from './LightPad';
import { RelightStage } from './RelightStage';
import { closestPreset, matchesPreset } from './relightPictures';
import { usePreview } from './usePreview';
import { editRequest } from './edit';
import css from './relight.css' with { type: 'text' };

const swatches = [
  ['amber', 'golden-hour'],
  ['white', 'studio-soft'],
  ['blue', 'moonlight'],
  ['magenta', 'neon'],
] as const;
const levels = ['flat', 'low', 'medium', 'high'];

export default defineUi((host) => {
  host.registerMessages('en', relightEn);
  host.registerMessages('es', relightEs);
  registerDepthMessages(host);
  const { dock, Results } = createComponents(host);
  const { Layout, Group, ChoiceTiles, SourceStage, TextChoice, OptionList } = dock!;
  const { Button } = uiComponents(host);
  const t = (key: string) => host.t('relight.' + key);
  const sample = (id: string) => host.api.url('assets/' + id + '.webp');

  function View(props: ExtensionWorkflowViewProps) {
    const { params, setParams, prompt, setPrompt, sourcePixels, reviewEdit, isGenerating } = props;
    const input = sourcePixels?.input;
    const light = useMemo(
      () =>
        Object.keys(params).length
          ? normalizeRelightParams(params)
          : relightParamsFromPreset(RELIGHT_DEFAULT_PRESET),
      [params],
    );
    const lightKey = JSON.stringify(light);
    const variants = countRelightCalls(Number(params.variants ?? 1));
    const [origin, setOrigin] = useState<{ key: string; preset: RelightPresetId }>();
    const preset = light.mood ?? (origin?.key === lightKey ? origin.preset : closestPreset(light));
    const base = RELIGHT_PRESETS[preset];
    const depth = useDepthModelStatus(host);
    const preview = usePreview(host, input, light, depth.ready);
    const [mode, setMode] = useState<'light' | 'original' | 'depth' | 'results'>('light');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState('');
    const upload = useRef<HTMLInputElement>(null);
    const [pair, setPair] = useState<{ id: string; key: string }>();
    const guide = sourcePixels?.guide;
    // Capture the light on restore, before any changes to the active controls.
    if (guide && pair?.id !== guide.id) setPair({ id: guide.id, key: lightKey });
    const saved = light.guide && pair?.key === lightKey ? guide : undefined;
    const savedNote = relightNoteFromPrompt(prompt);
    useEffect(() => {
      if (savedNote !== null) setPrompt(savedNote);
    }, [savedNote, setPrompt]);
    useEffect(() => {
      setMode('light');
      setError('');
    }, [input]);
    const locked = isGenerating || pending;
    const need = !input
      ? t(props.references ? 'need.loading' : 'need.image')
      : !['google', 'chatgpt', 'dry_run'].includes(props.providerId)
        ? t('need.provider')
        : preview.loadError
          ? t('error')
          : !preview.shaded
            ? t('need.loading')
            : preview.reading && light.guide && !saved
              ? t('need.relief')
              : props.generateBlock || (!reviewEdit ? t('readFailed') : '');
    const disabled = locked || !!need;
    const execute = async () => {
      if (disabled || !reviewEdit || !input || !preview.shaded) return;
      setError('');
      setPending(true);
      try {
        const accepted = await reviewEdit(
          editRequest(input, light, variants, prompt, preview.shaded, saved),
        );
        if (accepted) setMode('results');
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : t('readFailed'));
      } finally {
        setPending(false);
      }
    };
    const write = (next: RelightParams, count = variants) => {
      setMode('light');
      setError('');
      setParams({ ...normalizeRelightParams(next), variants: count });
    };
    const patch = (change: Partial<RelightParams>) => {
      const moved = { ...light, ...change };
      // A legacy custom light can match a preset exactly without opting in to its mood.
      const unnamed = light.preset === 'custom' && !light.mood;
      const next = normalizeRelightParams(
        !unnamed && matchesPreset(moved, preset)
          ? { ...moved, preset }
          : {
              ...moved,
              preset: 'custom',
              mood: light.preset === 'custom' ? light.mood : light.preset,
            },
      );
      setOrigin({ key: JSON.stringify(next), preset });
      write(next);
    };
    const move = ({ x, y }: LightPosition) => patch({ lightX: x, lightY: y });
    const zone = relightLightZone(light);
    const position = t('side.' + zone.side) + ', ' + t('height.' + zone.height);
    const point = { x: light.lightX, y: light.lightY };
    const relief = useMemo(
      () => (mode === 'depth' && preview.field ? depthToRgba(preview.field) : null),
      [mode, preview.field],
    );
    const image = mode === 'original' ? preview.image : (relief ?? preview.shaded);
    const showResults = mode === 'results';
    const chip = (active: boolean) => (active ? ('secondary' as const) : ('ghost' as const));
    const controls = (
      <div className="rl-dock">
        <div className="rl-presets">
          <Group name={t('preset.label')}>
            <ChoiceTiles
              label={t('preset.label')}
              value={preset}
              choices={RELIGHT_PRESET_IDS.map((id) => ({
                id,
                label: t('preset.' + id),
                image: preview.tiles?.[id] ?? sample(id),
              }))}
              onChange={(id) =>
                write({
                  ...relightParamsFromPreset(id as RelightPresetId, light.guide),
                  relief: light.relief,
                })
              }
            />
          </Group>
          <Group name={t('softness.label')}>
            <ChoiceTiles
              label={t('softness.label')}
              value={light.softness}
              choices={RELIGHT_SOFTNESS.map((id) => ({
                id,
                label: t('softness.' + id),
                image: sample(id),
              }))}
              onChange={(id) => patch({ softness: id as RelightParams['softness'] })}
            />
          </Group>
        </div>
        <div className="rl-row">
          <Group>
            <span>{t('color')}</span>
            {swatches.map(([key, id]) => {
              const color = RELIGHT_PRESETS[id].color;
              return (
                <button
                  type="button"
                  key={id}
                  className="rl-color"
                  style={{ background: color }}
                  aria-label={t('color.' + key)}
                  title={t('color.' + key)}
                  aria-pressed={light.color === color}
                  onClick={() => patch({ color })}
                />
              );
            })}
            <input
              type="color"
              value={light.color}
              aria-label={t('color.any')}
              title={t('color.any')}
              onChange={(e) => patch({ color: e.currentTarget.value })}
            />
          </Group>
          <Group>
            <span>{t('intensity.label')}</span>
            <TextChoice
              label={t('intensity.label')}
              value={light.intensity}
              choices={RELIGHT_INTENSITY.map((id) => ({ id, label: t('intensity.' + id) }))}
              onChange={(id) => patch({ intensity: id as RelightParams['intensity'] })}
            />
          </Group>
          <Button
            type="button"
            size="sm"
            variant={chip(light.behind)}
            aria-pressed={light.behind}
            title={t('behind.hint')}
            onClick={() => patch({ behind: !light.behind })}
          >
            <Glyph name="sun" />
            {t('behind')}
          </Button>
        </div>
      </div>
    );

    const stage = (
      <div className="rl-stage">
        <style>{css}</style>
        <div className="rl-tools">
          <strong>
            <Glyph name="bulb" />
            {t('title')}
          </strong>
          {preview.image && !showResults && (
            <Button
              type="button"
              size="sm"
              variant={chip(mode === 'original')}
              aria-pressed={mode === 'original'}
              onClick={() => setMode(mode === 'original' ? 'light' : 'original')}
            >
              <Glyph name="eye" />
              {t(mode === 'original' ? 'view.light' : 'view.original')}
            </Button>
          )}
          {!!props.references && (
            <>
              <input
                ref={upload}
                hidden
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  if (file) props.replaceSource?.(file);
                  e.currentTarget.value = '';
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={locked}
                onClick={() => upload.current?.click()}
              >
                <Glyph name="replace" />
                {t('replace')}
              </Button>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant={chip(showResults)}
            onClick={() => setMode(showResults ? 'light' : 'results')}
          >
            {t(showResults ? 'editor' : 'results')}
          </Button>
        </div>
        <div className="rl-body">
          {showResults ? (
            <Results />
          ) : image ? (
            <RelightStage
              image={image}
              light={point}
              behind={light.behind}
              color={light.color}
              showMarker={mode !== 'original' && !relief}
              label={t(mode === 'original' ? 'view.original' : relief ? 'relief' : 'stage.label')}
              markerLabel={t('pad.label')}
              markerValue={position}
              onLightChange={move}
            />
          ) : preview.loadError ? (
            <div className="rl-message" role="alert">
              {t('error')}
              <Button type="button" variant="secondary" onClick={() => upload.current?.click()}>
                {t('replace')}
              </Button>
            </div>
          ) : props.references ? (
            <div role="status" className="rl-message">
              {t('need.loading')}
            </div>
          ) : (
            SourceStage && <SourceStage title={t('empty')} alt={t('stage.label')} />
          )}
        </div>
      </div>
    );

    const rail = (
      <div className="rl-rail">
        <label>
          {t('note')}
          <textarea
            rows={2}
            data-prompt-input
            placeholder={t('placeholder')}
            value={savedNote ?? prompt}
            onChange={(event) => setPrompt(event.currentTarget.value)}
          />
        </label>
        <div className="rl-between" title={t('versions.hint')}>
          <span>{t('versions')} · PNG</span>
          <TextChoice
            label={t('versions')}
            value={String(variants)}
            choices={['1', '2', '3', '4'].map((id) => ({ id, label: id }))}
            onChange={(id) => write(light, Number(id))}
          />
        </div>
        <div className="rl-between">
          <strong>
            <Glyph name="sun" />
            {light.preset === 'custom' ? t('custom') : t('preset.' + preset)}
          </strong>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() =>
              patch({ lightX: base.lightX, lightY: base.lightY, guide: true, relief: undefined })
            }
          >
            {t('reset')}
          </Button>
        </div>
        <div className="rl-position">
          <LightPad
            value={point}
            color={light.color}
            behind={light.behind}
            valueText={position}
            label={t('pad.label')}
            hint={t('pad.hint')}
            onChange={move}
          />
          <div>
            <span>{position}</span>
            <button
              type="button"
              className="dock-auto"
              title={t('position.hint')}
              aria-label={t('position') + ' · ' + t('auto')}
              aria-pressed={light.lightX === base.lightX && light.lightY === base.lightY}
              onClick={() => patch({ lightX: base.lightX, lightY: base.lightY })}
            >
              {t('auto')}
            </button>
          </div>
        </div>
        <label className="rl-between" title={t('guide.hint')}>
          {t('guide')}
          <input
            type="checkbox"
            role="switch"
            checked={light.guide}
            onChange={(e) => patch({ guide: e.currentTarget.checked })}
          />
        </label>
        {saved && <span className="rl-muted">{t('saved')}</span>}
        <div className="rl-between" title={t('relief.hint')}>
          <span>{t('relief')}</span>
          <OptionList
            label={t('relief')}
            value={String(light.relief ?? 'auto')}
            options={['auto', ...levels].map((id, i) => ({
              id: i ? String(i - 1) : id,
              label: t(i ? 'relief.' + id : id),
            }))}
            onChange={(id) =>
              patch({ relief: id === 'auto' ? undefined : (Number(id) as RelightRelief) })
            }
          />
        </div>
        {!light.guide || (!depth.ready && light.relief !== 0) ? (
          <span className="rl-muted">
            {t(light.guide ? 'relief.needsModel' : 'relief.needsGuide')}
          </span>
        ) : null}
        {preview.reading && <span role="status">{t('need.relief')}</span>}
        {preview.failed && (
          <Button type="button" variant="secondary" onClick={preview.retry}>
            {t('relief.failed')}
          </Button>
        )}
        {preview.field && (
          <Button
            type="button"
            size="sm"
            variant={chip(!!relief)}
            title={t('view.reliefHint')}
            aria-pressed={!!relief}
            onClick={() => setMode(relief ? 'light' : 'depth')}
          >
            <Glyph name="depth" />
            {t(relief ? 'view.light' : 'view.relief')}
          </Button>
        )}
        <DepthModelPanel depth={depth} busy={locked || preview.reading} />
        {props.providerId === 'chatgpt' && (
          <span className="rl-muted">{t('likeness.chatgptHint')}</span>
        )}
      </div>
    );
    return (
      <Layout
        title={t('title')}
        stage={stage}
        controls={controls}
        rail={rail}
        action={{
          execute,
          disabled,
          content: (
            <div className="workflow-run">
              <Button
                type="button"
                className="create-generate-button workflow-run-button"
                disabled={disabled}
                onClick={execute}
              >
                <Glyph name="bulb" />
                {t(isGenerating ? 'busy' : pending ? 'review' : 'title')} · {variants}
              </Button>
              {(error || need) && <span role={error ? 'alert' : 'status'}>{error || need}</span>}
            </div>
          ),
        }}
      />
    );
  }
  return { workflows: { relight: { View, buildSpec: relight.buildSpec } } };
});
