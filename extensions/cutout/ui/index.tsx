import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { IMAGE_TYPES, type Mode } from '../cutout';
import { colorOptions, cutOf, isSaved, useCutouts, type Cut, type Cutouts, type ImageRow, type Item } from './cutouts';
import { findAdapter } from './gpu';
import { colorReader, saveFile } from './images';
import { useHostModel, type HostModel } from './model';
import { useQueue } from './queue';
import { en, es } from './messages';
import { Icon, IconAction, Info, Popover, Progress, Segments, viewCss, type ViewIcon } from '../../shared/view';
import { addressWorkspace, onAddressChange } from '../../shared/workspace';
import css from './cutout.css' with { type: 'text' };

type Backdrop = 'dark' | 'light' | 'checker';

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Button, icons } = uiComponents(host);
  const { t, api } = host;

  const number = (value: number, digits = 1) =>
    new Intl.NumberFormat(host.language(), { maximumFractionDigits: digits }).format(value);
  // Decimal, as Settings shows the same download.
  const mb = (bytes: number) => number(bytes / 1e6);
  const duration = (seconds: number) =>
    seconds < 90 ? t('seconds', { n: Math.ceil(seconds) }) : t('minutes', { n: Math.round(seconds / 60) });
  const Spinner = ({ size = 14 }: { size?: number }) => (
    <span className="cutout-spin">
      <Icon name="spinner" size={size} />
    </span>
  );
  const thumbOf = (item: Item) =>
    cutOf(item)?.thumb ??
    (item.thumbnailUrl ? host.library.thumbnail(item.thumbnailUrl, 192) : (item.source?.url ?? null));

  /** Library images by id, in the order they were asked for. */
  async function rows(ids: readonly string[]) {
    const pages: Promise<ImageRow[]>[] = [];
    for (let i = 0; i < ids.length; i += 50)
      pages.push(
        api.json<ImageRow[]>(
          'images?' + ids.slice(i, i + 50).map((id) => 'id=' + encodeURIComponent(id)).join('&'),
        ),
      );
    return (await Promise.all(pages)).flat();
  }

  function save(cut: Cut, kind: 'png' | 'studio' | 'aseprite') {
    const json = (data: object) => new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    // The JSON files name the picture cutout.png: the three names stay in step.
    if (kind === 'png') saveFile(cut.png, 'cutout.png');
    else saveFile(json(cut[kind]), `cutout.${kind}.json`);
  }

  /** Drop, open a file or take a recent Library image. */
  function Source({ onFiles, onRow, compact }: { onFiles: () => void; onRow: (row: ImageRow) => void; compact?: boolean }) {
    const [recent, setRecent] = useState<ImageRow[] | null>(null);
    useEffect(() => {
      let live = true;
      const read = () => {
        const workspace = addressWorkspace();
        api.json<ImageRow[]>('images' + (workspace ? '?workspace=' + encodeURIComponent(workspace) : '')).then(
          (list) => live && setRecent(list),
          () => live && setRecent([]),
        );
      };
      read();
      const off = onAddressChange(read);
      return () => {
        live = false;
        off();
      };
    }, []);
    const file = (
      <Button type="button" variant="secondary" size={compact ? 'sm' : undefined} data-tooltip={t('formats')} onClick={onFiles}>
        <Icon name="folder" />
        {t('openFile')}
      </Button>
    );
    return (
      <div className="cutout-source" data-compact={compact}>
        {compact ? (
          file
        ) : (
          <div className="cutout-drop">
            <span className="cv-well" aria-hidden="true">
              <icons.scissors size={22} />
            </span>
            <strong>{t('drop')}</strong>
            {file}
          </div>
        )}
        {recent?.length !== 0 && (
          <div className="cutout-recent">
            <h3>
              {t('recent')}
              <a href="#library">{t('all')}</a>
            </h3>
            <div className="cutout-grid" aria-busy={!recent}>
              {recent
                ? recent.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      aria-label={t('open', { name: row.name })}
                      data-tooltip={row.name}
                      onClick={() => onRow(row)}
                    >
                      {row.thumbnailUrl && (
                        <img src={host.library.thumbnail(row.thumbnailUrl, 192)} alt="" loading="lazy" />
                      )}
                    </button>
                  ))
                : Array.from({ length: 16 }, (_, index) => <span key={index} className="cv-skeleton" />)}
            </div>
          </div>
        )}
      </div>
    );
  }

  /** One thing at a time over the image: what is missing, running or wrong, with its fix. */
  function Card({
    icon,
    title,
    info,
    hint,
    progress,
    tone,
    children,
  }: {
    icon: ViewIcon | 'scissors';
    title: string;
    info?: string;
    hint?: string;
    progress?: [number, number];
    tone?: 'error';
    children?: ReactNode;
  }) {
    return (
      <div className="cutout-card" data-tone={tone} role={tone ? 'alert' : undefined}>
        <span className="cv-well" aria-hidden="true">
          {icon === 'scissors' ? <icons.scissors size={18} /> : <Icon name={icon} size={18} />}
        </span>
        <div className="cutout-card-text">
          <strong>
            {title}
            {info && <Info text={info} label={title} />}
          </strong>
          {hint && <span className="cv-hint">{hint}</span>}
          {progress && <Progress label={title} done={progress[0]} total={progress[1]} />}
        </div>
        {children}
      </div>
    );
  }

  /** The time left counts down from what the last cut took here; the first cut shows no number. */
  function Cutting({ run, onCancel }: { run: NonNullable<Cutouts['run']>; onCancel: () => void }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
      const timer = setInterval(() => setNow(Date.now()), 500);
      return () => clearInterval(timer);
    }, []);
    const left = run.expected === null ? null : run.expected - (now - run.startedAt) / 1000;
    return (
      <Card
        icon="scissors"
        title={t('cutting')}
        hint={left === null ? (run.first ? t('first') : undefined) : left > 0.5 ? t('about', { time: duration(left) }) : t('almost')}
      >
        <IconAction icon="close" label={t('cancel')} onClick={onCancel} />
      </Card>
    );
  }

  function StageCard({
    item,
    cutouts,
    model,
    gpu,
    onFlat,
  }: {
    item: Item;
    cutouts: Cutouts;
    model: HostModel;
    gpu: boolean | null;
    onFlat: () => void;
  }) {
    const act = (label: string, onClick: () => void, icon?: ReactNode, main = false) => (
      <Button type="button" size="sm" variant={main ? 'default' : 'secondary'} onClick={onClick}>
        {icon}
        {label}
      </Button>
    );
    const settings = () => act(t('settings'), () => host.openSettings(), <Icon name="settings" size={14} />);
    const retry = (onClick: () => void) => act(t('retry'), onClick, <icons.refresh size={14} />);
    if (item.failed.source)
      return (
        <Card icon="alert" tone="error" title={t('badImage')} hint={t('formats')}>
          {act(t('remove'), () => cutouts.remove(item.key))}
        </Card>
      );
    if (item.mode === 'color')
      return item.failed.color ? (
        <Card icon="alert" tone="error" title={t('nothingLeft')} hint={t('nothingHint')}>
          {item.tolerance > 0 &&
            act(t('lower'), () => cutouts.patch(item.key, (now) => ({ tolerance: Math.floor(now.tolerance / 2) })))}
        </Card>
      ) : null;
    if (item.cuts.model || gpu === null) return null;
    if (cutouts.run?.key === item.key) return <Cutting run={cutouts.run} onCancel={cutouts.cancel} />;
    const { failed } = item;
    if (failed.model === 'model')
      return (
        <Card icon="alert" tone="error" title={t('modelFailed')} hint={t('modelHint')}>
          {settings()}
          {model.file && <IconAction icon={<icons.refresh size={16} />} label={t('retry')} onClick={() => cutouts.start(item.key)} />}
        </Card>
      );
    if (failed.model === 'empty')
      return (
        <Card icon="alert" tone="error" title={t('noSubject')} hint={t('noSubjectHint')}>
          {act(t('useFlat'), onFlat)}
        </Card>
      );
    if (failed.model)
      return (
        <Card icon="alert" tone="error" title={t('gpuFailed')} hint={t('gpuHint')}>
          {retry(() => cutouts.start(item.key))}
        </Card>
      );
    if (!model.model)
      return model.error ? (
        <Card icon="alert" tone="error" title={t('statusFailed')} hint={t('statusHint')}>
          {retry(() => void model.refresh())}
        </Card>
      ) : null;
    const size = mb(model.model.bytes);
    const { job } = model;
    if (job?.state === 'running') {
      const left = job.bytesPerSecond > 0 ? (job.totalBytes - job.bytesDone) / job.bytesPerSecond : null;
      const amount = t('progress', { done: mb(job.bytesDone), total: mb(job.totalBytes) });
      return (
        <Card
          icon="wand"
          title={t(job.phase === 'checking' ? 'checking' : 'downloading')}
          hint={job.phase === 'checking' || !left ? amount : `${amount} · ${t('left', { time: duration(left) })}`}
          progress={[job.bytesDone, job.totalBytes]}
        >
          <IconAction icon="close" label={t('cancel')} onClick={() => void model.cancel()} />
        </Card>
      );
    }
    if (!model.file) {
      const partial = job && job.state !== 'done' && job.bytesDone > 0;
      const broken = model.error === 'downloadError' || job?.state === 'failed';
      const full = job?.state === 'failed' && job.error === 'disk_full';
      return (
        <Card
          icon={broken ? 'alert' : 'wand'}
          tone={broken ? 'error' : undefined}
          title={t(broken ? 'downloadFailed' : partial ? 'paused' : 'need')}
          info={broken || partial ? undefined : t('needTip')}
          hint={
            broken
              ? t(full ? 'diskFull' : 'connection')
              : partial
                ? t('progress', { done: mb(job.bytesDone), total: size })
                : t('needHint', { size })
          }
        >
          {full && <IconAction icon="settings" label={t('settings')} onClick={() => host.openSettings()} />}
          {act(
            t(broken ? 'retry' : partial ? 'resume' : 'download'),
            () => void model.download(),
            broken ? <icons.refresh size={14} /> : <Icon name="download" size={14} />,
            !broken,
          )}
        </Card>
      );
    }
    if (cutouts.stopped)
      return (
        <Card icon="scissors" title={t('stopped')}>
          {act(t('cut'), () => cutouts.start(item.key), <icons.scissors size={14} />, true)}
        </Card>
      );
    return (
      <Card icon="scissors" title={t('waiting')}>
        <Spinner size={16} />
      </Card>
    );
  }

  /** The image, whole and always in the same place, on the chosen backdrop. */
  function Stage({
    item,
    original,
    working,
    backdrop,
    picking,
    onPick,
    onStopPicking,
    children,
  }: {
    item: Item;
    original: boolean;
    /** The picture steps back while its cut is on the way. */
    working: boolean;
    backdrop: Backdrop;
    picking: boolean;
    onPick: (color: string) => void;
    onStopPicking: () => void;
    children: ReactNode;
  }) {
    const cut = cutOf(item);
    const picture = useRef<HTMLImageElement>(null);
    const read = useRef<ReturnType<typeof colorReader> | null>(null);
    const [point, setPoint] = useState<{ x: number; y: number; color: string }>();
    const move = (x: number, y: number) => {
      const image = picture.current;
      if (!image?.complete || !image.naturalWidth) return;
      read.current ??= colorReader(image);
      const at = { x: Math.min(1, Math.max(0, x)), y: Math.min(1, Math.max(0, y)) };
      setPoint({ ...at, color: read.current(at.x, at.y) });
    };
    useEffect(() => {
      read.current = null;
      setPoint(undefined);
      if (picking) move(0.02, 0.02);
    }, [picking, item.source]);
    const showCut = !!cut && !original && !picking;
    const { width, height } = item;
    const step = 0.02;
    return (
      <div className="cutout-stage" data-backdrop={backdrop}>
        <div className="cutout-fit">
          {width && height && (
            <div
              className="cutout-frame"
              style={{ '--w': width, '--h': height } as CSSProperties}
              data-dim={working}
            >
              {item.source ? (
                <img ref={picture} src={item.source.url} alt={showCut ? '' : t('original')} data-show={!showCut} />
              ) : (
                item.thumbnailUrl && <img src={host.library.thumbnail(item.thumbnailUrl, 192)} alt="" data-show />
              )}
              {cut && <img src={cut.url} alt={showCut ? t('result') : ''} data-show={showCut} />}
              {picking && (
                <button
                  type="button"
                  className="cutout-pick"
                  autoFocus
                  aria-label={t('pickHint')}
                  onPointerMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    move((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
                  }}
                  onClick={() => point && onPick(point.color)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.stopPropagation();
                      onStopPicking();
                    }
                    const by = {
                      ArrowLeft: [-step, 0],
                      ArrowRight: [step, 0],
                      ArrowUp: [0, -step],
                      ArrowDown: [0, step],
                    }[event.key];
                    if (!by || !point) return;
                    event.preventDefault();
                    // Shift moves one pixel.
                    const [x, y] = event.shiftKey ? [Math.sign(by[0]!) / width, Math.sign(by[1]!) / height] : by;
                    move(point.x + x!, point.y + y!);
                  }}
                >
                  {point && (
                    <i
                      style={
                        { left: point.x * 100 + '%', top: point.y * 100 + '%', '--pick': point.color } as CSSProperties
                      }
                    />
                  )}
                </button>
              )}
            </div>
          )}
          {item.failed.source && (
            <span className="cutout-none">
              <Icon name="photo" size={56} />
            </span>
          )}
        </div>
        <span className="cutout-name">
          {picking
            ? (point?.color.toUpperCase() ?? '')
            : width && height
              ? t('size', { name: item.name, width: number(width), height: number(height) })
              : item.name}
        </span>
        {children}
      </div>
    );
  }

  function Strip({ cutouts, onFiles, onRow }: { cutouts: Cutouts; onFiles: () => void; onRow: (row: ImageRow) => void }) {
    const { items, current, run } = cutouts;
    const [adding, setAdding] = useState(false);
    const asked = items.filter((item) => item.job && !isSaved(item)).length;
    return (
      <div className="cutout-strip">
        {asked > 0 && (
          <small data-tooltip={t('requests', { n: asked })} aria-label={t('requests', { n: asked })}>
            <Icon name="robot" size={14} />
            {asked}
          </small>
        )}
        <ul aria-label={t('images')}>
          {items.map((item) => {
            const thumb = thumbOf(item);
            const state = isSaved(item)
              ? 'saved'
              : run?.key === item.key
                ? 'cutting'
                : item.failed.source || item.failed[item.mode]
                  ? 'failed'
                  : cutOf(item)
                    ? 'done'
                    : 'waiting';
            return (
              <li key={item.key}>
                <button
                  type="button"
                  aria-current={item === current}
                  aria-label={`${item.name}, ${t(state + 'State')}`}
                  data-tooltip={item.name}
                  onClick={() => cutouts.show(item.key)}
                >
                  {thumb ? (
                    <img src={thumb} alt="" data-cut={!!cutOf(item)} />
                  ) : (
                    <span className="cutout-none">
                      <Icon name="photo" size={24} />
                    </span>
                  )}
                  {state === 'saved' ? (
                    <b data-state="saved">
                      <Icon name="check" size={13} />
                    </b>
                  ) : state === 'cutting' ? (
                    <b>
                      <Spinner size={13} />
                    </b>
                  ) : state === 'failed' ? (
                    <b data-state="failed">
                      <Icon name="alert" size={12} />
                    </b>
                  ) : item.job && state === 'waiting' ? (
                    <b data-state="asked">
                      <Icon name="robot" size={13} />
                    </b>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        <Popover
          label={t('add')}
          open={adding}
          onOpenChange={setAdding}
          trigger={<Icon name="plus" size={18} />}
        >
          {adding && (
            <Source
              compact
              onFiles={() => {
                setAdding(false);
                onFiles();
              }}
              onRow={(row) => {
                setAdding(false);
                onRow(row);
              }}
            />
          )}
        </Popover>
      </div>
    );
  }

  function Main({ active, handoff }: ExtensionViewProps) {
    // Null while the browser answers.
    const [gpu, setGpu] = useState<boolean | null>(null);
    const [original, setOriginal] = useState(false);
    const [backdrop, setBackdrop] = useState<Backdrop>('checker');
    const [picking, setPicking] = useState(false);
    const [saving, setSaving] = useState(false);
    const [menu, setMenu] = useState(false);
    const [dropping, setDropping] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    const pickButton = useRef<HTMLSpanElement>(null);

    useEffect(() => {
      if (active && gpu === null)
        void findAdapter().then(
          (adapter) => setGpu(!!adapter),
          () => setGpu(false),
        );
    }, [active, gpu]);
    const model = useHostModel(host, active);
    const { jobs, send } = useQueue(host, active, !!gpu && !!model.file);
    const sender = useRef(send);
    sender.current = send;
    const report = useCallback((action: string, jobId: string) => sender.current(action, jobId), []);
    const cutouts = useCutouts(host, gpu, model.file, report);
    const { items, current } = cutouts;
    const adder = useRef(cutouts.add);
    adder.current = cutouts.add;
    const empty = useRef(true);
    empty.current = items.length === 0;

    // From the Library: the selected images, in order.
    const handled = useRef<number | null>(null);
    useEffect(() => {
      if (!active || !handoff || handoff.id === handled.current) return;
      handled.current = handoff.id;
      const ids = handoff.imageIds ?? [];
      if (ids.length)
        void rows(ids).then(
          (list) => adder.current(list.map((row) => ({ row }))),
          () => host.open({ kind: 'toast', message: t('badImage'), tone: 'error' }),
        );
    }, [active, handoff]);

    // From an agent: it joins the row and waits there, unless nothing else is open.
    const seen = useRef(new Set<string>());
    useEffect(() => {
      const fresh = jobs.filter((job) => !seen.current.has(job.jobId));
      if (!fresh.length) return;
      fresh.forEach((job) => seen.current.add(job.jobId));
      void rows(fresh.map((job) => job.imageId)).then(
        (list) => {
          let show = empty.current;
          for (const job of fresh) {
            const row = list.find((other) => other.id === job.imageId);
            if (row) adder.current([{ row }], { job, show });
            else report('dismissed', job.jobId);
            if (row) show = false;
          }
        },
        () => fresh.forEach((job) => seen.current.delete(job.jobId)),
      );
    }, [jobs, report]);

    const cut = cutOf(current);
    useEffect(() => {
      setOriginal(false);
      setPicking(false);
      setMenu(false);
    }, [current?.key, current?.mode]);

    const openFiles = (files: Iterable<File>) => cutouts.add(Array.from(files, (file) => ({ file })));
    const setMode = (mode: Mode) => current && cutouts.patch(current.key, () => ({ mode }));
    const stopPicking = () => {
      setPicking(false);
      pickButton.current?.querySelector('button')?.focus();
    };

    async function toLibrary() {
      if (!current || !cut || saving) return;
      setSaving(true);
      try {
        const workspaceId =
          current.workspaceId ??
          addressWorkspace() ??
          (await api.json<{ workspaceId: string }>('workspace')).workspaceId;
        // A cutout of a cutout keeps its title: the word is not added twice.
        const [before, after] = t('cutoutOf', { name: '\u0000' }).split('\u0000') as [string, string];
        const { name } = current;
        const titled = name.startsWith(before) && name.endsWith(after);
        const saved = await host.library.saveResult({
          file: cut.png,
          workspaceId,
          sourceImageId: current.imageId,
          relation: t('title'),
          ...(name ? { title: titled ? name : t('cutoutOf', { name }) } : {}),
        });
        if (!saved) return;
        host.library.changed();
        cutouts.saved(current.key, current.mode, saved.catalogId);
        host.open({ kind: 'toast', message: t('saved'), tone: 'success' });
      } catch {
        host.open({ kind: 'toast', message: t('saveError'), tone: 'error' });
      } finally {
        setSaving(false);
      }
    }

    const color = current && colorOptions(current);
    const dots = (['dark', 'light', 'checker'] as const).map((value) => ({
      value,
      name: t(value),
      label: <i className="cutout-dot" data-backdrop={value} />,
    }));
    const pick = () => input.current?.click();
    const busy = !!current && (cutouts.run?.key === current.key || (cutouts.coloring && !cut));

    return (
      <section
        className="cv cutout"
        aria-label={t('title')}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes('Files')) return;
          event.preventDefault();
          event.stopPropagation();
          setDropping(true);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
        }}
        onDrop={(event) => {
          setDropping(false);
          if (!event.dataTransfer.files.length) return;
          event.preventDefault();
          event.stopPropagation();
          openFiles(event.dataTransfer.files);
        }}
      >
        <style>{viewCss + css}</style>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept={IMAGE_TYPES.join(',')}
          onChange={(event) => {
            openFiles(event.target.files ?? []);
            event.target.value = '';
          }}
        />
        <p className="cutout-status" role="status">
          {busy ? t('cutting') : cut ? t('cutReady') : ''}
        </p>
        {current ? (
          <>
            <div className="cutout-bar">
              <div className="cutout-tools">
                <Segments
                  label={t('mode')}
                  value={current.mode}
                  options={[
                    { value: 'model', label: t('auto'), tip: t(gpu === false ? 'gpuTip' : 'autoTip'), off: gpu === false },
                    { value: 'color', label: t('flat'), tip: t('flatTip') },
                  ]}
                  onChange={setMode}
                />
                {current.mode === 'color' && color?.mode === 'color' && (
                  <div className="cutout-color">
                    <input
                      type="color"
                      value={color.color}
                      aria-label={t('swatch')}
                      data-tooltip={`${t('swatch')}: ${color.color.toUpperCase()}`}
                      onChange={(event) => {
                        const { value } = event.target;
                        cutouts.patch(current.key, () => ({ color: value }));
                      }}
                    />
                    <span ref={pickButton}>
                      <IconAction
                        icon="picker"
                        label={t('pick')}
                        pressed={picking}
                        disabled={!current.source}
                        onClick={() => setPicking(!picking)}
                      />
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={255}
                      value={current.tolerance}
                      aria-label={t('tolerance')}
                      data-tooltip={t('toleranceTip')}
                      style={{ '--cv-fill': `${(current.tolerance / 255) * 100}%` } as CSSProperties}
                      onChange={(event) => {
                        const tolerance = Number(event.target.value);
                        cutouts.patch(current.key, () => ({ tolerance }));
                      }}
                    />
                    <output className="cv-hint">{current.tolerance}</output>
                  </div>
                )}
              </div>
              {cut && (
                <div className="cutout-result">
                  <Segments
                    label={t('shown')}
                    value={original || picking ? 'original' : 'result'}
                    options={(['original', 'result'] as const).map((value) => ({ value, label: t(value) }))}
                    onChange={(value) => {
                      setPicking(false);
                      setOriginal(value === 'original');
                    }}
                  />
                  <div className="cutout-dots">
                    <Segments label={t('backdrop')} value={backdrop} options={dots} onChange={setBackdrop} />
                  </div>
                  <span className="cutout-line" aria-hidden="true" />
                  {current.job && !cut.savedId && (
                    <Button type="button" variant="ghost" onClick={() => cutouts.remove(current.key)}>
                      <Icon name="close" />
                      {t('dismiss')}
                    </Button>
                  )}
                  <Popover icon="download" label={t('download')} open={menu} onOpenChange={setMenu}>
                    {(['png', 'studio', 'aseprite'] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        className="cutout-file"
                        onClick={() => {
                          save(cut, kind);
                          setMenu(false);
                        }}
                      >
                        <Icon name={kind === 'png' ? 'photo' : 'braces'} />
                        {t(kind)}
                      </button>
                    ))}
                  </Popover>
                  {cut.savedId ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="cutout-save"
                      onClick={() => host.open({ kind: 'image', imageId: cut.savedId! })}
                    >
                      <Icon name="check" />
                      {t('view')}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      className="cutout-save"
                      disabled={saving}
                      data-tooltip={t('saveTip')}
                      onClick={() => void toLibrary()}
                    >
                      <Icon name="photo" />
                      {t(saving ? 'saving' : 'save')}
                    </Button>
                  )}
                </div>
              )}
            </div>
            <div className="cutout-main">
              <Stage
                key={current.key}
                item={current}
                original={original}
                working={!cut && current.mode === 'model' && (busy || model.job?.state === 'running')}
                backdrop={cut && !original && !picking ? backdrop : 'checker'}
                picking={picking}
                onPick={(value) => {
                  cutouts.patch(current.key, () => ({ color: value }));
                  stopPicking();
                }}
                onStopPicking={stopPicking}
              >
                <StageCard
                  item={current}
                  cutouts={cutouts}
                  model={model}
                  gpu={gpu}
                  onFlat={() => setMode('color')}
                />
              </Stage>
              <Strip cutouts={cutouts} onFiles={pick} onRow={(row) => cutouts.add([{ row }])} />
            </div>
          </>
        ) : (
          <div className="cutout-stage cutout-empty">
            <Source onFiles={pick} onRow={(row) => cutouts.add([{ row }])} />
          </div>
        )}
        <div className="cutout-dropping" data-on={dropping} aria-hidden="true">
          <strong>{t('dropHere')}</strong>
        </div>
      </section>
    );
  }
  return { views: { main: Main } };
});
