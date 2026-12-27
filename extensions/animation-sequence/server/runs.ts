import type {
  ExtensionServerContext,
  ExtensionRunJob as Job,
  ExtensionRunParticipant,
} from '@cozy-extensions/sdk';
import { RECIPE_ID } from '../shared/workflow';
import type { AnimationSequenceFrameState as Frame } from '../shared/contract';
import { block, supported, type frameFiles } from './frames';
import { check, now, type RecordOfRun as Run, type Store } from './store';

function pending(job: { status: string }) {
  return job.status === 'running' || job.status === 'queued';
}
function generated(frame?: Frame) {
  return frame?.catalogImageId && (frame.status === 'generated' || frame.status === 'correcting');
}
function watchFrames(run: Run) {
  const previous = run.frames.map((f) => [f.status, f.framePath]);
  return () => run.frames.some((f, i) => f.status !== previous[i][0] || f.framePath !== previous[i][1]);
}
// Replacing a frame retires its dispatch for the entire run.
function availableDispatch(run: Run, frame: Frame, key: string) {
  return !run.superseded?.includes(key) &&
    !run.frames.some((other) => other !== frame && other.dispatch?.dispatchId === key);
}

function record(run: Run, job: Job) {
  const frame = run.frames.find((f) => f.id === job.runItemId);
  const key = job.dispatchId;
  if (!frame || !key || !availableDispatch(run, frame, key)) return false;
  const current = frame.dispatch;
  if (current?.dispatchId !== key) {
    if (current?.dispatchId) (run.superseded ??= []).push(current.dispatchId);
    frame.dispatch = { dispatchId: key, jobIds: [], jobs: [], dispatchedAt: now() };
    frame.jobId = job.id;
    frame.status = job.correctionMode ? 'correcting' : 'generating';
    frame.blocked = null;
  }
  const dispatch = frame.dispatch!;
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
  const link = { id: job.id, status: job.status, catalogId: job.catalogId, attempt: job.attempt };
  if (previous) Object.assign(previous, link);
  else {
    dispatch.jobIds.push(job.id);
    links.push(link);
  }
  frame.updatedAt = now();
  if (pending(job) && frame.status === 'blocked') {
    frame.status = job.correctionMode ? 'correcting' : 'generating';
    frame.blocked = null;
  }
  return true;
}

export function runService(ctx: ExtensionServerContext, store: Store, files: ReturnType<typeof frameFiles>) {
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
      all.push(...page.jobs);
      after = page.next ?? undefined;
    } while (after);
    return all;
  }
  async function settle(run: Run, frame: Frame, job: Job) {
    if (
      !job.dispatchId ||
      frame.dispatch?.dispatchId !== job.dispatchId ||
      !frame.dispatch.jobIds.includes(job.id)
    )
      return false;
    if ((frame.dispatch.jobs?.find((j) => j.id === job.id)?.attempt ?? 0) > job.attempt) return false;
    const changed = record(run, job);
    if (frame.status === 'generated' || pending(job)) return changed;
    if (job.status === 'completed' && job.catalogId) {
      if (
        !changed &&
        frame.blocked?.reasonKind === 'geometry_mismatch' &&
        frame.catalogImageId === job.catalogId
      )
        return false;
      const image = await ctx.catalog.image(job.catalogId);
      if (image?.workspaceId === run.workspaceId && supported(image.mimeType)) {
        await files.attach(run, frame, job.catalogId);
        return true;
      }
    }
    if (frame.dispatch.jobs?.some(pending) || frame.status === 'blocked') return changed;
    block(
      frame,
      job.status === 'completed' ? 'no_image_returned' : 'runner_failed',
      'No variant returned a usable frame.',
    );
    return true;
  }
  async function reconcile(run: Run) {
    const current = await jobs(run);
    const invalidated = watchFrames(run);
    let changed = false;
    // Recover an unacknowledged handoff only if its identity is unambiguous. Job ids have no time order.
    for (const frame of run.frames) {
      const matching = current.filter(
        (j) => j.runItemId === frame.id && j.dispatchId && !run.superseded?.includes(j.dispatchId),
      );
      if (
        !frame.dispatch?.dispatchId &&
        frame.status !== 'generated' &&
        new Set(matching.map((j) => j.dispatchId)).size === 1
      )
        for (const job of matching) changed = record(run, job) || changed;
      const byId = new Map(matching.map((job) => [job.id, job]));
      for (const id of frame.dispatch?.jobIds ?? []) {
        const job = byId.get(id);
        if (job) changed = (await settle(run, frame, job)) || changed;
      }
    }
    if (changed) await store.save(run, invalidated());
  }
  const runs: ExtensionRunParticipant = {
    async validateDispatch({ workspaceId, runId, params, task }) {
      try {
        const run = await store.load(runId, workspaceId);
        const frame = run.frames.find((f) => f.id === params.runItemId);
        const correcting = params.correctionMode === true;
        check(
          frame &&
            frame.id === params.frameId &&
            frame.index === params.frameIndex &&
            typeof params.dispatchId === 'string' &&
            /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(params.dispatchId) &&
            availableDispatch(run, frame, params.dispatchId) &&
            run.contract.motionPreset === params.motionPreset &&
            run.contract.motionView === params.motionView &&
            run.contract.variantsPerFrame === params.outputCount &&
            run.contract.aspectRatio === params.aspectRatio &&
            run.contract.imageSize === params.imageSize &&
            task === (correcting ? 'image_edit' : 'image_generate'),
        );
        const target = run.framePlan.frames[frame.index];
        const needed = run.framePlan.frames
          .filter(
            (f) => target.referenceFrameIds.includes(f.id) && f.generationOrder < target.generationOrder,
          )
          .map((f) => run.frames[f.index]);
        if (correcting) needed.push(frame);
        for (const ref of needed)
          check(
            generated(ref) && (await ctx.catalog.image(ref.catalogImageId!))?.workspaceId === workspaceId,
          );
        return null;
      } catch {
        return 'Open the sequence and check the selected frame and its references.';
      }
    },
    onJobsAccepted: (accepted) =>
      edit(async () => {
        const first = accepted[0];
        if (!first) return;
        const run = await store.load(first.runId, first.workspaceId);
        const invalidated = watchFrames(run);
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
        const frame = run.frames.find((f) => f.id === job.runItemId);
        if (!frame) return false;
        const prior = frame.status;
        if (!(await settle(run, frame, job))) return false;
        await store.save(run, prior !== 'generated');
        return true;
      }),
  };
  return { edit, jobs, reconcile, runs };
}
