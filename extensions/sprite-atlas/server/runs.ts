import type {
  ExtensionServerContext,
  ExtensionRunJob as Job,
  ExtensionRunParticipant,
} from '@cozy-extensions/sdk';
import { RECIPE_ID } from '../shared/workflow';
import { createSpriteAtlasContractParams, requiresIdleAnchor } from '../shared/contract';
import { ToolError } from '@cozy-extensions/sdk';
import { supported, type rowFiles } from './rows';
import { check, imported, now, type RecordOfRun as Run, type StoredRow as Row, type Store } from './store';

function pending(job: { status: string }) {
  return job.status === 'running' || job.status === 'queued';
}
function block(row: Row, reasonKind: NonNullable<Row['blocked']>['reasonKind'], userMessage: string) {
  row.status = 'blocked';
  row.updatedAt = now();
  row.blocked = {
    status: 'blocked',
    reasonKind,
    userMessage,
    suggestion: 'Retry the row or attach a matching Library image.',
  };
}
function watchRows(run: Run) {
  const previous = run.rows.map((f) => [f.status, f.rawPath]);
  return () => run.rows.some((f, i) => f.status !== previous[i][0] || f.rawPath !== previous[i][1]);
}
function startReplacement(run: Run, row: Row, nextJobId: string) {
  if (imported(row)) {
    const { rawPath, sourceSha256, normalization, catalogImageId, jobId } = row;
    const anchor = run.anchor?.rowId === row.id ? run.anchor : null;
    row.dispatch!.previousStrip = { rawPath, sourceSha256, normalization, catalogImageId, jobId, anchor };
  }
  if (run.anchor?.rowId === row.id) run.anchor = null;
  row.jobId = nextJobId;
  row.rawPath = null;
  row.sourceSha256 = null;
  row.normalization = null;
  row.catalogImageId = null;
  row.status = 'generating';
  row.blocked = null;
}

function record(run: Run, job: Job) {
  const row = run.rows.find((f) => f.id === job.runItemId);
  const key = job.dispatchId;
  if (
    job.recipeId !== RECIPE_ID ||
    job.runId !== run.id ||
    job.workspaceId !== run.workspaceId ||
    !row ||
    !key ||
    run.superseded?.includes(key)
  )
    return false;
  if (run.rows.some((other) => other !== row && other.dispatch?.dispatchId === key)) return false;
  const current = row.dispatch;
  if (current?.dispatchId !== key) {
    if (current?.dispatchId) (run.superseded ??= []).push(current.dispatchId);
    row.dispatch = {
      dispatchId: key, jobIds: [], jobs: [], dispatchedAt: now(), previousStrip: current?.previousStrip,
    };
    startReplacement(run, row, job.id);
  }
  const dispatch = row.dispatch!;
  const links = (dispatch.jobs ??= []);
  const previous = links.find((j) => j.id === job.id);
  if (
    previous &&
    ((previous.attempt ?? 0) > job.attempt ||
      (previous.attempt === job.attempt &&
        ((!pending(previous) && pending(job)) ||
          (previous.status === job.status && previous.catalogId === job.catalogId))))
  )
    return false;
  // A retry of a failed batch can arrive after its old strip was restored.
  if (imported(row) && !dispatch.jobIds.includes(row.jobId ?? '') && (pending(job) || job.status === 'completed'))
    startReplacement(run, row, job.id);
  const link = { id: job.id, status: job.status, catalogId: job.catalogId, attempt: job.attempt };
  if (previous) Object.assign(previous, link);
  else {
    dispatch.jobIds.push(job.id);
    links.push(link);
  }
  row.updatedAt = now();
  if (pending(job) && row.status === 'blocked') {
    row.status = 'generating';
    row.blocked = null;
  }
  return true;
}

