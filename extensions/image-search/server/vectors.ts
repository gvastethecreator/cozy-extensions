import { Database } from 'bun:sqlite';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { SEMANTIC_REVISION } from './assets';
export type Mode = 'enabled' | 'off' | 'paused';
type Entry = { id: string; stamp: string | null };

export function createVectors(file: string, catalog: ExtensionServerContext['catalog']) {
  const index = new Database(file);
  index.run('PRAGMA busy_timeout=3000');
  index.run(
    `CREATE TABLE IF NOT EXISTS workspaces (workspace TEXT PRIMARY KEY, mode TEXT NOT NULL)`,
  );
  index.run(`CREATE TABLE IF NOT EXISTS vectors (
    workspace TEXT NOT NULL,id TEXT NOT NULL,fingerprint TEXT NOT NULL,vector BLOB,
    PRIMARY KEY(workspace,id)) WITHOUT ROWID`);

  function mode(workspace: string): Mode {
    const row = index.query('SELECT mode FROM workspaces WHERE workspace=?').get(workspace) as {
      mode: Mode;
    } | null;
    return row?.mode ?? 'off';
  }
  function setMode(workspace: string, value: Mode) {
    index.query('INSERT OR REPLACE INTO workspaces VALUES(?,?)').run(workspace, value);
  }
  function clear(workspace: string) {
    index.query('DELETE FROM vectors WHERE workspace=?').run(workspace);
  }

  async function entries(workspace: string, signal: AbortSignal) {
    const rows: Entry[] = [];
    for (;;) {
      signal.throwIfAborted();
      const page = await catalog.indexPage(workspace, rows.length);
      rows.push(...page);
      if (page.length < 128) return rows;
    }
  }
  async function find(workspace: string, id: string) {
    return (await catalog.indexPage(workspace, id))[0];
  }
  function purgeRemoved(workspace: string, rows: Entry[]) {
    const keep = new Set(rows.map((row) => row.id));

    const old = index.query('SELECT id FROM vectors WHERE workspace=?').all(workspace) as {
      id: string;
    }[];
    const remove = index.query('DELETE FROM vectors WHERE workspace=? AND id=?');
    index.transaction(() => {
      for (const { id } of old) if (!keep.has(id)) remove.run(workspace, id);
    })();
  }
  function counts(workspace: string) {
    const row = index
      .query(
        'SELECT COUNT(vector) AS indexed,COUNT(*)-COUNT(vector) AS failed FROM vectors WHERE workspace=?',
      )
      .get(workspace) as { indexed: number; failed: number };
    return row;
  }
  function state(workspace: string, id: string) {
    return index
      .query(
        'SELECT fingerprint,vector IS NOT NULL AS indexed FROM vectors WHERE workspace=? AND id=?',
      )
      .get(workspace, id) as { fingerprint: string; indexed: number } | null;
  }
  function write(workspace: string, id: string, fingerprint: string, vector: Float32Array | null) {
    index
      .query('INSERT OR REPLACE INTO vectors VALUES(?,?,?,?)')
      .run(
        workspace,
        id,
        fingerprint,
        vector ? new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength) : null,
      );
  }
  function read(workspace: string, row: Entry) {
    const stored = index
      .query('SELECT fingerprint,vector FROM vectors WHERE workspace=? AND id=?')
      .get(workspace, row.id) as { fingerprint: string; vector: Uint8Array | null } | null;
    if (stored?.vector?.byteLength !== 768 * 4 || fingerprint(row) !== stored.fingerprint)
      return null;
    return new Float32Array(stored.vector.buffer, stored.vector.byteOffset, 768);
  }
  // Score only IDs that the catalog query allowed. Bound SQLite materialization, yield between
  // batches, then perform filesystem checks only on the best matches (and replacements).
  async function nearest(
    workspace: string,
    candidates: Set<string>,
    query: Float32Array,
    limit: number,
    signal: AbortSignal,
  ) {
    const ids = Array.from(candidates);
    const select = index.query(
      'SELECT id,fingerprint,vector FROM vectors WHERE workspace=? AND id IN (SELECT value FROM json_each(?)) AND vector IS NOT NULL',
    );
    const scores: { id: string; score: number; fingerprint: string }[] = [];
    for (let i = 0; i < ids.length; i += 256) {
      if (i) await new Promise<void>((resolve) => setImmediate(resolve));
      signal.throwIfAborted();
      const rows = select.all(workspace, JSON.stringify(ids.slice(i, i + 256))) as {
        id: string;
        fingerprint: string;
        vector: Uint8Array;
      }[];
      for (const row of rows) {
        if (row.vector.byteLength !== 768 * 4) continue;
        const v = new Float32Array(row.vector.buffer, row.vector.byteOffset, 768);
        let score = 0;
        for (let j = 0; j < 768; j++) score += query[j] * v[j];
        if (Number.isFinite(score))
          scores.push({ id: row.id, score, fingerprint: row.fingerprint });
      }
    }
    scores.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
    const ranked: string[] = [];
    for (const hit of scores) {
      const row = await find(workspace, hit.id);
      if (row && fingerprint(row) === hit.fingerprint) ranked.push(hit.id);
      signal.throwIfAborted();
      if (ranked.length === limit) break;
    }
    return ranked;
  }
  return {
    mode,
    setMode,
    clear,
    entries,
    find,
    purgeRemoved,
    counts,
    state,
    write,
    read,
    nearest,
    close() {
      index.close();
    },
  };
}
export function fingerprint(row: Entry) {
  return row.stamp ? SEMANTIC_REVISION + ':' + row.stamp : null;
}
