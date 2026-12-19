import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/timeline.params.json';
import { createTimelineRecipeParams, timeline, type TimelineDirection } from '../shared/timeline';
import { centerFrame } from './stripMotion';
import en from './en.json';
import es from './es.json';
import css from './timeline.css' with { type: 'text' };

const fields = schema.properties;

function DirectionIcon({ direction }: { direction: TimelineDirection }) {
  return (
    <svg className="tl-direction" data-direction={direction} aria-hidden="true" viewBox="0 0 24 24">
      <path d="M5 4.5a1 1 0 0 0-1.5.9v13.2a1 1 0 0 0 1.5.9l10.5-6.6a1 1 0 0 0 0-1.8ZM18 4h2v16h-2z" />
    </svg>
  );
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;
  const { FrameImage, dock } = createComponents(host);
  const { Layout, Group, ChoiceTiles, TextChoice, OptionList } = dock!;
  const { Button } = uiComponents(host);
  const options = (values: string[]) => values.map((value) => ({ id: value, label: t(value) }));

  function View({ sequence, params, setParams, aspectRatio, references }: ExtensionWorkflowViewProps) {
    const [onion, setOnion] = useState(false);
    const chosenLight = useRef(false);
    const upload = useRef<HTMLInputElement>(null);
    const surface = useRef<HTMLDivElement>(null);
    const strip = useRef<HTMLDivElement>(null);
    if (!sequence) throw new Error(t('loadError'));

    const { frames, sourceFrameId, sequenceId, currentRefIndex } = sequence;
    const active = frames.findIndex((frame) => frame.id === sourceFrameId);
    const direction = params.direction as TimelineDirection;
    const cameraMode = params.cameraMode === 'dynamic' ? 'dynamic' : 'locked';
    const timeDeltaLabel = String(params.timeDeltaLabel);
    const motionAmount = String(params.motionAmount);
    const lightingMode = String(params.lightingMode);
    const [width, height] = aspectRatio.split(':').map(Number);
    const ratio = width / height;
    const neighbor = onion && currentRefIndex !== null
      ? frames.find((frame) => frame.index === currentRefIndex + (direction === 'forward' ? -1 : 1))
      : null;

    function derive(changes = {}) {
      return createTimelineRecipeParams({
        currentRefIndex, sequenceIndices: frames.map((item) => item.index), sequenceId, sourceFrameId,
        direction, cameraMode, timeDeltaLabel, motionAmount, lightingMode, isAnchored: references > 1,
        ...changes,
      });
    }
    // Loading another page may reveal that a neighbor number was already used.
    useEffect(() => {
      const next = derive();
      if (Object.entries(next).every(([key, value]) => params[key] === value)) return;
      let current = true;
      queueMicrotask(() => { if (current) setParams(next); });
      return () => { current = false; };
    }, [frames, currentRefIndex, sourceFrameId, sequenceId, references, params, setParams]);

    function select(index: number) {
      if (!frames[index] || index === active) return;
      sequence!.select(frames[index].id);
      if (active !== -1) setParams(derive({ direction: index > active ? 'forward' : 'backward' }));
    }
    useEffect(() => {
      if (strip.current) centerFrame(strip.current);
    }, [sourceFrameId, active, frames.length]);

    useEffect(() => {
      const keyDown = (e: KeyboardEvent) => {
        if (active === -1 || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        if (!surface.current || surface.current.closest('[hidden], [inert]')) return;
        if (document.querySelector('[aria-modal="true"], dialog[open]:not([aria-modal="false"])')) return;
        if (e.target instanceof Element && e.target !== document.body && !surface.current?.contains(e.target)) return;
        const next = active + (e.key === 'ArrowLeft' ? -1 : 1);
        if (!frames[next]) return;
        e.preventDefault();
        select(next);
        if (strip.current?.contains(document.activeElement)) {
          strip.current.querySelectorAll('button')[next]?.focus({ preventScroll: true });
        }
      };
      window.addEventListener('keydown', keyDown);
      return () => window.removeEventListener('keydown', keyDown);
    }, [active, frames, sequence, params, setParams]);

    const stage = (
      <div ref={surface} className="tl-stage">
        <style>{css}</style>
        <input hidden ref={upload} type="file" accept="image/*" aria-label={t('uploadFile')}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) sequence.upload(file);
            event.currentTarget.value = '';
          }} />
        <div className="tl-area">
          <div className="tl-canvas" style={{ aspectRatio: ratio, width: `min(100cqw, 72vh, ${ratio * 100}cqh)` }}>
            {references ? (
              <>
                <FrameImage className="tl-image" alt={t('currentFrame')} />
                {neighbor && <FrameImage className="tl-image tl-onion" frameId={neighbor.id} alt={t('onionSkin')} />}
                <DirectionIcon direction={direction} />
                <div className="tl-number">
                  <strong>{t('frameNumber', { index: currentRefIndex ?? '?' })}</strong>
                  <span>{t(direction === 'forward' ? 'nextFrame' : 'previousFrame')}</span>
                </div>
                <Button type="button" variant="secondary" className="tl-replace" aria-label={t('replaceKeyframe')}
                  onClick={() => upload.current?.click()}>{t('replace')}</Button>
              </>
            ) : (
              <div className="tl-empty">
                <button type="button" onClick={() => upload.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'));
                    if (file) sequence.upload(file);
                  }}>
                  <strong>{t('addFirstKeyframe')}</strong>
                  <span>{t('addFirstKeyframeHint')}</span>
                </button>
                <Button variant="secondary" type="button" onClick={() => sequence.focusPrompt()}>{t('createFromPrompt')}</Button>
              </div>
            )}
          </div>
        </div>
        <div className="tl-toolbar">
          <strong>{t('filmStrip')}</strong>
          {sequence.uploadFailed && <span role="alert">{t('uploadError')}</span>}
          {sequence.hasError ? (
            <div role="alert">{t('loadError')}
              <Button variant="secondary" type="button" size="sm" onClick={() => sequence.retry()}>{t('retry')}</Button>
            </div>
          ) : sequence.isLoading ? <span role="status">{t('loadingFrames')}</span>
            : currentRefIndex === null && <span role="status">{t('cannotPlaceFrame')}</span>}
          {sequence.hasMore && <Button variant="secondary" type="button" size="sm" disabled={sequence.isLoading}
            onClick={() => sequence.loadMore()}>{t('loadMoreFrames')}</Button>}
          <span>{t(frames.length === 1 ? 'frameOne' : 'frameMany', { count: frames.length })}</span>
        </div>
        {!frames.length ? <p className="tl-none">{t('sequenceEmpty')}</p> : (
          <div className="tl-strip" ref={strip} role="group" aria-label={t('filmStrip')}>
            {frames.map((frame, index) => (
              <button key={frame.id} type="button" aria-pressed={frame.id === sourceFrameId}
                className={frame.isOrigin ? 'tl-origin' : undefined} onClick={() => select(index)}>
                <FrameImage frameId={frame.id} thumbnail alt="" />
                <span>{frame.isOrigin ? t('startTag') : t('frameTag', { index: frame.index })}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
    return (
      <Layout title={t('title')} icon={<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M3 5h18v14H3zM8 5v14M16 5v14M3 12h5m8 0h5" /></svg>} stage={stage}
        primary={<>
          <Group name={t('direction')}>
            <ChoiceTiles label={t('direction')} value={direction}
              choices={['backward', 'forward'].map((id) => ({
                id, label: t('direction.' + id), hint: t('direction.' + id + 'Hint'),
                image: host.api.url('assets/' + id + '.webp'),
              }))}
              onChange={(value) => setParams(derive({ direction: value }))} />
          </Group>
          <Group name={t(direction === 'forward' ? 'interval.later' : 'interval.earlier')}>
            <ChoiceTiles label={t('interval')} value={timeDeltaLabel}
              choices={options(fields.timeDeltaLabel.enum).map((item) => ({
                ...item, image: host.api.url('assets/' + item.id.toLowerCase().replace(' ', '-') + '.webp'),
              }))}
              onChange={(value) => {
                const evolve = !chosenLight.current && lightingMode === 'Locked' && ['Hours', 'Years'].includes(value);
                setParams(derive({ timeDeltaLabel: value, lightingMode: evolve ? 'Evolving' : lightingMode }));
              }} />
          </Group>
        </>}
        controls={<>
          <Group>
            <span className="dock-name">{t('motion')}</span>
            <OptionList label={t('motion')} value={motionAmount} options={options(fields.motionAmount.enum)}
              onChange={(value) => setParams(derive({ motionAmount: value }))} />
            <span className="dock-name">{t('lighting')}</span>
            <OptionList label={t('lighting')} value={lightingMode} options={options(fields.lightingMode.enum)}
              onChange={(value) => { chosenLight.current = true; setParams(derive({ lightingMode: value })); }} />
          </Group>
          <Group>
            <span className="dock-name">{t('camera')}</span>
            <TextChoice label={t('camera')} value={cameraMode} choices={options(['locked', 'dynamic'])}
              onChange={(value) => setParams(derive({ cameraMode: value }))} />
          </Group>
          <Group>
            <Button type="button" variant={onion ? 'default' : 'secondary'} aria-pressed={onion}
              data-tooltip={t('onionSkinTooltip')} onClick={() => setOnion(!onion)}>{t('onionSkin')}</Button>
          </Group>
        </>}
      />
    );
  }
  return { workflows: { timeline: { View, buildSpec: timeline.buildSpec } } };
});
