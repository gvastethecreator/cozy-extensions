// The Organizer's own settings, stored by Studio through ctx.settings. Shared by the server, the
// view and the organizer_*_settings tools.

export interface OrganizerSettings {
  /**
   * The most new tags (outside the workspace's existing tags) the local tagger may suggest for
   * one image. 0 keeps it to the existing vocabulary. New tags are marked in the plan review.
   */
  newTagLimit: number;
}

export const DEFAULT_ORGANIZER_SETTINGS: OrganizerSettings = { newTagLimit: 2 };
export const MAX_NEW_TAG_LIMIT = 10;

const isLimit = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_NEW_TAG_LIMIT;

/** Settings as stored, with defaults for anything missing or out of range. */
export function readOrganizerSettings(stored: Record<string, unknown>): OrganizerSettings {
  return {
    newTagLimit: isLimit(stored.newTagLimit) ? stored.newTagLimit : DEFAULT_ORGANIZER_SETTINGS.newTagLimit,
  };
}

/** A validated patch; throws with a short reason for a field it cannot take. */
export function parseSettingsPatch(input: Record<string, unknown>): Partial<OrganizerSettings> {
  const patch: Partial<OrganizerSettings> = {};
  for (const key of Object.keys(input))
    if (key !== 'newTagLimit') throw new Error(`Unknown setting ${key}.`);
  if (input.newTagLimit !== undefined) {
    if (!isLimit(input.newTagLimit))
      throw new Error(`newTagLimit must be a whole number from 0 to ${MAX_NEW_TAG_LIMIT}.`);
    patch.newTagLimit = input.newTagLimit;
  }
  return patch;
}
