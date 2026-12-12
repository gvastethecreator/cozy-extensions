import { defineWorkflow } from '@cozy-extensions/sdk';

const REMASTER_KEEP_INSTRUCTIONS: Record<string, string> = {
  'Preserve Lighting': 'Keep the original lighting. Do not relight.',
  'Preserve Detail': 'Keep the framing and the existing detail.',
  'Preserve Geometry and Identity':
    'Keep geometry, faces, and identity exactly. Do not reconstruct anatomy.',
  'Keep Original': 'Keep existing text and lettering as they are.',
  'Remove Text': 'Remove text and lettering, and fill the area naturally.',
  'Rewrite Logically': 'Rewrite damaged text so it reads correctly in the same lettering style.',
  'Preserve Colors': 'Keep the original colors. Do not apply a new grade.',
};

function remasterInstruction(params: Record<string, unknown>, key: string, fallback: string) {
  const value = String(params[key] || fallback);
  return REMASTER_KEEP_INSTRUCTIONS[value] ?? `${value}.`;
}

function describeRemasterFidelity(fidelity: number) {
  if (fidelity >= 80)
    return 'Stay very close to the source: same composition, framing, subject, pose, and proportions. Only repair and refine.';
  if (fidelity >= 50)
    return 'Keep the composition and subject. Moderate enhancement of rendering and detail is allowed.';
  return 'Keep the subject recognizable. Free reinterpretation of rendering and missing detail is allowed.';
}

const directive = (label: string, value: string) => ({ label, value });

export const remaster = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, task, references }) {
    if (!references.length) throw new Error('Add a source image to restore.');
    const fidelity = Number(params.fidelity);
    const restore = fidelity >= 50;
    const sections = [
      {
        title: 'Objective',
        directives: [
          directive(
            'Goal',
            restore
              ? 'Restore and remaster the input image into one clean, polished version of the same picture.'
              : 'Reinterpret the input image in the finish, light, and color below and in the prompt. Keep its subject and composition recognizable; change rendering, texture, and color boldly.',
          ),
          directive(
            'Rules',
            restore
              ? 'Keep the full frame. Do not crop, extend, or reframe. No watermarks or added text.'
              : 'No watermarks or added text.',
          ),
        ],
      },
      {
        title: 'Restoration Goals',
        directives: [
          directive('Finish', String(params.style)),
          directive('Lighting', remasterInstruction(params, 'lighting', 'Preserve Lighting')),
          directive('Lens And Detail', remasterInstruction(params, 'camera', 'Preserve Detail')),
          directive(
            'Anatomy',
            remasterInstruction(params, 'anatomy', 'Preserve Geometry and Identity'),
          ),
          directive('Text', remasterInstruction(params, 'text', 'Keep Original')),
          directive('Color', remasterInstruction(params, 'color', 'Preserve Colors')),
        ],
      },
      {
        title: 'Fidelity Control',
        directives: [directive('Fidelity', `${fidelity}/100. ${describeRemasterFidelity(fidelity)}`)],
      },
    ];
    return {
      task: task ?? (restore ? 'image_edit' : 'image_generate'),
      prompt,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'remaster',
        title: 'Remaster',
        sections,
      },
      references: references.map((_, index) => ({
        role: index === 0 && restore ? 'input' : 'reference',
        instruction: index !== 0
          ? 'Extra detail reference only. Do not merge it into the picture.'
          : restore
            ? 'The image to restore. Output this same picture, restored.'
            : 'The image to reinterpret. Keep its subject and composition recognizable.',
      })),
    };
  },
});
