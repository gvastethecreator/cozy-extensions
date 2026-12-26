import { getMotionPreset, motionViews, type MotionPreset, type MotionView } from '../../shared/motion';

export const ANIMATION_SEQUENCE_METHODS = ['recursive', 'sequential'] as const;

export type AnimationSequenceMethod = (typeof ANIMATION_SEQUENCE_METHODS)[number];

export const ANIMATION_SEQUENCE_ASPECT_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4'] as const;

export type AnimationSequenceAspectRatio = (typeof ANIMATION_SEQUENCE_ASPECT_RATIOS)[number];

export const ANIMATION_SEQUENCE_CONTINUITY = ['loose', 'balanced', 'strict'] as const;

export type AnimationSequenceContinuity = (typeof ANIMATION_SEQUENCE_CONTINUITY)[number];

export const ANIMATION_SEQUENCE_BACKGROUNDS = ['preserve', 'transparent', 'solid'] as const;

export type AnimationSequenceBackground = (typeof ANIMATION_SEQUENCE_BACKGROUNDS)[number];

export const ANIMATION_SEQUENCE_EXPORT_FORMATS = ['gif'] as const;

export type AnimationSequenceExportFormat = (typeof ANIMATION_SEQUENCE_EXPORT_FORMATS)[number];

/** Frame requests carry at most this many images: correction input, frame references, shared references. */
export const ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES = 4;

const ANIMATION_SEQUENCE_RUN_STATUSES = [
  'draft',
  'planned',
  'generating',
  'waiting_for_frame',
  'ready_for_review',
  'correcting',
  'exported',
  'qa_passed',
  'blocked',
] as const;

export type AnimationSequenceRunStatus = (typeof ANIMATION_SEQUENCE_RUN_STATUSES)[number];

const ANIMATION_SEQUENCE_FRAME_STATUSES = [
  'planned',
  'prompt_ready',
  'generating',
  'generated',
  'correcting',
  'blocked',
] as const;

export type AnimationSequenceFrameStatus = (typeof ANIMATION_SEQUENCE_FRAME_STATUSES)[number];

const ANIMATION_SEQUENCE_BLOCKED_REASON_KINDS = [
  'imagegen_unavailable',
  'runner_failed',
  'no_image_returned',
  'source_missing',
  'geometry_mismatch',
  'export_failed',
  'unknown',
] as const;

export type AnimationSequenceBlockedReasonKind = (typeof ANIMATION_SEQUENCE_BLOCKED_REASON_KINDS)[number];

export interface AnimationSequenceDimensions {
  width: number;
  height: number;
}

export interface AnimationSequenceContract {
  motionPreset?: string;
  motionView?: MotionView;
  prompt: string;
  identityAnchor: string;
  motionDriver: string;
  motionFromPrompt?: boolean;
  frameCount: number;
  fps: number;
  aspectRatio: AnimationSequenceAspectRatio;
  imageSize: AnimationImageSize;
  dimensions: AnimationSequenceDimensions;
  method: AnimationSequenceMethod;
  cyclic: boolean;
  pinEdges: boolean;
  continuity: AnimationSequenceContinuity;
  styleLock: boolean;
  background: AnimationSequenceBackground;
  matteColor: string;
  variantsPerFrame: number;
  outputFormats: AnimationSequenceExportFormat[];
}

export interface AnimationSequenceFramePlanItem {
  id: string;
  index: number;
  ordinal: number;
  prompt: string;
  isKeyframe: boolean;
  generationOrder: number;
  referenceFrameIds: string[];
  strategy: 'anchor' | 'recursive_inbetween' | 'sequential_followup';
  semanticPhase: 'start' | 'anticipation' | 'action' | 'settle' | 'loop-return';
}

export interface AnimationSequenceFramePlan {
  version: 1;
  method: AnimationSequenceMethod;
  frameCount: number;
  generationOrder: string[];
  frames: AnimationSequenceFramePlanItem[];
}

export interface AnimationSequenceBlockedReason {
  status: 'blocked';
  reasonKind: AnimationSequenceBlockedReasonKind;
  userMessage: string;
  suggestion: string;
}

