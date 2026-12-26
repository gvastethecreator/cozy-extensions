import { defineWorkflow } from '@cozy-extensions/sdk';

export function parseSpritesheetGrid(grid: string) {
  if (grid.includes('Strip')) return { gridCols: 6, gridRows: 1 };

  const [rawCols, rawRows] = grid.split('x').map((value) => Number(value));
  const gridCols = Number.isFinite(rawCols) && rawCols > 0 ? rawCols : 2;
  const gridRows = Number.isFinite(rawRows) && rawRows > 0 ? rawRows : 2;
  return { gridCols, gridRows };
}

export function getSpritesheetDividerState(dividers: string) {
  const hasDividers = dividers !== 'No Dividers';
  const dividerColor = dividers.split(' ')[0].toUpperCase();
  return {
    hasDividers,
    dividerColor,
    cellSeparation: hasDividers ? `VISIBLE_${dividerColor}_LINES` : 'NO_VISIBLE_SEPARATION',
  };
}

export function getSpritesheetBackgroundDirective(background: string, customColor: string) {
  if (background.toLowerCase() === 'preserve') return 'PRESERVE_SOURCE_UNLESS_REQUESTED_OTHERWISE';
  if (background.toLowerCase() === 'transparent')
    return 'NATIVE_TRANSPARENT_ALPHA_NO_PAINTED_CHECKERBOARD';
  if (background.includes('Green')) {
    return 'SOLID_GREEN_#00FF00. This is a key color for a later import, not transparent pixels.';
  }
  if (background === 'Custom') return `SOLID_COLOR_${customColor.toUpperCase()}`;
  if (background === 'Black') return 'SOLID_BLACK';
  return background.toUpperCase();
}

/** Cell prompts inside the current grid, in reading order. */
export function createSpritesheetCellDirectives(cellPrompts: Record<string, unknown>, totalCells: number) {
  return Object.entries(cellPrompts)
    .map(([index, prompt]) => ({ index: Number(index), prompt }))
    .filter(
      (entry): entry is { index: number; prompt: string } =>
        Number.isInteger(entry.index) &&
        entry.index >= 0 &&
        entry.index < totalCells &&
        typeof entry.prompt === 'string' &&
        entry.prompt.trim() !== '',
    )
    .sort((left, right) => left.index - right.index)
    .map(({ index, prompt }) => `Cell ${index + 1}: ${prompt.trim()}`);
}

const directive = (label: string, value: string) => ({ label, value });

export function needsSource(params: Record<string, unknown>, references: number) {
  return !references && (params.view === 'Match Source' || params.style === 'Preserve Style');
}

export const spritesheet = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, task, references, outputBackground }) {
    const { grid, view, style, dividers, customColor, background, cellPrompts } = params as {
      grid: string;
      view: string;
      style: string;
      dividers: string;
      customColor: string;
      background: string;
      cellPrompts: Record<string, string>;
    };
    const hasReference = references.length > 0;
    if (needsSource(params, references.length))
      throw new Error('Add a source image, or choose From prompt.');
    const { gridCols, gridRows } = parseSpritesheetGrid(grid);
    const { hasDividers, dividerColor } = getSpritesheetDividerState(dividers);
    const totalCells = gridCols * gridRows;
    const cellDirectives = createSpritesheetCellDirectives(cellPrompts, totalCells);
    const fill = outputBackground === 'transparent' ? 'transparent' : background;
    const sections = [
      {
        title: 'Objective',
        directives: [
          directive(
            'Goal',
            `One sprite sheet image: a grid of ${gridCols} columns by ${gridRows} rows, ${totalCells} equal cells, read left to right, top to bottom.`,
          ),
          directive(
            'Consistency',
            'The same character or asset in every cell, at the same scale, facing, and baseline, centered in its cell.',
          ),
          directive(
            'Rules',
            'No text, labels, cell numbers, or watermarks. Nothing crosses a cell edge.',
          ),
        ],
      },
      {
        title: 'Grid Layout',
        directives: [
          directive(
            'Cell Separation',
            hasDividers
              ? `Thin ${dividerColor.toLowerCase()} divider lines between cells.`
              : 'No grid lines. Leave clear empty space between cells.',
          ),
        ],
      },
      {
        title: 'Visual Style',
        directives: [
          directive(
            'Perspective',
            view !== 'Match Source'
              ? view
              : hasReference
                ? 'Match the reference image.'
                : 'Pick one camera angle that suits the subject and keep it in every cell.',
          ),
          directive(
            'Rendering',
            style !== 'Preserve Style'
              ? style
              : hasReference
                ? 'Match the reference image style.'
                : 'Pick one style that suits the prompt and keep it in every cell.',
          ),
          directive('Background', getSpritesheetBackgroundDirective(fill, customColor)),
        ],
      },
      {
        title: 'Cells',
        directives: [
          directive(
            'Cell Prompts',
            cellDirectives.length > 0
              ? cellDirectives.join('; ')
              : 'Fill the cells in order with readable poses or animation states.',
          ),
        ],
      },
    ];
    return {
      task: task ?? 'sprite_sheet',
      prompt,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'spritesheet',
        title: 'Sprite Sheet',
        sections,
      },
      references: references.map(() => ({
        role: 'reference',
        instruction: 'Identity reference for the character or asset in every cell. Do not copy its background or framing.',
      })),
    };
  },
});
