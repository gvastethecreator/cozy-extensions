import { useCallback, useEffect, useState } from 'react';
import type { ExtensionRuntimeUiStatus, ExtensionUiHost } from '@cozy-extensions/sdk';

const post = (body?: object): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});

// The model comes from Studio's own download: it asks, fetches, resumes and checks the file. The view
// reads the status and starts or cancels the download with the user's click.
export function useHostModel(host: ExtensionUiHost, enabled: boolean) {
  const { api, events } = host;
  const [status, setStatus] = useState<ExtensionRuntimeUiStatus | null>(null);
  const [error, setError] = useState<'statusError' | 'downloadError' | null>(null);
  const model = status?.models[0];

  const refresh = useCallback(async () => {
    try {
      setStatus(await api.json<ExtensionRuntimeUiStatus>('runtime'));
      setError((current) => (current === 'statusError' ? null : current));
    } catch {
      setError('statusError');
    }
  }, [api]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    // A download, a removal or a new folder from Settings reaches the view too.
    return events.subscribe('extensions.runtime', () => void refresh());
  }, [enabled, events, refresh]);
  const running = status?.job?.state === 'running';
  useEffect(() => {
    if (!enabled || !running) return;
    const timer = setInterval(() => void refresh(), 700);
    return () => clearInterval(timer);
  }, [enabled, running, refresh]);

  async function act(path: string, body?: object) {
    setError(null);
    try {
      setStatus(await api.json<ExtensionRuntimeUiStatus>(path, post(body)));
    } catch {
      setError('downloadError');
    }
  }
  return {
    model,
    job: status?.job && status.job.modelId === model?.id ? status.job : null,
    /** The file to cut with, once Studio has it. */
    file: model?.installed ? (model.files[0] ?? null) : null,
    error,
    refresh,
    download: () => model && act('runtime/download', { modelId: model.id }),
    cancel: () => act('runtime/cancel'),
  };
}
export type HostModel = ReturnType<typeof useHostModel>;
