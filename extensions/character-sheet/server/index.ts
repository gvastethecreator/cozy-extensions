import { defineServer } from '@cozy-extensions/sdk';
import { character } from '../shared/character';

export default defineServer(() => ({ workflows: { character } }));
