import { defineServer } from '@cozy-extensions/sdk';
import { depthEngineResponse } from '../../shared/depth/server';
import { relight } from '../shared/workflow';

export default defineServer(() => ({
  workflows: { relight },
  routes: {
    async fetch(request) {
      return depthEngineResponse(request) ?? new Response(null, { status: 404 });
    },
  },
}));
