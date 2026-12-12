import { defineServer } from '@cozy-extensions/sdk';
import { libraryRoutes } from '../../shared/library';
import { parallax } from '../shared/parallax';
import { previewRoute } from './preview';

export default defineServer((ctx) => {
  const library = libraryRoutes(ctx, {
    name: 'parallax_prepare',
    min: 2,
    max: 16,
    next: 'Open Parallax Backgrounds → Export → Load agent selection within five minutes. Review layers back to front before downloading.',
  });
  const preview = previewRoute(ctx);
  return {
    workflows: { 'parallax-backgrounds': parallax },
    tools: library.tools,
    routes: {
      fetch(request: Request) {
        return new URL(request.url).pathname === '/preview'
          ? preview(request)
          : library.routes.fetch(request);
      },
    },
  };
});
