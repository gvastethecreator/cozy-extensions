import { defineServer } from '@cozy-extensions/sdk';
import { spritesheet } from '../shared/spritesheet';

export default defineServer(() => ({ workflows: { spritesheet } }));
