import { defineServer } from '@cozy-extensions/sdk';
import { parallax } from '../shared/parallax';

export default defineServer(() => ({ workflows: { 'parallax-backgrounds': parallax } }));
