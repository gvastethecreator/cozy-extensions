import { useEffect, useMemo, useState } from 'react';
import type { ExtensionUiHost, ExtensionViewProps, ExtensionViewHandoff } from '@cozy-extensions/sdk';
import { Attach, type Page } from '../../shared/Attach';
import { PixelEditor } from '../../shared/PixelEditor';
import { atlasApi } from './api';
import css from '../../shared/pixel.css' with { type: 'text' };

type Props = { host: ExtensionUiHost };

export function PixelLibrary({ host, handoff, active }: Props & ExtensionViewProps) {
  if (!active) return null;
  return (
    <div className="px-art-page">
      <style>{css}</style>
      {handoff?.action === 'pixel-art' ? (
        <Selection key={handoff.id} host={host} handoff={handoff} />
      ) : (
        <p>{host.t('pixelOpen')}</p>
      )}
    </div>
  );
}

function Selection({ host, handoff }: Props & { handoff: ExtensionViewHandoff }) {
  const { imageIds, workspaceId } = handoff;
  const [selected, setSelected] = useState<(Page & { workspaceId: string }) | null>(null);
  const [failed, fail] = useState(false);
  const [source, choose] = useState<Page['images'][number] | null>(null);
  const { t } = host;
  useEffect(() => {
    if (!imageIds) return;
    if (
      !imageIds.length ||
      imageIds.length > 32 ||
      new Set(imageIds).size !== imageIds.length ||
      workspaceId
    ) {
      fail(true);
      return;
    }
    let live = true;
    host.api
      .json<Page & { workspaceId: string }>('pixel/selection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageIds }),
      })
      .then((page) => {
        if (
          !page.workspaceId ||
          page.images.length !== imageIds.length ||
          page.images.some((item) => !imageIds.includes(item.id))
        )
          throw new Error();
        if (live) setSelected(page);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [host, imageIds, workspaceId]);
  const workspace = selected?.workspaceId ?? workspaceId;
  const api = useMemo(
    () => (selected ? { images: async () => selected } : workspaceId ? atlasApi(host, workspaceId) : null),
    [selected, host, workspaceId],
  );
  if (failed || (!imageIds && !workspaceId)) return <p role="alert">{t('pixelSelection')}</p>;
  if (!workspace || !api) return <p role="status">{t('pixelLoading')}</p>;
  if (source?.width && source.height && source.width * source.height <= 16777216) {
    return (
      <PixelEditor
        host={host}
        workspaceId={workspace}
        subject={{
          title: source.width + ' × ' + source.height + ' px',
          source: { catalogImageId: source.id },
          frames: 1,
          width: source.width,
          height: source.height,
          thumbnail: source.thumbnailUrl ? host.api.url(source.thumbnailUrl) : undefined,
          semantics: 'still-assets',
        }}
        close={() => choose(null)}
      />
    );
  }
  return (
    <section className="px-art-choose">
      <h2>{t('pixel')}</h2>
      <Attach
        host={host}
        api={api}
        busy={false}
        onAttach={(_, photo) => choose(photo)}
        note={t('pixelChoose')}
      />
      {source && <p role="alert">{t('pixelSource')}</p>}
    </section>
  );
}
