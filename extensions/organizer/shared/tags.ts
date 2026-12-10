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
