import { defineServer } from '@cozy-extensions/sdk';
import { remaster } from '../shared/remaster';

export default defineServer(() => ({ workflows: { remaster } }));