export function runService(ctx: ExtensionServerContext, store: Store, files: ReturnType<typeof rowFiles>) {
  // Run writes and the host's one-at-a-time image processor share one queue.
  let tail = Promise.resolve();
  function edit<T>(fn: () => Promise<T>) {
    const next = tail.then(fn);
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  async function jobs(run: Run) {
    const all: Job[] = [];
    let after: string | undefined;
    do {
      const page = await ctx.jobs.list({
        recipeId: RECIPE_ID,
        workspaceId: run.workspaceId,
        runId: run.id,
        after,
      });
      all.push(
        ...page.jobs.filter(
          (job) => job.recipeId === RECIPE_ID && job.workspaceId === run.workspaceId && job.runId === run.id,
        ),
      );
      after = page.next ?? undefined;
    } while (after);
    return all;
  }
  async function settle(run: Run, row: Row, job: Job) {
    if (
      job.recipeId !== RECIPE_ID ||
      job.runId !== run.id ||
      job.workspaceId !== run.workspaceId ||
      job.runItemId !== row.id ||
      !job.dispatchId ||
      row.dispatch?.dispatchId !== job.dispatchId ||
      !row.dispatch.jobIds.includes(job.id)
    )
      return false;
    if ((row.dispatch.jobs?.find((j) => j.id === job.id)?.attempt ?? 0) > job.attempt) return false;
    const changed = record(run, job);
    if (imported(row) || pending(job)) return changed;
    if (job.status === 'completed' && job.catalogId) {
      if (!changed && row.blocked?.reasonKind === 'geometry_mismatch' && row.catalogImageId === job.catalogId)
        return false;
      const image = await ctx.catalog.image(job.catalogId);
      if (image?.workspaceId === run.workspaceId && supported(image.mimeType)) {
        try {
          await files.attach(run, row, job.catalogId);
          delete row.dispatch.previousStrip;
          return true;
        } catch (error) {
          if (!row.dispatch.previousStrip) {
            if (error instanceof ToolError && error.code === 'geometry_mismatch') {
              row.catalogImageId = job.catalogId;
              block(row, 'geometry_mismatch', error.message);
            } else block(row, 'no_image_returned', 'Could not import this row. Check it and sync again.');
            return true;
          }
        }
      }
    }
    if (row.dispatch.jobs?.some(pending)) return changed;
    if (row.dispatch.previousStrip) {
      const { anchor, ...strip } = row.dispatch.previousStrip;
      Object.assign(row, strip, { status: 'raw_imported', blocked: null, updatedAt: now() });
      if (anchor) run.anchor = anchor;
      delete row.dispatch.previousStrip;
      return true;
    }
    if (row.status === 'blocked') return changed;
    block(
      row,
      job.status === 'completed' ? 'no_image_returned' : 'runner_failed',
      'No variant returned a usable row.',
    );
    return true;
  }
  async function reconcile(run: Run) {
    const current = await jobs(run);
    const invalidated = watchRows(run);
    let changed = false;
    // Recover an unacknowledged handoff only if its identity is unambiguous. Job ids have no time order.
    for (const row of run.rows) {
      const matching = current.filter(
        (j) => j.runItemId === row.id && j.dispatchId && !run.superseded?.includes(j.dispatchId),
      );
      if (
        !row.dispatch?.dispatchId &&
        !imported(row) &&
        new Set(matching.map((j) => j.dispatchId)).size === 1
      )
        for (const job of matching) changed = record(run, job) || changed;
      const byId = new Map(matching.map((job) => [job.id, job]));
      for (const id of row.dispatch?.jobIds ?? []) {
        const job = byId.get(id);
        if (job) changed = (await settle(run, row, job)) || changed;
      }
    }
    if (changed) await store.save(run, invalidated());
  }
  const runs: ExtensionRunParticipant = {
    async validateDispatch({ workspaceId, runId, params, task }) {
      try {
        const run = await store.load(runId, workspaceId);
        const row = run.rows.find((f) => f.id === params.runItemId);

        check(
          row &&
            row.id === params.rowId &&
            typeof params.dispatchId === 'string' &&
            /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(params.dispatchId) &&
            !run.superseded?.includes(params.dispatchId) &&
            !run.rows.some((other) => other !== row && other.dispatch?.dispatchId === params.dispatchId) &&
            task === 'sprite_sheet',
        );
        const stored = createSpriteAtlasContractParams(run.contract);
        if (!stored.motionByRow) check(params.motionByRow === undefined);
        for (const [key, value] of Object.entries(stored))
          check(JSON.stringify(params[key]) === JSON.stringify(value));
        if (requiresIdleAnchor(run.contract, row.id)) {
          const anchor = run.rows.find((r) => r.id === run.anchor?.rowId);
          check(
            anchor &&
              imported(anchor) &&
              anchor.sourceSha256 === run.anchor?.sha256 &&
              anchor.catalogImageId &&
              (await ctx.catalog.image(anchor.catalogImageId))?.workspaceId === workspaceId,
          );
        }
        return null;
      } catch {
        return 'Open the atlas and check the selected row and its references.';
      }
    },
    onJobsAccepted: (accepted) =>
      edit(async () => {
        const first = accepted[0];
        if (!first) return;
        const run = await store.load(first.runId, first.workspaceId);
        const invalidated = watchRows(run);
        let changed = false;
        for (const job of accepted) {
          check(job.runId === run.id && job.workspaceId === run.workspaceId);
          changed = record(run, job) || changed;
        }
        if (changed) await store.save(run, invalidated());
      }),
    onJobSettled: (job) =>
      edit(async () => {
        const run = await store.load(job.runId, job.workspaceId);
        const row = run.rows.find((f) => f.id === job.runItemId);
        if (!row) return false;
        const invalidated = watchRows(run);
        if (!(await settle(run, row, job))) return false;
        await store.save(run, invalidated());
        return true;
      }),
  };
  return { edit, jobs, reconcile, runs };
}
