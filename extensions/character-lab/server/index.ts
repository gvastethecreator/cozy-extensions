import { defineServer } from '@cozy-extensions/sdk';
import { RECIPE_ID, buildSpec } from '../shared/workflow';
export default defineServer(() => ({ workflows: { [RECIPE_ID]: { buildSpec } } }));
