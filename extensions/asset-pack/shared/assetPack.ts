import { defineWorkflow } from '@cozy-extensions/sdk';

export const RECIPE_ID = 'asset-pack';
const uses = {
  inventory: 'inventory icon',
  app: 'app icon',
  ability: 'ability icon',
  prop: 'scene prop',
  pickup: 'collectible pickup',
};

export interface Pack {
  subjects: string[];
  selected: number;
  use: keyof typeof uses;
  size: number;
  margin: number;
  pivot: 'auto' | 'center' | 'bottom';
  safeZone: 'none' | 'android' | 'maskable';
}

/** All measurements refer to the design cell. Studio owns the actual rendered canvas. */
export function framing(pack: Pack) {
  const bottom = pack.pivot === 'auto' ? pack.use === 'prop' : pack.pivot === 'bottom';
  const safe = pack.safeZone === 'android' ? 66 / 108 : pack.safeZone === 'maskable' ? 0.8 : 0;
  return {
    pivot: bottom ? '0.5, 1' : '0.5, 0.5',
    bottom,
    inner: pack.size - 2 * pack.margin,
    diameter: safe * pack.size,
  };
}

export function selectedSubject({ subjects, selected }: Pack, prompt: string) {
  return subjects.length ? subjects[selected]?.trim() : selected === 0 ? prompt.trim() : '';
}

export const assetPack = defineWorkflow({
  buildSpec({ params, prompt, negativePrompt, outputBackground, references }) {
    const pack = params as unknown as Pack;
    const { size, margin } = pack;
    const name = selectedSubject(pack, prompt);
    if (!name) throw new Error('Name the selected item or choose another item in the list.');
    const { pivot, inner, diameter, bottom } = framing(pack);
    const transparent = outputBackground === 'transparent';
    const directives = [
      { label: 'Subject', value: `One isolated ${uses[pack.use]} depicting ${name}.` },
      { label: 'Framing', value: `Design for a square ${size} px cell. Reserve ${margin} px on each side at that scale. Fit the silhouette in the inner ${inner} × ${inner} px. Aim for 1–95% occupancy.` },
      { label: 'Pivot', value: `Normalized anchor (${pivot}), measured from the upper left. ${bottom && !diameter ? 'Align the base just above the bottom margin.' : 'Center the mark in the cell.'}` },
      { label: 'Background', value: transparent
        ? 'Use genuine transparent pixels around the subject and in the margin. Never paint a checkerboard.'
        : 'Keep the margin clear of the subject. Continue the simple background to every edge.' },
    ];
    if (diameter) {
      directives.push({
        label: 'Safe area',
        value: `Keep the recognizable mark inside a centered circle ${diameter.toFixed(1)} px across at the design scale. Do not draw the circle.`,
      });
    }
    return {
      task: 'image_generate',
      prompt,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: RECIPE_ID,
        title: 'Asset Pack',
        sections: [{ title: 'Individual asset', directives }],
      },
      quality: {
        constraints: [
          'Keep the same viewpoint, palette, lighting direction and edge treatment across the set.',
          'One subject only. No contact sheet, variants, captions, guides or pivot marks.',
        ],
      },
      references: references.map(() => ({
        role: 'reference' as const,
        instruction: 'Style reference only. Match the palette, scale, lighting and edges. Do not copy the reference subject.',
      })),
    };
  },
});