export interface AnimationSequenceRunPaths {
  outputContext?: { libraryId: string; rootPath: string };
  runDir: string;
  requestPath: string;
  statusPath: string;
  framePlanPath: string;
  promptsDir: string;
  referencesDir: string;
  rawDir: string;
  framesDir: string;
  exportsDir: string;
  gifPath: string;
  qaReportPath: string;
}

/** The jobs queued together for one frame operation. A new dispatch replaces the set. */
export interface AnimationSequenceFrameDispatch {
  jobIds: string[];
  dispatchId?: string;
  jobs?: { id: string; status: string; catalogId: string | null; attempt?: number }[];
  dispatchedAt: string;
}

export interface AnimationSequenceFrameState {
  warning?: string | null;
  id: string;
  index: number;
  ordinal: number;
  status: AnimationSequenceFrameStatus;
  promptPath: string;
  rawPath: string | null;
  framePath: string | null;
  catalogImageId: string | null;
  /** Primary job: the first job of the current dispatch. */
  jobId: string | null;
  dispatch: AnimationSequenceFrameDispatch | null;
  width: number | null;
  height: number | null;
  blocked: AnimationSequenceBlockedReason | null;
  updatedAt: string;
}

export interface AnimationSequenceExportRecord {
  format: AnimationSequenceExportFormat;
  width: number;
  height: number;
  reduced: boolean;
  path: string;
  publicUrl: string | null;
  frameCount: number;
  fps: number;
  loop: boolean;
  fileSizeBytes: number | null;
  createdAt: string;
}

export interface AnimationSequenceQaReport {
  ok: boolean;
  checkedAt: string;
  issues: string[];
  summary: string;
}

export interface AnimationSequenceRun {
  instructionTemplates?: Record<string, string>;
  id: string;
  workspaceId: string;
  title: string;
  status: AnimationSequenceRunStatus;
  createdAt: string;
  updatedAt: string;
  contract: AnimationSequenceContract;
  framePlan: AnimationSequenceFramePlan;
  paths: AnimationSequenceRunPaths;
  frames: AnimationSequenceFrameState[];
  exports: AnimationSequenceExportRecord[];
  qa: AnimationSequenceQaReport | null;
}

export type AnimationSequenceFrameView = Omit<
  AnimationSequenceFrameState,
  'promptPath' | 'rawPath' | 'framePath'
>;

export type AnimationSequenceExportView = Omit<AnimationSequenceExportRecord, 'path'>;

export interface AnimationSequenceRunView extends Omit<AnimationSequenceRun, 'paths' | 'frames' | 'exports'> {
  frames: AnimationSequenceFrameView[];
  exports: AnimationSequenceExportView[];
}

export interface CreateAnimationSequenceRunRequest {
  motionPreset?: string;
  motionView?: MotionView;
  workspaceId?: string;
  title?: string;
  prompt?: string;
  identityAnchor?: string;
  motionDriver?: string;
  frameCount?: number;
  fps?: number;
  aspectRatio?: AnimationSequenceAspectRatio;
  imageSize?: AnimationImageSize;
  method?: AnimationSequenceMethod;
  cyclic?: boolean;
  pinEdges?: boolean;
  continuity?: AnimationSequenceContinuity;
  styleLock?: boolean;
  background?: AnimationSequenceBackground;
  matteColor?: string;
  variantsPerFrame?: number;
  outputFormats?: AnimationSequenceExportFormat[];
}

export interface AttachAnimationSequenceFrameRequest {
  frameId?: string;
  frameIndex?: number;
  catalogImageId?: string | null;
}

export interface AnimationSequenceFramePromptResponse {
  frameId: string;
  prompt: string;
}

export interface ExportAnimationSequenceGifRequest {
  fps?: number;
  loop?: boolean;
  /** Explicitly export just the finished frames of a work in progress. */
  force?: boolean;
  allowReduced?: boolean;
}

export interface ExportAnimationSequenceGifResponse {
  run: AnimationSequenceRunView;
  export: AnimationSequenceExportView;
  file: string;
  jobId: string | null;
}

const DEFAULT_PROMPT = 'Animate the scene as a readable sequence of consistent image frames.';

