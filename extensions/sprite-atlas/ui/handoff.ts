import {
  createSpriteAtlasContractParams,
  createRowPrompt,
  requiresIdleAnchor,
  type SpriteAtlasRunView as Run,
} from '../shared/contract';

export function identityAnchor(run: Run, rowId: string) {
  if (!requiresIdleAnchor(run.contract, rowId)) return null;
  if (!run.anchor) return false;
  const { rowId: anchorId, sha256 } = run.anchor;
  const source = run.rows.find((r) => r.id === anchorId);
  return source?.hasStrip && source.sourceSha256 === sha256 ? source.catalogImageId || false : false;
}

// A later row can be reviewed before its identity anchor is ready.
export function rowInput(run: Run, row: Run['rows'][number], text: string) {
  const base = run.basePrompt || run.title;
  const composeRow = run.basePrompt !== undefined && text === createRowPrompt(run.id, run.contract, row, base);
  return { prompt: composeRow ? base : text, composeRow };
}

export function prepareRow(run: Run, rowId: string, prompt: string, variants: number) {
  const row = run.rows.find((r) => r.id === rowId);
  const anchor = identityAnchor(run, rowId);
  if (!row || row.status === 'generating' || anchor === false || !prompt.trim()) return null;
  // A prepared run owns its matte even if the next draft uses a different one.
  const alpha = run.contract.transparent && run.contract.backgroundRemoval !== 'chroma';
  const outputBackground: 'transparent' | 'workflow' = alpha ? 'transparent' : 'workflow';
  const input = rowInput(run, row, prompt);
  return {
    runId: run.id,
    outputBackground,
    prompt: input.prompt,
    variants,
    referenceImageIds: anchor ? [anchor] : [],
    params: {
      ...createSpriteAtlasContractParams(run.contract),
      ...(input.composeRow && { composeRow: true }),
      runId: run.id,
      rowId,
      runItemId: rowId,
      dispatchId: crypto.randomUUID(),
      aspectRatio: '21:9',
      background: alpha ? 'transparent' : run.contract.transparent ? 'opaque' : 'preserve',
    },
  };
}

export function canCompose(run: Run) {
  return (
    !!run.rows.length &&
    run.rows.every((row) => row.hasStrip && (row.status === 'raw_imported' || row.status === 'extracted'))
  );
}

export function canReview(run: Run) {
  return (
    run.hasAtlas && ['composed', 'qa_passed'].includes(run.status) && run.visualReview.status !== 'accepted'
  );
}
