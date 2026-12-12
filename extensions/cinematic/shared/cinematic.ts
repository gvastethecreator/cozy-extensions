import { defineWorkflow } from '@cozy-extensions/sdk';

export function createCinematicLayoutInstruction(frames: number, rows: number, cols: number) {
  const layoutDescription = `${rows} rows by ${cols} columns`;
  if (frames === 3) return `Create a cinematic triptych (${layoutDescription}).`;
  if (frames === 6) return `Create a 6-frame storyboard grid (${layoutDescription}).`;
  return `Create a ${frames}-frame storyboard contact sheet (${layoutDescription}).`;
}

/** Shot picks for visible panels only, in panel order. */
export function createCinematicFrameDirectives(frameShots: Record<string, unknown>, frames: number) {
  return Object.entries(frameShots)
    .map(([index, shot]) => ({ index: Number(index), shot }))
    .filter(
      (entry): entry is { index: number; shot: string } =>
        Number.isInteger(entry.index) &&
        entry.index >= 0 &&
        entry.index < frames &&
        typeof entry.shot === 'string' &&
        entry.shot !== 'Auto',
    )
    .sort((left, right) => left.index - right.index)
    .map(({ index, shot }) => `Frame ${index + 1}: ${shot} Shot`);
}

function describePanelAspect(sheetAspect: string, rows: number, cols: number) {
  const [width, height] = sheetAspect.split(':').map(Number);
  if (!width || !height) return '';
  const ratio = ((width / height) * rows) / cols;
  if (Math.abs(ratio - 1) < 0.05) return 'Each panel is about square.';
  return ratio > 1
    ? `Each panel is about ${ratio.toFixed(2)}:1 (landscape).`
    : `Each panel is about 1:${(1 / ratio).toFixed(2)} (portrait).`;
}

function chosenOption(params: Record<string, unknown>, key: string) {
  const value = String(params[key]);
  return value === 'Auto-Detect' || value === 'Auto' ? '' : value;
}

const directive = (label: string, value: string) => ({ label, value });

export const cinematic = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, task, references }) {
    const frames = Number(params.frames);
    const rows = Math.max(1, Number(params.rows));
    const cols = Math.max(1, Number(params.cols));
    const frameDirectives = createCinematicFrameDirectives(params.frameShots as Record<string, string>, frames);
    const sheetAspect = String(params.aspectRatio || '1:1');
    const sections = [
      {
        title: 'Objective',
        directives: [
          directive(
            'Goal',
            `One single image laid out as a storyboard of ${frames} panels in ${rows} rows by ${cols} columns, read left to right, top to bottom.`,
          ),
          directive(
            'Story',
            'The panels show one short beat in order: setup, action, reaction. Keep the same cast, wardrobe, setting, and light direction in every panel.',
          ),
          directive(
            'Rules',
            'Thin, even gutters between panels. No captions, panel numbers, speech bubbles, UI, or watermarks.',
          ),
        ],
      },
      {
        title: 'Storyboard Layout',
        directives: [
          directive('Layout Instruction', createCinematicLayoutInstruction(frames, rows, cols)),
          directive('Sheet Aspect Ratio', `${sheetAspect} for the whole image`),
          directive('Panel Shape', describePanelAspect(sheetAspect, rows, cols)),
          directive(
            'Frame Shots',
            frameDirectives.length > 0
              ? frameDirectives.join('; ')
              : 'Vary the shot sizes so the beat reads clearly.',
          ),
        ],
      },
      {
        title: 'Cinematic Direction',
        directives: [
          directive('Genre', chosenOption(params, 'genre')),
          directive('Tone', chosenOption(params, 'tone')),
          directive('Lighting', chosenOption(params, 'lighting')),
          directive('Time', chosenOption(params, 'time')),
          directive('Weather', chosenOption(params, 'weather')),
          directive('Camera Movement', chosenOption(params, 'movement')),
          directive('Lens', chosenOption(params, 'lens')),
        ],
      },
    ];
    return {
      task: task ?? 'image_generate',
      prompt,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'cinematic',
        title: 'Cinematic Storyboard',
        sections: sections.map(({ title, directives }) => ({
          title,
          directives: directives.filter(({ value }) => value !== ''),
        })).filter(({ directives }) => directives.length > 0),
      },
      references: references.map(() => ({
        role: 'reference',
        instruction: 'Cast, setting, and look reference for every panel.',
      })),
    };
  },
});
