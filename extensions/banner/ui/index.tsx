import { useBannerLayout } from './useBannerLayout';
import { useState, useEffect, useRef } from 'react';
import {
  defineUi,
  type ExtensionWorkflowViewProps as WorkflowViewProps,
} from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import {
  bannerBoxes,
  layouts,
  colors,
  blankBanner,
  type BannerCell,
  type BannerDraft,
  type BannerPreview,
} from '../shared/banner';
import { workflow } from '../shared/workflow';
import { render, imageRoute } from './render';
import { controlsCss, Range } from '../../shared/controls';
import css from './banner.css' with { type: 'text' };
import en from './en.json';
import es from './es.json';

const icon = (path: string) =>
  function Icon({ size = 18 }: { size?: number }) {
    return (
      <svg
        aria-hidden="true"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    );
  };
const IconChevronLeft = icon('M15 5l-7 7 7 7');
const IconChevronRight = icon('M9 5l7 7-7 7');
const IconPhotoFilled = icon('M3 4h18v16H3zM3 16l6-6 7 7 3-3 2 2M16 8h1');
const IconTypography = icon('M4 7V4h16v3M12 4v16M9 20h6');
const IconAlignLeft = icon('M3 5h18M3 10h11M3 15h18M3 20h13');
const IconAlignRight = icon('M3 5h18M10 10h11M3 15h18M8 20h13');
const IconAlignCenter = icon('M3 5h18M7 10h10M3 15h18M6 20h12');
const IconMaximize = icon('M4 9V4h5M15 4h5v5M4 15v5h5M15 20h5v-5');
const IconX = icon('M5 5l14 14M5 19L19 5');
const IconDownload = icon('M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4');
const IconPlus = icon('M12 5v14M5 12h14');
const IconArrowsExchange = icon('M3 8h17l-4-4M21 16H4l4 4');
const IconLayoutCollage = icon('M3 4h18v16H3zM13 4v16M13 12h8');
const IconArrowBackUp = icon('M9 5 3 11l6 6M4 11h10q7 0 7 8');
const IconArrowsDiagonal = icon('M4 14v6h6M20 10V4h-6M4 20 20 4');
const IconLoader2 = icon('M20 12a8 8 0 1 1-8-8');

