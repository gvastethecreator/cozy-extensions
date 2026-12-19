import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { downloadBlob } from '../../shared/download';
import { Icon, IconAction, Progress, Row, Segments, ViewHeader } from '../../shared/view';
import { cycle, encodeWebM, MissingFrame, supportsWebM } from '../../shared/webm';
import type { AnimationSequenceRunView as Run } from '../shared/contract';
import type { Api } from './api';
import { NumberInput } from './Controls';

type Props = {
  host: ExtensionUiHost;
  api: Api;
  run: Run;
  disabled: boolean;
  pick: (index: number) => void;
};

function Playback({ blob }: { blob: Blob }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    video.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return <video ref={video} controls muted loop playsInline />;
}

type Result = { blob: Blob } | { error: true; ordinal?: number };

export function WebMExport({ host, api, run, disabled, pick }: Props) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const { dimensions, frameCount, matteColor } = run.contract;
  const [open, expand] = useState(false);
  const [first, start] = useState(1);
  const [last, end] = useState(frameCount);
  const [fps, rate] = useState(run.contract.fps);
  const [pingPong, bounce] = useState(false);
  const [matte, paint] = useState(matteColor);
  const [probe, support] = useState<{ fps: number; ok: boolean }>();
  const supported = probe?.fps === fps ? probe.ok : undefined;
  const [progress, report] = useState<number | null>(null);
  const [result, show] = useState<Result>();
  const [failedPoster, hidePoster] = useState<string>();
  const job = useRef<AbortController | null>(null);
  const settings = { ...dimensions, fps, matte };
  useEffect(() => {
    if (!open) return;
    let live = true;
    void supportsWebM(settings).then((value) => {
      if (live) support({ fps, ok: value });
    });
    return () => {
      live = false;
    };
  }, [open, fps]);

  function change<T>(set: (value: T) => void, value: T) {
    show(undefined);
    set(value);
  }

  function cancel() {
    job.current?.abort();
    job.current = null;
    report(null);
  }
  useEffect(() => () => job.current?.abort(), []);

  if (!open)
    return (
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          support(undefined);
          expand(true);
        }}
        aria-expanded={false}
      >
        <Icon name="play" />
        {t('webmTitle')}
      </Button>
    );

  const selected = run.framePlan.frames.slice(first - 1, last).map(({ id, ordinal }) => {
    const frame = run.frames.find((item) => item.id === id);
    const revision = frame?.updatedAt ?? '';
    return {
      ordinal,
      url:
        frame?.status === 'generated' && frame.catalogImageId
          ? api.frameUrl(run.id, id, revision)
          : null,
      load: (signal: AbortSignal) => api.framePng(run.id, id, revision, signal),
    };
  });
  const frames = cycle(selected, pingPong);
  const empty = !run.frames.some((f) => f.status === 'generated' && f.catalogImageId);
  const missing = selected.find((frame) => !frame.url);
  const encoding = progress !== null;
  const blob = result && 'blob' in result ? result.blob : null;
  const error = result && 'error' in result ? result : null;
  const fix = missing?.ordinal ?? error?.ordinal;

  async function encode() {
    if (job.current || missing || !supported || disabled) return;
    const controller = new AbortController();
    job.current = controller;
    const { signal } = controller;
    show(undefined);
    report(0);
    try {
      const video = await encodeWebM(frames, settings, signal, (n) => {
        if (!signal.aborted) report(n);
      });
      if (!signal.aborted) show({ blob: video });
    } catch (cause) {
      if (!signal.aborted)
        show({ error: true, ordinal: cause instanceof MissingFrame ? cause.ordinal : undefined });
    } finally {
      if (job.current === controller) {
        job.current = null;
        report(null);
      }
    }
  }

  const blocked = supported === false;
  const state =
    supported === undefined
      ? t('loading')
      : encoding
        ? t('webmProgress', { n: progress, total: frames.length })
        : blocked
          ? t('webmBlocked')
          : empty
            ? t('webmEmpty')
            : fix
              ? t('webmMissing', { n: fix })
              : error
                ? t('webmFailed')
                : blob
                  ? t('webmReady')
                  : t('webmIdle');
  const tone =
    encoding || supported === undefined
      ? 'busy'
      : error || blocked
        ? 'bad'
        : missing
          ? 'off'
          : blob
            ? 'good'
            : 'ready';
  const duration = (frames.length / fps).toLocaleString(host.language(), {
    maximumFractionDigits: 3,
  });
  const poster = selected[0].url;
  return (
    <section className="as-video as-stack" aria-label={t('webmTitle')}>
      <ViewHeader icon={<Icon name="play" />} title={t('webmTitle')} tone={tone} state={state}>
        <IconAction
          icon="close"
          label={t('webmClose')}
          onClick={() => {
            cancel();
            expand(false);
          }}
        />
      </ViewHeader>
      {!probe ? null : blocked ? (
        <p className="cv-hint">{t('webmUnavailable')}</p>
      ) : (
        <>
          {blob ? (
            <Playback blob={blob} />
          ) : (
            poster &&
            poster !== failedPoster && (
              <img
                src={poster}
                alt={t('frame', { n: first })}
                style={{
                  backgroundColor: matte,
                  aspectRatio: dimensions.width + '/' + dimensions.height,
                }}
                onError={() => {
                  hidePoster(poster);
                  if (!job.current) show({ error: true, ordinal: first });
                }}
              />
            )
          )}
          {!empty && (
            <>
              <fieldset disabled={encoding}>
                <div className="as-video-range">
                  <NumberInput
                    label={t('webmFirst')}
                    min={1}
                    max={last - 1}
                    value={first}
                    commit={(n) => change(start, n)}
                  />
                  <NumberInput
                    label={t('webmLast')}
                    min={first + 1}
                    max={frameCount}
                    value={last}
                    commit={(n) => change(end, n)}
                  />
                  <NumberInput
                    label="FPS"
                    min={1}
                    max={60}
                    value={fps}
                    commit={(n) => change(rate, n)}
                  />
                </div>
                <Segments
                  disabled={encoding}
                  label={t('webmDirection')}
                  value={pingPong ? 'bounce' : 'forward'}
                  options={[
                    { value: 'forward', label: t('webmForward') },
                    { value: 'bounce', label: t('webmBounce') },
                  ]}
                  onChange={(value) => change(bounce, value === 'bounce')}
                />
                <Row label={t('color')} info={t('webmMatte')}>
                  {matte.toUpperCase()}
                  <input
                    type="color"
                    aria-label={t('color')}
                    value={matte}
                    onChange={(e) => change(paint, e.target.value)}
                  />
                </Row>
              </fieldset>
              <Row label="WebM · VP9">
                {dimensions.width} × {dimensions.height} · {duration} s
              </Row>
            </>
          )}
          {encoding ? (
            <>
              <Progress label={state} total={frames.length} done={progress} />
              <Button type="button" variant="secondary" onClick={cancel}>
                {t('webmCancel')}
              </Button>
            </>
          ) : blob ? (
            <Button type="button" onClick={() => downloadBlob(blob, 'sequence.webm')}>
              <Icon name="download" />
              {t('webmDownload')}
            </Button>
          ) : (
            <>
              {(empty || error || missing) && (
                <p role={error ? 'alert' : undefined} className="cv-hint">
                  {t(empty ? 'webmStart' : fix ? 'webmReplace' : 'webmRetry')}
                </p>
              )}
              {fix && (
                <Button
                  type="button"
                  variant={error ? 'secondary' : 'default'}
                  disabled={disabled}
                  onClick={() => pick(fix - 1)}
                >
                  <Icon name="photo" />
                  {t('attach')}
                </Button>
              )}
              {!missing && (
                <Button type="button" disabled={disabled || !supported} onClick={encode}>
                  {t(error ? 'retry' : 'webmExport')}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
