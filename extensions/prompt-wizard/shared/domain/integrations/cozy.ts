export const COZY_LINK_SCHEMA_VERSION = 2;
/** Cozy workspace found or created by name. Never a Prompt Wizard library id. */
export const COZY_WORKSPACE_NAME = 'Prompt Wizard';
export const COZY_FILING_TAGS = ['prompt-wizard', 'generated'] as const;
export const COZY_COLLECTION_NAME = 'Prompt Wizard';
export const COZY_ASPECT_RATIOS = [
  '1:1',
  '2:3',
  '3:2',
  '3:4',
  '4:3',
  '4:5',
  '5:4',
  '9:16',
  '16:9',
  '21:9',
  '4:1',
  '8:1',
  '1:4',
  '1:8',
] as const;
export const COZY_IMAGE_SIZES = ['512px', '1K', '2K', '4K', '8K'] as const;
export const COZY_JOB_STATUSES = [
  'queued',
  'running',
  'needs_review',
  'completed',
  'failed',
  'cancelled',
] as const;
export const COZY_BATCH_STATUSES = [...COZY_JOB_STATUSES, 'partial'] as const;
export const COZY_ERROR_CODES = [
  'invalid_request',
  'rejected',
  'conflict',
  'not_found',
  'unavailable',
  'uncertain',
  'cancelled',
  'invalid_response',
  'http_error',
] as const;

export type CozyJobStatus = (typeof COZY_JOB_STATUSES)[number];
export type CozyBatchStatus = (typeof COZY_BATCH_STATUSES)[number];
export type CozyLinkStatus = CozyBatchStatus | 'pending' | 'unknown' | 'rejected';
export type CozyErrorCode = (typeof COZY_ERROR_CODES)[number];
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
export type CozyGenerateRequest = Parameters<ExtensionUiHost['generation']['submit']>[0];
export interface CozyResultImage {
  id: string;
  publicUrl: string;
  thumbnailUrl: string | null;
}
/** Saved before the request is sent, so an uncertain answer can be retried with the same identity. */
export interface CozyGenerationLink {
  readonly schemaVersion: typeof COZY_LINK_SCHEMA_VERSION;
  readonly promptId: string;
  readonly analysisId?: string;
  readonly requestId: string;
  readonly request: CozyGenerateRequest;
  readonly batchId: string | null;
  /** Workspace id returned by Cozy, used to read that batch in the catalog. */
  readonly cozyWorkspaceId?: string;
  readonly jobIds: readonly string[];
  readonly catalogImageIds: readonly string[];
  readonly status: CozyLinkStatus;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastError?: { readonly code: CozyErrorCode };
}

const ASPECT_RATIO_LIST: { label: (typeof COZY_ASPECT_RATIOS)[number]; value: number }[] = [
  { label: '1:1', value: 1 / 1 },
  { label: '4:3', value: 4 / 3 },
  { label: '3:4', value: 3 / 4 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '21:9', value: 21 / 9 },
  { label: '3:2', value: 3 / 2 },
  { label: '2:3', value: 2 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '4:5', value: 4 / 5 },
];

/** Keep the same standard proportions for image intake and agent attachments. */
export function findClosestAspectRatio(width?: number, height?: number) {
  if (!width || !height) return undefined;
  const ratio = width / height;
  let closest = ASPECT_RATIO_LIST[0];
  let minDiff = Math.abs(ratio - closest.value);

  for (let i = 1; i < ASPECT_RATIO_LIST.length; i++) {
    const diff = Math.abs(ratio - ASPECT_RATIO_LIST[i].value);
    if (diff < minDiff) {
      minDiff = diff;
      closest = ASPECT_RATIO_LIST[i];
    }
  }

  return closest.label;
}

export function parseCozyGenerationLink(value: unknown): CozyGenerationLink {
  const link = value as CozyGenerationLink;
  if (
    !link ||
    link.schemaVersion !== COZY_LINK_SCHEMA_VERSION ||
    !link.request?.workspaceId ||
    !link.requestId ||
    link.request.requestId !== link.requestId ||
    (link.batchId !== null && link.batchId !== link.requestId) ||
    !Array.isArray(link.jobIds) ||
    !Array.isArray(link.catalogImageIds) ||
    ![...COZY_BATCH_STATUSES, 'pending', 'unknown', 'rejected'].includes(link.status)
  )
    throw new Error('Invalid generation receipt.');
  return link;
}
export function createCozyGenerationLink(
  input: { promptId: string; analysisId?: string | null; request: CozyGenerateRequest },
  now = new Date().toISOString(),
): CozyGenerationLink {
  return parseCozyGenerationLink({
    schemaVersion: COZY_LINK_SCHEMA_VERSION,
    promptId: input.promptId,
    ...(input.analysisId ? { analysisId: input.analysisId } : {}),
    requestId: input.request.requestId,
    request: input.request,
    batchId: null,
    jobIds: [],
    catalogImageIds: [],
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });
}

export function updateCozyGenerationLink(
  link: CozyGenerationLink,
  patch: Partial<
    Pick<
      CozyGenerationLink,
      'batchId' | 'cozyWorkspaceId' | 'jobIds' | 'catalogImageIds' | 'status' | 'lastError'
    >
  >,
): CozyGenerationLink {
  const next: Record<string, unknown> = { ...link, ...patch, updatedAt: new Date().toISOString() };
  if (next.lastError === undefined) delete next.lastError;
  return parseCozyGenerationLink(next);
}

export function isCozyLinkSettled(link: CozyGenerationLink): boolean {
  return ['completed', 'partial', 'failed', 'cancelled', 'rejected'].includes(link.status);
}
