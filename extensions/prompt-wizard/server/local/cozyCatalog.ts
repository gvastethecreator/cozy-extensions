import { createHash } from 'node:crypto';
import type { ExtensionCatalogSource, ExtensionServerContext } from '@cozy-extensions/sdk';
import { LibraryError } from './errors';

export const CATALOG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const sha256Hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export type CatalogImageSource = ExtensionCatalogSource;
export interface CatalogImageBytes {
  mimeType: string;
  width?: number;
  height?: number;
  bytes: Uint8Array;
}

export interface CozyCatalogAccess {
  readImage(id: string): Promise<CatalogImageBytes | null>;
  readImageSource(id: string): Promise<CatalogImageSource | null>;
  analysisCopy(image: CatalogImageBytes, maxEdge: number): Promise<CatalogImageBytes>;
}

export function catalogAccess(ctx: ExtensionServerContext): CozyCatalogAccess {
  return {
    async readImage(id) {
      if (!CATALOG_ID_PATTERN.test(id))
        throw new LibraryError('invalid', 'payload', { detail: 'Use a catalog image id.' });
      const image = await ctx.catalog.image(id);
      if (!image) return null;
      const file = await ctx.catalog.imageBytes(id);
      return (
        file && { ...file, width: image.width ?? undefined, height: image.height ?? undefined }
      );
    },
    readImageSource: (id) => ctx.catalog.source(id),
    analysisCopy: ({ bytes }, maxEdge) =>
      ctx.images.process({ op: 'analysisCopy', source: { bytes: new Uint8Array(bytes) }, maxEdge }),
  };
}

export async function readSessionImage(catalog: CozyCatalogAccess | undefined, media: unknown) {
  if (
    !media ||
    typeof media !== 'object' ||
    !('catalogImageId' in media) ||
    typeof media.catalogImageId !== 'string'
  )
    return null;
  if (!catalog) throw new LibraryError('invalid', 'cozyLibraryUnavailable');
  return catalog.readImage(media.catalogImageId);
}
