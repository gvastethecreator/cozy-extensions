import { useEffect, useMemo, useState } from 'react';
import type { ExtensionUiHost, ExtensionViewProps, ExtensionViewHandoff } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { EmptyState, Icon, Notice, ViewHeader, viewCss } from '../../shared/view';
import { Attach, type Page } from '../../shared/Attach';
import { PixelEditor } from '../../shared/PixelEditor';
import { atlasApi } from './api';
import css from '../../shared/pixel.css' with { type: 'text' };

type Props = { host: ExtensionUiHost };

export function PixelLibrary({ host, handoff, active }: Props & ExtensionViewProps) {
  if (!active) return null;
  return (
    <div className="cv px-art-page">
      <style>{viewCss + css}</style>
      {handoff?.action === 'pixel-art' ? (
        <Selection key={handoff.id} host={host} handoff={handoff} />
      ) : (
        <EmptyState
          icon={<Icon name="photo" size={22} />}
          title={host.t('pixelNoSelection')}
          text={host.t('pixelOpen')}
        >
          <OpenLibrary host={host} />
        </EmptyState>
      )}
    </div>
  );
}

function OpenLibrary({ host }: Props) {
  const { Button } = uiComponents(host);
  return (
    <Button type="button" onClick={() => window.location.assign('#library')}>
      {host.t('openLibrary')}
    </Button>
  );
}

function Selection({ host, handoff }: Props & { handoff: ExtensionViewHandoff }) {
  const { imageIds, workspaceId } = handoff;
  const [selected, setSelected] = useState<(Page & { workspaceId: string }) | null>(null);
  const [failed, fail] = useState(false);
  const [source, choose] = useState<Page['images'][number] | null>(null);
  const { t } = host;
  const { Loader } = uiComponents(host);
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
  if (failed || (!imageIds && !workspaceId))
    return (
      <EmptyState
        icon={<Icon name="alert" size={22} />}
        title={t('pixelSelectionTitle')}
        text={t('pixelSelection')}
      >
        <OpenLibrary host={host} />
      </EmptyState>
    );
  if (!workspace || !api)
    return (
      <div className="cv-empty">
        <Loader label={t('pixelLoading')} />
        <p>{t('pixelLoading')}</p>
      </div>
    );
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
      <ViewHeader
        icon={<Icon name="photo" size={18} />}
        title={t('pixel')}
        info={t('pixelChoose')}
        tone="ready"
        state={t('pixelPick')}
      />
      <Attach host={host} api={api} busy={false} onAttach={(_, photo) => choose(photo)} note="" />
      {source && <Notice>{t('pixelSource')}</Notice>}
    </section>
  );
}
