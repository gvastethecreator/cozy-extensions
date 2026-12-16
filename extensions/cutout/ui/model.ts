import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionRuntimeUiStatus, ExtensionUiHost } from '@cozy-extensions/sdk';
import { loadModel } from './engine';

type Status = ExtensionRuntimeUiStatus;
const post = (body?: object): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

// The model comes from Studio's own download: it asks, fetches, resumes and checks the file.
// The view reads the status, starts or cancels the download with the user's click, and loads the
// verified file into memory only while Local model is selected.
export function useHostModel(host: ExtensionUiHost, enabled: boolean) {
  const { api } = host;
  const [status, setStatus] = useState<Status | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const failed = useRef(false);
  // Unload keeps the model out of memory until the user loads it again.
  const [wanted, setWanted] = useState(true);
  const model = status?.models[0];

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.json<Status>('runtime'));
      setError((current) => (current === 'statusError' ? '' : current));
    } catch {
      setError('statusError');
    }
  }, [api]);

  useEffect(() => {
    if (enabled) void refresh();
  }, [enabled, refresh]);
  const running = status?.job?.state === 'running';
  useEffect(() => {
    if (!enabled || !running) return;
    const timer = setInterval(() => void refresh(), 700);
    return () => clearInterval(timer);
  }, [enabled, running, refresh]);

  useEffect(() => {
    if (!enabled || !wanted || !model?.installed || bytes || loading || failed.current) return;
    setLoading(true);
    loadModel(api, model.files[0]!)
      .then(setBytes, () => {
        failed.current = true;
        setError('badModel');
      })
      .finally(() => setLoading(false));
  }, [enabled, wanted, model, bytes, loading, api]);

  async function act(path: string, body?: object) {
    setError('');
    failed.current = false;
    try {
      setStatus(await api.json<Status>(path, post(body)));
    } catch {
      setError('downloadError');
    }
  }
  return {
    status,
    model,
    bytes,
    loading,
    error,
    refresh,
    download: () => model && act('runtime/download', { modelId: model.id }),
    cancel: () => act('runtime/cancel'),
    unload() {
      setBytes(null);
      setWanted(false);
    },
    load() {
      failed.current = false;
      setError('');
      setWanted(true);
    },
  };
}
