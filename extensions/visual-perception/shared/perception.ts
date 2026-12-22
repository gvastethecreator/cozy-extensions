import { defineWorkflow } from '@cozy-extensions/sdk';
import {
  buildVisualPerceptionPrompt,
  normalizeVisualPerceptionParams,
  serializeGeometricAnnotationsJson,
  type VisualPerceptionParams,
} from './contract';

const directive = (label: string, value: string) => ({ label, value });

function sectionsFor(normalized: VisualPerceptionParams) {
  const contractText = buildVisualPerceptionPrompt(normalized);
  const annotations = normalized.annotations ?? [];
  return [
    {
      title: 'Visual Perception RGB Contract',
      directives: [
        directive('Mode', normalized.mode),
        directive('Specification', contractText),
        ...(annotations.length > 0
          ? [
              directive(
                'Geometric Prompts [0, 1000]',
                serializeGeometricAnnotationsJson(annotations),
              ),
            ]
          : []),
      ],
    },
    {
      title: 'Lossless Pixel Registration',
      directives: [
        directive(
          'Format',
          'Output lossless PNG with exact 1:1 pixel alignment to the primary source image.',
        ),
        directive(
          'Fidelity',
          'Do not crop, zoom, pan, reframe, add borders, watermarks, legends, or stylistic texture.',
        ),
      ],
    },
  ];
}

export const perception = defineWorkflow({
  buildSpec({ prompt, negativePrompt, references, params, task }) {
    const normalized = normalizeVisualPerceptionParams({
      ...params,
      annotations: params.annotations ?? params.annotationsJson,
    });
    return {
      task: task ?? (references.length ? 'image_edit' : 'image_generate'),
      prompt,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'visual-perception',
        title: 'Visual Perception',
        sections: sectionsFor(normalized),
      },
      quality: {
        constraints: [
          'Output strictly in lossless PNG format (image/png) with exact 1:1 pixel alignment to the input image.',
          normalized.mode === 'segmentation' ||
          (normalized.mode === 'shader_sheet' && normalized.shaderPreset === 'character_parts')
            ? 'Use flat solid unshaded RGB colors on pure #000000 black background with crisp boundaries and zero gradients.'
            : 'Encode pure geometric/metric perception RGB values without scene albedo, shadows, or artistic stylization.',
        ],
      },
      references: references.map((_, index) => ({
        role: index === 0 ? 'input' : 'reference',
        instruction: index === 0
          ? 'Primary source image to analyze with exact 1:1 pixel-aligned RGB visual perception output.'
          : 'Additional multi-view reference image for cross-view consistent part IDs or geometry.',
      })),
    };
  },
});

export const maskPrompt = 'Trace the source silhouette directly, preserving even its small asymmetries. Do not recenter or regularize the contour.';
const depthPrompt = 'Create a smooth relative depth guide. Use Turbo colors from warm red near the camera through yellow and cyan to deep blue in the distance. Keep the original framing and silhouettes. Ignore surface color, texture and lighting. No numbers, scale or legend.';

function guide(mask: boolean) {
  return defineWorkflow({
    buildSpec({ references, params, prompt, negativePrompt }) {
      if (references.length !== 1) throw new Error('Select one source image.');
      const instruction = mask ? buildVisualPerceptionPrompt({
        mode: 'segmentation', segmentationVariant: 'geometric',
        annotations: [{ point: [Number(params.y), Number(params.x)], mask_hex_color: '#FFFFFF' }],
      }) : depthPrompt;
      return {
        task: 'image_edit',
        prompt: prompt || (mask ? maskPrompt : depthPrompt),
        negativePrompt,
        directives: {
          protocol: 'recipe-provider-directives/v1',
          recipeId: mask ? 'object-mask' : 'relative-depth',
          title: mask ? 'Object mask' : 'Relative depth',
          sections: [{ title: 'Guide', directives: [directive('Specification', instruction)] }],
        },
        quality: { constraints: prompt && mask && prompt !== maskPrompt ? [maskPrompt] : [] },
        references: [{ role: 'input', instruction: 'Preserve the boundaries and position of the source objects.' }],
      };
    },
  });
}

export const objectMask = guide(true);
export const relativeDepth = guide(false);
