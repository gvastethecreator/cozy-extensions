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
CREATE INDEX IF NOT EXISTS organizer_plans_updated ON organizer_plans (updated_at DESC);`;

export interface PlanStore {
  list(limit: number): OrganizerPlan[];
  read(id: string): OrganizerPlan | null;
  save(plan: OrganizerPlan): OrganizerPlan;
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
  const store: PlanStore = {
    list(limit) {
      const rows = db
        .prepare('SELECT body FROM organizer_plans ORDER BY updated_at DESC LIMIT ?')
        .all(limit) as { body: string }[];
      return rows.map((row) => parse(row.body));
    },
    read(id) {
      const row = db.prepare('SELECT body FROM organizer_plans WHERE id = ?').get(id) as
        | { body: string }
        | null;
      return row ? parse(row.body) : null;
    },
    save(plan) {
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
    close: () => db.close(),
  };
  // A process that stopped mid-run leaves `applying` or `analyzing`: those plans failed, and an
  // applied part stays undoable through its saved operation ids.
  const interrupted = db
    .prepare(`SELECT body FROM organizer_plans WHERE status IN ('applying', 'analyzing')`)
    .all() as { body: string }[];
  for (const row of interrupted) {
    const plan = parse(row.body);
    store.save({
      ...plan,
      status: 'failed',
      error: plan.status === 'applying' ? 'interrupted_apply' : 'interrupted_analysis',
      updatedAt: new Date().toISOString(),
    });
  }
  return store;
}
