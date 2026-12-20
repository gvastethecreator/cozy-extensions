import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/cinematic.params.json';
import { cinematic } from '../shared/cinematic';
import { auto, getCinematicGrid, pictures, SAMPLE, splitShots } from './storyboard';
import en from './en.json';
import es from './es.json';
import css from './cinematic.css' with { type: 'text' };

const fields = schema.properties;
const environment = ['time', 'weather', 'lighting'] as const;
const advanced = ['lens', 'movement', 'genre', 'tone'] as const;
const paths = {
  time: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2',
  weather: 'M6 15a5 5 0 1 1 1-10 7 7 0 0 1 13 4 4 4 0 0 1-1 7M8 17l-1 3m6-3-1 3m6-3-1 3',
  lighting: 'M12 7a5 5 0 1 0 .01 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  check: 'M5 12l4 4L19 6',
  info: 'M12 3a9 9 0 1 0 .01 0M12 11v5m0-9v.5',
  film: 'M3 4h18v16H3zM7 4v16M17 4v16M3 12h18M3 8h4m10 0h4M3 16h4m10 0h4',
  camera: 'M3 6h12v12H3zM15 10l6-4v12l-6-4',
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" fill="none"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, StageUpload, Group, ChoiceTiles, TextChoice, OptionList, AdvancedGroup, AdvancedRow } =
    createComponents(host).dock!;
  const { t } = host;
  function shotSample(shot: string) {
    return shot === 'Auto'
      ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(auto)
      : host.api.url('assets/' + pictures[shot] + '.webp');
  }

  function View({ params, setParams, aspectRatio, references, prompt, setPrompt,
    setAspectRatio, focusPrompt }: ExtensionWorkflowViewProps) {
    const [selectedFrame, setSelectedFrame] = useState(0);
    const [started, setStarted] = useState(false);
    const parked = useRef({ frames: 0, hidden: {} as Record<string, string> });
    const frames = Number(params.frames);
    const [w, h] = aspectRatio.split(':').map(Number);
    const ratio = w / h;
    const { rows, cols } = getCinematicGrid(frames, ratio, params.aspectRatio === aspectRatio ? params : undefined);
    const frameShots = params.frameShots as Record<string, string>;
    const activeFrame = Math.min(selectedFrame, frames - 1);
    const activeShot = frameShots[activeFrame] ?? 'Auto';
    const changed = advanced.some((key) => params[key] !== fields[key].default);
    const empty = !started && !prompt.trim() && !references && !changed &&
      frames === fields.frames.default && !Object.keys(frameShots).length &&
      environment.every((key) => params[key] === fields[key].default);
    const sceneLabel = t('sceneShot', { index: activeFrame + 1 });

    useEffect(() => {
      if (rows === params.rows && cols === params.cols && aspectRatio === params.aspectRatio) return;
      // The slot registers the initial schema defaults in the same commit.
      let current = true;
      queueMicrotask(() => {
        if (current) setParams({ ...params, rows, cols, aspectRatio });
      });
      return () => { current = false; };
    }, [params, setParams, rows, cols, aspectRatio]);

    function resize(count: number) {
      setStarted(true);
      const away = parked.current.frames === frames ? parked.current.hidden : {};
      const { visible, hidden } = splitShots({ ...away, ...frameShots }, count);
      parked.current = { frames: count, hidden };
      setParams({ ...params, frames: count, ...getCinematicGrid(count, ratio), aspectRatio, frameShots: visible });
    }

    function example() {
      setStarted(true);
      setSelectedFrame(4);
      setPrompt(t('examplePrompt'));
      setAspectRatio!('16:9');
      setParams({ ...params, frames: 9, rows: 3, cols: 3, aspectRatio: '16:9',
        time: 'Golden Hour', weather: 'Clear', lighting: 'Silhouette',
        frameShots: Object.fromEntries(SAMPLE.map((shot, index) => [index, shot])) });
    }

    function setting(key: typeof advanced[number] | typeof environment[number]) {
      const label = t(key);
      const control = <OptionList label={label} value={String(params[key])}
        icon={key in paths ? <Icon name={key as keyof typeof paths} /> : undefined}
        options={fields[key].enum.map((id) => ({ id, label: t(id === 'POV' ? 'option.POV' : id) }))}
        onChange={(value) => setParams({ ...params, [key]: value })} />;
      return key in paths ? control : (
        <AdvancedRow label={label} hint={t('allHint')} stack>{control}</AdvancedRow>
      );
    }

    const stage = empty ? (
      <div className="workflow-empty">
        <div className="storyboard-strip" aria-hidden="true">
          {['Wide', 'Close-Up', 'POV'].map((shot) => (
            <img key={shot} src={shotSample(shot)} alt="" />
          ))}
        </div>
        <StageUpload title={t('empty')} />
        <div className="workflow-empty-actions">
          <button
            type="button"
            className="workflow-empty-action"
            onClick={() => {
              setStarted(true);
              focusPrompt!();
            }}
          >
            {t('write')}
          </button>
          <button
            type="button"
            className="workflow-empty-action"
            onClick={example}
            data-tooltip={t('exampleHint')}
          >
            {t('try')}
          </button>
        </div>
      </div>
    ) : (
      <div className="workflow-picture">
        <div
          className="storyboard-board"
          role="group"
          aria-label={t('guide')}
          style={
            {
              '--picture-ratio': ratio,
              gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0,1fr))`,
            } as CSSProperties
          }
          onKeyDown={(event) => {
            const step = {
              ArrowLeft: -1,
              ArrowRight: 1,
              ArrowUp: -cols,
              ArrowDown: cols,
            }[event.key];
            if (!step) return;
            event.preventDefault();
            const next = Math.max(0, Math.min(frames - 1, activeFrame + step));
            setSelectedFrame(next);
            event.currentTarget.querySelectorAll('button')[next]?.focus();
          }}
        >
          {Array.from({ length: frames }, (_, index) => {
            const shot = frameShots[index] ?? 'Auto';
            const sample = shot === 'Auto' ? SAMPLE[index] : shot;
            const src = shotSample(sample);
            const selected = index === activeFrame;
            const name = t(shot);
            const scene = t('scene', { index: index + 1 });
            return (
              <button
                type="button"
                key={index}
                aria-pressed={selected}
                tabIndex={selected ? 0 : -1}
                data-shot={sample}
                data-tooltip-title={scene}
                data-tooltip={name}
                aria-label={`${scene} · ${name}`}
                onClick={() => setSelectedFrame(index)}
              >
                {sample === 'Full' && (
                  <img className="storyboard-backdrop" alt="" draggable={false} src={src} />
                )}
                <img alt="" draggable={false} src={src} />
                <span className="storyboard-number">{String(index + 1).padStart(2, '0')}</span>
                {selected && <Icon name="check" />}
                <span className="storyboard-caption">{name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );

    return (
      <Layout
        title={t('editor')}
        icon={<Icon name="film" />}
        stage={<><style>{css}</style>{stage}</>}
        stageActions={
          <div className="storyboard-heading">
            <strong>{t('guide')}</strong>
            <span>· {t('example')}</span>
            <span
              tabIndex={0}
              data-tooltip={t('guideHint')}
              aria-label={t('guideHint')}
              role="img"
            >
              <Icon name="info" />
            </span>
            <span>
              {t('sceneCount', { count: frames })} · {aspectRatio}
            </span>
          </div>
        }
        primary={
          <div className="storyboard-shots">
            <span className="workflow-dock-group-name">{sceneLabel} · <strong>{t(activeShot)}</strong></span>
            <ChoiceTiles label={sceneLabel} value={activeShot}
              choices={fields.frameShots.additionalProperties.enum.map((id) => ({
                id, label: t(id), hint: id === 'Auto' ? t('autoHint') : t('option.' + id), image: shotSample(id),
              }))}
              onChange={(value) => {
                setStarted(true);
                setParams({ ...params, frameShots: { ...frameShots, [activeFrame]: value } });
              }} />
          </div>
        }
        controls={<>
          <Group>
            <span className="dock-name">{t('scenes')}</span>
            <TextChoice label={t('scenes')} value={String(frames)}
              choices={fields.frames.enum.map((count) => ({ id: String(count), label: String(count) }))}
              onChange={(id) => resize(Number(id))} />
          </Group>
          <Group>{setting('time')}{setting('weather')}{setting('lighting')}</Group>
        </>}
        changed={changed}
        onReset={() => setParams({ ...params, ...Object.fromEntries(advanced.map((key) => [key, fields[key].default])) })}
        advanced={<>
          <span className="dock-name" data-tooltip={t('allHint')}>{t('all')}</span>
          <AdvancedGroup title={t('camera')} icon={<Icon name="camera" />}>
            {setting('lens')}{setting('movement')}
          </AdvancedGroup>
          <AdvancedGroup title={t('direction')} icon={<Icon name="film" />}>
            {setting('genre')}{setting('tone')}
          </AdvancedGroup>
        </>}
      />
    );
  }

  return { workflows: { cinematic: { View, buildSpec: cinematic.buildSpec } } };
});
