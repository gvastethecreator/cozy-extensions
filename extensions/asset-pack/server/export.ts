import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { libraryRoutes } from '../../shared/library';

export function exportRoutes(ctx: ExtensionServerContext) {
  return libraryRoutes(ctx, {
    name: 'assetpack_prepare',
    min: 1,
    max: 24,
    next: 'Open Asset Pack → Export → Load agent selection in the next five minutes. Review the images and download the ZIP there.',
  });
}
