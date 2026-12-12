import { defineServer } from '@cozy-extensions/sdk';
import { timeline } from '../shared/timeline';

export default defineServer(() => ({ workflows: { timeline } }));
