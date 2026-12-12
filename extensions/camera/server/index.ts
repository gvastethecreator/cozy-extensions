import { defineServer } from '@cozy-extensions/sdk';
import { camera } from '../shared/camera';

export default defineServer(() => ({ workflows: { camera } }));
