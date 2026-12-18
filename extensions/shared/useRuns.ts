import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { mergeRuns, type RecordOfRun } from './runList';
type RunSource<Run> = {
  get(id: string): Promise<Run>;
  list(): Promise<{ runs: Run[] }>;
};

export function useRuns<Run extends RecordOfRun>(
  host: ExtensionUiHost,
  api: RunSource<Run>,
  workspace: string,
  id: string,
  recipeId: string,
) {
  const [runs, list] = useState<Run[]>([]);
  const [loading, load] = useState(true);
  const [failed, fail] = useState(false);
  const [loaded, show] = useState('');
  const [unavailable, warn] = useState(false);
  const active = id && loaded === id
    ? (runs.find((row) => row.id === id && row.workspaceId === workspace) ?? null)
    : null;
  const listTicket = useRef(0);
  const ticket = useRef(0);
  const detailWrites = useRef(new Map<string, number>());
  const refresh = useCallback(async () => {
    const stamp = ++listTicket.current;
    load(true);
    fail(false);
    try {
      const data = await api.list();
      if (stamp === listTicket.current)
        list((all) =>
          mergeRuns(
            all.filter((row) => row.workspaceId === workspace),
            data.runs.filter((row) => row.workspaceId === workspace),
            {
              replace: true,
              selectedId: id,
              keepMissing: (run) => detailWrites.current.get(run.id) === stamp,
            },
          ),
        );
    } catch {
      if (stamp === listTicket.current) fail(true);
    } finally {
      if (stamp === listTicket.current) load(false);
    }
  }, [api, workspace, id]);
  const update = useCallback(
    (next: Run) => {
      if (next.workspaceId !== workspace) throw new Error();
      detailWrites.current.set(next.id, listTicket.current);
      show(next.id);
      list((all) => mergeRuns(all, [next]));
      warn(false);
    },
    [workspace],
  );
  const fetchActive = useCallback(async () => {
    const stamp = ++ticket.current;
    if (!id) {
      show('');
      warn(false);
      return;
    }
    try {
      const data = await api.get(id);
      if (data.id !== id) throw new Error();
      if (stamp === ticket.current) update(data);
    } catch {
      if (stamp === ticket.current) warn(true);
    }
  }, [id, api, update]);
  useEffect(() => {
    void refresh();
    return () => {
      listTicket.current++;
    };
  }, [refresh]);
  useEffect(() => {
    warn(false);
    void fetchActive();
    const refetch = () => {
      if (id) void fetchActive();
    };
    const unsubscribe = host.events.subscribe('*', (event) => {
      if (event.type !== 'workflow-run.updated' && event.type !== `ext.cozy.${recipeId}.updated`) return;
      const info = event.payload as { recipeId?: string; workspaceId?: string; runId?: string } | null;
      if (
        !info?.runId ||
        (info.workspaceId && info.workspaceId !== workspace) ||
        (info.recipeId && info.recipeId !== recipeId)
      )
        return;
      if (info.runId === id) refetch();
      else void refresh();
    });
    window.addEventListener('focus', refetch);
    window.addEventListener('online', refetch);
    return () => {
      ticket.current++;
      unsubscribe();
      window.removeEventListener('focus', refetch);
      window.removeEventListener('online', refetch);
    };
  }, [host, workspace, id, recipeId, fetchActive, refresh]);
  return {
    runs,
    refresh,
    active,
    update,
    unavailable: unavailable && !active,
    stale: unavailable && !!active,
    loading,
    failed,
    fetchActive,
  };
}

type PromptSource = {
  prompt(run: string, item: string): Promise<{ prompt: string } & ({ rowId: string } | { frameId: string })>;
};

export function usePrompt(api: PromptSource, id: string, item: string) {
  const [text, show] = useState<{ id: string; item: string; prompt: string } | null>(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    show(null);
    if (id)
      api
        .prompt(id, item)
        .then((value) => {
          const key = 'frameId' in value ? value.frameId : value.rowId;
          if (live) show({ id, item, prompt: key === item ? value.prompt : '' });
        })
        .catch(() => {
          if (live) show({ id, item, prompt: '' });
        });
    return () => {
      live = false;
    };
  }, [id, item, api, attempt]);
  return {
    prompt: text?.id === id && text.item === item ? text.prompt : null,
    retry: () => retry((v) => v + 1),
  };
}
