import {
  COZY_ASPECT_RATIOS,
  COZY_IMAGE_SIZES,
  type CozyGenerateRequest,
} from '../shared/domain/integrations/cozy';
export type GoogleImageModel = NonNullable<CozyGenerateRequest['googleImageModel']>;
export const ratioOptions = (ratios: readonly string[]) => ratios.map((ratio) => ({ ratio }));
export const GOOGLE_EXTENDED_IMAGE_RATIOS = COZY_ASPECT_RATIOS.slice(-4);
export const IMAGE_GEN_RATIO_OPTIONS = ratioOptions(COZY_ASPECT_RATIOS.slice(0, -4));
export function formatImageSizeTierLabel(size: string, _ratio: string) {
  return size;
}

export function getGoogleImageModelOption(model: GoogleImageModel) {
  const sizes: readonly CozyGenerateRequest['imageSize'][] =
    model === 'gemini-nano-banana-3'
      ? ['1K', '2K', '4K', '8K']
      : model === 'gemini-3.1-flash-lite-image'
        ? ['1K']
        : model === 'gemini-3.1-flash-image'
          ? ['512px', '1K', '2K', '4K']
          : ['1K', '2K', '4K'];
  return { sizes };
}
export function supportsGoogleExtendedImageRatios(model: GoogleImageModel) {
  return ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-image'].includes(
    model,
  );
}
