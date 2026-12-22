import { defineServer } from '@cozy-extensions/sdk';
import { perception, objectMask, relativeDepth } from '../shared/perception';

export default defineServer(() => ({ workflows: { 'visual-perception': perception, 'object-mask': objectMask, 'relative-depth': relativeDepth } }));
