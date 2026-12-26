import { defineWorkflow } from '@cozy-extensions/sdk';
import en from './en.json';

export interface Layer {
  role: string;
  depth: number;
  parallax_x: number;
  parallax_y: number;
  repeat_x: boolean;
  brief?: string;
  blend_mode?: string;
}

export interface Plan extends Record<string, unknown> {
  selected: number;
  horizon_y: number;
  focal_safe_zone: { x: number; y: number; width: number; height: number };
  layers: Layer[];
}

export const axes = ['depth', 'parallax_x', 'parallax_y'] as const;

// Studio checks types, ranges and enums against the schema before opening a draft or building a spec.
export function planIssue({ layers, selected, focal_safe_zone: zone }: Plan) {
  if (!layers[selected]) return 'missingLayer';
  if (zone.x + zone.width > 1 || zone.y + zone.height > 1) return 'outside';
  for (let i = 1; i < layers.length; i++) {
    if (axes.some((key) => layers[i][key] < layers[i - 1][key])) return 'decreasing';
  }
  return null;
}

export function outputIssue(selected: number, transparent: boolean) {
  if (selected === 0 && transparent) return 'needOpaque';
  if (selected > 0 && !transparent) return 'needAlpha';
  return null;
}

export function layerIssue(plan: Plan, prompt: string, transparent: boolean) {
  return planIssue(plan) || outputIssue(plan.selected, transparent) || (prompt.trim() ? null : 'needScene');
}

const purpose: Record<string, string> = {
  sky: 'Sky, atmosphere and distant color gradients.',
  far: 'Distant landmarks with low contrast and atmospheric perspective.',
  mid: 'Midground structures and environmental silhouettes.',
  near: 'Nearby features that frame the play area.',
  foreground: 'Foreground framing elements at the edges of the scene.',
  fog: 'Soft bands of mist with gradual alpha falloff.',
  lighting: 'Isolated light accents with a gradual falloff.',
};

const directive = (label: string, value: string) => ({ label, value });
const percent = (value: number) => +(value * 100).toFixed(3) + '%';

export const parallax = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, references, outputBackground }) {
    const plan = params as Plan;
    const { layers, selected, horizon_y, focal_safe_zone: zone } = plan;
    const issue = layerIssue(plan, prompt, outputBackground === 'transparent');
    if (issue) throw new Error(en[issue]);
    const layer = layers[selected];
    const alpha = selected > 0;
    const sections = [
      {
        title: 'One parallax layer',
        directives: [
          directive('Deliverable', `Only layer ${selected + 1} of ${layers.length}, back to front. ${purpose[layer.role]}`),
          directive('Scene', 'The scene brief describes the whole environment. Isolate only this plane. No contact sheet, mockup, guide marks, labels, text or characters.'),
          ...(layer.brief?.trim() ? [directive('Layer brief', layer.brief.trim())] : []),
          directive('Registration', 'Keep the entire canvas at the requested dimensions. Use the same camera, scale, palette and lighting throughout. No crop, borders, padding or rescaling.'),
          directive('Depth', percent(layer.depth) + ' from back to front. Keep this layer on one plane.'),
          directive('Horizon', percent(horizon_y) + ' down from the top edge.'),
          directive('Quiet zone', `Reserve low detail at left ${percent(zone.x)}, top ${percent(zone.y)}, width ${percent(zone.width)}, height ${percent(zone.height)}. Keep this area clear for gameplay. Do not draw a box.`),
          directive('Compositing', alpha
            ? `Transparent PNG overlay. Keep unrelated pixels fully transparent, including gaps. Prepare for ${layer.blend_mode ?? 'normal'} blending. No matte or checkerboard.`
            : 'Opaque base plane. Cover the whole canvas, including the areas behind all future overlays.'),
          directive('Horizontal edges', layer.repeat_x
            ? 'A single seamless horizontal tile exactly one canvas wide. Match the left and right edge pixels including alpha, color and shape.'
            : 'One non-repeating view.'),
        ],
      },
    ];
    return {
      task: 'image_generate',
      prompt,
      negativePrompt,
      directives: { protocol: 'recipe-provider-directives/v1', recipeId: 'parallax-backgrounds', title: 'Parallax Backgrounds', sections },
      references: references.map(() => ({
        role: 'reference' as const,
        instruction: 'Match the palette, horizon, perspective and scale. Do not copy the reference into the new layer.',
      })),
    };
  },
});
