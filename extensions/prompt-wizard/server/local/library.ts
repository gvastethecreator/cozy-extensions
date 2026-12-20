import { Database } from 'bun:sqlite';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { stripRetiredVisualAnalysisFields } from '../../shared/domain/analysis/validation';
import { ChatShelf } from './chatShelf';
import { LibraryError, type LibraryErrorReason } from './errors';
import {
  validatePreferences,
  validateSession,
  validateTrash,
  validateWorkspace,
  validateWorkspaceMeta,
} from './validate';
const VERSION = '1';
const BACKUP_FORMAT = 'prompt-wizard-extension/v1';

const BASE_SCHEMA = `
CREATE TABLE IF NOT EXISTS documents (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);`;
const SESSION_SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  version INTEGER NOT NULL,
  body TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_workspace ON sessions (workspace_id, position);
`;
interface DocumentRow {
  id: string;
  body: string;
}

interface SessionRow {
  id: string;
  workspace_id: string;
  position: number;
  version: number;
  body: string;
}

export interface LibraryStatus {
  libraryId: string;
  revision: number;
  workspaceCount: number;
  trashCount: number;
}

export interface SessionWrite {
  session: Record<string, unknown>;
  version: number;
  missing?: string[];
}

type JsonRecord = Record<string, unknown>;

type WorkspaceMeta = JsonRecord & {
  id: string;
  version: number;
  deletedSessionIds?: string[];
  inbox?: boolean;
};

const PATCH_FORBIDDEN_KEYS = new Set(['id', 'version']);

export class LocalLibrary {
  private closed = false;

  /** Chats and the saved prompts shelf (extension data). */
  readonly shelf: ChatShelf;

  constructor(
    private readonly db: Database,

    private readonly settings: ExtensionServerContext['settings'],
  ) {
    this.shelf = new ChatShelf(db, (work) => this.transaction(work));
  }

  open(): void {
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec('PRAGMA busy_timeout = 5000');
    this.db.exec('PRAGMA synchronous = NORMAL');
    this.db.exec(BASE_SCHEMA);

    this.transaction(() => {
      const version = this.meta('schemaVersion');
      if (version !== null && version !== VERSION)
        throw new LibraryError('invalid', 'newerVersion');
      if (!this.meta('libraryId')) this.setMeta('libraryId', crypto.randomUUID());
      this.setMeta('schemaVersion', VERSION);
      this.db.exec(SESSION_SCHEMA);
      this.shelf.createSchema();
    }, false);
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close(true);
  }

  status(): LibraryStatus {
    const counts = this.counts();
    return {
      libraryId: this.meta('libraryId')!,
      revision: this.revision(),
      workspaceCount: counts.workspaces,
      trashCount: counts.trash,
    };
  }

  revision(): number {
    const value = this.meta('revision');
    if (value === null) return 0;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new LibraryError('invalid', 'revisionCorrupt');
    }
    return parsed;
  }

  /** Distinct Cozy catalog image IDs that have at least one analyzed session. */
  listAnalyzedCatalogIds(): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT json_extract(body, '$.media.catalogImageId') AS catalog_id
         FROM sessions
         WHERE json_valid(body)
           AND json_extract(body, '$.isAnalyzed') = 1
           AND json_extract(body, '$.media.catalogImageId') IS NOT NULL`,
      )
      .all() as Array<{ catalog_id: string | null }>;
    return rows.map((row) => row.catalog_id).filter((id): id is string => Boolean(id));
  }

  /** Every project with its sessions, built from the rows. No image bytes. */
  listWorkspaces(): JsonRecord[] {
    const sessions = new Map<string, JsonRecord[]>();
    for (const row of this.db
      .prepare('SELECT * FROM sessions ORDER BY workspace_id, position')
      .all() as unknown as SessionRow[]) {
      const list = sessions.get(row.workspace_id) ?? [];
      list.push(this.sessionFromRow(row));
      sessions.set(row.workspace_id, list);
    }
    return this.rows('workspace').map((row) =>
      withSessions(this.parseStored(row.body), sessions.get(row.id) ?? []),
    );
  }

  readWorkspace(id: string): JsonRecord | null {
    const meta = this.readMeta(requireStoredId(id));
    return meta ? withSessions(meta, this.sessionsOf(meta.id)) : null;
  }

  /** `workspace.save`: metadata only. Sessions are written with `saveSession`. */
  saveWorkspace(value: unknown): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const meta = this.writeWorkspaceMeta(value);
      saved = withSessions(meta, this.sessionsOf(meta.id));
    });
    return saved;
  }

  private writeWorkspaceMeta(value: unknown): WorkspaceMeta {
    const incoming = validateWorkspaceMeta(value) as WorkspaceMeta;
    const stored = this.readMeta(incoming.id);
    if (stored && stored.version !== incoming.version) {
      throw new LibraryError('conflict', 'projectChangedRefresh');
    }
    const next: WorkspaceMeta = { ...incoming, version: stored ? stored.version + 1 : 1 };
    // The tombstones and the tray mark belong to the library, not to the caller's copy.
    delete next.deletedSessionIds;
    if (stored?.deletedSessionIds?.length) next.deletedSessionIds = stored.deletedSessionIds;
    if (stored) {
      delete next.inbox;
      if (stored.inbox) next.inbox = true;
    } else if (next.inbox) {
      if (this.inboxId()) throw new LibraryError('conflict', 'inboxExists');
    } else delete next.inbox;
    this.putDocument('workspace', next.id, next);
    return next;
  }

  private requireWorkspace(id: string, version?: unknown): WorkspaceMeta {
    const workspace = this.readMeta(id);
    if (!workspace) throw new LibraryError('not_found', 'projectNotFound');
    if (version !== undefined && workspace.version !== version) {
      throw new LibraryError('conflict', 'projectChanged');
    }
    return workspace;
  }

  trashWorkspace(id: string, version: number): void {
    this.transaction(() => {
      const workspace = this.requireWorkspace(id, version);
      this.putDocument('trash', id, {
        id,
        type: 'WORKSPACE',
        data: withSessions(workspace, this.sessionsOf(id)),
        deletedAt: Date.now(),
      });
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(id);
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(id);
    });
  }

  mergeWorkspaces(
    targetId: string,
    sourceId: string,
    targetVersion: number,
    sourceVersion: number,
  ): JsonRecord {
    if (targetId === sourceId) throw new LibraryError('invalid', 'pickTwoProjects');
    let saved!: JsonRecord;
    this.transaction(() => {
      const target = this.requireWorkspace(targetId, targetVersion);
      this.requireWorkspace(sourceId, sourceVersion);
      let position = this.edgePosition(targetId, 'last');
      for (const row of this.sessionRows(sourceId)) {
        position += 1;
        this.db
          .prepare('UPDATE sessions SET workspace_id = ?, position = ? WHERE id = ?')
          .run(targetId, position, row.id);
      }
      const meta = this.bumpMeta({ ...target, updatedAt: Date.now() });
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(sourceId);
      saved = withSessions(meta, this.sessionsOf(targetId));
    });
    return saved;
  }

  deleteWorkspace(id: string): void {
    this.transaction(() => {
      const existing = this.readMeta(requireStoredId(id));
      if (!existing) return false;
      this.db.prepare('DELETE FROM sessions WHERE workspace_id = ?').run(id);
      this.db.prepare("DELETE FROM documents WHERE kind = 'workspace' AND id = ?").run(id);
      return true;
    });
  }

  // --- Sessions ----------------------------------------------------------------------

  readSession(workspaceId: string, sessionId: string): JsonRecord {
    const row = this.sessionRow(requireStoredId(sessionId));
    if (!row || row.workspace_id !== workspaceId)
      throw new LibraryError('not_found', 'sessionNotFound');
    return this.sessionFromRow(row);
  }

  /**
   * `session.save`: writes one session row. A new session is created with version 1 at the top of
   * the project; an existing one needs its stored version.
   */
  saveSession(workspaceId: unknown, value: unknown): SessionWrite {
    const projectId = requireStoredId(workspaceId);
    let saved!: SessionWrite;
    this.transaction(() => {
      const workspace = this.requireWorkspace(projectId);
      const incoming = validateSession(cleanSessionForWrite(value));
      const id = String(incoming.id);
      const row = this.sessionRow(id);
      let version = 1;
      let position: number;
      if (row) {
        if (row.workspace_id !== projectId)
          throw new LibraryError('conflict', 'sessionOtherProject');
        if (row.version !== incoming.version) throw sessionConflict();
        version = row.version + 1;
        position = row.position;
      } else {
        if (workspace.deletedSessionIds?.includes(id)) {
          throw new LibraryError('conflict', 'sessionTrashed');
        }
        position = this.edgePosition(projectId, 'first') - 1;
      }
      saved = { session: this.putSession(projectId, position, version, incoming), version };
    });
    return saved;
  }

  /**
   * `session.patch`: replaces top-level keys and upserts Cozy receipts by `requestId`, in one
   * transaction and one new version. Receipts for prompts or pieces that no longer exist are
   * dropped and reported in `missing`.
   */
  patchSession(workspaceId: unknown, sessionId: unknown, patch: unknown): SessionWrite {
    const projectId = requireStoredId(workspaceId);
    const id = requireStoredId(sessionId);
    const input = objectValue(patch, 'patchMalformed');
    if (Object.keys(input).some((key) => !['version', 'set', 'receipts'].includes(key)))
      throw new LibraryError('invalid', 'patchMalformed');
    let saved!: SessionWrite;
    this.transaction(() => {
      const row = this.sessionRow(id);
      if (!row || row.workspace_id !== projectId)
        throw new LibraryError('not_found', 'sessionNotFound');
      if (input.version !== undefined && input.version !== row.version) throw sessionConflict();
      const session = this.sessionFromRow(row);
      if (input.set !== undefined) {
        const set = objectValue(input.set, 'patchMalformed');
        for (const [key, value] of Object.entries(set)) {
          if (PATCH_FORBIDDEN_KEYS.has(key)) throw new LibraryError('invalid', 'patchIdVersion');
          if (value === null) delete session[key];
          else if (value !== undefined) session[key] = value;
        }
      }
      const missing = input.receipts === undefined ? [] : applyReceipts(session, input.receipts);
      const next = validateSession(cleanSessionForWrite(session));
      const version = row.version + 1;
      saved = {
        session: this.putSession(projectId, row.position, version, next),
        version,
        missing,
      };
    });
    return saved;
  }

  trashSession(workspaceId: string, sessionId: string, version: number): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const workspace = this.requireWorkspace(workspaceId, version);
      const row = this.sessionRow(sessionId);
      if (!row || row.workspace_id !== workspaceId)
        throw new LibraryError('not_found', 'sessionNotFound');
      this.putDocument('trash', sessionId, {
        id: sessionId,
        type: 'SESSION',
        data: this.sessionFromRow(row),
        workspaceId,
        deletedAt: Date.now(),
      });
      this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
      const meta = this.bumpMeta({
        ...workspace,
        updatedAt: Date.now(),
        deletedSessionIds: [...new Set([...(workspace.deletedSessionIds ?? []), sessionId])],
      });
      saved = withSessions(meta, this.sessionsOf(workspaceId));
    });
    return saved;
  }

  // --- Trash ------------------------------------------------------------------------------

  restoreTrash(id: string): JsonRecord {
    let saved!: JsonRecord;
    this.transaction(() => {
      const item = this.readDocument('trash', requireStoredId(id));
      if (!item) throw new LibraryError('not_found', 'trashItemNotFound');
      if (item.type === 'WORKSPACE') {
        if (this.readMeta(id)) throw new LibraryError('conflict', 'projectIdExists');
        const workspace = validateWorkspace(item.data);
        // A tray restored next to a newer tray becomes an ordinary project.
        if (workspace.inbox && this.inboxId()) delete workspace.inbox;
        const meta = this.writeWorkspaceMeta({ ...workspace, version: 0 });
        let position = 0;
        for (const session of workspace.sessions as JsonRecord[]) {
          if (this.sessionRow(String(session.id)))
            throw new LibraryError('conflict', 'sessionExists');
          this.putSession(id, position++, Number(session.version) || 1, session);
        }
        saved = withSessions(meta, this.sessionsOf(id));
      } else if (item.type === 'SESSION') {
        const workspaceId = requireStoredId(item.workspaceId);
        const workspace = this.requireWorkspace(workspaceId);
        if (this.sessionRow(id)) throw new LibraryError('conflict', 'sessionExists');
        const session = validateSession(item.data);
        this.putSession(
          workspaceId,
          this.edgePosition(workspaceId, 'first') - 1,
          Number(session.version) || 1,
          session,
        );
        const meta = this.bumpMeta({
          ...workspace,
          updatedAt: Date.now(),
          deletedSessionIds: (workspace.deletedSessionIds ?? []).filter((item) => item !== id),
        });
        saved = withSessions(meta, this.sessionsOf(workspaceId));
      } else throw new LibraryError('invalid', 'notProjectOrSession');
      this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(id);
    });
    return saved;
  }

  listTrash(): JsonRecord[] {
    return this.listKind('trash');
  }

  saveTrash(value: unknown): JsonRecord {
    const item = validateTrash(value);
    this.transaction(() => this.putDocument('trash', String(item.id), item));
    return item;
  }

  deleteTrash(id: string): void {
    this.transaction(() => {
      const existing = this.readDocument('trash', requireStoredId(id));
      if (!existing) return false;
      this.db.prepare("DELETE FROM documents WHERE kind = 'trash' AND id = ?").run(id);
      return true;
    });
  }

  clearTrash(): void {
    this.transaction(() => {
      const row = this.db
        .prepare(`SELECT COUNT(*) AS n FROM documents WHERE kind = 'trash'`)
        .get() as { n: number } | undefined;
      if (Number(row?.n ?? 0) === 0) return false;
      this.db.prepare(`DELETE FROM documents WHERE kind = 'trash'`).run();
      return true;
    });
  }

  async readSettings(): Promise<JsonRecord> {
    return validatePreferences(await this.settings.get());
  }
  async saveSettings(value: unknown) {
    const preferences = validatePreferences(value);
    await this.settings.set(preferences);
    this.transaction(() => {});
    return preferences;
  }
  async patchSettings(value: unknown) {
    return this.saveSettings({ ...(await this.readSettings()), ...validatePreferences(value) });
  }
  // Only this extension's records are portable. Installation preferences stay in Studio.
  exportBackup() {
    this.db.exec('BEGIN');
    try {
      const workspaces = this.listWorkspaces();
      const trash = this.listTrash();

      const backup = {
        format: BACKUP_FORMAT,
        exportedAt: new Date().toISOString(),
        revision: this.revision(),
        workspaces,
        trash,
        ...this.shelf.exportAll(),
      };
      this.db.exec('COMMIT');
      return backup;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  importBackup(value: unknown) {
    if (
      !isRecord(value) ||
      value.format !== BACKUP_FORMAT ||
      !Array.isArray(value.workspaces) ||
      !Array.isArray(value.trash)
    )
      throw new LibraryError('invalid', 'payload', {
        detail: 'Choose a backup made by this extension.',
      });
    const input = value;
    const startingRevision = this.revision();
    const workspaces = value.workspaces.map(validateWorkspace);
    const trash = value.trash.map(validateTrash);
    this.transaction(() => {
      if (this.revision() !== startingRevision)
        throw new LibraryError('conflict', 'libraryChangedRestore');
      this.db.prepare("DELETE FROM documents WHERE kind IN ('workspace', 'trash')").run();
      this.db.prepare('DELETE FROM sessions').run();
      const ids = new Set<string>();
      for (const workspace of workspaces) {
        const id = String(workspace.id);
        if (ids.has(id)) throw new LibraryError('invalid', 'backupDuplicateIds');
        ids.add(id);
        const { sessions, ...meta } = workspace;
        meta.version = Math.max(startingRevision, Number(meta.version) || 0) + 1;
        this.putDocument('workspace', id, meta);
        let position = 0;
        for (const session of sessions as JsonRecord[]) {
          if (this.sessionRow(String(session.id)))
            throw new LibraryError('invalid', 'backupDuplicateIds');
          this.putSession(
            id,
            position++,
            Math.max(startingRevision, Number(session.version) || 0) + 1,
            session,
          );
        }
      }
      const trashIds = new Set<string>();
      for (const item of trash) {
        if (trashIds.has(String(item.id))) throw new LibraryError('invalid', 'backupDuplicateIds');
        trashIds.add(String(item.id));
        this.putDocument('trash', String(item.id), item);
      }

      this.shelf.replaceAll(input.chats, input.savedPrompts);
      this.verifyImportedCounts(workspaces, trash);
    });
    return this.exportBackup();
  }
  // --- Rows -------------------------------------------------------------------------------

  private transaction(work: () => boolean | void, bumpRevision = true): void {
    this.db.exec('BEGIN IMMEDIATE');
    let open = true;
    try {
      const revisionBefore = this.revision();
      const changed = work();
      if (bumpRevision && changed !== false && this.revision() === revisionBefore) {
        this.setMeta('revision', String(revisionBefore + 1));
      }
      this.db.exec('COMMIT');
      open = false;
    } catch (error) {
      if (open) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          /* The transaction already ended. */
        }
      }
      if (error instanceof LibraryError) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('SQLITE_BUSY') || message.includes('database is locked')) {
        throw new LibraryError('conflict', 'libraryBusy');
      }
      throw error;
    }
  }

  private verifyImportedCounts(workspaces: JsonRecord[], trash: JsonRecord[]): void {
    const sessions = workspaces.reduce(
      (total, workspace) => total + (workspace.sessions as unknown[]).length,
      0,
    );
    const counts = this.counts();
    const storedSessions = this.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as {
      n: number;
    };
    if (
      counts.workspaces !== workspaces.length ||
      counts.trash !== trash.length ||
      Number(storedSessions.n) !== sessions
    )
      throw new LibraryError('invalid', 'copyVerifyFailed');
  }

  private counts(): { workspaces: number; trash: number } {
    const documents = this.db
      .prepare(`SELECT kind, COUNT(*) AS n FROM documents GROUP BY kind`)
      .all() as { kind: string; n: number }[];
    const count = (kind: string) => Number(documents.find((row) => row.kind === kind)?.n ?? 0);
    return { workspaces: count('workspace'), trash: count('trash') };
  }

  private rows(kind: string): DocumentRow[] {
    return this.db
      .prepare('SELECT id, body FROM documents WHERE kind = ? ORDER BY id')
      .all(kind) as unknown as DocumentRow[];
  }

  private listKind(kind: string): JsonRecord[] {
    return this.rows(kind).map((row) => this.parseStored(row.body));
  }

  private readDocument(kind: string, id: string): JsonRecord | null {
    const row = this.db
      .prepare('SELECT body FROM documents WHERE kind = ? AND id = ?')
      .get(kind, id) as { body: string } | undefined;
    return row ? this.parseStored(row.body) : null;
  }

  private readMeta(id: string): WorkspaceMeta | null {
    const meta = this.readDocument('workspace', id) as WorkspaceMeta | null;
    if (meta && !Number.isInteger(meta.version))
      throw new LibraryError('invalid', 'projectCorrupt');
    return meta;
  }

  private bumpMeta(meta: WorkspaceMeta): WorkspaceMeta {
    const next = { ...meta, version: meta.version + 1 };
    if (!next.deletedSessionIds?.length) delete next.deletedSessionIds;
    this.putDocument('workspace', next.id, next);
    return next;
  }

  private inboxId(): string | null {
    for (const row of this.rows('workspace'))
      if (parseLoose(row.body)?.inbox === true) return row.id;
    return null;
  }

  private sessionRow(id: string): SessionRow | null {
    return (
      (this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as SessionRow | undefined) ??
      null
    );
  }

  private sessionRows(workspaceId: string): SessionRow[] {
    return this.db
      .prepare('SELECT * FROM sessions WHERE workspace_id = ? ORDER BY position')
      .all(workspaceId) as unknown as SessionRow[];
  }

  private sessionsOf(workspaceId: string): JsonRecord[] {
    return this.sessionRows(workspaceId).map((row) => this.sessionFromRow(row));
  }

  private sessionFromRow(row: SessionRow): JsonRecord {
    return { ...this.parseStored(row.body), version: Number(row.version) };
  }

  /** Lowest (`first`) or highest (`last`) position in a project; 0 when it has no sessions. */
  private edgePosition(workspaceId: string, edge: 'first' | 'last'): number {
    const row = this.db
      .prepare(
        `SELECT ${edge === 'first' ? 'MIN' : 'MAX'}(position) AS p FROM sessions WHERE workspace_id = ?`,
      )
      .get(workspaceId) as { p: number | null } | undefined;
    return Number(row?.p ?? 0);
  }

  private putSession(
    workspaceId: string,
    position: number,
    version: number,
    session: JsonRecord,
  ): JsonRecord {
    const stored = { ...session, version };
    this.db
      .prepare(`
      INSERT INTO sessions (id, workspace_id, position, version, body)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET workspace_id = excluded.workspace_id,
        position = excluded.position, version = excluded.version,
        body = excluded.body
    `)
      .run(String(session.id), workspaceId, position, version, JSON.stringify(stored));
    return stored;
  }

  private parseStored(body: string): JsonRecord {
    const value = parseLoose(body);
    if (!value) throw new LibraryError('invalid', 'recordCorrupt');
    return value;
  }

  private putDocument(kind: string, id: string, value: unknown): void {
    this.db
      .prepare(`
      INSERT INTO documents (kind, id, body) VALUES (?, ?, ?)
      ON CONFLICT(kind, id) DO UPDATE SET body = excluded.body
    `)
      .run(kind, id, JSON.stringify(value));
  }

  private meta(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(`
      INSERT INTO meta (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `)
      .run(key, value);
  }
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseLoose(body: string): JsonRecord | null {
  try {
    const value = JSON.parse(body) as unknown;
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function withSessions(meta: JsonRecord, sessions: JsonRecord[]): JsonRecord {
  const latest = sessions.reduce(
    (time, session) => Math.max(time, Number(session.updatedAt) || 0),
    Number(meta.updatedAt) || 0,
  );
  return { ...meta, updatedAt: latest, sessions };
}

function sessionConflict(): LibraryError {
  return new LibraryError('conflict', 'sessionChangedElsewhere');
}

/** A session on its way in: the same normalization as the stored data, before validation. */
function cleanSessionForWrite(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const session = { ...value };
  if (isRecord(session.visualAnalysis))
    session.visualAnalysis = stripRetiredVisualAnalysisFields(session.visualAnalysis);
  return session;
}

/** Upserts receipts by `requestId`. Returns the prompt or piece ids that no longer exist. */
function applyReceipts(session: JsonRecord, value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 1_000)
    throw new LibraryError('invalid', 'receiptsInvalid');
  const missing = new Set<string>();
  for (const entry of value) {
    const item = objectValue(entry, 'receiptMalformed');
    const receipt = objectValue(item.receipt, 'receiptMalformed');
    if (
      typeof receipt.requestId !== 'string' ||
      !receipt.requestId ||
      receipt.requestId.length > 200
    )
      throw new LibraryError('invalid', 'receiptNoRequestId');
    const byResult = typeof item.resultId === 'string';
    const targetId = byResult ? item.resultId : item.elementId;
    if (typeof targetId !== 'string' || (byResult && item.elementId !== undefined))
      throw new LibraryError('invalid', 'receiptNeedsTarget');
    const list = byResult ? session.results : session.elements;
    const key = byResult ? 'cozyGenerations' : 'generations';
    const target = Array.isArray(list)
      ? (list as unknown[]).find((candidate) => isRecord(candidate) && candidate.id === targetId)
      : undefined;
    if (!isRecord(target)) {
      missing.add(targetId);
      continue;
    }
    const receipts = Array.isArray(target[key]) ? (target[key] as unknown[]) : [];
    const index = receipts.findIndex(
      (existing) => isRecord(existing) && existing.requestId === receipt.requestId,
    );
    target[key] =
      index < 0
        ? [...receipts, receipt]
        : receipts.map((existing, position) => (position === index ? receipt : existing));
  }
  return [...missing];
}
function objectValue(value: unknown, reason: LibraryErrorReason): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new LibraryError('invalid', reason);
  return value as JsonRecord;
}

function requireStoredId(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new LibraryError('invalid', 'payload', { detail: 'The id is not valid.' });
  }
  return value;
}

export function openLibrary(filePath: string, settings: ExtensionServerContext['settings']) {
  const database = new Database(filePath);
  const library = new LocalLibrary(database, settings);
  try {
    library.open();
  } catch (error) {
    try {
      database.close();
    } catch {
      /* The open already failed. */
    }
    throw error;
  }
  return library;
}
