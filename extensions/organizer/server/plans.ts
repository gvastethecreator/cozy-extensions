// Organizer plans: propose, confirm, apply and undo, and the Suggest heuristic. The rules are the
// ones the Organizer had inside Prompt Wizard (ADR 0016 → Migration): at most 100 images per
// organize call, at most 500 images per plan, every image re-read before the first write, and a
// run undone newest first, never while a newer change in its workspaces is active.
import { ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';
import {
  MAX_ORGANIZER_IMAGES,
  type OrganizerErrorCode,
  type OrganizerPlan,
  type OrganizerLocale,
  type OrganizerPlanGroup,
} from '../shared/plan';
import suggestSchema from '../schemas/suggest_plan.json' with { type: 'json' };
import type { OrganizerSettings } from '../shared/settings';
import {
  MAX_CATALOG_TAGS,
  MAX_COLLECTION_NAME,
  normalizeTag,
  singular,
  slugTag,
  tagKey,
} from '../shared/tags';
import { queryCatalog, tagsInUse, type OrganizerImage, type OrganizerScopeResult } from './catalog';
import type { PlanStore } from './store';
import { lookAtImages, visionVocabulary, wildcardTags } from './vision';

type Catalog = ExtensionServerContext['catalog'];
type Input = Record<string, unknown>;

const MAX_ORGANIZE_BATCH = 100;
/**
 * Studio keeps the newest 100 organize changes per workspace. A run stays under that so its
 * oldest batch can still be undone when the run finishes.
 */
const MAX_RUN_OPERATIONS_PER_WORKSPACE = 90;
/** Extra tags one image may get on top of its group's tags. */
const MAX_IMAGE_EXTRA_TAGS = 5;
/** Extra tags one image gets from the words of its prompt, which say less than a look at it. */
const MAX_TEXT_EXTRA_TAGS = 3;
/** A word of a prompt becomes a new tag only when this many images have it. */
const MIN_TEXT_TAG_USES = 2;
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/u;

const fail = (code: OrganizerErrorCode, message: string, status: 400 | 404 | 409 = 400) =>
  new ToolError(code, message, status);
const invalid = (message: string) => fail('invalid_request', message);

const isRecord = (value: unknown): value is Input =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function requiredId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || CONTROL_CHAR.test(value))
    throw invalid(`${label} is not valid.`);
  return value.trim();
}

function optionalString(value: unknown, label: string, maxLength: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || CONTROL_CHAR.test(value))
    throw invalid(`${label} is not valid.`);
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

function collectionName(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || CONTROL_CHAR.test(value))
    throw invalid('Collection name is not valid.');
  const trimmed = value.trim();
  if (trimmed.length > MAX_COLLECTION_NAME)
    throw invalid(`Collection names can have up to ${MAX_COLLECTION_NAME} characters.`);
  return trimmed;
}

function tagList(value: unknown, max = MAX_CATALOG_TAGS): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max)
    throw invalid(`Use an array of up to ${max} tags.`);
  const tags = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid('Tags must be strings.');
    try {
      tags.add(normalizeTag(raw));
    } catch (error) {
      throw invalid(error instanceof Error ? error.message : 'Invalid tag.');
    }
  }
  return [...tags];
}

function idList(value: unknown, label: string, allowEmpty = false): string[] {
  if (!Array.isArray(value)) throw invalid(`${label} must be an array.`);
  const ids = [...new Set(value.map((item) => requiredId(item, label)))];
  if (!allowEmpty && ids.length === 0) throw invalid(`${label} cannot be empty.`);
  return ids;
}

/** Per-image extra tags, only for images of the group, without the group's own tags. */
function imageTagsOf(value: unknown, imageIds: readonly string[], groupTags: readonly string[]) {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) throw invalid('group.imageTags must be an object.');
  const members = new Set(imageIds);
  const shared = new Set(groupTags);
  const out: Record<string, string[]> = {};
  for (const [id, tags] of Object.entries(value)) {
    if (!members.has(id)) continue;
    const extra = tagList(tags, 8).filter((tag) => !shared.has(tag));
    if (extra.length) out[id] = extra;
  }
  return Object.keys(out).length ? out : undefined;
}

function editableGroups(raw: unknown, allowedWorkspaces?: Set<string>): OrganizerPlanGroup[] {
  if (!Array.isArray(raw) || raw.length === 0) throw invalid('Plan requires at least one group.');
  return raw.map((item, index) => {
    if (!isRecord(item)) throw invalid('Organizer group must be an object.');
    const workspaceId = requiredId(item.workspaceId, 'group.workspaceId');
    if (allowedWorkspaces && allowedWorkspaces.size > 0 && !allowedWorkspaces.has(workspaceId))
      throw invalid(`Group workspaceId '${workspaceId}' is outside the declared scope.`);
    const collection = collectionName(item.collection);
    const tags = tagList(item.tags);
    const included = typeof item.included === 'boolean' ? item.included : true;
    const imageIds = idList(item.imageIds, 'group.imageIds', !included);
    const imageTags = imageTagsOf(item.imageTags, imageIds, tags);
    if (included && !collection && tags.length === 0 && !imageTags)
      throw invalid('Each included group must propose a collection name or at least one tag.');
    return {
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 120)
          : `grp_${index + 1}_${crypto.randomUUID().slice(0, 8)}`,
      workspaceId,
      collection,
      tags,
      imageIds,
      ...(imageTags ? { imageTags } : {}),
      reason: optionalString(item.reason, 'group.reason', 400) ?? '',
      included,
    };
  });
}

/** The group narrowed to `imageIds`, with its per-image extras narrowed too. */
function withImages(group: OrganizerPlanGroup, imageIds: string[]): OrganizerPlanGroup {
  const { imageTags, ...rest } = group;
  const kept = new Set(imageIds);
  const keptTags = imageTags
    ? Object.fromEntries(Object.entries(imageTags).filter(([id]) => kept.has(id)))
    : undefined;
  return {
    ...rest,
    imageIds,
    ...(keptTags && Object.keys(keptTags).length ? { imageTags: keptTags } : {}),
  };
}

/** Keeps only the ids that are live in the group's workspace; returns the rest as skipped. */
function resolveGroups(groups: OrganizerPlanGroup[], byId: Map<string, OrganizerImage>) {
  const skipped = new Set<string>();
  const resolved: OrganizerPlanGroup[] = [];
  for (const group of groups) {
    const live = group.imageIds.filter((id) => {
      const ok = byId.get(id)?.workspaceId === group.workspaceId;
      if (!ok) skipped.add(id);
      return ok;
    });
    if (live.length > 0) resolved.push(withImages(group, live));
  }
  return { groups: resolved, skipped: [...skipped] };
}

