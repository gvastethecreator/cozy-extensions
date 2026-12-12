import { useState, useEffect, useRef, type CSSProperties } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { planIssue, type Plan } from '../shared/parallax';
import { draw, exportLayers, issue, readLayer, type Source } from './layers';

type Photo = { id: string; thumbnailUrl: string | null; width: number | null; height: number | null };
type Page = { images: Photo[]; nextCursor?: string | null };
type Check = (i?: number) => void;
const maxArea = 16 * 1024 * 1024;
const known = new Set([
  'unavailable',
  'empty',
  'memory',
  'gifError',
  'zipLimit',
  'changed',
  'format',
  'large',
  'countError',
  'noProposal',
  'duplicate',
]);

export default function ExportLayers({
  host,
  plan,
  workspace,
  choose,
}: {
  host: ExtensionUiHost;
  plan: Plan;
  workspace: string;
  choose: (i: number) => void;
}) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const { layers, selected } = plan;
  const [items, setItems] = useState<(Source | null)[]>(() => Array(layers.length).fill(null));
  const [gallery, setGallery] = useState<Page>({ images: [] });
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [download, setDownload] = useState('');
  const [position, pan] = useState<number | null>(null);
  const notice = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const turn = useRef(0);
  const current = items[selected];
  const base = items[0];
  const canvas = (base ?? current ?? items.find(Boolean))?.image;
  const width = canvas ? Math.min(900, canvas.width) : 1;
  const height = canvas ? Math.max(1, Math.round((width * canvas.height) / canvas.width)) : 1;
  const problems = layers.map((_, i) => issue(items, plan, i));
  const invalid = planIssue(plan);
  const missing = problems.findIndex(Boolean);
  const settings = JSON.stringify(layers);
  const zone = JSON.stringify(plan.focal_safe_zone);
  const label = (i: number) => t('layerNumber', { n: i + 1 });
  useEffect(() => {
    let live = true;
    setLoading(true);
    setGallery({ images: [] });
    host.api
      .json<Page>('images?' + new URLSearchParams({ workspaceId: workspace, cursor: pages.at(-1) ?? '' }))
      .then((g) => {
        if (live) setGallery(g);
      })
      .catch(() => {
        if (live) setMessage(t('unavailable'));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [host, pages, workspace]);
  useEffect(() => {
    if (preview.current) draw(preview.current, items, plan, position === null ? undefined : position / 100);
  }, [settings, items, position, width, height]);
  useEffect(() => {
    setDownload('');
    setBusy(false);
    setMessage('');
    return () => {
      turn.current++;
    };
  }, [items, settings, zone, plan.horizon_y]);
  useEffect(
    () => () => {
      if (download) URL.revokeObjectURL(download);
    },
    [download],
  );
  useEffect(() => {
    if (message) notice.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);

  async function run(work: (check: Check) => Promise<void>) {
    if (busy) return;
    const stamp = ++turn.current;
    let index: number | undefined;
    const check: Check = (i) => {
      index = i;
      if (stamp !== turn.current) throw new Error();
    };
    setBusy(true);
    setMessage('');
    try {
      await work(check);
    } catch (e) {
      const key = e instanceof Error && known.has(e.message) ? e.message : 'unavailable';
      if (stamp === turn.current) setMessage((index === undefined ? '' : label(index) + ' · ') + t(key));
    } finally {
      if (stamp === turn.current) setBusy(false);
    }
  }
  function assign(id: string) {
    void run(async (check) => {
      check(selected);
      const next = items.slice();
      next[selected] = null;
      if (next.some((s) => s?.id === id)) throw new Error('duplicate');
      const free = maxArea - next.reduce((n, s) => n + (s ? s.image.width * s.image.height : 0), 0);
      next[selected] = await readLayer(host, workspace, id, free);
      check();
      setItems(next);
    });
  }
  function proposal() {
    void run(async (check) => {
      const { images } = await host.api.json<Page>(
        'proposal?' + new URLSearchParams({ workspaceId: workspace }),
      );
      if (!images.length) throw new Error('noProposal');
      if (images.length !== items.length) throw new Error('countError');
      const next: Source[] = [];
      let free = maxArea;
      for (const image of images) {
        check(next.length);
        const entry = await readLayer(host, workspace, image.id, free);
        free -= entry.image.width * entry.image.height;
        next.push(entry);
      }
      check();
      setItems(next);
    });
  }
  function prepare() {
    void run(async (check) => {
      const blob = await exportLayers(host, workspace, items, plan, check);
      check();
      setDownload(URL.createObjectURL(blob));
    });
  }
  return (
    <div className="pb-export">
      <div className="pb-heading">
        <strong>{t('assign')}</strong>
        <span>{t('selectedLayers', { n: items.filter(Boolean).length, total: layers.length })}</span>
      </div>
      <div className="pb-stack" role="group" aria-label={t('order')}>
        {layers.map((layer, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === selected}
            disabled={busy}
            onClick={() => choose(i)}
          >
            {i + 1} · {t(layer.role)}
            {items[i] ? (problems[i] ? ' !' : ' ✓') : ''}
          </button>
        ))}
      </div>
      <div className="pb-columns">
        <section className="pb-sources">
          <div className="pb-heading">
            <strong>{t('choose', { n: selected + 1 })}</strong>
            <div className="pb-actions">
              <button
                type="button"
                disabled={busy || loading || !pages.length}
                onClick={() => setPages(pages.slice(0, -1))}
              >
                {t('previous')}
              </button>
              <button
                type="button"
                disabled={busy || loading || !gallery.nextCursor}
                onClick={() => setPages([...pages, gallery.nextCursor!])}
              >
                {t('next')}
              </button>
            </div>
          </div>
          <div className="pb-pictures" aria-busy={loading}>
            {gallery.images.map((p, i) => {
              const index = items.findIndex((s) => s?.id === p.id);
              return (
                <button
                  type="button"
                  key={p.id}
                  aria-label={t('photo', { n: i + 1, w: p.width ?? '–', h: p.height ?? '–' })}
                  disabled={busy || (index !== -1 && index !== selected)}
                  aria-pressed={index === selected}
                  onClick={() => assign(p.id)}
                >
                  {p.thumbnailUrl ? (
                    <img src={host.library.thumbnail(p.thumbnailUrl, 160)} alt="" loading="lazy" />
                  ) : (
                    i + 1
                  )}
                  {index !== -1 && <span>{index + 1}</span>}
                </button>
              );
            })}
          </div>
          {!gallery.images.length && <p>{t(loading ? 'loading' : 'noImages')}</p>}
          <div className="pb-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPages([]);
                setMessage('');
              }}
            >
              {t('refresh')}
            </button>
            {items.some(Boolean) ? (
              <button
                type="button"
                disabled={busy || !current}
                onClick={() => setItems(items.with(selected, null))}
              >
                {t('unassign')}
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={proposal}>
                {t('proposal')}
              </button>
            )}
          </div>
          <p className="pb-note">{t('limits')}</p>
        </section>
        <section className="pb-review">
          <div className="pb-heading">
            <strong>{t('composite')}</strong>
            <span>{base ? base.image.width + ' × ' + base.image.height : t('baseFirst')}</span>
          </div>
          {canvas ? (
            <canvas ref={preview} width={width} height={height} aria-label={t('composite')} role="img" />
          ) : (
            <p className="pb-feedback">{t('help')}</p>
          )}
          {canvas && (
            <div className="pb-heading">
              <label className="pb-travel">
                {t('position')}
                <input
                  type="range"
                  min="-100"
                  max="100"
                  value={position ?? 0}
                  style={{ '--pb-progress': ((position ?? 0) + 100) / 2 + '%' } as CSSProperties}
                  onChange={(e) => pan(e.currentTarget.valueAsNumber)}
                />
              </label>
              <button type="button" onClick={() => pan(null)} disabled={position === null}>
                {t('fullView')}
              </button>
            </div>
          )}
          {current && (
            <div className="pb-readout">
              <strong>
                {label(selected)} · {current.image.width} × {current.image.height}
              </strong>
              <p>
                {t(current.opaque ? 'opaque' : 'transparent')} · {t('mean')}{' '}
                {Number(current.seam.toFixed(6)).toLocaleString(host.language(), {
                  maximumFractionDigits: 6,
                })}{' '}
                {layers[selected].repeat_x ? t('threshold') : t('noLoop')}
              </p>
            </div>
          )}
          <p
            role="status"
            className={'pb-feedback' + (invalid || (current && problems[selected]) ? ' pb-warning' : '')}
          >
            {invalid ? t(invalid) : problems[selected] ? t(problems[selected]!) : t('valid')}
            {!invalid &&
              missing >= 0 &&
              missing !== selected &&
              ' ' + label(missing) + ' · ' + t(problems[missing]!)}
          </p>
          {message && (
            <div role="alert" ref={notice} className="pb-feedback pb-warning">
              {message}
            </div>
          )}
          <p className="pb-note">{t('contents')}</p>
          {download ? (
            <a href={download} download="parallax.zip">
              {t('downloadZip')}
            </a>
          ) : (
            <Button
              variant="secondary"
              type="button"
              disabled={busy || !!invalid || missing !== -1}
              onClick={prepare}
            >
              {t(busy ? 'reading' : 'prepare')}
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}
