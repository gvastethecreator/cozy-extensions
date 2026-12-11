// A Create workflow extension (Extension API 1.3.1). Copy this folder to extensions/<name>/, then
// rename the id in extension.json and the recipe id in shared/poster.ts. The manifest declares the
// workflow; this server only builds its part of the spec when an agent generates through Studio.
import { defineServer } from '@cozy-extensions/sdk';
import { poster, RECIPE_ID } from '../shared/poster';

export default defineServer(() => ({ workflows: { [RECIPE_ID]: poster } }));
