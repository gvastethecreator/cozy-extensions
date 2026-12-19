import { defineServer } from '@cozy-extensions/sdk';
import { trellis } from '../shared/trellis';

export default defineServer(() => ({ workflows: { 'cozy.trellis/model': trellis } }));
