import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { IMAGE_TYPES, type Job, type Options } from '../cutout';
import { findAdapter, verifyModel } from './engine';
import { openImage, processImage, sample } from './images';
import { useQueue } from './queue';
import { en, es } from './messages';
import css from './cutout.css' with { type: 'text' };

type Result = Awaited<ReturnType<typeof processImage>>;
const names = ['cutout.png', 'cutout.studio.json', 'cutout.aseprite.json'];

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Button } = uiComponents(host);
  const { t, api } = host;

  function Downloads({ result }: { result: Result }) {
    const [links, setLinks] = useState<string[]>([]);
    useEffect(() => {
      const urls = result.files.map((file) => URL.createObjectURL(file));
      setLinks(urls);
      return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, [result]);
    return <div className="cutout-downloads">
      <h3>{t('download')}</h3>
      {links.map((url, i) =>
        <a key={url} href={url} download={names[i]}>{t(['png', 'studio', 'aseprite'][i])}</a>)}
      <p>{t('edges')}</p>
    </div>;
  }

  function Main({ active, handoff }: ExtensionViewProps) {
    const [source, setSource] = useState<HTMLCanvasElement | null>(null);
    const [result, setResult] = useState<Result | null>(null);
    const [original, setOriginal] = useState(true);
    const [mode, setMode] = useState<Options['mode']>('color');
    const [color, setColor] = useState('#ffffff');
    const [tolerance, setTolerance] = useState(18);
    const [gpu, setGpu] = useState(false);
    const [model, setModel] = useState<Uint8Array | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState('');
    const [selection, setSelection] = useState<string[]>([]);
    const [index, setIndex] = useState(0);
    const last = useRef<number | null>(null);
    const imageInput = useRef<HTMLInputElement>(null);
    const modelInput = useRef<HTMLInputElement>(null);
    const preview = useRef<HTMLDivElement>(null);
    const queue = useQueue(host, active, gpu && !!model);
    const showing = original || !result ? source : result.canvas;
    const disabled = !!busy;

    useEffect(() => {
      if (active) void findAdapter().then((value) => setGpu(!!value), () => setGpu(false));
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

    async function open(input: string | File, ids: string[] = [], position = 0) {
      setBusy('opening');
      try {
        const canvas = await openImage(api, input);
        edit();
        setSource(canvas);
        setSelection(ids);
        setIndex(position);
        setColor(sample(canvas, 0, 0));
      } catch {
        setError('imageError');
      } finally {
        setBusy('');
      }
    }

    async function chooseModel(file: File) {
      setBusy('checking');
      setModel(null);
      setError('');
      try {
        setModel(await verifyModel(file));
      } catch {
        setError('badModel');
      } finally {
        setBusy('');
      }
    }

    async function run(job?: Job) {
      const options: Options = job?.options ?? (mode === 'color' ? { mode, color, tolerance } : { mode });
      const send = queue.current.current;
      setBusy('processing');
      setError('');
      let failure = 'queueError';
      let claimed = false;
      try {
        let canvas = source;
        if (job) {
          if (!await send?.('running', job.jobId)) throw new Error('queue');
          claimed = true;
          failure = 'imageError';
          canvas = await openImage(api, job.imageId);
        }
        if (!canvas) return;
        failure = options.mode === 'model' ? 'modelError' : 'imageError';
        const output = await processImage(api, canvas, options, model);
        if (job) {
          setSource(canvas);
          setSelection([]);
          setMode(options.mode);
          if (options.mode === 'color') {
            setColor(options.color);
            setTolerance(options.tolerance);
          }
        }
        setResult(output);
        setOriginal(false);
        if (job) await send?.('preview', job.jobId);
      } catch (reason) {
        setError(reason instanceof Error && reason.message === 'empty' ? 'noPixels' : failure);
        if (job && claimed) await send?.('failed', job.jobId);
      } finally {
        setBusy('');
      }
    }

    return <section className="cutout" aria-label={t('title')}>
      <style>{css}</style>
      <header>
        <h2>{t('title')}</h2>
        <input ref={imageInput} type="file" hidden accept={IMAGE_TYPES.join(',')} onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void open(file);
          event.target.value = '';
        }} />
        <Button type="button" variant="secondary" disabled={disabled} onClick={() => imageInput.current?.click()}>
          {t('choose')}
        </Button>
      </header>
      <div className="cutout-layout">
        <div className="cutout-stage">
          {selection.length > 1 && <div className="cutout-row">
            <Button size="sm" variant="secondary" disabled={disabled || index === 0} aria-label={t('previous')}
              onClick={() => void open(selection[index - 1], selection, index - 1)}>←</Button>
            <span>{t('library')} · {index + 1} / {selection.length}</span>
            <Button size="sm" variant="secondary" disabled={disabled || index === selection.length - 1} aria-label={t('next')}
              onClick={() => void open(selection[index + 1], selection, index + 1)}>→</Button>
          </div>}
          {source ? <>
            <div className="cutout-row">
              <span>{source.width} × {source.height} px</span>
              {result && <div className="cutout-tabs">
                {[true, false].map((item) => <button key={String(item)} aria-pressed={original === item}
                  onClick={() => setOriginal(item)}>{t(item ? 'original' : 'result')}</button>)}
              </div>}
            </div>
            <div className="cutout-preview" ref={preview} data-sample={!disabled && original && mode === 'color'}
              onClick={(event) => {
                if (disabled || !original || mode !== 'color' || event.target !== source) return;
                const rect = source.getBoundingClientRect();
                setColor(sample(source, Math.floor((event.clientX - rect.left) * source.width / rect.width),
                  Math.floor((event.clientY - rect.top) * source.height / rect.height)));
                edit();
              }} />
          </> : <div className="cutout-empty">
            <svg width="80" height="68" viewBox="0 0 80 68" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="9" y="12" width="62" height="45" rx="7" strokeDasharray="5 4"/>
              <circle cx="29" cy="27" r="5"/><path d="M16 50 31 37 39 43 54 27 66 40"/>
            </svg>
            <h3>{t('empty')}</h3>
            <p>{t('formats')}</p>
          </div>}
        </div>
        <aside>
          <div className="cutout-controls">
            <h3>{t('background')}</h3>
            <div className="cutout-tabs">
              {(['color', 'model'] as const).map((key) => <button key={key} disabled={disabled}
                aria-pressed={key === mode} onClick={() => { if (mode !== key) { setMode(key); edit(); } }}>
                {t(key)}
              </button>)}
            </div>
            {mode === 'color' ? <>
              <label className="cutout-row">{t('swatch')} <span>{color.toUpperCase()}</span>
                <input type="color" value={color} disabled={disabled} onChange={(event) => {
                  setColor(event.target.value); edit();
                }} />
              </label>
              <p>{t('sample')}</p>
              <label><span className="cutout-row">{t('tolerance')} <output>{tolerance}</output></span>
                <input type="range" min={0} max={255} value={tolerance} disabled={disabled}
                  onChange={(event) => { setTolerance(Number(event.target.value)); edit(); }}/>
              </label>
            </> : gpu ? <>
              <p>{t('gpuInfo')}</p>
              <input ref={modelInput} type="file" hidden accept=".onnx" onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void chooseModel(file);
                event.target.value = '';
              }} />
              {model ? <>
                <strong>{t('verified')}</strong>
                <Button variant="secondary" disabled={disabled} onClick={() => setModel(null)}>{t('forget')}</Button>
              </> : <Button variant="secondary" disabled={disabled} onClick={() => modelInput.current?.click()}>
                {t('verify')}
              </Button>}
              <p>{t('private')}</p>
            </> : <p>{t('gpu')}</p>}
            <Button disabled={disabled || !source || (mode === 'model' && (!gpu || !model))}
              onClick={() => void run()}>{t(busy || 'action')}</Button>
            <div role="status">{error && t(error)}</div>
          </div>
          {result && <Downloads result={result} />}
          {queue.offline && <p role="status">{t('offline')}</p>}
          {queue.jobs.length > 0 && <div className="cutout-requests">
            <h3>{t('queue')} · {queue.jobs.length}</h3>
            {result && <p>{t('saveFirst')}</p>}
            {queue.jobs.map((job) => <div key={job.jobId}>
              <strong>{t(job.options.mode)} · {job.imageId}</strong>
              {job.options.mode === 'color' && <p>{job.options.color} · {t('tolerance')} {job.options.tolerance}</p>}
              <div className="cutout-row">
                <Button size="sm" variant="secondary"
                  disabled={disabled || (job.options.mode === 'model' && (!model || !gpu))}
                  onClick={() => void run(job)}>{t('run')}</Button>
                <Button size="sm" variant="ghost" disabled={disabled}
                  onClick={() => void queue.current.current?.('dismissed', job.jobId)}>{t('dismiss')}</Button>
              </div>
            </div>)}
          </div>}
        </aside>
      </div>
    </section>;
  }
  return { views: { main: Main } };
});
