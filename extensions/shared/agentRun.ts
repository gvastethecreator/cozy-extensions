import { ToolError, type ExtensionRunJob, type RunOperation, type RunStep } from '@cozy-extensions/sdk';

// Invoke the same local handlers as the editor. No agent-supplied route or provider call.
export function editorAction(handle: (request: Request) => Promise<Response>, input: RunOperation) {
  return async (
    action: '' | 'reconcile' | 'attach-frame' | 'import-row' | 'compose' | 'export-gif',
    body: object = {},
  ) => {
    const url = new URL('https://extension.invalid/runs');
    if (action) {
      if (!input.runId || !/^[a-zA-Z0-9_-]+$/.test(input.runId))
        throw new ToolError('invalid_run', 'Choose a saved run.', 400);
      url.pathname += '/' + input.runId + '/' + action;
    }
    url.searchParams.set('workspaceId', input.workspaceId);
    const response = await handle(new Request(url, { method: 'POST', body: JSON.stringify(body) }));
    if (!response.ok) throw new ToolError('run_failed', 'The editor refused this operation.', 409);
    return (await response.json()) as { id?: string; file?: string; jobId?: string | null };
  };
}

export function stepState(
  step: RunStep,
  item: {
    catalogImageId?: string | null;
    dispatch?: { jobIds: string[] } | null;
    blocked?: { userMessage: string } | null;
  },
  done: boolean,
  jobs: ExtensionRunJob[],
): RunStep {
  const current = jobs.filter((job) => item.dispatch?.jobIds.includes(job.id));
  // A job can finish between the editor's reconciliation and this read. Do not
  // offer another paid dispatch while the completed image is being imported.
  const waiting = current.some(
    (j) => j.status === 'queued' || j.status === 'running' || (j.status === 'completed' && !done && !item.blocked),
  );
  const review = current.some((j) => j.status === 'needs_review');
  const failed = current.find((j) => j.status === 'failed' || j.status === 'cancelled');
  return {
    ...step,
    jobIds: current.map((j) => j.id),
    catalogId: done ? item.catalogImageId : null,
    state: review ? 'review' : waiting ? 'running' : done ? 'done' : item.blocked || failed ? 'failed' : 'pending',
    ...(!done &&
      (failed || item.blocked) && { error: failed?.error || item.blocked?.userMessage || 'Job cancelled.' }),
  };
}
