// Studio's tag and collection rules, as the catalog applies them. Kept here so a plan is valid
// before it reaches `ctx.catalog.organize`, which checks them again.

export const MAX_CATALOG_TAGS = 32;
export const MAX_CATALOG_TAG_LENGTH = 64;
export const MAX_COLLECTION_NAME = 80;
const HASHTAG = /^[\p{L}\p{M}\p{N}_-]+$/u;

/** A tag as Studio stores it; throws with a short reason when it cannot be one. */
export function normalizeTag(value: string): string {
  const tag = value.trim().replace(/^#/, '').toLowerCase().normalize('NFC');
  if (!tag || !HASHTAG.test(tag))
    throw new Error('Use letters, numbers, underscores or hyphens in each hashtag.');
  if (tag.length > MAX_CATALOG_TAG_LENGTH)
    throw new Error(`Each hashtag can have up to ${MAX_CATALOG_TAG_LENGTH} characters.`);
  return tag;
}

/** An English plural folded to its singular: `trees` → `tree`, `skies` → `sky`. */
export const singular = (word: string) =>
  word.length > 4 && word.endsWith('ies')
    ? `${word.slice(0, -3)}y`
    : word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word;

/** Two tags with the same key mean the same: case, underscores and a plural `s` are folded. */
export const tagKey = (tag: string) => singular(tag.toLocaleLowerCase().replace(/_/g, '-'));

/** A tag from free text: spaces become hyphens; null when it is still not valid. */
export function slugTag(raw: string): string | null {
  try {
    return normalizeTag(
      raw
        .trim()
        .replace(/^#/, '')
        .replace(/\s+/g, '-')
        .replace(/[^\p{L}\p{M}\p{N}_-]/gu, '')
        .toLocaleLowerCase(),
    );
  } catch {
    return null;
  }
}
