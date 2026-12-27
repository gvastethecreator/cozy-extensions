// List and detail reads can complete in either order. Keep one record per run so a
// delayed list cannot remove a new sequence or rewind the selected item's state.
export type RecordOfRun = { id: string; updatedAt: string; workspaceId?: string };

// List responses can arrive late, even after a clock adjustment or two saves in one millisecond.
export function nextRunUpdate(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

export function mergeRuns<Run extends RecordOfRun>(
  current: Run[],
  incoming: Run[],
  options: { replace?: boolean; selectedId?: string; keepMissing?: (run: Run) => boolean } = {},
) {
  const byId = options.replace ? new Map<string, Run>() : new Map(current.map((run) => [run.id, run]));
  const incomingIds = new Set(incoming.map((run) => run.id));
  for (const row of incoming) {
    const prior = byId.get(row.id) ?? (options.replace ? current.find((run) => run.id === row.id) : undefined);
    if (!prior || prior.updatedAt <= row.updatedAt) byId.set(row.id, row);
    else byId.set(row.id, prior);
  }
  if (options.replace)
    for (const row of current)
      if (!incomingIds.has(row.id) && (row.id === options.selectedId || options.keepMissing?.(row)))
        byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
