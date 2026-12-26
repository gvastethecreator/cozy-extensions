import { defineWorkflow } from '@cozy-extensions/sdk';

export type TimelineDirection = 'forward' | 'backward';
export type TimelineCameraMode = 'locked' | 'dynamic';

export interface TimelineRecipeParamsInput {
  /** Null while the active frame's sequence index is not known yet. */
  currentRefIndex: number | null;
  /** Indices already used in this sequence, including the origin (0). */
  sequenceIndices: readonly number[];
  /** Origin attachment id; frames with the same id form one sequence. */
  sequenceId: string | null;
  /** Catalog image id of the active frame, or the origin id when the origin is active. */
  sourceFrameId: string | null;
  direction: TimelineDirection;
  timeDeltaLabel: string;
  cameraMode: TimelineCameraMode;
  motionAmount: string;
  lightingMode: string;
  isAnchored: boolean;
}

const TIME_DELTA_VALUE_BY_LABEL: Record<string, string> = {
  'Split Second': 'IMMEDIATE_REACTION',
  Seconds: 'SHORT_TERM_CONSEQUENCE',
  Minutes: 'MEDIUM_TERM_PROGRESSION',
  Hours: 'DAY_NIGHT_CYCLE',
  Years: 'LONG_TERM_AGING',
};

export function getTimelineTimeDeltaValue(label: string) {
  return TIME_DELTA_VALUE_BY_LABEL[label] ?? label;
}

function getTimelineNextIndex(
  currentRefIndex: number,
  direction: TimelineDirection,
  sequenceIndices: readonly number[],
) {
  const neighbor = currentRefIndex + (direction === 'forward' ? 1 : -1);
  if (!sequenceIndices.includes(neighbor)) return neighbor;
  // The neighbor slot is taken, so the new frame goes after the last (or before the first) one.
  return direction === 'forward'
    ? Math.max(currentRefIndex, ...sequenceIndices) + 1
    : Math.min(currentRefIndex, ...sequenceIndices) - 1;
}

export function createTimelineRecipeParams(input: TimelineRecipeParamsInput) {
  return {
    nextIndex:
      input.currentRefIndex === null
        ? null
        : getTimelineNextIndex(input.currentRefIndex, input.direction, input.sequenceIndices),
    sequenceId: input.sequenceId,
    sourceFrameId: input.sourceFrameId,
    direction: input.direction,
    timeDeltaValue: getTimelineTimeDeltaValue(input.timeDeltaLabel),
    timeDeltaLabel: input.timeDeltaLabel,
    cameraMode: input.cameraMode,
    motionAmount: input.motionAmount,
    lightingMode: input.lightingMode,
    isAnchored: input.isAnchored,
  };
}

const TIMELINE_ELAPSED_TIME: Record<string, string> = {
  'Split Second': 'a split second',
  Seconds: 'a few seconds',
  Minutes: 'a few minutes',
  Hours: 'a few hours',
  Years: 'several years',
};

const TIMELINE_LIGHTING: Record<string, string> = {
  Locked: 'Keep the light direction, color, and intensity unchanged.',
  Evolving: 'Let the light change naturally with the elapsed time.',
  Flickering: 'Add a brief light flicker while keeping the light sources in place.',
};

const directive = (label: string, value: string) => ({ label, value });

export function needsFrame(params: Record<string, unknown>) {
  return params.nextIndex === null;
}

export const timeline = defineWorkflow({
  buildSpec({ prompt, negativePrompt, params, task, references }) {
    if (needsFrame(params))
      throw new Error('Wait for the selected frame to load, or pick a frame in the film strip.');
    const forward = params.direction !== 'backward';
    const elapsed = TIMELINE_ELAPSED_TIME[String(params.timeDeltaLabel ?? 'Seconds')];
    const lightingMode = String(params.lightingMode ?? 'Locked');
    // The film strip puts the current frame first and the anchor second. Catalog IDs carry no label.
    const anchors = references.map((reference) => !!reference.anchor);
    if (params.isAnchored && references.length > 1 && !anchors.includes(true)) anchors[1] = true;
    const sections = [
      {
        title: 'Objective',
        directives: [
          directive(
            'Goal',
            references.length > 0
              ? `Create the ${forward ? 'next' : 'previous'} frame of the same scene: the same moment seen ${elapsed} ${forward ? 'later' : 'earlier'}.`
              : `Create one storyboard frame of the scene in the prompt, as it looks ${elapsed} ${forward ? 'later' : 'earlier'} than its opening moment.`,
          ),
          directive(
            'Images',
            references.length === 0
              ? ''
              : anchors.includes(true)
                ? 'The Ref image is the current state: pose, position, props, and light. The Anchor image sets identity and style only. Do not copy its pose or moment.'
                : 'The reference image is the current state. Keep identity and style from it.',
          ),
          directive('Rules', 'One frame, not a grid or sequence. No text, UI, or watermarks.'),
        ].filter((entry) => entry.value),
      },
      {
        title: 'Continuity',
        directives: [
          directive('Sequence Position', String(params.nextIndex ?? 1)),
          directive(
            'Camera',
            params.cameraMode === 'dynamic'
              ? 'The camera may move a little to follow the action.'
              : 'Keep the same camera position, lens, and framing.',
          ),
          directive(
            'Motion',
            `${params.motionAmount || 'Subtle'} change in pose, position, or state.`,
          ),
          directive('Lighting', TIMELINE_LIGHTING[lightingMode] ?? lightingMode),
        ],
      },
    ];
    return {
      task: task ?? 'image_generate',
      prompt,
      negativePrompt,
      directives: { protocol: 'recipe-provider-directives/v1', recipeId: 'timeline', title: 'Timeline Frame', sections },
      references: references.map((_, index) => ({
        role: 'reference' as const,
        instruction: anchors[index]
          ? 'Anchor: identity and style only. Do not copy its pose or moment.'
          : 'Ref: the current state of the scene to continue from.',
      })),
    };
  },
});
