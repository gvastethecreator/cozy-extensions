import { CHARACTER_LAB_WORKFLOWS } from './characterLabWorkflows';
import {
  CHARACTER_LAB_ACTIONS,
  CHARACTER_LAB_CATEGORIES,
  CHARACTER_LAB_GLOBAL_OPTIONS,
  CHARACTER_LAB_MODES,
  CHARACTER_LAB_OPTION_COUNTS,
  type CharacterLabAction,
  type CharacterLabModeId,
} from './characterLabCatalog.generated';

export type {
  CharacterLabAction,
  CharacterLabActionCapability,
  CharacterLabMediaType,
  CharacterLabModeId,
} from './characterLabCatalog.generated';

export const characterLabModes = CHARACTER_LAB_MODES;
export const characterLabActions = CHARACTER_LAB_ACTIONS;
export const characterLabCategories = CHARACTER_LAB_CATEGORIES;
export const characterLabGlobalOptions = CHARACTER_LAB_GLOBAL_OPTIONS;
export const characterLabOptionCounts = CHARACTER_LAB_OPTION_COUNTS;

export function getFirstReadyCharacterLabAction(mode?: CharacterLabModeId): CharacterLabAction {
  const actionId = CHARACTER_LAB_WORKFLOWS[mode ?? 'poses'].actionId;
  const action = CHARACTER_LAB_ACTIONS.find((candidate) => candidate.id === actionId);
  if (!action) throw new Error(`Unknown Character Lab default action: ${actionId}`);
  return action;
}