export default defineUi((host) => {
  host.registerMessages('es', es);
  host.registerMessages('en', en);
  const { t } = host;
  const { Layout, ChoiceTiles } = createComponents(host).dock!;
  const {
    Button,
    ControlDropdown,
    icons: {
      trash: IconTrash,
      check: IconCheck,
      sparkles: IconSparkles,
      alert: IconAlertTriangleFilled,
    },
  } = uiComponents(host);
  const draftRoute = (workspaceId: string) => 'draft?' + new URLSearchParams({ workspaceId });
  const readBanner = (id: string) => host.api.json<BannerDraft>(draftRoute(id));
  const saveBanner = (id: string, draft: BannerDraft) =>
    host.api.json<BannerDraft>(draftRoute(id), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(draft),
    });
  type Page = {
    images: { id: string; prompt: string; thumbnailUrl: string | null }[];
    cursor: string | null;
  };
  function Pictures({
    workspaceId,
    onPick,
  }: {
    workspaceId: string;
    onPick: (id: string) => void;
  }) {
    const [query, setQuery] = useState('');
    const [cursors, setCursors] = useState<string[]>([]);
    const [page, setPage] = useState<Page>();
    const [error, setError] = useState(false);
    const [attempt, retry] = useState(0);
    useEffect(() => {
      let current = true;
      const timer = setTimeout(() => {
        setError(false);
        void host.api
          .json<Page>(
            'images?' +
              new URLSearchParams({ workspaceId, q: query, cursor: cursors.at(-1) ?? '' }),
          )
          .then(
            (data) => {
              if (current) setPage(data);
            },
            () => {
              if (current) setError(true);
            },
          );
      }, 150);
      return () => {
        current = false;
        clearTimeout(timer);
      };
    }, [query, cursors, attempt, workspaceId]);
    return (
      <section className="bn-stack">
        <div className="bn-row">
          <strong>{t('library')}</strong>
          <span className="bn-spacer" />
          <button
            disabled={!cursors.length}
            title={t('previous')}
            onClick={() => setCursors(cursors.slice(0, -1))}
          >
            <IconChevronLeft />
          </button>
          <button
            disabled={!page?.cursor}
            title={t('next')}
            onClick={() => page?.cursor && setCursors([...cursors, page.cursor])}
          >
            <IconChevronRight />
          </button>
        </div>
        <input
          type="search"
          value={query}
          placeholder={t('search')}
          aria-label={t('search')}
          onChange={(e) => {
            setQuery(e.target.value);
            setCursors([]);
          }}
        />
        {error ? (
          <button onClick={() => retry(attempt + 1)}>{t('retry')}</button>
        ) : !page ? (
          <small>{t('loading')}</small>
        ) : page.images.length ? (
          <div className="bn-pics">
            {page.images.map((img) => (
              <button
                key={img.id}

                title={img.prompt || t('choose')}
                onClick={() => onPick(img.id)}
              >
                <img
                  src={
                    img.thumbnailUrl
                      ? host.library.thumbnail(img.thumbnailUrl, 180)
                      : host.api.url(imageRoute(workspaceId, img.id))
                  }
                  alt={img.prompt || t('choose')}
                />
              </button>
            ))}
          </div>
        ) : (
          <small>{t('none')}</small>
        )}
      </section>
    );
  }

  function BannerRecipe(props: WorkflowViewProps) {
    return <Editor key={props.workspaceId} {...props} />;
  }

  function Editor(props: WorkflowViewProps) {
    const workspaceId = props.workspaceId ?? '';

    const [draft, setDraft] = useState(blankBanner);
    const history = useRef<BannerDraft[]>([]);
    const recovery = useRef<BannerDraft | null>(null);
    const current = useRef(draft);
    const revision = useRef(0);
    const writes = useRef(Promise.resolve());
    const [selected, select] = useState(0);
    const [status, setStatus] = useState<'loading' | 'ready' | 'error' | 'saveFailed'>('loading');
    const [attempt, reload] = useState(0);
    const [preview, setPreview] = useState<BannerPreview>();
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const [renderId, refresh] = useState(0);
    const [done, setDone] = useState(false);
    const [clean, setClean] = useState(false);
    const cell = draft.cells[selected];
    const count = draft.cells.filter((c) => c.imageId).length;
    useEffect(() => {
      let active = true;
      setStatus('loading');
      void readBanner(workspaceId).then(
        (data) => {
          if (!active) return;
          current.current = data;
          history.current = recovery.current ? [recovery.current] : [];
          recovery.current = null;
          revision.current = data.revision;
          writes.current = Promise.resolve();
          setDraft(data);
          setStatus('ready');
        },
        () => {
          if (active) setStatus('error');
        },
      );
      return () => {
        active = false;
      };
    }, [workspaceId, attempt]);
    useEffect(() => {
      if (!count) return;
      const ac = new AbortController();
      const timer = setTimeout(() => {
        void render(host, workspaceId, draft, ac.signal).then(
          (data) => {
            if (!ac.signal.aborted) {
              setPreview(data);
              setPending(false);
            }
          },
          () => {
            if (!ac.signal.aborted) {
              setFailed(true);
              setPending(false);
            }
          },
        );
      }, 140);
      return () => {
        ac.abort();
        clearTimeout(timer);
      };
    }, [draft, count, workspaceId, renderId]);
    function update(next: BannerDraft, record = true) {
      layout.clear();
      if (record) {
        history.current.push(current.current);
        if (history.current.length > 60) history.current.shift();
      }

      current.current = next;
      setDraft(next);
      setDone(false);
      setClean(false);
      setFailed(false);
      setPending(next.cells.some((c) => c.imageId !== null));
      if (!next.cells.some((c) => c.imageId !== null)) setPreview(undefined);
      writes.current = writes.current.then(async () => {
        const saved = await saveBanner(workspaceId, { ...next, revision: revision.current });
        revision.current = saved.revision;
      });
      void writes.current.catch(() => {
        recovery.current = current.current;
        setStatus('saveFailed');
      });
    }
    function change(changes: Partial<BannerCell>, index = selected) {
      if ('imageId' in changes && !changes.receipt) changes = { ...changes, receipt: undefined };
      const next = current.current;
      update(
        { ...next, cells: next.cells.map((c, i) => (i === index ? { ...c, ...changes } : c)) },
        !changes.receipt,
      );
    }
    function example() {
      const next = { ...draft, cells: blankBanner().cells };
      next.cells.forEach((c, i) => {
        c.imageId = 'example-' + i;
        c.prompt = [t('mug'), t('boat'), t('cabin')][i];
      });
      next.cells[0].title = t('voyage');
      next.cells[0].subtitle = t('alpine');
      select(0);
      update(next);
    }
    function swap() {
      const cells = [...draft.cells],
        j = (selected + 1) % 3;
      [cells[j], cells[selected]] = [cells[selected], cells[j]];
      update({ ...draft, cells });
      select(j);
    }
    const url = preview ? 'data:image/png;base64,' + preview.png : '';
    function download() {
      if (!url) return;
      const a = document.createElement('a');
      a.download = 'banner.png';
      a.href = url;
      a.click();
      setDone(true);
      setClean(true);
    }
    const layout = useBannerLayout(draft, select, update);
    function undo() {
      const previous = history.current.pop();
      if (previous)
        update(
          {
            ...previous,
            cells: previous.cells.map((c) =>
              c.receipt?.state === 'running' ? { ...c, receipt: undefined } : c,
            ),
          },
          false,
        );
    }
    useEffect(() => {
      if (status !== 'ready') return;
      const controller = new AbortController();
      const off = host.events.subscribe('ext.' + host.extensionId + '.*', async (event) => {
        const message = event.payload as { workspaceId: string; revision: number; token?: string };
        if (!message || message.workspaceId !== workspaceId) return;
        try {
          if (event.type.endsWith('.updated')) {
            const pendingWrites = writes.current;
            await pendingWrites;
            if (message.revision <= revision.current || pendingWrites !== writes.current) return;
            const next = await readBanner(workspaceId);
            if (
              !controller.signal.aborted &&
              pendingWrites === writes.current &&
              next.revision > revision.current
            ) {
              history.current = [];
              setClean(false);
              setDone(false);
              setFailed(false);
              if (!next.cells.some((c) => c.imageId)) setPreview(undefined);
              accept(next);
            }
          }
          if (event.type.endsWith('.render') && message.token) {
            const latest = await readBanner(workspaceId);
            if (latest.revision !== message.revision) return;
            const picture = await render(host, workspaceId, latest, controller.signal);
            if (picture.missing.length) return;
            const bytes = Uint8Array.from(atob(picture.png), (s) => s.charCodeAt(0));
            await host.api.fetch(
              'render?' +
                new URLSearchParams({
                  workspaceId,
                  revision: String(latest.revision),
                  token: message.token,
                }),
              { method: 'POST', body: bytes, signal: controller.signal },
            );
          }
        } catch {
          if (!controller.signal.aborted && !recovery.current && event.type.endsWith('.updated'))
            setStatus('error');
        }
      });
      return () => {
        off();
        controller.abort();
      };
    }, [status, workspaceId]);
    const busy = draft.cells.findIndex((c) => c.receipt?.state === 'running');
    const running = busy >= 0;
    const waitingId = draft.cells[busy]?.receipt?.requestId;
    const [unavailable, warning] = useState(false);
    const [submitting, confirming] = useState(false);
    const watched = useRef('');
    const state = cell.receipt?.state;
    const problem = state && state !== 'running' && state !== 'done' ? state : null;
    function accept(next: BannerDraft) {
      current.current = next;
      revision.current = next.revision;
      setDraft(next);
      setPending(next.cells.some((c) => c.imageId));
      warning(false);
    }
    useEffect(() => {
      if (!waitingId || submitting) return;
      let active = true;
      if (props.isGenerating) watched.current = waitingId;
      const refresh = async () => {
        try {
          await writes.current;
          const latest = await readBanner(workspaceId);
          if (
            !active ||
            current.current.cells[busy]?.receipt?.requestId !== waitingId ||
            latest.revision < revision.current
          )
            return;
          if (latest.revision > revision.current) accept(latest);
          if (
            !props.isGenerating &&
            watched.current === waitingId &&
            latest.cells[busy]?.receipt?.state === 'running' &&
            !latest.cells[busy].receipt?.jobId
          ) {
            watched.current = '';
            change({ receipt: { requestId: waitingId, state: 'failed', jobId: null } }, busy);
          }
        } catch {
          if (active) warning(true);
        }
      };
      void refresh();
      const unsubscribe = host.events.subscribe('workflow-run.updated', refresh);
      window.addEventListener('focus', refresh);
      const timer = setInterval(refresh, 2500);
      return () => {
        active = false;
        unsubscribe();
        window.removeEventListener('focus', refresh);
        clearInterval(timer);
      };
    }, [waitingId, busy, submitting, props.isGenerating, workspaceId]);
    async function action() {
      if (running) {
        const latest = await readBanner(workspaceId).catch(() => null);
        if (!latest) {
          warning(true);
          return;
        }
        accept(latest);
        if (latest.cells[busy].receipt?.state === 'running' && !unavailable)
          change({ receipt: undefined }, busy);
        return;
      }
      if (
        !cell.prompt.trim() ||
        !props.generateRunItem ||
        current.current.cells.some((c) => c.receipt?.state === 'running')
      )
        return;
      const requestId = 'batch-' + crypto.randomUUID();
      const receipt = { requestId, jobId: null };
      confirming(true);
      change({ receipt: { ...receipt, state: 'running' } });
      try {
        await writes.current;
        const approved = await props.generateRunItem({
          runId: 'canvas',
          params: { runId: 'canvas', runItemId: 'cell-' + (selected + 1), dispatchId: requestId },
          prompt: cell.prompt.trim(),
          variants: 1,
          referenceImageIds: [],
        });
        if (!approved) change({ receipt: cell.receipt });
      } catch {
        change({ receipt: { ...receipt, state: 'failed' } });
      } finally {
        confirming(false);
      }
    }
    const disabled =
      submitting ||
      (!running &&
        (!cell.prompt.trim() ||
          !props.generateRunItem ||
          props.isGenerating ||
          !!props.generateBlock));
    const primary = (
      <Button
        type="button"
        title={running ? t('cancelHint') : props.generateBlock || undefined}
        className="bn-generate"
        disabled={disabled}
        onClick={action}
      >
        <IconSparkles size={18} />
        {t(
          running
            ? unavailable
              ? 'refresh'
              : 'cancel'
            : problem
              ? 'retry'
              : cell.imageId
                ? 'more'
                : 'generate',
        )}
      </Button>
    );
    const complete =
      !running && !pending && !failed && !!preview && count === 3 && !preview.missing.length;
    const label = (i: number) => t('cell', { n: String(i + 1) });
    if (status !== 'ready')
      return (
        <div className="bn-row" role="status">
          <style>{css}</style>
          {t(`${status}`)}
          {status !== 'loading' && (
            <button
              onClick={() => {
                setPreview(undefined);
                reload(attempt + 1);
              }}
            >
              {t('reload')}
            </button>
          )}
        </div>
      );
    const controls = (
      <>
        <div className="bn-stack bn-rail" inert={running}>
          <div className="bn-row">
            <IconPhotoFilled />
            <strong>{label(selected)}</strong>
            <span className="bn-spacer" />
            {count === 0 && !running ? (
              <button onClick={example}>{t('example')}</button>
            ) : (
              <button
                title={t('remove')}
                disabled={!cell.imageId}
                onClick={() => change({ imageId: null })}
              >
                <IconTrash />
              </button>
            )}
          </div>
          <label>
            {t('prompt')}
            <textarea
              maxLength={2000}
              disabled={running}
              placeholder={t('placeholder')}
              value={cell.prompt}
              onChange={(e) => change({ prompt: e.target.value })}
            />
          </label>
          {problem && <small role="alert">{t(problem)}</small>}
          <Pictures
            workspaceId={workspaceId}
            key={cell.receipt?.state}
            onPick={(imageId) => change({ imageId })}
          />
          <div className="bn-row">
            <ControlDropdown
              title={t('crop')}
              value={cell.fit}
              options={(['cover', 'contain'] as const).map((value) => ({ value, label: t(value) }))}
              onSelect={(fit) => change({ fit: fit as BannerCell['fit'] })}
            />
            <ControlDropdown
              title={t('focus')}
              value={cell.focus}
              options={(['centre', 'top', 'bottom', 'left', 'right'] as const).map((value) => ({
                value,
                label: t(value === 'centre' ? 'center' : value),
              }))}
              onSelect={(focus) => change({ focus: focus as BannerCell['focus'] })}
            />
          </div>
          <div className="bn-row">
            <IconTypography />
            <strong>{t('text')}</strong>
            <span className="bn-spacer" />
            {(['left', 'center', 'right'] as const).map((align, i) => {
              const Icon = [IconAlignLeft, IconAlignCenter, IconAlignRight][i];
              return (
                <button
                  key={align}
                  aria-pressed={cell.align === align}
                  title={t(`${align}`)}
                  onClick={() => change({ align })}
                >
                  <Icon />
                </button>
              );
            })}
          </div>
          <label>
            {t('title')}
            <input
              maxLength={36}
              value={cell.title}
              onChange={(e) => change({ title: e.target.value })}
            />
          </label>
          <label>
            {t('sub')}
            <input
              maxLength={48}
              value={cell.subtitle}
              onChange={(e) => change({ subtitle: e.target.value })}
            />
          </label>
          <div className="bn-row">
            <small>{t('color')}</small>
            <span className="bn-spacer" />
            {colors.map((color, i) => (
              <button
                key={color}
                title={t((['cream', 'white', 'amber', 'plum'] as const)[i])}
                aria-pressed={cell.color === color}
                className="bn-color"
                style={{ background: color }}
                onClick={() => change({ color })}
              />
            ))}
          </div>
        </div>
      </>
    );
    const stage = (
      <div
        className="bn-stage"
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !running) {
            event.preventDefault();
            undo();
          }
        }}
      >
        <div className="bn-row">
          <strong>{done ? t('done') : t('canvas')}</strong>
          <small>{t('dimensions')}</small>
          <span className="bn-spacer" />
          <button
            title={t('undo')}
            aria-label={t('undo')}
            onClick={undo}
            disabled={!history.current.length || running}
          >
            <IconArrowBackUp />
          </button>
          <button
            title={clean ? t('close') : t('preview')}
            disabled={!complete}
            onClick={() => {
              setClean(!clean);
              setDone(false);
            }}
          >
            {clean ? <IconX /> : <IconMaximize />}
          </button>
          <Button type="button" disabled={!complete} onClick={download}>
            <IconDownload />
            {t('export')}
          </Button>
        </div>
        <div className="bn-well">
          <div className="bn-board" inert={running}>
            {url && <img src={url} alt={t('canvas')} />}
            {!clean &&
              bannerBoxes(layout.preview ?? draft).map(({ left, top, width, height }, i) => (
                <button
                  className="bn-cell"
                  title={t('move')}
                  {...layout.handlers(i)}
                  data-moving={!!layout.preview && selected === i}
                  key={i}
                  aria-label={label(i)}
                  aria-pressed={selected === i}
                  data-empty={!draft.cells[i].imageId}
                  onClick={() => select(i)}
                  style={{
                    left: left / 19.2 + '%',
                    top: top / 9.6 + '%',
                    width: width / 19.2 + '%',
                    height: height / 9.6 + '%',
                  }}
                >
                  {count === 0 && (
                    <img
                      className="bn-sample"
                      alt=""
                      draggable={false}
                      src={host.api.url(imageRoute(workspaceId, 'example-' + i))}
                    />
                  )}
                  <b>{i + 1}</b>
                  {selected === i && (
                    <i data-resize title={t('resize')}>
                      <IconArrowsDiagonal size={15} />
                    </i>
                  )}
                  {draft.cells[i].receipt?.state === 'running' ? (
                    <span className="bn-progress" data-running>
                      <IconLoader2 />
                      {t('running')}
                    </span>
                  ) : draft.cells[i].receipt && draft.cells[i].receipt?.state !== 'done' ? (
                    <span className="bn-progress">
                      <IconAlertTriangleFilled />
                      {t('failed')}
                    </span>
                  ) : null}
                  {!draft.cells[i].imageId && !draft.cells[i].receipt ? (
                    <>
                      <IconPlus />
                      <span>{t('empty')}</span>
                    </>
                  ) : preview?.missing.includes(i) ? (
                    t('missing')
                  ) : null}
                </button>
              ))}
          </div>
        </div>
        <div className="bn-row" role="status">
          {layout.invalid ? (
            t('invalid')
          ) : running ? (
            t('running')
          ) : problem ? (
            <>
              <span>{t('failed')}</span>
              <button disabled={disabled} onClick={action}>
                {t('retry')}
              </button>
            </>
          ) : failed ? (
            <>
              {t('error')}
              <button
                onClick={() => {
                  setFailed(false);
                  refresh(renderId + 1);
                }}
              >
                {t('retry')}
              </button>
            </>
          ) : done ? (
            <>
              <IconCheck />
              {t('done')}
            </>
          ) : preview?.missing.length ? (
            t('missing')
          ) : count && (!preview || pending) ? (
            t('loading')
          ) : count ? (
            t('count', { n: String(count) })
          ) : (
            t('choose')
          )}
          <span className="bn-spacer" />
          {clean ? (
            <button
              onClick={() => {
                setClean(false);
                setDone(false);
              }}
            >
              {t('edit')}
            </button>
          ) : (
            <>
              <small>{label(selected)}</small>
              <button title={t('swap')} disabled={running || !count} onClick={swap}>
                <IconArrowsExchange />
              </button>
            </>
          )}
        </div>
      </div>
    );
    const dock = (
      <div className="bn-stack bn-dock" inert={running}>
        <div className="bn-row">
          <IconLayoutCollage />
          <strong>{t('grid')}</strong>
          <span className="bn-spacer" />
          <label className="bn-row">
            {t('gap')}
            <Range
              min={0}
              max={40}
              step={2}
              value={draft.gap}
              onChange={(e) => update({ ...draft, gap: e.target.valueAsNumber })}
            />
            <output>{draft.gap} px</output>
          </label>
        </div>
        <div className="bn-layouts">
          <ChoiceTiles
            label={t('grid')}
            value={draft.layout ? '' : String(draft.grid)}
            choices={layouts.map((_, grid) => ({
              id: String(grid),
              label: t((['g0', 'g1', 'g2', 'g3', 'g4'] as const)[grid]),
              image: host.api.url('assets/grid-' + grid + '.webp'),
            }))}
            onChange={(id) => update({ ...draft, grid: Number(id), layout: undefined })}
          />
        </div>
      </div>
    );
    return (
      <>
        <style>{controlsCss + css}</style>
        <Layout
          title="Banners"
          stage={stage}
          rail={controls}
          controls={dock}
          action={{ execute: action, disabled, content: primary }}
        />
      </>
    );
  }
  return { workflows: { banner: { View: BannerRecipe, buildSpec: workflow.buildSpec } } };
});
