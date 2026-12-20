import type { WorkflowEditRequest, WorkflowPixelSource } from '@cozy-extensions/sdk';
import type { RgbaImage } from '../../shared/depth/depthImage';
import {
  buildRelightPrompt,
  relightNoteFromPrompt,
  withRelightNote,
  type RelightParams,
} from '../shared/light';

export function editRequest(
  input: WorkflowPixelSource,
  light: RelightParams,
  variants: number,
  prompt: string,
  shaded: RgbaImage,
  restored?: WorkflowPixelSource,
): WorkflowEditRequest {
  return {
    sourceId: input.id,
    params: { ...light, variants },
    prompt: withRelightNote(buildRelightPrompt(light), relightNoteFromPrompt(prompt) ?? prompt),
    variants,
    ...(light.guide && {
      guide: restored
        ? { restoredId: restored.id }
        : { width: shaded.width, height: shaded.height, rgba: shaded.data },
    }),
  };
}
