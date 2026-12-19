import { defineWorkflow } from '@cozy-extensions/sdk';

export const trellis = defineWorkflow({
  buildSpec({ references }) {
    if (references.length !== 1) throw new Error('Choose one source image.');
    return {
      task: 'model_generate',
      prompt: '',
      references: [{ role: 'input', instruction: 'Reconstruct the isolated object.' }],
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'cozy.trellis/model',
        title: 'Make 3D model',
        sections: [{ title: 'Output', directives: [{ label: 'Format', value: 'Textured GLB and front preview' }] }],
      },
    };
  },
});
