import { defineServer } from '@cozy-extensions/sdk';
import { cinematic } from '../shared/cinematic';

export default defineServer(() => ({ workflows: { cinematic } }));