const planImageIds = (plan: Pick<OrganizerPlan, 'groups' | 'unchangedIds'>) =>
  new Set([...plan.groups.flatMap((group) => group.imageIds), ...plan.unchangedIds]);

const now = () => new Date().toISOString();

export interface PlanContext {
  store: PlanStore;
  catalog: Catalog;
  runtime: ExtensionServerContext['runtime'];
  wildcards: ExtensionServerContext['wildcards'];
  settings: () => Promise<OrganizerSettings>;
  log: ExtensionServerContext['log'];
}

function readPlan({ store }: PlanContext, planId: unknown): OrganizerPlan {
  const id = requiredId(planId, 'planId');
  const plan = store.read(id);
  if (!plan) throw fail('plan_not_found', `Organizer plan '${id}' was not found.`, 404);
  return plan;
}

/** `organizer_propose_plan`: an agent's plan, stored as `pending_review`. Nothing is written. */
export async function proposePlan(context: PlanContext, args: Input): Promise<OrganizerPlan> {
  const workspaceIds =
    args.workspaceIds === undefined ? [] : idList(args.workspaceIds, 'workspaceIds', true);
  const declared = new Set(workspaceIds);
  const groups = editableGroups(args.groups, declared.size > 0 ? declared : undefined);
  const allWorkspaces = [
    ...new Set([...workspaceIds, ...groups.map((group) => group.workspaceId)]),
  ];
  const unchangedInput =
    args.unchangedIds === undefined ? [] : idList(args.unchangedIds, 'unchangedIds', true);
  const requested = [...new Set([...groups.flatMap((group) => group.imageIds), ...unchangedInput])];
  // A plan covers at most MAX_ORGANIZER_IMAGES; a larger proposal is refused, never cut.
  if (requested.length > MAX_ORGANIZER_IMAGES)
    throw fail(
      'too_many_images',
      `An organizer plan can cover up to ${MAX_ORGANIZER_IMAGES} images; this one has ${requested.length}. Narrow the scope.`,
    );
  const found = await queryCatalog(context.catalog, { imageIds: requested });
  const byId = new Map(found.images.map((image) => [image.id, image]));
  const resolved = resolveGroups(groups, byId);
  if (resolved.groups.length === 0)
    throw invalid('None of the proposed images belong to active catalog workspaces.');
  const unchangedIds = unchangedInput.filter((id) => byId.has(id));
  const at = now();
  return context.store.save({
    id: `org_${crypto.randomUUID().slice(0, 12)}`,
    source: 'agent',
    agentLabel: optionalString(args.agentLabel, 'agentLabel', 120) ?? 'External Agent',
    status: 'pending_review',
    workspaceIds: allWorkspaces,
    mode: 'full',
    guidance: optionalString(args.guidance, 'guidance', 500),
    totalImages: new Set([...resolved.groups.flatMap((group) => group.imageIds), ...unchangedIds])
      .size,
    groups: resolved.groups,
    existingCollections: found.existingCollectionsByWorkspace,
    unchangedIds,
    operationIds: [],
    skippedImageIds: resolved.skipped,
    error: null,
    createdAt: at,
    updatedAt: at,
    confirmedAt: null,
    appliedAt: null,
    undoneAt: null,
  });
}

/** `organizer_get_plan`: one plan, or the 20 newest as summaries. */
export function getPlan(context: PlanContext, args: Input) {
  if (args.planId === undefined)
    return {
      plans: context.store.list(20).map((plan) => ({
        planId: plan.id,
        status: plan.status,
        source: plan.source,
        agentLabel: plan.agentLabel,
        workspaceIds: plan.workspaceIds,
        totalImages: plan.totalImages,
        groupCount: plan.groups.length,
        ...(plan.progress ? { progress: plan.progress } : {}),
        createdAt: plan.createdAt,
        updatedAt: plan.updatedAt,
      })),
    };
  return readPlan(context, args.planId);
}

/**
 * Confirms a plan, optionally with the user's review edits. Edits may only narrow or rearrange
 * the reviewed plan: groups stay in the plan's workspaces, images stay in its original image set,
 * and every id is re-resolved against the catalog. A `failed` plan is confirmed again without
 * edits, so Apply finishes only the batches that were not written.
 */
export async function confirmPlan(
  context: PlanContext,
  planId: unknown,
  edits?: { groups?: unknown },
): Promise<OrganizerPlan> {
  const id = requiredId(planId, 'planId');
  return withPlanLock(id, async () => {
    const existing = readPlan(context, id);
    const retry =
      existing.status === 'failed' && existing.confirmedAt !== null && existing.groups.length > 0;
    if (existing.status !== 'pending_review' && existing.status !== 'confirmed' && !retry)
      throw fail(
        'plan_status',
        `The organizer plan cannot do that in its current status (${existing.status}).`,
        409,
      );
    let groups = existing.groups;
    let skipped = existing.skippedImageIds;
    if (edits?.groups !== undefined && !retry) {
      const edited = editableGroups(edits.groups, new Set(existing.workspaceIds));
      const original = planImageIds(existing);
      const outside = edited
        .flatMap((group) => group.imageIds)
        .filter((imageId) => !original.has(imageId));
      if (outside.length)
        throw invalid(`${outside.length} images are not part of the reviewed plan.`);
      const included = edited.filter((group) => group.imageIds.length > 0);
      const found = await queryCatalog(context.catalog, {
        imageIds: [...new Set(included.flatMap((group) => group.imageIds))],
      });
      const resolved = resolveGroups(
        included,
        new Map(found.images.map((image) => [image.id, image])),
      );
      groups = [...resolved.groups, ...edited.filter((group) => group.imageIds.length === 0)];
      skipped = [...new Set([...skipped, ...resolved.skipped])];
    }
    const at = now();
    return context.store.save({
      ...existing,
      groups,
      skippedImageIds: skipped,
      status: 'confirmed',
      error: null,
      confirmedAt: existing.confirmedAt ?? at,
      updatedAt: at,
    });
  });
}

interface ApplyBatch {
  workspaceId: string;
  imageIds: string[];
  addTags?: string[];
  addToCollection?: string;
  /** One unit per image of the batch: `group|part|image`. */
  units: string[];
}

/**
 * The organize calls of a plan. Per group: one call (per 100 images) with the collection and the
 * tags every image gets, then one call per extra tag for only the images that have it. Units that
 * were already written (`appliedBatches`) are left out.
 */
