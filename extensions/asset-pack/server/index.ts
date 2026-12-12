import { defineServer } from '@cozy-extensions/sdk';
import { assetPack, RECIPE_ID } from '../shared/assetPack';

import { exportRoutes } from './export';

export default defineServer((ctx) => ({
  ...exportRoutes(ctx),
  workflows: { [RECIPE_ID]: assetPack },
}));
