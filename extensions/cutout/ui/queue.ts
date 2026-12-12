import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { Job } from '../cutout';

export function useQueue(host: ExtensionUiHost, active: boolean, model: boolean) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [offline, setOffline] = useState(false);
  const current = useRef<ReturnType<typeof connect> | null>(null);
  const ready = useRef(model);
  function connect() {
    const view = crypto.randomUUID();
    let revision = 0;
    async function send(action: string, jobId?: string) {
      const sequence = ++revision;
      try {
        const result = await host.api.json<Job[]>('view', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ view, action, model: ready.current, jobId,
            visible: !document.hidden, focused: document.hasFocus() }),
        });
        if (sequence === revision && current.current === send) {
          setJobs(result);
          setOffline(false);
        }
        return true;
      } catch {
        if (sequence === revision && current.current === send) setOffline(true);
        return false;
      }
    }
    return send;
  }
  useEffect(() => {
    if (!active) return;
    if (!crypto.randomUUID) { setOffline(true); return; }
    const send = connect();
    current.current = send;
    const sync = () => void send('sync');
    const off = host.events.subscribe('ext.' + host.extensionId + '.queued', sync);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', sync);
    window.addEventListener('blur', sync);
    const timer = window.setInterval(sync, 12_000);
    return () => {
      off();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', sync);
      window.removeEventListener('blur', sync);
      window.clearInterval(timer);
      current.current = null;
      void send('close');
      setJobs([]);
    };
  }, [active, host]);
  useEffect(() => {
    ready.current = model;
    void current.current?.('sync');
  }, [active, host, model]);
  return { jobs, offline, current };
}
