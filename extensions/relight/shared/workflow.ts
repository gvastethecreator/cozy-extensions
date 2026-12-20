import { defineWorkflow } from '@cozy-extensions/sdk';
import {
  buildRelightPrompt,
  describeLightColor,
  describeLightDirection,
  normalizeRelightParams,
} from './light';

export const relight = defineWorkflow({
  buildSpec({ task, params, prompt, negativePrompt, references }) {
    const light = normalizeRelightParams(params);
    // A single MCP spec describes only the references actually supplied by the caller.
    const instruction = buildRelightPrompt({ ...light, guide: references.length === 2 });
    return {
      task: task ?? (references.length ? 'image_edit' : 'image_generate'),
      prompt: prompt.trim() || instruction,
      negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'relight',
        title: 'Relight',
        sections: [
          {
            title: 'Relight Contract',
            directives: [
              { label: 'Task', value: instruction },
              { label: 'Key light', value: describeLightDirection(light) },
              { label: 'Color', value: describeLightColor(light.color) + ' (' + light.color + ')' },
              {
                label: 'Registration',
                value: 'Keep the canvas size, framing and every object in place.',
              },
            ],
          },
        ],
      },
      quality: {
        constraints: [
          'Change only light, shadows, highlights and color cast; identity and composition stay identical.',
          'Shadows and highlights agree with one key light direction across the whole image.',
        ],
      },
      references: references.map((_, index) =>
        index === 0
          ? {
              role: 'input',
              instruction:
                'The image to relight. Output this same picture with only the lighting changed.',
            }
          : {
              role: 'reference',
              instruction:
                'Light guide only: follow its light direction, falloff and color. Take nothing else from it.',
            },
      ),
    };
  },
});
