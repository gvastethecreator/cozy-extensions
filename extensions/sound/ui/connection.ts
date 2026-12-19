import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { Offer } from '../presets';

export function useOffer(host: ExtensionUiHost, active: boolean) {
  const [offer, setOffer] = useState<Offer | null>(null);
  const [offline, setOffline] = useState(false);
  const review = useRef<(id: string) => void>(() => {});
  useEffect(() => {
    if (!active) return;
    if (!crypto.randomUUID) { setOffline(true); return; }
    const id = crypto.randomUUID();
    let version = 0;
    function send(close: boolean, reviewed?: string) {
      const request = ++version;
      void host.api.json<Offer | null>('view', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, close, reviewed, focused: document.hasFocus() }),
      }).then(value => {
        if (version === request && !close) { setOffer(value); setOffline(false); }
      }, () => {
        if (version === request && !close) setOffline(true);
      });
    }
    review.current = reviewed => send(false, reviewed);
    const sync = () => send(document.hidden);
    const off = host.events.subscribe('ext.' + host.extensionId + '.queued', sync);
    const timer = window.setInterval(sync, 12000);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    sync();
    return () => {
      window.clearInterval(timer);
      off();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
      send(true);
      setOffer(null);
    };
  }, [active, host]);
  return { offer, offline, review };
}
