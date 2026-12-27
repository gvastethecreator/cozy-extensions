// The Organizer's own plan store: one SQLite file in the extension's data folder. Its table has
// the same shape as the old Prompt Wizard table, so Studio's one-time migrator can copy rows as
// they are.
import { Database } from 'bun:sqlite';
import type { OrganizerPlan } from '../shared/plan';

/** File name inside `ExtensionData/cozy.organizer/`. Studio's migrator writes the same file. */
export const PLAN_DATABASE_FILE = 'organizer.sqlite';
/** Plans kept besides the ones that wrote to the Library, which are never pruned. */
const KEEP_PLANS = 30;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS organizer_plans (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  source TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS organizer_plans_updated ON organizer_plans (updated_at DESC);
CREATE TABLE IF NOT EXISTS organizer_vision (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  body TEXT NOT NULL
);`;
/** Drafts of open views kept in memory, newest last. */
const KEEP_DRAFTS = 12;
/** Cached model answers kept, newest first. */
const KEEP_ANSWERS = 5000;

/** Plans in the history. A plan with `draft` is kept only in memory until it is applied. */
export interface PlanStore {
  list(limit: number): OrganizerPlan[];
  read(id: string): OrganizerPlan | null;
  save(plan: OrganizerPlan): OrganizerPlan;
  /** The local model's answer for one image and question, so a repeated plan skips the model. */
  answer(key: string): string | null;
  saveAnswer(key: string, body: string): void;
  close(): void;
}

export function openPlanStore(file: string): PlanStore {
  const db = new Database(file, { create: true, strict: true });
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  const parse = (body: string) => JSON.parse(body) as OrganizerPlan;
  const insert = db.prepare(
    `INSERT INTO organizer_plans (id, status, source, updated_at, body)
     VALUES ($id, $status, $source, $updatedAt, $body)
     ON CONFLICT(id) DO UPDATE SET status = excluded.status, source = excluded.source,
       updated_at = excluded.updated_at, body = excluded.body`,
  );
  // A plan that wrote to the Library keeps its undo record, so it is never pruned.
  const prune = db.prepare(
    `DELETE FROM organizer_plans
     WHERE json_array_length(json_extract(body, '$.operationIds')) = 0
       AND id NOT IN (SELECT id FROM organizer_plans ORDER BY updated_at DESC LIMIT ${KEEP_PLANS})`,
  );
  const forget = db.prepare('DELETE FROM organizer_plans WHERE id = ?');
  const drafts = new Map<string, OrganizerPlan>();
  const store: PlanStore = {
    list(limit) {
      const rows = db
        .prepare('SELECT body FROM organizer_plans ORDER BY updated_at DESC LIMIT ?')
        .all(limit) as { body: string }[];
      return rows.map((row) => parse(row.body));
    },
    read(id) {
      const draft = drafts.get(id);
      if (draft) return draft;
      const row = db.prepare('SELECT body FROM organizer_plans WHERE id = ?').get(id) as
        | { body: string }
        | null;
      return row ? parse(row.body) : null;
    },
    save(plan) {
      if (plan.draft) {
        // An apply that stopped before its first write leaves the history again.
        if (!drafts.delete(plan.id)) forget.run(plan.id);
        drafts.set(plan.id, plan);
        for (const id of [...drafts.keys()].slice(0, -KEEP_DRAFTS)) drafts.delete(id);
        return plan;
      }
      drafts.delete(plan.id);
      db.transaction(() => {
        insert.run({
          id: plan.id,
          status: plan.status,
          source: plan.source,
          updatedAt: plan.updatedAt,
          body: JSON.stringify(plan),
        });
        prune.run();
      })();
      return plan;
    },
    answer(key) {
      const row = db.prepare('SELECT body FROM organizer_vision WHERE key = ?').get(key) as
        | { body: string }
        | null;
      return row?.body ?? null;
    },
    saveAnswer(key, body) {
      db.prepare(
        `INSERT INTO organizer_vision (key, created_at, body) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET created_at = excluded.created_at, body = excluded.body`,
      ).run(key, new Date().toISOString(), body);
      db.prepare(
        `DELETE FROM organizer_vision WHERE key NOT IN
           (SELECT key FROM organizer_vision ORDER BY created_at DESC LIMIT ${KEEP_ANSWERS})`,
      ).run();
    },
    close: () => db.close(),
  };
  // A process that stopped mid-run leaves `applying` or `analyzing`. An
  // applied part stays undoable through its saved operation ids. With no writes, reopen the review.
  const interrupted = db
    .prepare(`SELECT body FROM organizer_plans WHERE status IN ('applying', 'analyzing')`)
    .all() as { body: string }[];
  for (const row of interrupted) {
    const plan = parse(row.body);
    store.save({
      ...plan,
      status: plan.status === 'applying' && !plan.operationIds.length && !plan.appliedBatches?.length
        ? 'pending_review'
        : 'failed',
      error: plan.status === 'applying' ? 'interrupted_apply' : 'interrupted_analysis',
      updatedAt: new Date().toISOString(),
    });
  }
  return store;
}
