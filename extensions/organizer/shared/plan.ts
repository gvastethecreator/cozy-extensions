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
  | 'cancelled'
  /** The user put the plan aside in the review; nothing was written. */
  | 'dismissed';

/** The languages Studio has; the view passes its own for the names of new collections. */
export type OrganizerLocale = 'en' | 'es';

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
 * How an in-app plan was made: `suggest` reads each image's prompt, `local` looks at each image
 * with the local model. `agent` is kept only for plans made before the Organizer became an
 * extension.
 */
export type OrganizerPlanEngine = 'agent' | 'suggest' | 'local';

/** Where a `local` plan is while it is `analyzing`. */
export interface OrganizerPlanProgress {
  /** `starting`: Studio is starting the model; `looking`: images are being read. */
  phase: 'starting' | 'looking';
  done: number;
  total: number;
}

export interface OrganizerPlan {
  id: string;
  /** `ui`: made in the Organizer view; `agent`: proposed by an agent through a tool. */
  source: 'ui' | 'agent';
  engine?: OrganizerPlanEngine;
  /** Made while the view was open and not applied yet: kept in memory, never in the history. */
  draft?: boolean;
  /** The local model that looked at the images (`local` plans). */
  modelLabel?: string;
  progress?: OrganizerPlanProgress;
  /** Tags of the plan the workspace did not use yet, marked in the review. */
  newTags?: string[];
  /** Collections each workspace had when the plan was made, so the review counts the new ones. */
  existingCollections?: Record<string, string[]>;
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
  /** Operations already reversed by an interrupted Undo, so a retry skips them. */
  undoneOperationIds?: string[];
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
  | 'all_tidy'
  | 'plan_not_found'
  | 'plan_status'
  | 'plan_not_confirmed'
  | 'plan_stale'
  | 'apply_failed'
  | 'newer_change'
  /** Look at the images needs a downloaded model (Settings → Extensions). */
  | 'model_missing'
  /** Another plan is looking at images. */
  | 'busy';

/** A plan covers at most this many images (a proposal, a Suggest scope or a selection). */
export const MAX_ORGANIZER_IMAGES = 500;
