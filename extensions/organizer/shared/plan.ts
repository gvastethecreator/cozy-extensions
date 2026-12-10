// The Organizer plan, shared by the server and the view. A plan holds image ids only; every
// Library change goes through Studio's `ctx.catalog.organize`.

export type OrganizerPlanStatus =
  | 'analyzing'
  | 'pending_review'
  | 'confirmed'
  | 'applying'
  | 'applied'
  | 'undone'
  /** Run undo reversed only part of the run; `undoMissingOperationIds` names the rest. */
  | 'partially_undone'
  | 'failed'
  | 'cancelled';

export interface OrganizerPlanGroup {
  id: string;
  workspaceId: string;
  collection: string;
  /** Tags every image of the group gets. */
  tags: string[];
  imageIds: string[];
  /**
   * Extra tags for single images, on top of `tags`. An image gets only its own extras, so a word
   * one image matched never lands on the whole group. Absent means no extras.
   */
  imageTags?: Record<string, string[]>;
  reason: string;
  included: boolean;
}

/**
 * How an in-app plan was made. `agent` is kept only for plans made before the Organizer became
 * an extension; new in-app plans come from `suggest`.
 */
export type OrganizerPlanEngine = 'agent' | 'suggest';

export interface OrganizerPlan {
  id: string;
  /** `ui`: made in the Organizer view; `agent`: proposed by an agent through a tool. */
  source: 'ui' | 'agent';
  engine?: OrganizerPlanEngine;
  agentLabel: string | null;
  status: OrganizerPlanStatus;
  workspaceIds: string[];
  mode: 'unorganized' | 'full' | 'selection';
  guidance: string | null;
  totalImages: number;
  /** The scope had more images than one plan covers; only the first `totalImages` were read. */
  truncated?: boolean;
  groups: OrganizerPlanGroup[];
  unchangedIds: string[];
  operationIds: string[];
  /** Units already written (`group|part|image`), so a failed run finishes only the rest. */
  appliedBatches?: string[];
  skippedImageIds: string[];
  /** Run undo: operations whose history was gone, so nothing was reverted for them. */
  undoMissingOperationIds?: string[];
  error: string | null;
  createdAt: string;
  updatedAt: string;
  confirmedAt: string | null;
  appliedAt: string | null;
  undoneAt: string | null;
}

/** Error codes the routes and tools answer with, as `{ error, code }`. */
export type OrganizerErrorCode =
  | 'invalid_request'
  | 'too_many_images'
  | 'too_many_batches'
  | 'no_images'
  | 'plan_not_found'
  | 'plan_status'
  | 'plan_not_confirmed'
  | 'plan_stale'
  | 'apply_failed'
  | 'newer_change';

/** A plan covers at most this many images (a proposal, a Suggest scope or a selection). */
export const MAX_ORGANIZER_IMAGES = 500;
