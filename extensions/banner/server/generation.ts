import type {
  ExtensionServerContext,
  ExtensionRunParticipant,
  ExtensionRunJob,
} from '@cozy-extensions/sdk';
import type { store } from './store';
import type { BannerCell } from '../shared/banner';

export function generation(ctx: ExtensionServerContext, drafts: ReturnType<typeof store>) {
  async function record(job: ExtensionRunJob) {
    if (job.runId !== 'canvas' || job.recipeId !== 'banner' || !job.dispatchId) return false;
    let changed = false;
    await drafts.update(job.workspaceId, (draft) => {
      const cell = draft.cells.find((c) => c.receipt?.requestId === job.dispatchId);
      const receipt = cell?.receipt;
      if (!cell || !receipt || (receipt.jobId && receipt.jobId !== job.id)) return draft;
      const state: NonNullable<BannerCell['receipt']>['state'] =
        job.status === 'completed' && job.catalogId
          ? 'done'
          : job.status === 'running' || job.status === 'queued'
            ? 'running'
            : job.status === 'needs_review'
              ? 'review'
              : 'failed';
      // A retry can finish after the cell has already recorded the failed attempt.
      if (receipt.state !== 'running' && !(state === 'done' && receipt.jobId === job.id))
        return draft;
      if (receipt.jobId === job.id && receipt.state === state) return draft;
      if (state === 'done') cell.imageId = job.catalogId;
      cell.receipt = { ...receipt, jobId: job.id, state };
      changed = true;
      return { ...draft };
    });
    return changed;
  }
  const runs: ExtensionRunParticipant = {
    async validateDispatch({ workspaceId, runId, params, task }) {
      const draft = await drafts.read(await drafts.workspace(workspaceId));
      const cell = draft.cells.find((_, i) => params.runItemId === 'cell-' + (i + 1));
      if (
        runId !== 'canvas' ||
        task !== 'image_generate' ||
        !cell?.prompt.trim() ||
        cell.receipt?.state !== 'running' ||
        cell.receipt.requestId !== params.dispatchId ||
        cell.receipt.jobId
      )
        return 'Select the current cell and start a new request.';
      return null;
    },
    async onJobsAccepted(jobs) {
      for (const job of jobs) await record(job);
    },
    onJobSettled: record,
  };
  async function read(workspaceId: string) {
    const draft = await drafts.read(workspaceId);
    const pending = draft.cells.find((c) => c.receipt?.state === 'running')?.receipt;
    if (!pending) return draft;
    let after: string | undefined;
    do {
      const page = await ctx.jobs.list({ workspaceId, recipeId: 'banner', runId: 'canvas', after });
      const job = page.jobs.find((j) => j.dispatchId === pending.requestId);
      if (job) {
        await record(job);
        return drafts.read(workspaceId);
      }
      after = page.next ?? undefined;
    } while (after);
    return draft;
  }
  return { read, runs };
}
