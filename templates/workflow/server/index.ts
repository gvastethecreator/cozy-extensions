// A Create workflow extension (Extension API 1.3.0). Copy this folder to extensions/<name>/, then
// rename the id in extension.json and the recipe id below. The manifest declares the workflow;
// this server only builds its part of the spec when an agent generates through Studio.
import { defineServer, defineWorkflow } from '@cozy-extensions/sdk';

const RECIPE_ID = 'example.workflow-template/poster';

const poster = defineWorkflow({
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

export default defineServer(() => ({ workflows: { [RECIPE_ID]: poster } }));
