import {
  defineServer,
  type RankedQuery,
  type RankedStatus,
  type RankedAction,
} from '@cozy-extensions/sdk';
import {
  downloadBytes,
  downloads,
  files,
  installedBytes,
  previousBytes,
  model,
  previousRoot,
  supported,
} from './assets';
import { start } from './engine';
import { createVectors, fingerprint } from './vectors';

interface State {
  status: RankedStatus;
  controller: AbortController;
  lastCheck: number;
}
const unavailable = () => new Error('Search unavailable');
function failure(e: unknown): RankedStatus['error'] {
  if (e instanceof Error && e.message === 'runtime') return 'runtime';
  if (e instanceof Error && e.message === 'integrity') return 'integrity';
  if (e instanceof Error && 'code' in e && e.code === 'ENOSPC') return 'space';
  return 'index';
}

export default defineServer(async (ctx) => {
  const store = await ctx.storage.searchStore();
  const vectors = createVectors(store.file, ctx.catalog);
  const previous = previousRoot(store.previousAssets);
  const spaces = new Map<string, State>();
  let engine: ReturnType<typeof start> | undefined;
  let tail = Promise.resolve();
  let closed = false;

  async function load(signal: AbortSignal) {
    if (!engine)
      engine = (async () => {
        const installed = (await ctx.runtime.status()).models[0]?.installed;
        if (!installed && !previous) throw new Error('integrity');
        const assets = await files(ctx, installed ? null : previous, signal).catch((error) => {
          if (signal.aborted || error?.code === 'ENOSPC') throw error;
          throw new Error('integrity');
        });
        signal.throwIfAborted();
        return start(assets).catch(() => {
          throw new Error('runtime');
        });
      })().catch((error) => {
        engine = undefined;
        throw error;
      });
    return engine;
  }
  function state(workspace: string) {
    if (closed || !workspace?.trim()) throw unavailable();
    let item = spaces.get(workspace);
    if (!item) {
      const mode = vectors.mode(workspace);
      const counts = vectors.counts(workspace);
      item = {
        controller: new AbortController(),
        lastCheck: 0,
        status: {
          supported,
          phase: !supported ? 'unavailable' : mode === 'enabled' ? 'ready' : mode,
          downloads,
          downloadBytes,
          installedBytes,
          downloadedBytes: 0,
          ...counts,
          total: counts.indexed + counts.failed,
          error: null,
        },
      };
      spaces.set(workspace, item);
    }
    return item;
  }

  function schedule(workspace: string, item: State, verify = false) {
    const {
      status,
      controller: { signal },
    } = item;
    status.phase = 'checking';
    status.error = null;
    tail = tail.then(async () => {
      try {
        signal.throwIfAborted();
        if (verify) await load(signal);
        signal.throwIfAborted();
        const rows = await vectors.entries(workspace, signal);
        signal.throwIfAborted();
        vectors.purgeRemoved(workspace, rows);
        status.total = rows.length;
        Object.assign(status, vectors.counts(workspace));
        status.phase = 'indexing';
        let changed = 0;
        for (const row of rows) {
          signal.throwIfAborted();
          const hash = fingerprint(row);
          const old = vectors.state(workspace, row.id);
          // Retry older decode failures once, without rebuilding successful vectors.
          const failed = hash ? 'skipped-v2:' + hash : 'missing';
          if (old && old.fingerprint === (old.indexed ? hash : failed)) continue;
          const vector = hash
            ? await (await load(signal)).image(await ctx.catalog.rgb(workspace, row.id, 224))
            : null;
          signal.throwIfAborted();
          const latest = await vectors.find(workspace, row.id);
          if (!latest || latest.stamp !== row.stamp) continue;
          signal.throwIfAborted();
          vectors.write(workspace, row.id, vector && hash ? hash : failed, vector);
          if (old) status[old.indexed ? 'indexed' : 'failed']--;
          status[vector ? 'indexed' : 'failed']++;
          changed++;
        }
        status.phase = 'ready';
        if (changed)
          ctx.events.emit('index_changed', { workspaceId: workspace, changedCount: changed });
      } catch (error) {
        if (!signal.aborted) {
          status.phase = 'error';
          status.error = failure(error);
        }
      } finally {
        item.lastCheck = Date.now();
      }
    });
  }

  async function status(workspace: string) {
    const item = state(workspace),
      s = item.status;
    const runtime = await ctx.runtime.status();
    const job = runtime.job;
    const installed = runtime.models[0]?.installed;
    if (s.phase === 'downloading') {
      if (job?.state === 'running')
        return { ...s, downloadBytes: job.totalBytes, downloadedBytes: job.bytesDone };
      if (!installed) {
        s.phase = job?.state === 'cancelled' ? 'cancelled' : 'error';
        s.error =
          s.phase === 'cancelled'
            ? null
            : job?.error === 'disk_full'
              ? 'space'
              : job?.error === 'mismatch'
                ? 'integrity'
                : 'network';
        vectors.setMode(workspace, 'off');
      } else schedule(workspace, item, true);
    }
    // Stored vectors can survive a missing or damaged runtime. Check before reporting readiness.
    if (s.phase === 'ready' && !installed && !previous) {
      s.phase = 'error';
      s.error = 'integrity';
    }
    if (s.phase === 'ready' && Date.now() - item.lastCheck > 30000) schedule(workspace, item);
    // A paused index only stores processed rows. Recover the workspace size without resuming it.
    if (s.phase === 'paused' && item.lastCheck === 0) {
      const rows = await vectors.entries(workspace, item.controller.signal);
      if (s.phase === 'paused') {
        s.total = rows.length;
        item.lastCheck = Date.now();
      }
    }
    const need = !installed && (!previous || s.error === 'integrity');
    return {
      ...s,
      modelId: need ? model.id : undefined,
      downloadBytes: need ? downloadBytes : 0,
      installedBytes: !installed && previous && !need ? previousBytes : installedBytes,
    };
  }
  async function act(workspace: string, action: RankedAction, confirm?: string) {
    const item = state(workspace),
      s = item.status;
    if (
      !supported ||
      !['pause', 'resume', 'activate', 'rebuild', 'disable', 'purge'].includes(action)
    )
      throw unavailable();
    if (action === 'activate' && !['off', 'error', 'cancelled'].includes(s.phase))
      throw unavailable();
    if (action === 'purge' && confirm !== 'purge-index') throw unavailable();
    if (action === 'pause' && !['ready', 'checking', 'indexing'].includes(s.phase))
      throw unavailable();
    if (action === 'resume' && s.phase !== 'paused') throw unavailable();
    if (action === 'rebuild' && !['ready', 'paused', 'error'].includes(s.phase))
      throw unavailable();
    const runtime = await ctx.runtime.status();
    item.controller.abort();
    item.controller = new AbortController();
    s.error = null;
    if (action === 'rebuild' || action === 'purge') {
      vectors.clear(workspace);
      s.indexed = s.failed = s.total = 0;
    }
    if (action === 'disable' || action === 'purge' || action === 'pause') {
      const mode = action === 'pause' ? 'paused' : 'off';
      vectors.setMode(workspace, mode);
      s.phase = s.phase === 'downloading' ? 'cancelled' : mode;
    } else {
      vectors.setMode(workspace, 'enabled');
      if (runtime.job?.state === 'running') s.phase = 'downloading';
      else schedule(workspace, item, action === 'activate');
    }
    return status(workspace);
  }

  async function rank(workspace: string, query: RankedQuery, ids: string[], limit: number) {
    const item = state(workspace),
      { signal } = item.controller;
    if (
      !['ready', 'paused', 'indexing', 'checking'].includes(item.status.phase) ||
      !item.status.indexed ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw unavailable();
    const candidates = new Set(ids);
    let vector: Float32Array | null;
    if ('imageId' in query) {
      if (!candidates.delete(query.imageId)) throw unavailable();
      const row = await vectors.find(workspace, query.imageId);
      vector = row ? vectors.read(workspace, row) : null;
    } else {
      const text = query.text.trim();
      if (!text || text.length > 512) throw unavailable();
      try {
        vector = await (await load(signal)).search(text);
      } catch (error) {
        if (!signal.aborted) {
          item.controller.abort();
          item.controller = new AbortController();
          item.status.phase = 'error';
          item.status.error = failure(error);
        }
        throw unavailable();
      }
    }
    if (!vector) throw unavailable();
    signal.throwIfAborted();
    return vectors.nearest(workspace, candidates, vector, limit, signal);
  }
  return {
    routes: {
      async fetch(raw) {
        const request = raw as Request;
        if (request.method !== 'POST') return new Response(null, { status: 405 });
        try {
          const { workspaceId, action, confirm, query, candidateIds, limit } = await request.json();
          switch (new URL(request.url).pathname) {
            case '/search/status':
              return Response.json(await status(workspaceId));
            case '/search/action':
              return Response.json(await act(workspaceId, action, confirm));
            case '/search/rank':
              return Response.json(await rank(workspaceId, query, candidateIds, limit));
            default:
              return new Response(null, { status: 404 });
          }
        } catch {
          return Response.json({ error: 'Search unavailable' }, { status: 409 });
        }
      },
    },
    async stop() {
      closed = true;
      for (const item of spaces.values()) item.controller.abort();
      await tail;
      await (await engine)?.close();
      vectors.close();
    },
  };
});
