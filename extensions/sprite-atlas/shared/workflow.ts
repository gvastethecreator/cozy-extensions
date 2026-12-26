import type { ExtensionWorkflowDefinition, WorkflowBuildInput } from '@cozy-extensions/sdk';
import { createRowPrompt, createSpriteAtlasContract, motionInstruction, type SpriteAtlasContract } from './contract';
export const RECIPE_ID = 'sprite-atlas';
function directive(label: string, value: string) {
  return { label, value };
}
const SPRITE_ATLAS_FRAME_MEANING = {
  temporal: 'Frames are consecutive moments of one motion, in time order.',
  tiles: 'Frames are separate tiles that share projection, scale, and matching edges.',
  variants: 'Frames are separate variants. Do not imply motion between them.',
  items: 'Frames are separate items. Do not imply motion between them.',
} as const;

function describeSpriteAtlasRow(row: {
  id: string;
  frames: number;
  loop: boolean;
  action: string;
}) {
  const action = row.action ? `: ${row.action}` : '';
  return `${row.id}${action} (${row.frames} frames, ${row.loop ? 'loops back to frame 1' : 'plays once'})`;
}

// Studio resolves legacy defaults and the user's explicit choice before either call.
export function atlasForOutput(
  params: Record<string, unknown>,
  background: WorkflowBuildInput['outputBackground'],
) {
  if (!background) return createSpriteAtlasContract(params);
  return createSpriteAtlasContract({
    ...params,
    transparent: background !== 'auto',
    backgroundRemoval: background === 'opaque' ? 'chroma' : 'alpha',
  });
}

function buildSpriteAtlasDirectives(contract: SpriteAtlasContract, rowId: unknown) {
  const row = rowId ? contract.rows.find((item) => item.id === rowId) : undefined;
  const cellAspect = `${contract.cell.width}:${contract.cell.height}`;

  return [
    {
      title: 'Objective',
      directives: [
        directive(
          'Goal',
          row
            ? `One horizontal strip of exactly ${row.frames} equal frames for the "${row.id}" row, side by side from left to right. Each frame has a ${cellAspect} shape. No gaps, extra rows, or labels.`
            : `Sprite atlas rows for ${contract.presetId}. Each row is one horizontal strip of equal ${cellAspect} frames.`,
        ),
        directive('Frame Meaning', SPRITE_ATLAS_FRAME_MEANING[contract.frameSemantics]),
        directive(
          'Consistency',
          'Keep the same identity, scale, baseline, outline weight, and palette in every frame. Keep each frame upright and inside its slot with a small margin.',
        ),
        directive('Rules', 'No text, labels, guide marks, watermarks, or merged atlas pages.'),
      ],
    },
    {
      title: 'Atlas Contract',
      directives: [
        directive('Asset Kind', contract.assetKind),
        directive('Camera', contract.camera),
        directive('Style', contract.customStyle || contract.stylePreset),
        directive('Row', row ? describeSpriteAtlasRow(row) : ''),
        ...(row?.motionPreset
          ? [directive('Playback', motionInstruction(row, contract.camera))]
          : []),
        directive(
          'Rows',
          row
            ? ''
            : contract.rows.length > 0
              ? contract.rows.map(describeSpriteAtlasRow).join('; ')
              : 'Custom rows required before generation.',
        ),
      ],
    },
    {
      title: 'Background',
      directives: [
        directive(
          'Background',
          !contract.transparent
            ? 'Keep the background the prompt or preset asks for.'
            : contract.backgroundRemoval === 'chroma'
              ? `Flat ${contract.chromaKey} key color. This is a key color for a later import, not transparent pixels.`
              : 'Native transparency. Do not paint a green, blue, cyan, or magenta backdrop.',
        ),
      ],
    },
  ];
}

export const buildSpec: ExtensionWorkflowDefinition['buildSpec'] = ({
  task,
  prompt,
  params,
  negativePrompt,
  references,
  outputBackground,
}) => {
  const contract = atlasForOutput(params, outputBackground);
  const rowId = params.rowId;
  const strip = contract.rows.find((r) => r.id === rowId);
  return {
    ...(strip && {
      dimensions: { width: strip.frames * contract.cell.width, height: contract.cell.height },
    }),
    task: task ?? 'sprite_sheet',
    prompt: params.composeRow && strip && typeof params.runId === 'string'
      ? createRowPrompt(params.runId, contract, strip, prompt)
      : prompt,
    negativePrompt,
    directives: {
      protocol: 'recipe-provider-directives/v1',
      recipeId: RECIPE_ID,
      title: 'Sprite Atlas',
      sections: buildSpriteAtlasDirectives(contract, rowId).map(({ title, directives }) => ({
        title,
        directives: directives.filter(({ value }) => value.trim()),
      })),
    },
    references: references.map((_, i) => ({
      role: 'reference',
      instruction:
        i === 0
          ? 'Identity anchor: match this character or asset in every frame.'
          : 'Extra identity reference for the same character or asset.',
    })),
    quality: {
      style: contract.customStyle || contract.stylePreset,
      color: contract.backgroundRemoval === 'chroma' ? contract.chromaKey : undefined,
      materials: contract.assetKind,
      constraints: [
        typeof rowId === 'string' && rowId
          ? `Generate only the ${rowId} row strip.`
          : `Generate one row strip per state for ${contract.presetId}.`,
      ],
      negative: [
        'labels',
        'watermarks',
        'guide marks',
        ...(contract.transparent ? ['scene background'] : []),
        'cropped sprites',
      ],
    },
  };
};
