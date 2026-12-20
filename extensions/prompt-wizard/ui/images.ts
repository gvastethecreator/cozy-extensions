import { host } from './host';
import type { ExtensionCatalogImage } from '@cozy-extensions/sdk';
export type CatalogImage = ExtensionCatalogImage & { publicUrl: string };
export type UserStylePreset = Awaited<ReturnType<typeof host.styles.search>>[number];
export const sessionImageUrl = (id: string) => host.api.url('images/' + encodeURIComponent(id));
export const toStudioAssetUrl = (url: string) => url;
export async function queryCatalog() {
  const { images } = await host.api.json<{ images: ExtensionCatalogImage[] }>('recent');
  return {
    images: images.map((img) => ({
      ...img,
      publicUrl: sessionImageUrl(img.id),
      thumbnailUrl: img.thumbnailUrl ? host.library.thumbnail(img.thumbnailUrl, 256) : null,
    })),
  };
}
export async function getCatalogImageDetail(id: string) {
  const image = await host.api.json<ExtensionCatalogImage>('image/' + encodeURIComponent(id));
  return {
    ...image,
    publicUrl: sessionImageUrl(id),
    thumbnailUrl: image.thumbnailUrl ? host.library.thumbnail(image.thumbnailUrl, 512) : null,
  };
}

export type PromptWizardAnalysisPhase = 'starting' | 'thinking' | 'writing';

/** A running Prompt Wizard analysis entered a phase. `elapsedMs` counts from the request. */
export interface PromptWizardAnalysisProgressEventPayload {
  sessionId: string;
  phase: PromptWizardAnalysisPhase;
  elapsedMs: number;
  /** On `starting`: the bytes the agent receives, the Library image's bytes and the sent size. */
  image?: { sentBytes: number; originalBytes: number; width?: number; height?: number };
  /**
   * On `starting`, local model only: the engine waits for the GPU (`waiting_gpu`, or
   * `waiting_comfy` while a ComfyUI job runs) or loads the model (`loading`).
   */
  engine?: PromptWizardEngineProgress;
}

export type PromptWizardEngineProgress = 'waiting_gpu' | 'waiting_comfy' | 'loading';

export async function organizeCatalogImages(input: {
  source: string;
  workspaceId: string;
  imageIds: string[];
  addTags: string[];
}) {
  await host.api.json('tags', {
    method: 'POST',
    body: JSON.stringify({ imageIds: input.imageIds, addTags: input.addTags }),
  });
  host.library.changed();
}