function planBatches(groups: OrganizerPlanGroup[], applied: ReadonlySet<string>): ApplyBatch[] {
  const batches: ApplyBatch[] = [];
  const push = (
    group: OrganizerPlanGroup,
    part: string,
    ids: string[],
    change: Pick<ApplyBatch, 'addTags' | 'addToCollection'>,
  ) => {
    const pending = ids.filter((id) => !applied.has(`${group.id}|${part}|${id}`));
    for (let offset = 0; offset < pending.length; offset += MAX_ORGANIZE_BATCH) {
      const chunk = pending.slice(offset, offset + MAX_ORGANIZE_BATCH);
      batches.push({
        workspaceId: group.workspaceId,
        imageIds: chunk,
        ...change,
        units: chunk.map((id) => `${group.id}|${part}|${id}`),
      });
    }
  };
  for (const group of groups) {
    if (!group.included || group.imageIds.length === 0) continue;
    const collection = group.collection.trim();
    if (collection || group.tags.length)
      push(group, 'base', group.imageIds, {
        ...(group.tags.length ? { addTags: group.tags } : {}),
        ...(collection ? { addToCollection: collection } : {}),
      });
    for (const tag of new Set(Object.values(group.imageTags ?? {}).flat())) {
      if (group.tags.includes(tag)) continue;
      const ids = group.imageIds.filter((id) => group.imageTags?.[id]?.includes(tag));
      if (ids.length) push(group, `tag:${tag}`, ids, { addTags: [tag] });
    }
  }
  return batches;
}

/** The tags an image of a group ends up with: the group's tags plus its own extras. */
const tagsFor = (group: OrganizerPlanGroup, id: string) => [
  ...new Set([...group.tags, ...(group.imageTags?.[id] ?? [])]),
];

/**
 * Re-reads every image before the first write. An image that was trashed, moved to another
 * workspace or would pass the tag limit leaves the plan (it goes to `skippedImageIds`), and the
 * plan is saved for the user to review again. Returns the ids that drifted.
 */
async function dropDriftedImages(context: PlanContext, plan: OrganizerPlan) {
  const ids = [...new Set(plan.groups.filter((g) => g.included).flatMap((g) => g.imageIds))];
  if (ids.length === 0) return { plan, drifted: [] as string[] };
  const live = new Map(
    (await queryCatalog(context.catalog, { imageIds: ids })).images.map((image) => [
      image.id,
      image,
    ]),
  );
  const drifted = new Set<string>();
  for (const group of plan.groups) {
    if (!group.included) continue;
    for (const id of group.imageIds) {
      const image = live.get(id);
      if (!image || image.workspaceId !== group.workspaceId) drifted.add(id);
      else if (new Set([...image.tags, ...tagsFor(group, id)]).size > MAX_CATALOG_TAGS)
        drifted.add(id);
    }
  }
  if (drifted.size === 0) return { plan, drifted: [] as string[] };
  const next = context.store.save({
    ...plan,
    groups: plan.groups
      .map((group) =>
        withImages(
          group,
          group.imageIds.filter((id) => !drifted.has(id)),
        ),
      )
      .filter((group) => group.imageIds.length > 0),
    skippedImageIds: [...new Set([...plan.skippedImageIds, ...drifted])],
    updatedAt: now(),
  });
  return { plan: next, drifted: [...drifted] };
}

/** Back to review: an apply that wrote nothing leaves a plan the user can edit and try again. */
const backToReview = (context: PlanContext, plan: OrganizerPlan, message: string) =>
  context.store.save({
    ...plan,
    status: 'pending_review',
    error: message.slice(0, 500),
    confirmedAt: null,
    updatedAt: now(),
  });

/**
 * Writes a confirmed plan through `ctx.catalog.organize`, one saved batch at a time. When it
 * stops before the first write, the plan returns to `pending_review`; after one, it is `failed`
 * and keeps what was written, to finish or undo.
 */
