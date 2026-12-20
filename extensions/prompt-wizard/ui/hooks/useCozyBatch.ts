import { useEffect, useRef } from 'react';
import { host } from '../host';
import { receiptsOf, refreshReceipts } from '../store/cozyStore';
import type { Session } from '../../shared/types';
export function useCozyBatch(session: Session | undefined) {
  const latest = useRef(session);
  latest.current = session;
  const ids = session
    ? receiptsOf(session)
        .map((e) => e.link.requestId)
        .sort()
        .join(',')
    : '';
  useEffect(() => {
    if (!ids || !latest.current) return;
    const receipts = receiptsOf(latest.current).map((e) => e.link.request);
    let stopped = false;
    let tail = Promise.resolve();
    const unsubscribe = host.generation.subscribe(receipts, (changed) => {
      tail = tail
        .then(async () => {
          if (stopped || !latest.current) return;
          await refreshReceipts(
            receiptsOf(latest.current).filter((entry) => changed.includes(entry.link.requestId)),
          );
        })
        .catch(() => {});
    });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [ids]);
}
