import { defineWorkflow } from '@cozy-extensions/sdk';
export const workflow = defineWorkflow({
  buildSpec({ prompt, negativePrompt }) {
    return {
      task: 'image_generate',
      prompt,
      negativePrompt,
      references: [],
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: 'banner',
        title: 'Banners',
        sections: [
          {
            title: 'Picture',
            directives: [
              {
                label: 'Frame',
                value:
                  'One edge-to-edge scene with space above the subject. No captions, type or borders.',
              },
            ],
          },
        ],
      },
      quality: { constraints: ['Create just one picture. The editor adds the lettering.'] },
    };
  },
});
