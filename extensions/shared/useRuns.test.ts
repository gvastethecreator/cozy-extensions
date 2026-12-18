import { expect, test } from 'bun:test';
import { mergeRuns } from './runList';

type Row = { id: string; updatedAt: string; workspaceId?: string };
const row = (id: string, updatedAt: string): Row => ({ id, updatedAt, workspaceId: 'example' });

test('an authoritative list prunes deleted runs without rewinding a newer detail read', () => {
  const current = [row('deleted', '2026-01-04'), row('kept', '2026-01-03')];
  const incoming = [row('kept', '2026-01-02'), row('other', '2026-01-01')];

  expect(mergeRuns(current, incoming, { replace: true })).toEqual([
    row('kept', '2026-01-03'),
    row('other', '2026-01-01'),
  ]);
});

test('a detail read still merges one run without deleting the rest of the list', () => {
  expect(mergeRuns([row('one', '2026-01-02')], [row('two', '2026-01-03')])).toEqual([
    row('two', '2026-01-03'),
    row('one', '2026-01-02'),
  ]);
});

test('an authoritative list keeps the selected run and newer detail writes', () => {
  const selected = row('selected', '2026-01-04');
  const current = [selected, row('new', '2026-01-03'), row('deleted', '2026-01-02')];
  expect(
    mergeRuns(current, [], {
      replace: true,
      selectedId: selected.id,
      keepMissing: (run) => run.id === 'new',
    }),
  ).toEqual([selected, row('new', '2026-01-03')]);
});
