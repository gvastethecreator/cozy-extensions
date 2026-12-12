import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { framing, type Pack } from '../shared/assetPack';
import { buildPack, readSource, review, type Source } from './pixels';

type Photo = { id: string; thumbnailUrl: string | null; width: number | null; height: number | null };
type Gallery = { images: Photo[]; nextCursor: string | null };
const messages = new Set([
  'unavailable',
  'format',
  'large',
  'empty',
  'outside',
  'occupancyWarning',
  'badMargin',
  'zipLimit',
  'changed',
  'nonePending',
]);
const emptyGallery: Gallery = { images: [], nextCursor: null };

export default function ExportPanel({
  host,
  pack,
  workspaceId,
}: {
  host: ExtensionUiHost;
  pack: Pack;
  workspaceId: string;
}) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const [items, select] = useState<Source[]>([]);
  const [active, pick] = useState(0);
  const [gallery, setGallery] = useState(emptyGallery);
  const [cursor, go] = useState<string[]>([]);
  const [loading, load] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState<{ key: string; position?: number } | null>(null);
  const [background, setBackground] = useState('#302821');
  const [download, setDownload] = useState('');
  const [retry, refresh] = useState(0);
  const epoch = useRef(0);
  const preview = useRef<HTMLCanvasElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  const icon = items[active];
  const { size, margin, pivot, safeZone, use } = pack;
  const { diameter } = framing(pack);
  const report = useMemo(() => icon && review(icon, pack), [icon, size, margin, pivot, safeZone, use]);

  useEffect(() => {
    let current = true;
    load(true);
    setGallery(emptyGallery);
    const query = new URLSearchParams({ workspaceId, cursor: cursor.at(-1) ?? '' });
    host.api
      .json<Gallery>('images?' + query)
      .then((page) => {
        if (current) setGallery(page);
      })
      .catch(() => {
        if (current) warn({ key: 'unavailable' });
      })
      .finally(() => {
        if (current) load(false);
      });
    return () => {
      current = false;
    };
  }, [host, workspaceId, cursor, retry]);
  useEffect(() => {
    if (report && preview.current) {
      const ctx = preview.current.getContext('2d')!;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(report.cell, 0, 0);
    }
  }, [report, size]);
  useEffect(() => {
    setDownload('');
    setBusy(false);
    warn(null);
    return () => {
      epoch.current++;
    };
  }, [size, margin, pivot, safeZone, use, background, items, active]);
  useEffect(
    () => () => {
      if (download) URL.revokeObjectURL(download);
    },
    [download],
  );

  async function run(work: (check: (position?: number) => void) => Promise<void>) {
    if (busy) return;
    const turn = ++epoch.current;
    let position: number | undefined;
    const check = (index?: number) => {
      position = index;
      if (turn !== epoch.current) throw new Error('changed');
    };
    setBusy(true);
    warn(null);
    try {
      await work(check);
    } catch (e) {
      if (turn === epoch.current)
        warn({ key: e instanceof Error && messages.has(e.message) ? e.message : 'unavailable', position });
    } finally {
      if (turn === epoch.current) setBusy(false);
    }
  }

  function toggle(id: string) {
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) {
      select(items.filter((item) => item.id !== id));
      pick(index < active ? active - 1 : Math.max(0, Math.min(active, items.length - 2)));
    } else
      void run(async (check) => {
        const source = await readSource(host, workspaceId, id);
        check();
        select([...items, source]);
        pick(items.length);
      });
  }

  function proposal() {
    void run(async (check) => {
      const { images } = await host.api.json<{ images: Photo[] }>(
        'proposal?' + new URLSearchParams({ workspaceId }),
      );
      if (!images.length) throw new Error('nonePending');
      const next = [];
      for (const photo of images) {
        check(next.length + 1);
        next.push(await readSource(host, workspaceId, photo.id));
      }
      check();
      select(next);
      pick(0);
    });
  }

  function prepare() {
    void run(async (check) => {
      const blob = await buildPack(host, workspaceId, items, icon, pack, background, check);
      check();
      setDownload(URL.createObjectURL(blob));
    });
  }

  return (
    <div className="asset-pack-content asset-pack-export">
      <section className="asset-pack-list" aria-label={t('library')}>
        <header>
          <strong>{t('library')}</strong>
          <span>{t('count', { n: items.length })}</span>
        </header>
        <p>{t('choose')}</p>
        <div className="asset-pack-grid" aria-busy={loading}>
          {gallery.images.map((photo, i) => {
            const number = items.findIndex((item) => item.id === photo.id) + 1;
            return (
              <button
                key={photo.id}
                type="button"
                className="asset-pack-photo"
                onClick={() => toggle(photo.id)}
                disabled={busy || (!number && items.length >= 24)}
                aria-pressed={!!number}
                aria-label={t('photo', { n: i + 1, w: photo.width ?? '–', h: photo.height ?? '–' })}
              >
                {photo.thumbnailUrl ? (
                  <img src={host.library.thumbnail(photo.thumbnailUrl, 160)} loading="lazy" alt="" />
                ) : (
                  i + 1
                )}
                {!!number && <span>{number}</span>}
              </button>
            );
          })}
        </div>
        {loading ? <p role="status">{t('loading')}</p> : !gallery.images.length && <p>{t('noImages')}</p>}
        <div className="asset-pack-pager">
          <button
            type="button"
            disabled={busy || loading || !cursor.length}
            onClick={() => go(cursor.slice(0, -1))}
          >
            {t('prev')}
          </button>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => {
              warn(null);
              go([]);
              refresh(retry + 1);
            }}
          >
            {t('refresh')}
          </button>
          <button
            type="button"
            disabled={busy || loading || !gallery.nextCursor}
            onClick={() => go([...cursor, gallery.nextCursor!])}
          >
            {t('next')}
          </button>
        </div>
        <Button
          variant="secondary"
          type="button"
          disabled={busy}
          onClick={() => (items.length ? (select([]), pick(0)) : proposal())}
        >
          {t(items.length ? 'clear' : 'proposal')}
        </Button>
        {error ? (
          <div role="alert" ref={alert}>
            {error.position && <strong>{t('issueAt', { n: error.position })} </strong>}
            {t(error.key)}
          </div>
        ) : (
          <p>{t('limits')}</p>
        )}
      </section>
      <section className="asset-pack-guide" aria-label={t('review')}>
        <header>
          <strong>{t('review')}</strong>
          <label>
            {t('iconColor')}
            <input
              type="color"
              value={background}
              disabled={busy}
              onChange={(event) => setBackground(event.currentTarget.value)}
            />
          </label>
        </header>
        {report ? (
          <>
            <div className="asset-pack-choices" role="group" aria-label={t('platformIcon')}>
              {items.map((item, i) => (
                <button
                  type="button"
                  key={item.id}
                  aria-label={t('chooseIcon', { n: i + 1 })}
                  className="asset-pack-photo"
                  aria-pressed={i === active}
                  disabled={busy}
                  onClick={() => pick(i)}
                >
                  <img src={item.thumb} alt="" />
                  <span>{i + 1}</span>
                </button>
              ))}
            </div>
            <p>{t('platformChoice', { n: active + 1 })}</p>
            <div className="asset-pack-measure">
              <canvas
                ref={preview}
                aria-label={t('result', { size })}
                role="img"
                width={size}
                height={size}
              />
              {diameter > 0 && icon.isolated && <span style={{ width: (diameter / size) * 100 + '%' }} />}
            </div>
            <dl>
              <div>
                <dt>{t('target')}</dt>
                <dd>
                  {size} × {size}
                </dd>
              </div>
              <div>
                <dt>{t('measuredMargin')}</dt>
                <dd>{report.margin} px</dd>
              </div>
              <div>
                <dt>{t('coverage')}</dt>
                <dd>{Number(report.occupancy.toFixed(2))}%</dd>
              </div>
            </dl>
            <p role="status">{t(report.issue ?? (diameter ? 'safeOK' : 'ready'))}</p>
            {items.some((item) => !item.isolated) && icon.isolated && <p>{t('opaqueInSet')}</p>}
          </>
        ) : (
          <div className="asset-pack-empty">
            <strong>{t('start')}</strong>
            <p>{t('bundle')}</p>
          </div>
        )}
        {!!items.length && <p>{t(icon.isolated ? 'allPlatforms' : 'basicPlatforms')}</p>}
        {download ? (
          <a download="asset-pack.zip" href={download}>
            {t('download')}
          </a>
        ) : (
          <Button variant="secondary" type="button" onClick={prepare} disabled={!items.length || busy}>
            {t(busy ? 'reading' : 'buildZip')}
          </Button>
        )}
      </section>
    </div>
  );
}
