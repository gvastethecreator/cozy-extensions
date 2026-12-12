import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { AnimationSequenceRunView as Run, AnimationSequenceFramePlan as Plan } from '../shared/contract';
import { NumberInput } from './Controls';
import { accepted } from './handoff';
import type { Api } from './api';
import { MotionReview, type MotionProps } from './MotionPlan';

type ImageProps = { url: string; label: string; fallback: string };
function Picture({ url, label, fallback }: ImageProps) {
  const [failed, unavailable] = useState('');
  if (failed === url) return <span role="status">{fallback}</span>;
  return <img src={url} alt={label} onError={() => unavailable(url)} />;
}

export function Preview({
  motion,
  lang,
  t,
  api,
  run,
  plan,
  selected,
  choose,
  busy,
}: {
  t: ExtensionUiHost['t'];
  lang: MotionProps['lang'];
  motion?: MotionProps['motion'];
  api: Api;
  run: Run | null;
  plan: Plan;
  selected: number;
  choose: (i: number) => void;
  busy: boolean;
}) {
  const [playing, play] = useState(false);
  const [position, seek] = useState(selected);
  const [fps, rate] = useState(run?.contract.fps ?? 12);
  const [loop, repeat] = useState(run?.contract.cyclic ?? true);
  const container = useRef<HTMLElement>(null);
  const count = plan.frames.length;
  const index = Math.min(position, count - 1);
  const state = (i: number) => run?.frames.find((f) => f.index === i);
  const available = run?.frames.filter(accepted).length ?? 0;
  const source = (i: number) => {
    const f = state(i);
    return run && f && accepted(f) ? api.frameUrl(run.id, f.id, f.updatedAt) : null;
  };
  const src = source(index);
  const frame = (i: number) => t('frame', { n: i + 1 });
  useEffect(() => {
    play(false);
    seek(selected);
  }, [selected, count]);
  useEffect(() => {
    if (!playing) return;
    if (document.hidden || !container.current?.getClientRects().length) {
      play(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (index === count - 1 && !loop) play(false);
      else seek((index + 1) % count);
    }, 1000 / fps);
    return () => window.clearTimeout(timer);
  }, [index, playing, fps, loop, count]);
  return (
    <section ref={container} className="as-preview" aria-label={t('preview')}>
      {run && (
        <>
          <div className="as-screen">
            {src ? (
              <Picture url={src} label={frame(index)} fallback={t('unavailable')} />
            ) : (
              <p>
                {frame(index)} · {t('gap')}
              </p>
            )}
          </div>
          <div className="as-bar">
            <button
              type="button"
              disabled={!available}
              onClick={() => {
                if (!loop && !playing && index === count - 1) seek(0);
                play(!playing);
              }}
            >
              {t(playing ? 'pause' : 'play')}
            </button>
            <NumberInput label={t('previewFps')} min={1} max={60} value={fps} commit={rate} />
            <label className="as-toggle">
              <input type="checkbox" checked={loop} onChange={(e) => repeat(e.currentTarget.checked)} />
              {t('loop')}
            </label>
          </div>
          <div className="as-bar">
            <input
              type="range"
              min={1}
              max={count}
              value={index + 1}
              aria-label={t('scrub')}
              aria-valuetext={frame(index)}
              onChange={(e) => {
                play(false);
                seek(e.currentTarget.valueAsNumber - 1);
              }}
            />
            <span>
              {index + 1} / {count}
            </span>
            <button type="button" onClick={() => choose(index)} disabled={busy || index === selected}>
              {t('selectCurrent')}
            </button>
          </div>
          {count !== available && <p>{t('gaps', { n: count - available })}</p>}
        </>
      )}
      <div className="as-heading">
        <strong>{t('strip')}</strong>
        <span>{t('total', { n: count })}</span>
      </div>
      <div className="as-tiles" role="group" aria-label={t('strip')}>
        {plan.frames.map((item, i) => {
          const image = source(i);
          const status = state(i)?.status ?? 'planned';
          return (
            <button
              type="button"
              key={item.id}
              aria-pressed={i === selected}
              aria-label={frame(i) + ' · ' + t(status)}
              disabled={busy}
              onClick={() => {
                play(false);
                seek(i);
                choose(i);
              }}
              onKeyDown={(e) => {
                const delta = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
                if (delta) {
                  e.preventDefault();
                  const next =
                    delta < 0 ? e.currentTarget.previousElementSibling : e.currentTarget.nextElementSibling;
                  if (next instanceof HTMLButtonElement) {
                    next.focus();
                    next.click();
                  }
                }
              }}
            >
              {image ? (
                <Picture url={image} label="" fallback={t('unavailable')} />
              ) : (
                <span className={motion ? 'as-placeholder as-pose' : 'as-placeholder'}>
                  {motion ? motion.poses[i][lang] : t(item.semanticPhase)}
                </span>
              )}
              <strong>
                {item.ordinal} · {t(item.strategy)}
              </strong>
              <span>{t(status)}</span>
            </button>
          );
        })}
      </div>
      {motion && (
        <MotionReview
          key={JSON.stringify([
            motion.id,
            run?.id,
            run?.frames.map((f) => [f.id, f.catalogImageId, f.updatedAt, f.status]),
          ])}
          motion={motion}
          lang={lang}
          t={t}
          ready={!!run && run.frames.every((f) => f.status === 'generated' && !!f.catalogImageId)}
        />
      )}
    </section>
  );
}
