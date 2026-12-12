import { defineServer } from '@cozy-extensions/sdk';
import { assetPack, RECIPE_ID } from '../shared/assetPack';

export default defineServer(() => ({ workflows: { [RECIPE_ID]: assetPack } }));
