import { useState, useEffect } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
type Photo = { id: string; thumbnailUrl: string | null; width: number | null; height: number | null };
export type Page = { images: Photo[]; nextCursor?: string | null };

export function Attach({
  host,
  api,
  onAttach,
  busy,
  note,
}: {
  host: ExtensionUiHost;
  api: { images(cursor: string): Promise<Page> };
  onAttach: (id: string, photo: Photo) => void;
  note?: string;
  busy: boolean;
}) {
  const { t } = host;
  const [stack, page] = useState<string[]>([]);
  const [data, show] = useState<Page | null>(null);
  const [failed, fail] = useState(false);
  const [id, pick] = useState('');
  useEffect(() => {
    let live = true;
    fail(false);
    show(null);
    pick('');
    api
      .images(stack.at(-1) ?? '')
      .then((result) => {
        if (live) show(result);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [api, stack]);
  const chosen = data?.images.find((image) => image.id === id);
  return (
    <div className="as-gallery">
      <p>{note ?? t('attachNote')}</p>
      {failed ? (
        <p role="alert">{t('loadError')}</p>
      ) : !data ? (
        <p>{t('loading')}</p>
      ) : !data.images.length ? (
        <p>{t('emptyGallery')}</p>
      ) : (
        <div className="as-options">
          {data.images.map((photo, index) => (
            <button
              type="button"
              disabled={busy}
              key={photo.id}
              onClick={() => pick(photo.id)}
              aria-pressed={photo.id === id}
              aria-label={t('image', { n: index + 1, w: photo.width ?? '–', h: photo.height ?? '–' })}
            >
              {photo.thumbnailUrl ? (
                <img loading="lazy" src={host.api.url(photo.thumbnailUrl)} alt="" />
              ) : (
                index + 1
              )}
              <span>
                {photo.width ?? '–'} × {photo.height ?? '–'}
              </span>
            </button>
          ))}
        </div>
      )}
      <div className="as-bar">
        {failed ? (
          <button type="button" onClick={() => page([])}>
            {t('retry')}
          </button>
        ) : (
          <>
            <button type="button" disabled={!stack.length || busy} onClick={() => page(stack.slice(0, -1))}>
              {t('previous')}
            </button>
            <button
              type="button"
              disabled={!data?.nextCursor || busy}
              onClick={() => page([...stack, data!.nextCursor!])}
            >
              {t('next')}
            </button>
          </>
        )}
        <button
          type="button"
          disabled={!chosen || busy}
          onClick={() => chosen && onAttach(chosen.id, chosen)}
        >
          {t('apply')}
        </button>
      </div>
    </div>
  );
}