export async function applyPlan(
  context: PlanContext,
  planId: unknown,
  source?: 'ui' | 'agent',
): Promise<OrganizerPlan> {
  const id = requiredId(planId, 'planId');
  return withPlanLock(id, async () => {
    let existing = readPlan(context, id);
    if (existing.status === 'applied') return existing;
    if (existing.status !== 'confirmed')
      throw fail(
        'plan_not_confirmed',
        'Confirm the organizer plan in Studio before applying it.',
        409,
      );
    const applied = new Set(existing.appliedBatches ?? []);
    const refuse = (error: ToolError) => {
      if (applied.size === 0) backToReview(context, existing, error.message);
      else
        context.store.save({
          ...existing,
          status: 'failed',
          error: error.message,
          updatedAt: now(),
        });
      return error;
    };
    const drift = await dropDriftedImages(context, existing);
    existing = drift.plan;
    if (drift.drifted.length > 0)
      throw refuse(
        fail(
          'plan_stale',
          `${drift.drifted.length} images changed since the plan was made and left it. Review the plan again.`,
          409,
        ),
      );

    const batches = planBatches(existing.groups, applied);
    if (batches.length === 0) {
      if (applied.size > 0) {
        // Every batch was written before (a retried run): the plan is applied.
        const at = now();
        return context.store.save({
          ...existing,
          status: 'applied',
          appliedAt: existing.appliedAt ?? at,
          updatedAt: at,
        });
      }
      throw refuse(invalid('Select at least one group with images to apply.'));
    }
    const perWorkspace = new Map<string, number>();
    for (const batch of batches)
      perWorkspace.set(batch.workspaceId, (perWorkspace.get(batch.workspaceId) ?? 0) + 1);
    const crowded = [...perWorkspace.values()].find(
      (count) => count > MAX_RUN_OPERATIONS_PER_WORKSPACE,
    );
    if (crowded !== undefined)
      throw refuse(
        fail(
          'too_many_batches',
          `This plan needs ${crowded} changes in one workspace; the most is ${MAX_RUN_OPERATIONS_PER_WORKSPACE}. Apply fewer groups.`,
        ),
      );

    // From here on the plan is part of the history, also when it was a draft.
    const { draft, ...stored } = existing;
    let current = context.store.save({
      ...stored,
      status: 'applying',
      error: null,
      updatedAt: now(),
    });
    for (const batch of batches) {
      try {
        // eslint-disable-next-line no-await-in-loop -- each batch is saved before the next one.
        const result = await context.catalog.organize({
          source: source ?? existing.source,
          workspaceId: batch.workspaceId,
          imageIds: batch.imageIds,
          ...(batch.addTags ? { addTags: batch.addTags } : {}),
          ...(batch.addToCollection ? { addToCollection: batch.addToCollection } : {}),
        });
        // Every written batch is saved at once, so a crash leaves an undoable record.
        current = context.store.save({
          ...current,
          operationIds: result.operationId
            ? [...current.operationIds, result.operationId]
            : current.operationIds,
          appliedBatches: [...(current.appliedBatches ?? []), ...batch.units],
          updatedAt: now(),
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to apply organize batches.';
        if (current.appliedBatches?.length)
          context.store.save({
            ...current,
            status: 'failed',
            error: message.slice(0, 500),
            updatedAt: now(),
          });
        else backToReview(context, { ...current, ...(draft ? { draft } : {}) }, message);
        throw fail('apply_failed', message.slice(0, 300), 409);
      }
    }
    const at = now();
    return context.store.save({ ...current, status: 'applied', appliedAt: at, updatedAt: at });
  });
}

/**
 * Run-level undo. Every operation is checked first: while a newer change in one of the run's
 * workspaces is active, nothing is reversed and the call answers `newer_change`. An operation
 * whose history is gone is reported in `undoMissingOperationIds`, never counted as undone; the
 * plan is then `partially_undone`.
 */
export async function undoPlan(context: PlanContext, planId: unknown): Promise<OrganizerPlan> {
  const id = requiredId(planId, 'planId');
  return withPlanLock(id, async () => {
    const existing = readPlan(context, id);
    if (existing.status === 'undone') return existing;
    if (
      existing.status !== 'applied' &&
      existing.status !== 'failed' &&
      existing.status !== 'partially_undone'
    )
      throw fail(
        'plan_status',
        `The organizer plan cannot do that in its current status (${existing.status}).`,
        409,
      );
    const undone = new Set(existing.undoneOperationIds ?? []);
    const pendingOperationIds = existing.operationIds.filter((opId) => !undone.has(opId));
    const { blockingOperationId } = await context.catalog.checkUndo(pendingOperationIds);
    if (blockingOperationId)
      throw fail(
        'newer_change',
        `Undo the newer change ${blockingOperationId} first. Open Recent changes in Tags or Collections.`,
        409,
      );

    const skipped = new Set(existing.skippedImageIds);
    const missing = new Set(existing.undoMissingOperationIds ?? []);
    // Newest first, so collection creation and tag deltas unwind cleanly.
    for (const operationId of [...pendingOperationIds].reverse()) {
      let result: Awaited<ReturnType<Catalog['undo']>>;
      try {
        // eslint-disable-next-line no-await-in-loop -- undo runs newest first, one at a time.
        result = await context.catalog.undo(operationId);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Undo failed.';
        context.store.save({
          ...existing,
          skippedImageIds: [...skipped],
          undoneOperationIds: [...undone],
          undoMissingOperationIds: [...missing],
          error: message.slice(0, 500),
          updatedAt: now(),
        });
        if ((error as { code?: unknown }).code === 'newer_change') {
          // A change landed between the check and this batch: keep what was reversed, say so.
          throw fail(
            'newer_change',
            error instanceof Error ? error.message : 'A newer change is active.',
            409,
          );
        }
        throw error;
      }
      if (!result) {
        missing.add(operationId);
        continue;
      }
      undone.add(operationId);
      for (const skippedId of result.skippedImageIds) skipped.add(skippedId);
    }
    const at = now();
    return context.store.save({
      ...existing,
      status: missing.size > 0 ? 'partially_undone' : 'undone',
      skippedImageIds: [...skipped],
      undoneOperationIds: [...undone],
      undoMissingOperationIds: [...missing],
      error: null,
      undoneAt: at,
      updatedAt: at,
    });
  });
}

// --- Per-image results -> plan (merge pass) ----------------------------------------------

interface ImageResult {
  id: string;
  workspaceId: string;
  tags: string[];
  collection: string | null;
}

/** Normalized whole name: case, accents and separators folded, plural "s" dropped. */
function collectionKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .map(singular)
    .join(' ');
}

/**
 * The workspace collection a suggested name nearly matches: the same first word, and the words of
 * one name include all the words of the other. "Environments & Worlds" lands in an existing
 * "Environments"; "Concept Art" stays apart from "Art".
 */
export function nearCollection(name: string, existing: readonly string[]): string | undefined {
  const words = collectionKey(name).split(' ').filter(Boolean);
  if (!words.length) return undefined;
  return existing.find((candidate) => {
    const other = collectionKey(candidate).split(' ').filter(Boolean);
    if (!other.length || other[0] !== words[0]) return false;
    const [fewer, more] = other.length <= words.length ? [other, words] : [words, other];
    return fewer.every((word) => more.includes(word));
  });
}

/** Organize calls the group's base change and one extra tag need, at 100 images per call. */
const callsFor = (images: number) => Math.ceil(images / MAX_ORGANIZE_BATCH);

/**
 * Keeps a workspace's groups inside one run: the extra tags that the most images use stay, the
 * least used go. A group without a name or a tag left stays unchanged. Suggest uses it, so its
 * own plan can always be applied as it is.
 */
function fitRun(groups: OrganizerPlanGroup[], unchangedIds: string[]): OrganizerPlanGroup[] {
  const bySize = [...groups].sort((a, b) => b.imageIds.length - a.imageIds.length);
  let budget = MAX_RUN_OPERATIONS_PER_WORKSPACE;
  const fitted = new Set<OrganizerPlanGroup>();
  for (const group of bySize) {
    const calls = group.collection || group.tags.length ? callsFor(group.imageIds.length) : 0;
    if (calls > budget) continue;
    budget -= calls;
    fitted.add(group);
  }
  const extras = [...fitted].flatMap((group) => {
    const uses = new Map<string, number>();
    for (const tag of Object.values(group.imageTags ?? {}).flat())
      uses.set(tag, (uses.get(tag) ?? 0) + 1);
    return [...uses].map(([tag, count]) => ({ group, tag, count }));
  });
  const keep = new Map<OrganizerPlanGroup, Set<string>>();
  for (const { group, tag, count } of extras.sort((a, b) => b.count - a.count)) {
    if (callsFor(count) > budget) continue;
    budget -= callsFor(count);
    keep.set(group, (keep.get(group) ?? new Set()).add(tag));
  }
  return groups.flatMap((group) => {
    const { imageTags, ...rest } = group;
    const kept: Record<string, string[]> = {};
    if (fitted.has(group))
      for (const [id, tags] of Object.entries(imageTags ?? {})) {
        const own = tags.filter((tag) => keep.get(group)?.has(tag));
        if (own.length) kept[id] = own;
      }
    const named = fitted.has(group) && (group.collection !== '' || group.tags.length > 0);
    const imageIds = named ? group.imageIds : group.imageIds.filter((id) => kept[id]);
    unchangedIds.push(...group.imageIds.filter((id) => !imageIds.includes(id)));
    if (!imageIds.length) return [];
    return [{ ...rest, imageIds, ...(Object.keys(kept).length ? { imageTags: kept } : {}) }];
  });
}

/**
 * The merge pass. Per workspace it folds tags and collections by their normalized name onto the
 * workspace's existing name when there is one (for collections, also a nearly equal one), else
 * onto the most used spelling. A new tag that fewer than `minTagUses` images have is left out.
 * Then it groups images by collection: tags every image of a group shares become the group's
 * tags, the most used of the rest stay that image's own extras. Images with nothing to add stay
 * unchanged, and each workspace's groups fit one run.
 */
function mergeResults(
  results: ImageResult[],
  vocabulary: Pick<
    OrganizerScopeResult,
    'existingTagsByWorkspace' | 'existingCollectionsByWorkspace'
  >,
  {
    locale,
    minTagUses,
    maxExtraTags,
    wanted = [],
  }: {
    locale: OrganizerLocale;
    minTagUses: number;
    maxExtraTags: number;
    /** Words of the user's guidance and lists: kept and preferred, as the workspace's tags are. */
    wanted?: readonly string[];
  },
) {
  const byWorkspace = new Map<string, ImageResult[]>();
  for (const result of results)
    byWorkspace.set(result.workspaceId, [...(byWorkspace.get(result.workspaceId) ?? []), result]);
  const groups: OrganizerPlanGroup[] = [];
  const unchangedIds: string[] = [];
  const newTags = new Set<string>();
  for (const [workspaceId, items] of byWorkspace) {
    const workspaceGroups: OrganizerPlanGroup[] = [];
    const canonical = (
      names: string[],
      existing: readonly string[],
      key: (value: string) => string,
    ) => {
      const counts = new Map<string, Map<string, number>>();
      for (const name of names) {
        const k = key(name);
        if (!k) continue;
        const spellings = counts.get(k) ?? new Map<string, number>();
        spellings.set(name, (spellings.get(name) ?? 0) + 1);
        counts.set(k, spellings);
      }
      const pick = new Map<string, string>();
      for (const [k, spellings] of counts) {
        const known = existing.find((name) => key(name) === k);
        pick.set(k, known ?? [...spellings.entries()].sort((a, b) => b[1] - a[1])[0]![0]);
      }
      return (name: string) => pick.get(key(name)) ?? name;
    };
    const existingTags = vocabulary.existingTagsByWorkspace[workspaceId] ?? [];
    const tagName = canonical(
      items.flatMap((item) => item.tags),
      existingTags,
      tagKey,
    );
    const knownTags = new Set(existingTags.map(tagKey));
    const existingCollections = vocabulary.existingCollectionsByWorkspace[workspaceId] ?? [];
    const foldedCollection = canonical(
      items.flatMap((item) => (item.collection ? [item.collection] : [])),
      existingCollections,
      collectionKey,
    );
    const collectionOf = (name: string) =>
      existingFor(name, existingCollections) ??
      topicFor(name)?.names[locale] ??
      foldedCollection(name);
    const tagUses = new Map<string, number>();
    for (const item of items)
      for (const tag of new Set(item.tags.map(tagName)))
        tagUses.set(tag, (tagUses.get(tag) ?? 0) + 1);
    const preferred = (tag: string) => knownTags.has(tagKey(tag)) || wanted.includes(tag);
    const useful = (tag: string) => preferred(tag) || tagUses.get(tag)! >= minTagUses;
    const byCollection = new Map<string, { collection: string; items: ImageResult[] }>();
    for (const item of items) {
      const tags = [...new Set(item.tags.map(tagName))].filter(useful);
      const collection = item.collection ? collectionOf(item.collection) : '';
      if (!collection && tags.length === 0) {
        unchangedIds.push(item.id);
        continue;
      }
      const key = collection ? collectionKey(collection) : '';
      const entry = byCollection.get(key) ?? { collection, items: [] };
      entry.items.push({ ...item, tags });
      byCollection.set(key, entry);
    }
    // The largest first, and the images that only get tags last.
    for (const entry of [...byCollection.values()].sort(
      (a, b) => Number(!a.collection) - Number(!b.collection) || b.items.length - a.items.length,
    )) {
      const shared = entry.items[0]!.tags.filter((tag) =>
        entry.items.every((item) => item.tags.includes(tag)),
      );
      const sharedSet = new Set(shared);
      const imageTags: Record<string, string[]> = {};
      for (const item of entry.items) {
        const extra = item.tags
          .filter((tag) => !sharedSet.has(tag))
          .sort(
            (a, b) =>
              Number(preferred(b)) - Number(preferred(a)) || tagUses.get(b)! - tagUses.get(a)!,
          )
          .slice(0, maxExtraTags);
        if (extra.length) imageTags[item.id] = extra;
      }
      workspaceGroups.push({
        id: `grp_${groups.length + workspaceGroups.length + 1}_${crypto.randomUUID().slice(0, 6)}`,
        workspaceId,
        collection: entry.collection,
        tags: shared,
        imageIds: entry.items.map((item) => item.id),
        ...(Object.keys(imageTags).length ? { imageTags } : {}),
        reason: '',
        included: true,
      });
    }
    const fitted = fitRun(workspaceGroups, unchangedIds);
    for (const group of fitted)
      for (const tag of [...group.tags, ...Object.values(group.imageTags ?? {}).flat()])
        if (!knownTags.has(tagKey(tag))) newTags.add(tag);
    groups.push(...fitted);
  }
  return { groups, unchangedIds, newTags: [...newTags] };
}

// --- Suggest: the zero-cost text heuristic ---------------------------------------------------

interface Topic {
  /** The collection's name in each language Studio has. */
  names: Record<OrganizerLocale, string>;
  /** Names earlier versions gave it, so an existing collection is found again. */
  earlier?: readonly string[];
  tag: string;
  hint: string;
  pattern: RegExp;
}

const wholeWord = (source: string) =>
  new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${source})(?![\\p{L}\\p{M}\\p{N}_])`, 'iu');

const TOPIC_CLUSTERS: Topic[] = [
  {
    names: { en: 'Characters & portraits', es: 'Personajes y retratos' },
    tag: 'character',
    hint: 'people and creatures, alone or in sheets',
    pattern: wholeWord(
      'character|portrait|face|hero|villain|knight|mage|warrior|avatar|person|girl|boy|man|woman|creature|monster|mascot|turnaround|sheet|expression|personajes?|retratos?|caras?|héroes?|heroínas?|caballeros?|mag[oa]s?|guerrer[oa]s?|criaturas?|monstruos?|mascotas?|personas?|villan[oa]s?',
    ),
  },
  {
    names: { en: 'Environments & worlds', es: 'Entornos y mundos' },
    tag: 'environment',
    hint: 'places, buildings and landscapes',
    pattern: wholeWord(
      'landscape|environment|forest|city|street|room|interior|exterior|sky|mountain|dungeon|castle|temple|ocean|architecture|building|scene|backdrop|background|paisajes?|entornos?|bosques?|ciudad(?:es)?|calles?|interior(?:es)?|exterior(?:es)?|cielos?|montañas?|castillos?|templos?|océanos?|arquitectura|edificios?|escenas?|fondos?|jardín|jardines|playas?',
    ),
  },
  {
    names: { en: 'Graphics & posters', es: 'Gráficos y carteles' },
    earlier: ['Graphics & Layouts'],
    tag: 'graphic',
    hint: 'posters, ornamental frames, logos and interface screens',
    pattern: wholeWord(
      'poster|logo|frame|border|emblem|icon|ui|interface|hud|menu|badge|banner|typography|layout|flyer|cartel(?:es)?|póster(?:es)?|marcos?|emblemas?|iconos?|interfaz|menú|tipografía|logotipos?',
    ),
  },
  {
    names: { en: 'Items & props', es: 'Objetos' },
    tag: 'props',
    hint: 'objects, weapons, tools and vehicles, alone or in sheets',
    pattern: wholeWord(
      'item|prop|sword|weapon|shield|potion|artifact|chest|tool|vehicle|ship|car|truck|bike|motorcycle|plane|train|boat|food|product|object|bottle|key|objetos?|espadas?|armas?|escudos?|poción|pociones|herramientas?|vehículos?|coches?|aviones?|barcos?|comida|productos?|botellas?|llaves?',
    ),
  },
  {
    names: { en: 'Style & lookdev', es: 'Estilo y acabado' },
    tag: 'lookdev',
    hint: 'tests of one look or style',
    pattern: wholeWord(
      'pixel|isometric|watercolor|oil|cel|anime|comic|cyberpunk|noir|sketch|concept|clay|lowpoly|voxel|vector|minimal|retro|vaporwave|acuarela|óleo|cómic|bocetos?|arcilla|píxel|minimalista',
    ),
  },
  {
    names: { en: 'Lighting & mood', es: 'Luz y ambiente' },
    tag: 'mood',
    hint: 'studies of light and atmosphere',
    pattern: wholeWord(
      'cinematic|neon|golden|sunset|night|moonlight|fog|dramatic|shadow|glow|studio|softbox|rim|bloom|volumetric|neón|atardecer|amanecer|noche|niebla|sombras?|resplandor|iluminación',
    ),
  },
];

/** The topic a suggested collection name stands for, in either language. */
const topicFor = (name: string) =>
  TOPIC_CLUSTERS.find((topic) => Object.values(topic.names).includes(name));

/**
 * The workspace collection a suggested name lands in. A topic is looked up by its name in every
 * language, so a change of Studio's language does not split a collection in two.
 */
const existingFor = (name: string, existing: readonly string[]) => {
  const topic = topicFor(name);
  const names = topic ? [name, ...Object.values(topic.names), ...(topic.earlier ?? [])] : [name];
  return names.map((candidate) => nearCollection(candidate, existing)).find(Boolean);
};

/** Words of a prompt that say nothing about what to look for later. */
const STOP_WORDS = new Set(
  [
    'una unas unos del las los que con por para sin sobre entre desde como muy más sus esta este esa ese al hay donde cada pero también imagen imágenes foto fotos crear genera estilo fondo color colores detalles',
    'the and with for that this from into onto your their its her his hers him she they them our out off are was were been being has have had not but all any each few some such than then too who whose which what when where while there here',
    'image images picture photo photograph photography photographic create generate generated imported make made use used using add show shows showing featuring feature features include includes including style styled high low detail details detailed quality best render rendered rendering art artwork very over under above below behind beside between near next around across along against through within without upon toward towards inside outside front back side top bottom left right center centre middle foreground',
    'one two three four five six seven eight nine ten first second third single double both another other several many more most less least only just also like same every whole full half',
    'soft light lit dark bright deep rich warm cool cold hot clean clear sharp smooth rough fine bold strong subtle heavy thin thick wide narrow tall short long small large big huge tiny little great good beautiful pretty nice perfect simple complex modern old new young ancient fresh dry wet round flat open closed empty visible natural realistic real true pure plain delicate elegant dramatic intricate vibrant gentle quiet calm loose tight slow fast',
    'red orange yellow green blue purple violet pink brown black white gray grey gold golden silver teal cyan magenta crimson emerald amber ivory cream beige navy color colors colour colours colored coloured palette tone tones',
    'shot view angle camera lens focus frame framed composition scene close closeup mid medium aspect ratio resolution pixels size background text edge edges surface texture textures pattern shape shapes line lines space area part parts piece pieces set',
  ]
    .join(' ')
    .split(' '),
);
/** An "-ing" word is what someone does in the picture, not what it is of. */
const isStopWord = (word: string) =>
  STOP_WORDS.has(word) || (word.length > 5 && /(?:ing|ly)$/.test(word));
/** Words of one prompt that may become tags, before the ones that no other image has go. */
const MAX_TEXT_CANDIDATES = 12;

const tagWords = (text: string) =>
  (text.match(/\p{L}[\p{L}\p{M}\p{N}_-]*/gu) ?? []).filter(
    (word) => word.length >= 3 && word.length <= 21,
  );

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface KnownTag {
  tag: string;
  pattern: RegExp;
}
/** Tags looked up in prompts; `sail-boat` also matches "sail boat". */
const lookup = (tags: readonly string[]): KnownTag[] =>
  tags
    .filter((tag) => tag.length >= 3)
    .map((tag) => ({
      tag,
      pattern: wholeWord(escapeRegExp(tag).replace(/[-_]/g, '[\\s_-]')),
    }));

/**
 * Tag candidates from one image's own text: workspace tags it mentions, then words of the user's
 * guidance and lists, then its top words.
 */
function ownCandidateTags(
  text: string,
  existing: readonly KnownTag[],
  guidance: readonly KnownTag[],
  lists: readonly KnownTag[],
  listLimit: number,
) {
  const tags: string[] = [];
  const add = (tag: string | null) => {
    if (tag && !tags.includes(tag)) tags.push(tag);
  };
  const lower = text.toLowerCase().normalize('NFC');
  for (const { tag, pattern } of existing) {
    if (tags.length >= 2) break;
    if (pattern.test(lower)) add(tag);
  }
  if (guidance.length) {
    const words = new Set((lower.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []).map(singular));
    for (const { tag, pattern } of guidance)
      if (pattern.test(lower) || words.has(singular(tag))) add(tag);
  }
  const own = tags.length;
  for (const { tag, pattern } of lists) {
    if (tags.length - own >= listLimit) break;
    if (pattern.test(lower)) add(tag);
  }
  const counts = new Map<string, number>();
  for (const word of tagWords(lower))
    if (!isStopWord(word)) counts.set(word, (counts.get(word) ?? 0) + 1);
  for (const [word] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
    if (tags.length >= MAX_TEXT_CANDIDATES) break;
    add(slugTag(word));
  }
  return tags;
}

/** The scope of an in-app plan, validated. */
export function planScope(input: Input) {
  const imageIds = input.imageIds === undefined ? [] : idList(input.imageIds, 'imageIds', true);
  if (imageIds.length > MAX_ORGANIZER_IMAGES)
    throw fail(
      'too_many_images',
      `An organizer plan can cover up to ${MAX_ORGANIZER_IMAGES} images; this one has ${imageIds.length}. Narrow the scope.`,
    );
  const mode =
    input.mode === undefined ? (imageIds.length ? 'selection' : 'unorganized') : input.mode;
  if (mode !== 'unorganized' && mode !== 'full' && mode !== 'selection')
    throw invalid('Choose a valid plan mode.');
  if (mode === 'selection' && !imageIds.length) throw invalid('Select at least one image.');
  if (mode !== 'selection' && imageIds.length) throw invalid('Use selection mode with imageIds.');
  return {
    mode,
    imageIds,
    workspaceIds:
      input.workspaceIds === undefined ? [] : idList(input.workspaceIds, 'workspaceIds', true),
    guidance: optionalString(input.guidance, 'guidance', 500),
  } as const;
}

/** The words of the user's guidance that can become tags. */
const guidanceTerms = (guidance: string | null) =>
  tagWords((guidance ?? '').toLowerCase().normalize('NFC')).filter((term) => !isStopWord(term));

/** Image results from each image's own prompt and existing tags (the free text heuristic). */
function textResults(
  found: OrganizerScopeResult,
  guidance: readonly string[],
  lists: { tags: readonly string[]; limit: number } = { tags: [], limit: 0 },
): Map<string, ImageResult> {
  const guided = lookup(guidance);
  const listed = lookup(lists.tags);
  const existing = Object.fromEntries(
    Object.entries(found.existingTagsByWorkspace).map(([id, tags]) => [id, lookup(tags)]),
  );
  return new Map(
    found.images.map((image) => {
      const text = (image.prompt ?? '').normalize('NFC').trim();
      const labels = image.tags.join(' ').replace(/[-_]/g, ' ').normalize('NFC');
      const cluster =
        TOPIC_CLUSTERS.find((candidate) => candidate.pattern.test(text)) ??
        TOPIC_CLUSTERS.find((candidate) => candidate.pattern.test(labels));
      const own = ownCandidateTags(
        text,
        existing[image.workspaceId] ?? [],
        guided,
        listed,
        lists.limit,
      );
      return [
        image.id,
        {
          id: image.id,
          workspaceId: image.workspaceId,
          tags: [...new Set([...(cluster ? [cluster.tag] : []), ...own])].filter(
            (tag) => !image.tags.includes(tag),
          ),
          collection: cluster?.names.en ?? null,
        },
      ];
    }),
  );
}

/** Plans that are looking at images, so Cancel can stop them. One runs at a time (one GPU). */
const analyses = new Map<string, { abort: AbortController; done: Promise<void> }>();
let reservingAnalysis = false;

// Only one analyze() runs at a time and live cancelPlan() awaits run.done, so withPlanLock only
// needs to serialize confirmPlan, applyPlan, undoPlan, and orphaned cancelPlan.
const planLocks = new Map<string, Promise<unknown>>();
async function withPlanLock<T>(planId: string, work: () => Promise<T>): Promise<T> {
  const previous = planLocks.get(planId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  planLocks.set(planId, next);
  try {
    return await next;
  } finally {
    if (planLocks.get(planId) === next) planLocks.delete(planId);
  }
}

/** Stops every running analysis; the server's `stop()` calls it. */
export async function stopAnalyses() {
  for (const run of analyses.values()) run.abort.abort();
  await Promise.all([...analyses.values()].map((run) => run.done));
}

// The model's fallback collections and what belongs in each. No fallback tags: a broad word such
// as character or mood only repeats the collection, so the model names what it sees instead.
const fallbackFor = (locale: OrganizerLocale, existing: readonly string[]) => ({
  // A topic the workspace already has under a near name is left out, so the model does not split
  // images between the two.
  collections: TOPIC_CLUSTERS.map((topic) => topic.names[locale]).filter(
    (name) => !existingFor(name, existing),
  ),
  hints: Object.fromEntries(TOPIC_CLUSTERS.map((topic) => [topic.names[locale], topic.hint])),
});

/** The background part of a `local` plan: look at each image, then merge as Suggest does. */
async function analyze(
  context: PlanContext,
  plan: OrganizerPlan,
  found: OrganizerScopeResult,
  locale: OrganizerLocale,
  signal: AbortSignal,
) {
  let current = plan;
  const save = (change: Partial<OrganizerPlan>) => {
    current = context.store.save({ ...current, ...change, updatedAt: now() });
  };
  try {
    const settings = await context.settings();
    const extraTags = await wildcardTags(context.wildcards, settings, signal);
    const vocabularies = new Map<string, ReturnType<typeof visionVocabulary>>();
    const { modelLabel, answers } = await lookAtImages({
      runtime: context.runtime,
      catalog: context.catalog,
      store: context.store,
      images: found.images,
      vocabularyFor: (workspaceId) => {
        let vocabulary = vocabularies.get(workspaceId);
        if (!vocabulary) {
          const collections = found.existingCollectionsByWorkspace[workspaceId] ?? [];
          vocabulary = visionVocabulary(
            found.existingTagsByWorkspace[workspaceId] ?? [],
            collections,
            fallbackFor(locale, collections),
            extraTags,
          );
          vocabularies.set(workspaceId, vocabulary);
        }
        return vocabulary;
      },
      newTagLimit: settings.newTagLimit,
      guidance: plan.guidance,
      signal,
      onProgress: ({ phase, done }) =>
        save({ progress: { phase, done, total: found.images.length } }),
    });
    const fallback = textResults(found, guidanceTerms(plan.guidance));
    const results = found.images.map((image) => {
      const answer = answers.get(image.id);
      return answer
        ? {
            id: image.id,
            workspaceId: image.workspaceId,
            tags: [...answer.tags, ...answer.newTags],
            collection: answer.collection,
          }
        : fallback.get(image.id)!;
    });
    // The model named what it saw, so a tag that only one image has stays.
    const merged = mergeResults(results, found, {
      locale,
      minTagUses: 1,
      maxExtraTags: MAX_IMAGE_EXTRA_TAGS,
    });
    const { progress: _progress, ...rest } = current;
    current = context.store.save({
      ...rest,
      status: 'pending_review',
      modelLabel,
      groups: merged.groups,
      unchangedIds: merged.unchangedIds,
      ...(merged.newTags.length ? { newTags: merged.newTags } : {}),
      updatedAt: now(),
    });
  } catch (error) {
    const { progress: _progress, ...rest } = current;
    const cancelled = signal.aborted;
    if (!cancelled)
      context.log.warn(
        `Look at the images failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    context.store.save({
      ...rest,
      status: cancelled ? 'cancelled' : 'failed',
      error: cancelled
        ? null
        : (error as { code?: unknown }).code === 'model_missing'
          ? 'model_missing'
          : (error instanceof Error ? error.message : 'The local model failed.').slice(0, 500),
      updatedAt: now(),
    });
  }
}

