// The workflow's definition, from one source for both bundles: Create runs it in the UI bundle and
// agents run it through the server. Rename the recipe id together with extension.json.
import { defineWorkflow } from '@cozy-extensions/sdk';

export const RECIPE_ID = 'example.workflow-template/poster';
export const MOODS = ['calm', 'bold'] as const;

export const poster = defineWorkflow({
  // Pure: no I/O, no clock, no randomness. Studio already checked `params` against
  // schemas/poster.params.json and filled in its defaults.
  buildSpec(input) {
    const mood = input.params.mood === 'bold' ? 'bold' : 'calm';
    const edit = input.task === 'image_edit' && input.references.length > 0;
    return {
      task: edit ? 'image_edit' : 'image_generate',
      prompt: input.prompt,
      negativePrompt: input.negativePrompt,
      directives: {
        protocol: 'recipe-provider-directives/v1',
        recipeId: RECIPE_ID,
        title: 'Poster',
        sections: [{ title: 'Poster', directives: [{ label: 'Mood', value: mood }] }],
      },
      quality: { constraints: ['Keep a clear title area at the top.'] },
      // One role per reference, in order. Studio refuses any field it does not know.
      references: input.references.map((_reference, index) => ({
        role: edit && index === 0 ? 'input' : 'reference',
        instruction: edit && index === 0 ? 'Turn this image into the poster.' : 'Match its palette.',
      })),
    };
  },
});
