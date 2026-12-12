import {
  CHARACTER_LAB_ACTIONS,
  CHARACTER_LAB_GLOBAL_OPTIONS,
  type CharacterLabModeId,
} from './characterLabCatalog.generated';
import { CHARACTER_LAB_WORKFLOWS, resolveCharacterLabControls } from './characterLabWorkflows';

export interface CharacterLabViewDraft {
  outputBackground?: 'workflow' | 'transparent';
  actionId: string;
  prompt: string;
  style: string;
  clothing: string;
  bodyType: string;
  expression: string;
  backgroundColor: string;
  labAspectRatio: string;
  batchCount: number;
}

export function createCharacterLabViewDraft(mode: CharacterLabModeId): CharacterLabViewDraft {
  const workflow = CHARACTER_LAB_WORKFLOWS[mode];
  return {
    actionId: workflow.actionId,
    outputBackground: 'workflow',
    prompt: '',
    style: CHARACTER_LAB_GLOBAL_OPTIONS.styles[0],
    clothing: CHARACTER_LAB_GLOBAL_OPTIONS.clothing[0],
    bodyType: CHARACTER_LAB_GLOBAL_OPTIONS.bodyTypes[0],
    expression: workflow.expression,
    backgroundColor: workflow.backgroundColor,
    labAspectRatio: workflow.aspectRatio,
    batchCount: 1,
  };
}

export function buildCharacterLabParams(
  mode: CharacterLabModeId,
  view: CharacterLabViewDraft,
  subject: string,
  attachmentCount: number,
) {
  const action = CHARACTER_LAB_ACTIONS.find((item) => item.id === view.actionId && item.mode === mode);
  if (!action) throw new Error(`Unknown Character Lab action: ${view.actionId}`);
  const hasSource = attachmentCount > 0;
  return {
    mode: action.mode,
    actionId: action.id,
    actionLabel: action.label,
    category: action.category,
    actionPrompt: action.prompt,
    // Without a source there is no image to edit; the action describes a new image.
    task: action.task === 'image_edit' && !hasSource ? 'image_generate' : action.task,
    mediaType: action.mediaType,
    frames: action.frames ?? 0,
    isCouplesPose: action.isCouplesPose,
    capability: action.capability,
    subject,
    additionalPrompt: view.prompt,
    ...resolveCharacterLabControls({
      ...view,
      mode: action.mode,
      category: action.category,
      hasSource,
    }),
    hasSource,
    referencesCount: Math.min(3, Math.max(0, attachmentCount - 1)),
  };
}