/**
 * Suggest. Without `look`, the free text heuristic: it reads only each image's own prompt and
 * existing tags (never its origin), so a tag lands only on the images whose own text has it. With
 * `look`, the plan starts `analyzing` and the local model looks at each image in the background;
 * an image it cannot read falls back to its prompt. Either way nothing changes before Apply.
 */
export async function suggestPlan(
  context: PlanContext,
  input: Input,
  source: 'ui' | 'agent' = 'ui',
): Promise<OrganizerPlan> {
  if (
    source === 'agent' &&
    Object.keys(input).some((key) => !Object.hasOwn(suggestSchema.properties, key))
  )
    throw invalid('Check the arguments against the tool schema.');
  const scope = planScope(input);
  const look = input.look === true || input.lookAtImages === true;
  if (look) {
    if (analyses.size > 0 || reservingAnalysis)
      throw fail('busy', 'Another plan is looking at images. Wait for it or cancel it.', 409);
    reservingAnalysis = true;
  }
  try {
    if (look) {
      const summary = await context.runtime.status().catch(() => null);
      if (!summary?.available || !summary.models.some((model) => model.installed))
        throw fail('model_missing', 'Download a model in Settings → Extensions first.', 409);
    }
    const found = await queryCatalog(context.catalog, {
      workspaceIds: scope.workspaceIds.length ? scope.workspaceIds : undefined,
      imageIds: scope.mode === 'selection' ? scope.imageIds : undefined,
      unorganizedOnly: scope.mode === 'unorganized',
    });
    if (found.images.length === 0) {
      if (source === 'ui' && scope.mode === 'unorganized') {
        const all = await queryCatalog(context.catalog, { workspaceIds: scope.workspaceIds, limit: 1 });
        if (all.images.length) throw fail('all_tidy', 'Every image is organized.');
      }
      throw fail('no_images', 'No images matched this scope.');
    }
    const at = now();
    const locale: OrganizerLocale = input.locale === 'es' ? 'es' : 'en';
    const base: OrganizerPlan = {
      id: `org_${crypto.randomUUID().slice(0, 12)}`,
      source,
      ...(source === 'ui' && input.draft === true ? { draft: true } : {}),
      engine: look ? 'local' : 'suggest',
      agentLabel:
        source === 'agent'
          ? (optionalString(input.agentLabel, 'agentLabel', 120) ?? 'External Agent')
          : 'Suggest',
      status: look ? 'analyzing' : 'pending_review',
      workspaceIds: scope.workspaceIds.length
        ? scope.workspaceIds
        : [...new Set(found.images.map((image) => image.workspaceId))],
      mode: scope.mode,
      guidance: scope.guidance,
      totalImages: found.images.length,
      ...(found.truncated ? { truncated: true } : {}),
      existingCollections: found.existingCollectionsByWorkspace,
      groups: [],
      unchangedIds: [],
      operationIds: [],
      skippedImageIds: [],
      error: null,
      createdAt: at,
      updatedAt: at,
      confirmedAt: null,
      appliedAt: null,
      undoneAt: null,
    };
    if (look) {
      const plan = context.store.save({
        ...base,
        progress: { phase: 'starting', done: 0, total: found.images.length },
      });
      const abort = new AbortController();
      const done = analyze(context, plan, found, locale, abort.signal).finally(() =>
        analyses.delete(plan.id),
      );
      analyses.set(plan.id, { abort, done });
      return plan;
    }
    const settings = await context.settings();
    const listTags = await wildcardTags(
      context.wildcards,
      settings,
      new AbortController().signal,
    ).catch((error: unknown) => {
      context.log.warn(
        `Lists were not read: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [];
    });
    const guidance = guidanceTerms(scope.guidance);
    found.existingTagsByWorkspace = await tagsInUse(context.catalog, found.existingTagsByWorkspace);
    const results = textResults(found, guidance, { tags: listTags, limit: settings.newTagLimit });
    const merged = mergeResults([...results.values()], found, {
      locale,
      wanted: [...guidance, ...listTags],
      minTagUses: MIN_TEXT_TAG_USES,
      maxExtraTags: MAX_TEXT_EXTRA_TAGS,
    });
    return context.store.save({
      ...base,
      groups: merged.groups,
      unchangedIds: merged.unchangedIds,
      ...(merged.newTags.length ? { newTags: merged.newTags } : {}),
    });
  } finally {
    if (look) reservingAnalysis = false;
  }
}

/** The plan that is looking at images now, so a view that opens again can show it. */
export const runningPlan = (context: PlanContext): OrganizerPlan | null => {
  const [id] = analyses.keys();
  return id ? context.store.read(id) : null;
};

/** Puts a plan that wrote nothing aside: it leaves the review and is never applied. */
export async function dismissPlan(context: PlanContext, planId: unknown): Promise<OrganizerPlan> {
  const id = requiredId(planId, 'planId');
  return withPlanLock(id, async () => {
    const plan = readPlan(context, id);
    if (plan.status === 'dismissed') return plan;
    const open =
      plan.status === 'pending_review' || plan.status === 'confirmed' || plan.status === 'failed';
    if (!open || plan.operationIds.length)
      throw fail(
        'plan_status',
        `The organizer plan cannot do that in its current status (${plan.status}).`,
        409,
      );
    return context.store.save({ ...plan, status: 'dismissed', error: null, updatedAt: now() });
  });
}

/** Stops a plan that is looking at images; it ends `cancelled`. */
export async function cancelPlan(context: PlanContext, planId: unknown): Promise<OrganizerPlan> {
  const id = requiredId(planId, 'planId');
  const run = analyses.get(id);
  if (!run) {
    return withPlanLock(id, async () => {
      const plan = readPlan(context, id);
      if (plan.status === 'cancelled') return plan;
      if (plan.status === 'analyzing') {
        const { progress: _progress, ...rest } = plan;
        return context.store.save({
          ...rest,
          status: 'cancelled',
          error: null,
          updatedAt: now(),
        });
      }
      throw fail(
        'plan_status',
        `The organizer plan cannot do that in its current status (${plan.status}).`,
        409,
      );
    });
  }
  run.abort.abort();
  await run.done;
  return readPlan(context, id);
}
