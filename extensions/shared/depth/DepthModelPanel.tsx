import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionRuntimeUiStatus, ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { file, model, modelState } from './model';

type Action = 'download' | 'cancel';
type State = ReturnType<typeof modelState> | { state: 'loading' };

export function useDepthModelStatus(host: ExtensionUiHost) {
  const [status, setStatus] = useState<State>({ state: 'loading' });
  const [pending, setPending] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const request = useRef(0);
  const acting = useRef(false);
  const refresh = useCallback(async (action?: Action) => {
    if (acting.current) return;
    const seq = ++request.current;
    if (action) {
      acting.current = true;
      setPending(true);
    }
    try {
      const answer = await host.api.json<ExtensionRuntimeUiStatus>(
        action ? 'runtime/' + action : 'runtime',
        action ? {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action === 'download' ? { modelId: model.id } : {}),
        } : undefined,
      );
      if (seq === request.current) setStatus(modelState(answer));
    } catch {
      if (seq === request.current) setStatus({ state: 'unavailable' });
    } finally {
      if (action) {
        acting.current = false;
        setPending(false);
      }
    }
  }, [host]);

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); void refresh(); };
    update();
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      request.current++;
      window.removeEventListener('focus', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, [refresh]);
  useEffect(() => {
    if (status.state !== 'downloading' || pending) return;
    const timer = setTimeout(() => void refresh(), 1000);
    return () => clearTimeout(timer);
  }, [status, refresh, pending]);
  return { host, status, ready: status.state === 'ready', online, pending, refresh };
}

export function DepthModelPanel({ depth, busy = false }: {
  depth: ReturnType<typeof useDepthModelStatus>;
  busy?: boolean;
}) {
  const { host, status, online, pending, refresh } = depth;
  const { t } = host;
  const { Button, icons } = uiComponents(host);
  const running = status.state === 'downloading';
  const offline = !online && (status.state === 'missing' || status.state === 'failed');
  const failed = status.state === 'failed';
  const unavailable = status.state === 'unavailable';
  const warning = unavailable || failed || offline;
  const label = offline ? t('depth.model.offline')
    : unavailable ? t('depth.model.statusError')
    : running && status.checking ? t('depth.model.checking')
    : t('depth.model.' + status.state, { percent: running ? status.percent : 0 });
  const note = offline ? 'reconnect' : failed && status.reason !== 'failed' ? status.reason : 'about';
  const size = new Intl.NumberFormat(host.language(), { maximumFractionDigits: 1 }).format(file.size / 1048576) + ' MiB';
  const action = running ? 'cancel' : unavailable ? undefined : 'download';
  return (
    <section style={{ display: 'grid', minWidth: 0, gap: 8, fontSize: 12, overflowWrap: 'anywhere' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 10px', justifyContent: 'space-between' }}>
        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2 1 8l11 6 11-6L12 2Zm-9 9-2 1 11 6 11-6-2-1-9 5-9-5Zm0 4-2 1 11 6 11-6-2-1-9 5-9-5Z"/>
          </svg>
          {t('depth.model.title')}
        </strong>
        <span role="status" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
          {depth.ready ? <icons.check size={14}/> : warning ? <icons.alert size={14}/> : null}
          {label}
        </span>
      </div>
      <div style={{ color: 'var(--wb-muted)', lineHeight: 1.5 }}>
        <div>{model.label}</div>
        {t('depth.model.' + note)}
      </div>
      {running && !status.checking && <div role="progressbar" aria-label={label} aria-valuenow={status.percent}
        style={{ height: 4, borderRadius: 4, overflow: 'hidden', background: 'var(--border)' }}>
        <div style={{ width: status.percent + '%', height: '100%', background: 'var(--wb-muted)' }}/>
      </div>}
      {!depth.ready && !offline && status.state !== 'loading' &&
        <Button type="button" variant="secondary" size="sm" style={{ whiteSpace: 'normal', height: 'auto', minHeight: 32, paddingBlock: 5 }}
          title={action === 'download' ? t('depth.model.downloadHint') : undefined}
          disabled={pending || (busy && !running)}
          onClick={(event) => { if (event.isTrusted) void refresh(action); }}>
          {running ? t('depth.model.cancel') : unavailable ? t('depth.model.retry') :
            t(failed ? 'depth.model.retryDownload' : 'depth.model.download', { size, license: model.license })}
        </Button>}
      {!running && status.state !== 'loading' &&
        <Button type="button" variant="ghost" size="sm" style={{ whiteSpace: 'normal', height: 'auto', minHeight: 32 }} disabled={busy || pending}
          onClick={() => host.openSettings()}>{t('depth.model.settings')}</Button>}
    </section>
  );
}
