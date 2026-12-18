import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { IMAGE_TYPES, type Job, type Options } from '../cutout';
import { findAdapter } from './engine';
import { useHostModel } from './model';
import { openImage, processImage, sample } from './images';
import { useQueue } from './queue';
import { en, es } from './messages';
import {
  Dot,
  EmptyState,
  Icon,
  IconAction,
  Info,
  Notice,
  Progress,
  Row,
  Segments,
  ViewHeader,
  viewCss,
  type Tone,
} from '../../shared/view';
import css from './cutout.css' with { type: 'text' };

type Result = Awaited<ReturnType<typeof processImage>> & { from: HTMLCanvasElement };
/** Where a saved result goes, tied to the exact source canvas it was resolved for. */
type Target = { from: HTMLCanvasElement; workspaceId: string; sourceImageId: string | null; name: string };
const names = ['cutout.png', 'cutout.studio.json', 'cutout.aseprite.json'];

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Button, icons } = uiComponents(host);
  const { t, api } = host;

  const number = (value: number, digits = 1) =>
    new Intl.NumberFormat(host.language(), { maximumFractionDigits: digits }).format(value);
  const mib = (bytes: number) => number(bytes / 1048576);

  function ResultCard({ result, target }: { result: Result; target: Target | null }) {
    const [links, setLinks] = useState<string[]>([]);
    const [save, setSave] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
    useEffect(() => setSave('idle'), [result]);
    // A result is only ever saved with the target resolved for the source it was made from.
    const ready = !!target && target.from === result.from;
    // A cutout of a cutout keeps its title: the word is not added twice.
    function cutoutTitle(name: string) {
      const [before, after] = t('cutoutOf', { name: '\u0000' }).split('\u0000');
      return name.startsWith(before) && name.endsWith(after) ? name : t('cutoutOf', { name });
    }
    async function toLibrary() {
      if (!target || !ready) return;
      setSave('saving');
      try {
        const saved = await host.library.saveResult({
          file: result.files[0],
          workspaceId: target.workspaceId,
          sourceImageId: target.sourceImageId,
          relation: t('title'),
          ...(target.name ? { title: cutoutTitle(target.name) } : {}),
        });
        setSave(saved ? 'saved' : 'idle');
      } catch {
        setSave('failed');
      }
    }
    useEffect(() => {
      const urls = result.files.map((file) => URL.createObjectURL(file));
      setLinks(urls);
      return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, [result]);
    return (
      <div className="cv-card cutout-result">
        <h3>
          {t('download')} <Info text={t('edges')} label={t('edgesLabel')} />
        </h3>
        {save === 'saved' ? (
          <p className="cutout-saved" role="status">
            <icons.check size={16} />
            <span>{t('savedLibrary')}</span>
            <a href="#library">{t('openLibrary')}</a>
          </p>
        ) : (
          <Button
            type="button"
            disabled={!ready || save === 'saving'}
            data-tooltip={t('saveLibraryTip')}
            onClick={() => void toLibrary()}
          >
            <Icon name="photo" />
            {t(save === 'saving' ? 'savingLibrary' : 'saveLibrary')}
          </Button>
        )}
        {save === 'failed' && <Notice>{t('saveLibraryError')}</Notice>}
        <ul className="cutout-files">
          {links.map((url, i) => (
            <li key={url}>
              <a href={url} download={names[i]} data-tooltip={t('downloadFile', { name: names[i]! })}>
                <Icon name={i ? 'braces' : 'photo'} />
                <span>{t(['png', 'studio', 'aseprite'][i]!)}</span>
                <Icon name="download" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  /** The image's name in the Library, or the end of its id while Studio answers. */
  function ImageName({ id }: { id: string }) {
    const [name, setName] = useState('');
    useEffect(() => {
      let live = true;
      api.json<{ name: string | null }>('workspace?id=' + encodeURIComponent(id)).then(
        (image) => {
          if (live) setName(image.name ?? '');
        },
        () => {},
      );
      return () => {
        live = false;
      };
    }, [id]);
    return <strong title={id}>{name || '…' + id.slice(-12)}</strong>;
  }

  // The model is Studio's download: missing, downloading, checking, ready or failed, with its fix.
  function ModelRows({ hosted, disabled }: { hosted: ReturnType<typeof useHostModel>; disabled: boolean }) {
    const { model, status, bytes, loading, error } = hosted;
    if (!model)
      return error ? (
        <Notice
          action={
            <Button type="button" size="sm" variant="secondary" onClick={() => void hosted.refresh()}>
              <icons.refresh size={14} />
              {t('retry')}
            </Button>
          }
        >
          {t(error)}
        </Notice>
      ) : (
        <p className="cv-hint" role="status">
          {t('loading')}
        </p>
      );
    const job = status?.job?.modelId === model.id ? status.job : null;
    const running = job?.state === 'running' ? job : null;
    const size = mib(model.bytes);
    const stopped = job && !running && job.state !== 'done' && !model.installed ? job : null;
    const failure =
      stopped && stopped.state !== 'cancelled'
        ? t(stopped.error === 'disk_full' ? 'diskFull' : 'downloadError')
        : error
          ? t(error)
          : '';
    const [tone, state]: [Tone, string] = running
      ? ['busy', running.phase === 'checking' ? t('checkingFile') : t('downloading')]
      : model.installed
        ? loading
          ? ['busy', t('checking')]
          : bytes
            ? ['good', t('verified')]
            : error
              ? ['bad', t('unusable')]
              : ['off', t('unloaded')]
        : failure
          ? ['bad', t('failed')]
          : stopped
            ? ['off', t('paused')]
            : ['off', t('missing')];
    const settings = (
      <Button type="button" size="sm" variant="secondary" onClick={() => host.openSettings()}>
        <Icon name="settings" size={14} />
        {t('openSettings')}
      </Button>
    );
    return (
      <>
        <div>
          <Row label={t('modelName')} info={t('modelTip', { size })}>
            {model.label}
          </Row>
          {!model.installed && <Row label={t('license')}>MIT</Row>}
          <Row label={t('state')}>
            <span className="cutout-state" role="status">
              <Dot tone={tone} />
              {state}
            </span>
            {bytes && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabled}
                data-tooltip={t('forgetTip')}
                onClick={hosted.unload}
              >
                {t('forget')}
              </Button>
            )}
          </Row>
        </div>
        {running && (
          <div className="cutout-download">
            <Progress label={t('downloading')} done={running.bytesDone} total={running.totalBytes} />
            <div className="cv-row">
              <span className="cv-hint">
                {t('progress', { done: mib(running.bytesDone), total: mib(running.totalBytes) })}
                {running.phase !== 'checking' &&
                  running.bytesPerSecond > 0 &&
                  ` · ${mib(running.bytesPerSecond)} MiB/s`}
              </span>
              <Button type="button" size="sm" variant="secondary" onClick={() => void hosted.cancel()}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
        {failure && (
          <Notice action={error === 'badModel' || stopped?.error === 'disk_full' ? settings : undefined}>
            {failure}
          </Notice>
        )}
        {!running && !model.installed && (
          <Button type="button" disabled={disabled} onClick={() => void hosted.download()}>
            <Icon name="download" />
            {stopped && stopped.bytesDone > 0 ? t('resume') : t('getModel', { size })}
          </Button>
        )}
        {model.installed && !bytes && !loading && error !== 'badModel' && (
          <Button type="button" disabled={disabled} onClick={hosted.load}>
            {t('load')}
          </Button>
        )}
      </>
    );
  }

  function Main({ active, handoff }: ExtensionViewProps) {
    const [source, setSource] = useState<HTMLCanvasElement | null>(null);
    const [result, setResult] = useState<Result | null>(null);
    const [original, setOriginal] = useState(true);
    const [mode, setMode] = useState<Options['mode']>('color');
    const [color, setColor] = useState('#ffffff');
    const [tolerance, setTolerance] = useState(18);
    // Null while the browser answers.
    const [gpu, setGpu] = useState<boolean | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState('');
    const [selection, setSelection] = useState<string[]>([]);
    const [target, setTarget] = useState<Target | null>(null);
    const [index, setIndex] = useState(0);
    const last = useRef<number | null>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const preview = useRef<HTMLDivElement>(null);
    const documentEpoch = useRef(0);
    const working = useRef(false);
    const hosted = useHostModel(host, active && !!gpu && mode === 'model');
    const model = hosted.bytes;
    const queue = useQueue(host, active, !!gpu && !!model);
    const showing = original || !result ? source : result.canvas;
    const disabled = !!busy;

    useEffect(() => {
      if (active)
        void findAdapter().then(
          (value) => setGpu(!!value),
          () => setGpu(false),
        );
    }, [active]);
    useEffect(() => {
      if (!active) documentEpoch.current++;
    }, [active]);
    useEffect(() => {
      if (showing) {
        showing.setAttribute('role', 'img');
        showing.setAttribute('aria-label', t(original ? 'original' : 'result'));
        preview.current?.replaceChildren(showing);
      }
    }, [showing, original, host.language()]);
    useEffect(() => {
      if (!active || disabled || handoff?.action !== 'cutout' || handoff.id === last.current) return;
      last.current = handoff.id;
      const ids = handoff.imageIds ?? [];
      if (ids.length) void open(ids[0], ids);
    }, [active, disabled, handoff]);

    function edit() {
      setResult(null);
      setOriginal(true);
      setError('');
    }
    function clearDocument() {
      documentEpoch.current++;
      edit();
      setSource(null);
      setTarget(null);
      setSelection([]);
      setIndex(0);
    }

    // The newest source wins: an older answer arrives late and is ignored.
    const newest = useRef<HTMLCanvasElement | null>(null);
    function resolveTarget(from: HTMLCanvasElement, sourceImageId: string | null, fileName = '') {
      const epoch = documentEpoch.current;
      newest.current = from;
      setTarget(null);
      void api
        .json<{ workspaceId: string; name: string | null }>(
          'workspace' + (sourceImageId ? '?id=' + encodeURIComponent(sourceImageId) : ''),
        )
        .then(
          ({ workspaceId, name }) => {
            if (newest.current === from && epoch === documentEpoch.current)
              setTarget({ from, workspaceId, sourceImageId, name: name ?? fileName });
          },
          () => {
            if (newest.current === from && epoch === documentEpoch.current) setTarget(null);
          },
        );
    }

    async function open(input: string | File, ids: string[] = [], position = 0) {
      if (working.current) return;
      working.current = true;
      clearDocument();
      const epoch = documentEpoch.current;
      setBusy('opening');
      try {
        const canvas = await openImage(api, input);
        if (epoch !== documentEpoch.current) return;
        edit();
        setSource(canvas);
        resolveTarget(
          canvas,
          typeof input === 'string' ? input : null,
          typeof input === 'string' ? '' : input.name.replace(/\.[^.]*$/, ''),
        );
        setSelection(ids);
        setIndex(position);
        setColor(sample(canvas, 0, 0));
      } catch {
        if (epoch === documentEpoch.current) {
          clearDocument();
          setError('imageError');
        }
      } finally {
        working.current = false;
        setBusy('');
      }
    }

    async function run(job?: Job) {
      if (working.current) return;
      working.current = true;
      const epoch = documentEpoch.current;
      const current = () => epoch === documentEpoch.current;
      const options: Options = job?.options ?? (mode === 'color' ? { mode, color, tolerance } : { mode });
      const send = queue.current.current;
      const report = (action: string) =>
        job && current() && send && queue.current.current === send
          ? send(action, job.jobId)
          : Promise.resolve(false);
      setBusy('processing');
      setError('');
      let failure = 'queueError';
      let claimed = false;
      try {
        let canvas = source;
        if (job) {
          if (!(await report('running'))) throw new Error('queue');
          claimed = true;
          failure = 'imageError';
          canvas = await openImage(api, job.imageId);
        }
        if (!canvas) return;
        failure = options.mode === 'model' ? 'modelError' : 'imageError';
        const output = await processImage(api, canvas, options, model);
        if (!current()) return;
        if (job) {
          setSource(canvas);
          resolveTarget(canvas, job.imageId);
          setSelection([]);
          setMode(options.mode);
          if (options.mode === 'color') {
            setColor(options.color);
            setTolerance(options.tolerance);
          }
        }
        setResult({ ...output, from: canvas });
        setOriginal(false);
        if (job) await report('preview');
      } catch (reason) {
        if (current()) setError(reason instanceof Error && reason.message === 'empty' ? 'noPixels' : failure);
        if (job && claimed) await report('failed');
      } finally {
        working.current = false;
        setBusy('');
      }
    }

    const size = source ? `${number(source.width)} × ${number(source.height)} px` : '';
    const [tone, state]: [Tone, string] = busy
      ? ['busy', t(busy)]
      : result
        ? ['good', t('done', { size })]
        : source
          ? ['ready', t('opened', { size })]
          : ['off', t('noImage')];
    const pick = () => imageInput.current?.click();
    const needsModel = mode === 'model' && !!gpu && !model;
    const sampling = !!source && original && mode === 'color';
    const useColor = (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => {
          setMode('color');
          edit();
        }}
      >
        {t('useColor')}
      </Button>
    );
    const fixes: Record<string, ReactNode> = {
      modelError: useColor,
      noPixels:
        mode === 'color' && tolerance > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              setTolerance(Math.floor(tolerance / 2));
              edit();
            }}
          >
            {t('lessTolerance')}
          </Button>
        ) : null,
      queueError: (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            setError('');
            void queue.current.current?.('sync');
          }}
        >
          <icons.refresh size={14} />
          {t('retry')}
        </Button>
      ),
    };

    return (
      <section className="cv cutout" aria-label={t('title')}>
        <style>{viewCss + css}</style>
        <input
          ref={imageInput}
          type="file"
          hidden
          accept={IMAGE_TYPES.join(',')}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void open(file);
            event.target.value = '';
          }}
        />
        <ViewHeader icon={<icons.scissors size={18} />} title={t('title')} tone={tone} state={state}>
          {source && (
            <Button
              type="button"
              variant="secondary"
              disabled={disabled}
              data-tooltip={t('formats')}
              onClick={pick}
            >
              <Icon name="photo" />
              {t('choose')}
            </Button>
          )}
        </ViewHeader>
        <div className="cutout-layout">
          <div className="cv-card cutout-stage">
            {(selection.length > 1 || result) && (
              <div className="cutout-bar">
                {selection.length > 1 && (
                  <div className="cutout-pager" role="group" aria-label={t('library')}>
                    <IconAction
                      icon="left"
                      label={t('previous')}
                      disabled={disabled || index === 0}
                      onClick={() => void open(selection[index - 1]!, selection, index - 1)}
                    />
                    <span>{t('position', { n: index + 1, total: selection.length })}</span>
                    <IconAction
                      icon="right"
                      label={t('next')}
                      disabled={disabled || index === selection.length - 1}
                      onClick={() => void open(selection[index + 1]!, selection, index + 1)}
                    />
                  </div>
                )}
                {result && (
                  <Segments
                    label={t('compare')}
                    value={original ? 'original' : 'result'}
                    options={(['original', 'result'] as const).map((value) => ({ value, label: t(value) }))}
                    onChange={(value) => setOriginal(value === 'original')}
                  />
                )}
              </div>
            )}
            {error === 'imageError' && (
              <Notice
                action={
                  <Button type="button" size="sm" variant="secondary" onClick={pick}>
                    {t('chooseOther')}
                  </Button>
                }
              >
                {t(error)}
              </Notice>
            )}
            {source ? (
              <>
                <div
                  className="cutout-preview"
                  ref={preview}
                  data-sample={!disabled && sampling}
                  data-busy={busy === 'processing'}
                  onClick={(event) => {
                    if (disabled || !sampling || event.target !== source) return;
                    const rect = source.getBoundingClientRect();
                    setColor(
                      sample(
                        source,
                        Math.floor(((event.clientX - rect.left) * source.width) / rect.width),
                        Math.floor(((event.clientY - rect.top) * source.height) / rect.height),
                      ),
                    );
                    edit();
                  }}
                />
                {sampling && (
                  <p className="cv-hint cutout-hint">
                    <Icon name="picker" size={14} />
                    {t('sampleHint')}
                  </p>
                )}
              </>
            ) : error === 'imageError' ? null : (
              <EmptyState icon={<Icon name="photo" size={22} />} title={t('empty')} text={t('formats')}>
                <Button type="button" disabled={disabled} onClick={pick}>
                  {t('choose')}
                </Button>
              </EmptyState>
            )}
          </div>
          <aside>
            <div className="cv-card">
              <h3>{t('background')}</h3>
              <Segments
                label={t('background')}
                value={mode}
                disabled={disabled}
                options={(['color', 'model'] as const).map((value) => ({ value, label: t(value) }))}
                onChange={(value) => {
                  setMode(value);
                  edit();
                }}
              />
              {mode === 'color' ? (
                <div>
                  <Row label={t('swatch')} info={t('sample')}>
                    <span>{color.toUpperCase()}</span>
                    <input
                      type="color"
                      value={color}
                      disabled={disabled}
                      aria-label={t('swatch')}
                      onChange={(event) => {
                        setColor(event.target.value);
                        edit();
                      }}
                    />
                  </Row>
                  <Row label={t('tolerance')} info={t('toleranceTip')}>
                    <output>{tolerance}</output>
                  </Row>
                  <input
                    type="range"
                    min={0}
                    max={255}
                    value={tolerance}
                    disabled={disabled}
                    aria-label={t('tolerance')}
                    style={{ '--cv-fill': `${(tolerance / 255) * 100}%` } as CSSProperties}
                    onChange={(event) => {
                      setTolerance(Number(event.target.value));
                      edit();
                    }}
                  />
                </div>
              ) : gpu === null ? (
                <p className="cv-hint" role="status">
                  {t('loading')}
                </p>
              ) : gpu ? (
                <ModelRows hosted={hosted} disabled={disabled} />
              ) : (
                <Notice tone="warning" action={useColor}>
                  {t('gpu')} <Info text={t('gpuTip')} label={t('gpuLabel')} />
                </Notice>
              )}
              {!(mode === 'model' && gpu === false) && (
                <Button
                  type="button"
                  variant={result || needsModel || !source ? 'secondary' : 'default'}
                  disabled={disabled || !source || (mode === 'model' && (!gpu || !model))}
                  onClick={() => void run()}
                >
                  {busy === 'processing' ? (
                    <span className="cutout-spin">
                      <icons.refresh size={16} />
                    </span>
                  ) : (
                    <icons.scissors size={16} />
                  )}
                  {t(busy === 'processing' ? busy : 'action')}
                </Button>
              )}
              {error && error !== 'imageError' && <Notice action={fixes[error]}>{t(error)}</Notice>}
            </div>
            {result && <ResultCard result={result} target={target} />}
            {queue.offline ? (
              <Notice
                tone="warning"
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void queue.current.current?.('sync')}
                  >
                    <icons.refresh size={14} />
                    {t('retry')}
                  </Button>
                }
              >
                {t('offline')}
              </Notice>
            ) : (
              queue.jobs.length > 0 && (
                <div className="cv-card">
                  <h3>
                    {t('queue')} <span className="cv-hint">{queue.jobs.length}</span>
                  </h3>
                  {result && <p className="cv-hint">{t('saveFirst')}</p>}
                  <ul className="cutout-jobs">
                    {queue.jobs.map((job) => {
                      const blocked = job.options.mode === 'model' && (!model || !gpu);
                      return (
                        <li key={job.jobId}>
                          <ImageName id={job.imageId} />
                          <span className="cv-hint">
                            {job.options.mode === 'color' ? (
                              <>
                                <i
                                  className="cutout-chip"
                                  style={{ background: job.options.color }}
                                  aria-hidden="true"
                                />
                                {job.options.color.toUpperCase()} · {t('tolerance')} {job.options.tolerance}
                              </>
                            ) : (
                              t(blocked ? 'modelNeeded' : 'model')
                            )}
                          </span>
                          <div className="cutout-job-actions">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={disabled}
                              onClick={() => void queue.current.current?.('dismissed', job.jobId)}
                            >
                              {t('dismiss')}
                            </Button>
                            {blocked && gpu !== false ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={disabled || mode === 'model'}
                                onClick={() => {
                                  setMode('model');
                                  edit();
                                }}
                              >
                                {t('prepareModel')}
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={disabled || blocked}
                                onClick={() => void run(job)}
                              >
                                {t('run')}
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )
            )}
          </aside>
        </div>
      </section>
    );
  }
  return { views: { main: Main } };
});
