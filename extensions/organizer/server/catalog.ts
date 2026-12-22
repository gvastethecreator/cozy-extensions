// Catalog reads the Organizer needs, built on `ctx.catalog`. Images come by id; Studio hands over
// ids and metadata only, never file paths.
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { MAX_ORGANIZER_IMAGES } from '../shared/plan';

export interface OrganizerImage {
  id: string;
  workspaceId: string;
  prompt: string | null;
  tags: string[];
}

export interface OrganizerScopeQuery {
  workspaceIds?: string[];
  imageIds?: string[];
  unorganizedOnly?: boolean;
  limit?: number;
}

export interface OrganizerScopeResult {
  images: OrganizerImage[];
  existingTagsByWorkspace: Record<string, string[]>;
  existingCollectionsByWorkspace: Record<string, string[]>;
  /** More images matched than one plan covers. */
  truncated: boolean;
}

/** Live images and each workspace's existing tags and collections. */
export async function queryCatalog(
  catalog: ExtensionServerContext['catalog'],
  { workspaceIds, imageIds, unorganizedOnly, limit = MAX_ORGANIZER_IMAGES }: OrganizerScopeQuery,
): Promise<OrganizerScopeResult> {
  const cap = Math.max(1, Math.min(MAX_ORGANIZER_IMAGES, limit));
  const images: OrganizerImage[] = [];
  let truncated = false;
  if (imageIds && imageIds.length > 0) {
    // Explicit ids are all looked up: the caller caps how many it sends.
    const found = await Promise.all([...new Set(imageIds)].map((id) => catalog.image(id)));
    for (const image of found) if (image) images.push(image);
  } else {
    const targets =
      workspaceIds && workspaceIds.length > 0
        ? workspaceIds
        : (await catalog.workspaces()).map((workspace) => workspace.id);
    for (const workspaceId of targets) {
      let cursor: string | null = null;
      do {
        if (images.length >= cap) {
          truncated = true;
          break;
        }
        // eslint-disable-next-line no-await-in-loop -- pages follow the catalog cursor.
        const page = await catalog.page({
          workspaceId,
          ...(unorganizedOnly ? { unorganized: true } : {}),
          limit: Math.min(200, cap - images.length),
          ...(cursor ? { cursor } : {}),
        });
        images.push(...page.images);
        cursor = page.nextCursor;
      } while (cursor);
      if (truncated) break;
    }
  }
  const workspaces = [...new Set(images.map((image) => image.workspaceId))];
  const existingTagsByWorkspace: Record<string, string[]> = {};
  const existingCollectionsByWorkspace: Record<string, string[]> = {};
  await Promise.all(
    workspaces.map(async (workspaceId) => {
      const [tags, collections] = await Promise.all([
        catalog.tags(workspaceId),
        catalog.collections(workspaceId),
      ]);
      existingTagsByWorkspace[workspaceId] = tags;
      existingCollectionsByWorkspace[workspaceId] = collections;
    }),
  );
  return {
    images: images.map(({ id, workspaceId, prompt, tags }) => ({ id, workspaceId, prompt, tags })),
    existingTagsByWorkspace,
    existingCollectionsByWorkspace,
    truncated,
  };
}

/** Images of a workspace read to learn which of its tags are in use. */
const TAG_SAMPLE = 1000;

/**
 * The existing tags that the newest images still have. Studio keeps the name of a tag that no
 * image has any more, as after an undone run, and such a name says nothing about the workspace.
 */
export async function tagsInUse(
  catalog: ExtensionServerContext['catalog'],
  existing: Record<string, string[]>,
): Promise<Record<string, string[]>> {
  const entries = Object.entries(existing).map(async ([workspaceId, tags]) => {
    const used = new Set<string>();
    let cursor: string | null = null;
    for (let read = 0; read < TAG_SAMPLE && used.size < tags.length; read += 200) {
      // eslint-disable-next-line no-await-in-loop -- pages follow the catalog cursor.
      const page = await catalog.page({ workspaceId, limit: 200, ...(cursor ? { cursor } : {}) });
      for (const image of page.images) for (const tag of image.tags) used.add(tag);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    return [workspaceId, tags.filter((tag) => used.has(tag))] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}
