import { defineServer } from '@cozy-extensions/sdk';
import { perception } from '../shared/perception';

export default defineServer(() => ({ workflows: { 'visual-perception': perception } }));
