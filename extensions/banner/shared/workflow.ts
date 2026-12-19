import { defineWorkflow } from '@cozy-extensions/sdk';

export const workflow = defineWorkflow({
  buildSpec() {
    throw new Error('This editor only uses existing images.');
  },
});
