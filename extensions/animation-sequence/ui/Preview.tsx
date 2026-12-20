import { type ReactNode, useEffect, useRef, useState, type CSSProperties } from 'react';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type {
  AnimationSequenceRunView as Run,
  AnimationSequenceFramePlan as Plan,
} from '../shared/contract';
import { NumberInput } from './Controls';
import { accepted } from './handoff';
import type { Api } from './api';
import { Dot, IconAction } from '../../shared/view';
import { FRAME_TONES } from './names';
import { MotionReview, type MotionProps } from './MotionPlan';

type ImageProps = { url: string; label: string; fallback: string };
function Picture({ url, label, fallback }: ImageProps) {
  const [failed, unavailable] = useState('');
  if (failed === url)
    return (
      <span role="status" className="as-placeholder">
        {fallback}
      </span>
    );
  return <img src={url} alt={label} onError={() => unavailable(url)} />;
}

export function Preview({
  host,
  motion,
  lang,
  api,
  run,
  contract,
  plan,
  selected,
  choose,
  busy,
  render,
  example,
}: {
  host: ExtensionUiHost;
  lang: MotionProps['lang'];
  motion?: MotionProps['motion'];
  api: Api;
  run: Run | null;
  contract: Pick<Run['contract'], 'fps' | 'cyclic'>;
  plan: Plan;
  selected: number;
  choose: (i: number) => void;
  busy: boolean;
  example: boolean;
  render: (stage: ReactNode, transport: ReactNode) => ReactNode;
}) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const [playing, play] = useState(false);
  const [position, seek] = useState(selected);
  const [previewFps, rate] = useState<number | null>(null);
  const [previewLoop, repeat] = useState<boolean | null>(null);
  const fps = previewFps ?? contract.fps;
  const loop = previewLoop ?? contract.cyclic;
  const container = useRef<HTMLDivElement>(null);
  const count = plan.frames.length;
  const index = Math.min(position, count - 1);
  const state = (i: number) => run?.frames.find((f) => f.index === i);
  const available = example ? count : (run?.frames.filter(accepted).length ?? 0);
  const source = (i: number) => {
    if (example) return host.api.url('assets/flight-' + (i + 1) + '.webp');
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
  useEffect(() => {
    container.current
      ?.querySelectorAll('.as-tiles button')
      [index]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [index]);
  return render(
    <div className="as-stack as-preview">
      <div className="as-screen">
        {src ? (
          <Picture url={src} label={frame(index)} fallback={t('unavailable')} />
        ) : (
          <p className="cv-hint">
            {frame(index)} · {run ? t('gap') : t(plan.frames[index].semanticPhase)}
          </p>
        )}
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
    </div>,
    <div className="as-strip" ref={container}>
      <div className="as-transport">
        <IconAction
          icon={playing ? 'pause' : 'play'}
          label={t(playing ? 'pause' : 'play')}
          disabled={!available}
          onClick={() => {
            if (!loop && !playing && index === count - 1) seek(0);
            play(!playing);
          }}
        />
        <input
          type="range"
          min={1}
          max={count}
          value={index + 1}
          aria-label={t('scrub')}
          aria-valuetext={frame(index)}
          style={{ '--cv-fill': (100 * index) / Math.max(1, count - 1) + '%' } as CSSProperties}
          onChange={(e) => {
            play(false);
            seek(e.currentTarget.valueAsNumber - 1);
          }}
        />
        <span className="cv-hint">
          {index + 1}/{count}
        </span>
        <IconAction icon="repeat" label={t('loop')} pressed={loop} onClick={() => repeat(!loop)} />
        <div data-tooltip={t('previewFps')}>
          <NumberInput label="FPS" min={1} max={60} value={fps} commit={rate} />
        </div>
      </div>
      {index !== selected && !playing && !busy && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => choose(index)}
        >
          {t('selectCurrent', { n: index + 1 })}
        </Button>
      )}
      <div className="as-tiles run-track" role="group" aria-label={t('strip')}>
        {plan.frames.map((item, i) => {
          const image = source(i);
          const status = state(i)?.status ?? 'planned';
          return (
            <button
              type="button"
              key={item.id}
              aria-pressed={i === index}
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
                    delta < 0
                      ? e.currentTarget.previousElementSibling
                      : e.currentTarget.nextElementSibling;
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
                <span className="as-placeholder">
                  {motion ? motion.poses[i][lang] : t(item.semanticPhase)}
                </span>
              )}
              <span className="as-tile-name">
                <strong>{item.ordinal}</strong> {t(item.strategy)}
              </span>
              {run && (
                <span className="as-status">
                  <Dot tone={FRAME_TONES[status]} />
                  {t(status)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>,
  );
}