function readString(params: Record<string, unknown>, key: string, fallback = '') {
  const value = params[key];
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function readNumber(params: Record<string, unknown>, key: string, fallback: number) {
  const value = params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function readBoolean(params: Record<string, unknown>, key: string, fallback: boolean) {
  const value = params[key];
  return typeof value === 'boolean' ? value : fallback;
}

function readStringList(params: Record<string, unknown>, key: string, fallback: string[]) {
  const value = params[key];
  if (!Array.isArray(value)) return fallback;
  const cleaned = value.flatMap((item) => (typeof item === 'string' && item.trim() ? [item.trim()] : []));
  return cleaned.length > 0 ? cleaned : fallback;
}

function isAnimationSequenceMethod(value: string): value is AnimationSequenceMethod {
  return ANIMATION_SEQUENCE_METHODS.includes(value as AnimationSequenceMethod);
}

function isAnimationSequenceAspectRatio(value: string): value is AnimationSequenceAspectRatio {
  return ANIMATION_SEQUENCE_ASPECT_RATIOS.includes(value as AnimationSequenceAspectRatio);
}

function isAnimationSequenceContinuity(value: string): value is AnimationSequenceContinuity {
  return ANIMATION_SEQUENCE_CONTINUITY.includes(value as AnimationSequenceContinuity);
}

function isAnimationSequenceBackground(value: string): value is AnimationSequenceBackground {
  return ANIMATION_SEQUENCE_BACKGROUNDS.includes(value as AnimationSequenceBackground);
}

function isAnimationSequenceExportFormat(value: string): value is AnimationSequenceExportFormat {
  return ANIMATION_SEQUENCE_EXPORT_FORMATS.includes(value as AnimationSequenceExportFormat);
}

function clampInt(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function createAnimationSequenceFrameId(index: number) {
  return `frame-${String(index + 1).padStart(4, '0')}`;
}

/** Jobs of the frame's current dispatch. Runs saved before dispatch sets link one job. */
export function listAnimationSequenceFrameJobIds(
  frame: Pick<AnimationSequenceFrameState, 'jobId' | 'dispatch'>,
) {
  return frame.dispatch?.jobIds ?? (frame.jobId ? [frame.jobId] : []);
}

/** A frame waits on its linked jobs until reconciliation attaches a result or blocks it. */
export function isAnimationSequenceFrameAwaitingJob(
  frame: Pick<AnimationSequenceFrameState, 'jobId' | 'status'>,
) {
  return Boolean(frame.jobId) && (frame.status === 'generating' || frame.status === 'correcting');
}

/** Bisection order; each in-between records the interval endpoints generated before it. */
function createRecursiveGenerationPlan(count: number) {
  const order: number[] = [];
  const brackets = new Map<number, [number, number]>();
  const push = (index: number) => {
    if (!order.includes(index)) order.push(index);
  };
  const fill = (start: number, end: number) => {
    if (end - start <= 1) return;
    const mid = Math.floor((start + end) / 2);
    push(mid);
    brackets.set(mid, [start, end]);
    fill(start, mid);
    fill(mid, end);
  };

  push(0);
  push(count - 1);
  fill(0, count - 1);
  return { order, brackets };
}

// Pose dependencies use the closest already planned frames on either side.
function posePlan(motion: MotionPreset) {
  const order = motion.order.map((n) => n - 1);
  const brackets = new Map<number, number[]>();
  const planned: number[] = [];
  for (const frame of order) {
    const before = planned.filter((n) => n < frame);
    const after = planned.filter((n) => n > frame);
    brackets.set(frame, [
      ...(before.length ? [Math.max(...before)] : []),
      ...(after.length ? [Math.min(...after)] : []),
    ]);
    planned.push(frame);
  }
  return { order, brackets };
}

export function poseInstruction(contract: AnimationSequenceContract, index: number) {
  const motion = getMotionPreset(contract.motionPreset);
  if (!motion || !contract.motionView) return '';
  return [
    motion.name.en + ' · ' + motionViews[contract.motionView].en + ' · ' + motion.poses[index].en + '.',
    ...motion.checks.map((check) => check.en),
  ].join(' ');
}

// A cyclic sequence returns to frame 1 after the last frame, so the last frame stops short of 1.00.
function getFrameProgress(contract: Pick<AnimationSequenceContract, 'frameCount' | 'cyclic'>, index: number) {
  if (contract.frameCount <= 1) return 0;
  return index / (contract.cyclic ? contract.frameCount : contract.frameCount - 1);
}

function createFramePrompt(contract: AnimationSequenceContract, index: number) {
  const ordinal = index + 1;
  const progress = getFrameProgress(contract, index);
  const loopHint = contract.cyclic
    ? 'Keep the sequence loopable; the final frame should flow back into the first frame.'
    : 'The sequence does not need to loop.';
  const continuityHint =
    contract.continuity === 'strict'
      ? 'Maintain strict identity, camera, palette, lighting, and composition continuity.'
      : contract.continuity === 'loose'
        ? 'Allow visible motion and composition change while preserving recognizable identity.'
        : 'Balance visible motion with stable identity, camera language, and palette.';
  const semanticPhase = createSemanticPhase(contract, index);

  return [
    `Animation frame ${ordinal} of ${contract.frameCount}.`,
    `Base motion prompt: ${contract.prompt}`,
    `Identity anchor: ${contract.identityAnchor}`,
    `Motion driver: ${contract.motionDriver}`,
    contract.motionPreset ? poseInstruction(contract, index) : `Semantic phase: ${semanticPhase}.`,
    `Sequence progress: ${progress.toFixed(2)}.`,
    `Method: ${contract.method}.`,
    loopHint,
    continuityHint,
    contract.styleLock
      ? 'Style lock is enabled: preserve medium, render style, line weight, color family, and texture.'
      : 'Style may evolve slightly if it improves the motion read.',
    'Generate a single finished frame, not a grid, contact sheet, storyboard page, UI, caption, or video still with text.',
  ].join('\n');
}

function createSemanticPhase(
  contract: Pick<AnimationSequenceContract, 'frameCount' | 'cyclic'>,
  index: number,
): AnimationSequenceFramePlanItem['semanticPhase'] {
  if (index === 0) return 'start';
  if (contract.cyclic && index === contract.frameCount - 1) return 'loop-return';
  const progress = getFrameProgress(contract, index);
  if (progress < 0.3) return 'anticipation';
  if (progress < 0.72) return 'action';
  return 'settle';
}

// Frame 1 is the identity anchor (and the loop target of a cyclic last frame). Neighbours follow,
// nearest first. One request slot stays free for a correction input.
function createReferenceFrameIds(
  contract: AnimationSequenceContract,
  index: number,
  brackets: ReadonlyMap<number, number[]>,
) {
  if (index === 0) return [];
  const neighbours = contract.method === 'sequential' ? [index - 1] : (brackets.get(index) ?? []);
  return [...new Set([0, ...neighbours])]
    .slice(0, ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES - 1)
    .map(createAnimationSequenceFrameId);
}

export function createAnimationSequenceContract(
  params: Partial<CreateAnimationSequenceRunRequest> | Record<string, unknown> | null | undefined = {},
): AnimationSequenceContract {
  const input = (params ?? {}) as Record<string, unknown>;
  const methodValue = readString(input, 'method', 'recursive');
  const aspectRatioValue = readString(input, 'aspectRatio', '1:1');
  const continuityValue = readString(input, 'continuity', 'balanced');
  const backgroundValue = readString(input, 'background', 'preserve');
  const outputFormats = readStringList(input, 'outputFormats', ['gif']).filter(
    isAnimationSequenceExportFormat,
  );
  const aspectRatio = isAnimationSequenceAspectRatio(aspectRatioValue) ? aspectRatioValue : '1:1';
  const imageSize = input.imageSize === '2K' || input.imageSize === '4K' ? input.imageSize : '1K';
  const [width, height] = frameSize(aspectRatio, imageSize);
  const motion = getMotionPreset(input.motionPreset);

  return {
    ...(motion && {
      motionPreset: motion.id,
      motionView: motion.views.find((view) => view === input.motionView) ?? motion.views[0],
    }),
    prompt: readString(input, 'prompt', DEFAULT_PROMPT),
    identityAnchor: readString(
      input,
      'identityAnchor',
      'Preserve the primary subject, silhouette, proportions, palette, and defining details.',
    ),
    ...(!readString(input, 'motionDriver') && { motionFromPrompt: true }),
    motionDriver: readString(input, 'motionDriver', readString(input, 'prompt', DEFAULT_PROMPT)),
    frameCount: motion?.order.length ?? clampInt(readNumber(input, 'frameCount', 8), 2, 48),
    fps: motion?.fps ?? clampInt(readNumber(input, 'fps', 12), 1, 30),
    aspectRatio,
    imageSize,
    dimensions: { width, height },
    method: motion ? 'recursive' : isAnimationSequenceMethod(methodValue) ? methodValue : 'recursive',
    cyclic: motion?.loop ?? readBoolean(input, 'cyclic', true),
    pinEdges: motion ? true : readBoolean(input, 'pinEdges', true),
    continuity: motion
      ? 'strict'
      : isAnimationSequenceContinuity(continuityValue)
        ? continuityValue
        : 'balanced',
    styleLock: motion ? true : readBoolean(input, 'styleLock', true),
    background: isAnimationSequenceBackground(backgroundValue) ? backgroundValue : 'preserve',
    matteColor: readString(input, 'matteColor', '#0b0f14'),
    variantsPerFrame: clampInt(readNumber(input, 'variantsPerFrame', 1), 1, 4),
    outputFormats: outputFormats.length > 0 ? outputFormats : ['gif'],
  };
}

export function createAnimationSequenceFramePlan(
  contract: AnimationSequenceContract,
): AnimationSequenceFramePlan {
  const motion = getMotionPreset(contract.motionPreset);
  const { order, brackets } = motion
    ? posePlan(motion)
    : contract.method === 'recursive'
      ? createRecursiveGenerationPlan(contract.frameCount)
      : {
          order: Array.from({ length: contract.frameCount }, (_, index) => index),
          brackets: new Map<number, [number, number]>(),
        };
  const generationOrderByIndex = new Map(order.map((index, generationOrder) => [index, generationOrder]));

  return {
    version: 1,
    method: contract.method,
    frameCount: contract.frameCount,
    generationOrder: order.map(createAnimationSequenceFrameId),
    frames: Array.from({ length: contract.frameCount }, (_, index) => {
      const isKeyframe = motion
        ? order.indexOf(index) < motion.keys
        : index === 0 || (contract.method === 'recursive' && index === contract.frameCount - 1);
      return {
        id: createAnimationSequenceFrameId(index),
        index,
        ordinal: index + 1,
        prompt: createFramePrompt(contract, index),
        isKeyframe,
        generationOrder: generationOrderByIndex.get(index) ?? index,
        referenceFrameIds: createReferenceFrameIds(contract, index, brackets),
        strategy: isKeyframe
          ? 'anchor'
          : contract.method === 'recursive'
            ? 'recursive_inbetween'
            : 'sequential_followup',
        semanticPhase: createSemanticPhase(contract, index),
      };
    }),
  };
}

// The run specifies frame geometry. Studio still chooses and checks the provider.
export type AnimationImageSize = '1K' | '2K' | '4K';
function frameSize(aspect: AnimationSequenceAspectRatio, size: AnimationImageSize) {
  const [w, h] = aspect.split(':').map(Number);
  const target = size === '4K' ? 3840 : size === '2K' ? 2048 : w === h ? 1024 : 1536;
  const unit = 16 * Math.floor(Math.min(target / Math.max(w, h), Math.sqrt(8294400 / (w * h))) / 16);
  return [w * unit, h * unit] as const;
}

/** Preserve the ratio and every frame inside Studio's 8 Mi pixel GIF budget. */
export function gifDimensions(contract: AnimationSequenceContract) {
  const budget = 8 * 1024 * 1024;
  const {
    dimensions: { width, height },
    frameCount,
    aspectRatio,
  } = contract;
  if (width * height * frameCount <= budget) return { width, height, reduced: false };
  const [w, h] = aspectRatio.split(':').map(Number);
  const factor = Math.floor(Math.sqrt(budget / (frameCount * w * h)));
  return { width: w * factor, height: h * factor, reduced: true };
}
