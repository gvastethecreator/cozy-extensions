import type { ExtensionWorkflowDefinition } from '@cozy-extensions/sdk';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  poseInstruction,
  type AnimationSequenceFramePlan,
} from './contract';

export const RECIPE_ID = 'animation-sequence';

export function selectFrame(plan: AnimationSequenceFramePlan, id: unknown, index?: unknown) {
  return (
    plan.frames.find((item) => item.id === id) ??
    plan.frames.find((item) => item.index === index) ??
    plan.frames[0]
  );
}

export function createAnimationSequenceReferenceDirective(referenceFrameIds: string[]) {
  if (referenceFrameIds.length === 0) {
    return 'Use the base image or prompt as the first-frame visual anchor.';
  }
  return `Use sequence references: ${referenceFrameIds.join(', ')}. Preserve identity and motion continuity from those frames.`;
}

export function createAnimationSequenceOutputDirective(
  frameId: string,
  ordinal: number,
  total: number,
) {
  return `Generate only ${frameId} (${ordinal}/${total}) as one finished animation frame. Do not create a video, grid, captioned storyboard, or contact sheet.`;
}

function directive(label: string, value: string | number) {
  return { label, value: String(value) };
}
export const buildSpec: ExtensionWorkflowDefinition['buildSpec'] = ({
  prompt,
  negativePrompt,
  params,
  references,
}) => {
  const contract = createAnimationSequenceContract(params.composeFrame ? { ...params, prompt } : params);
  const plan = createAnimationSequenceFramePlan(contract);
  const frame = selectFrame(plan, params.frameId, params.frameIndex);
  const correcting = params.correctionMode === true;
  if (correcting && references.length === 0) throw new Error('Select a frame to correct.');
  const pose = poseInstruction(contract, frame.index);
  const referenceInstruction = (index: number) => {
    if (pose && Array.isArray(params.executableReferenceFrameIds)) {
      const id = params.executableReferenceFrameIds[correcting ? index - 1 : index];
      const ref = plan.frames.find((item) => item.id === id);
      if (ref?.index === 0) return 'Identity anchor. Match proportions, palette and framing.';
      if (ref && ref.index < frame.index) return 'Earlier pose. Continue from this position.';
      if (ref && ref.index > frame.index) return 'Later pose. Lead into this position.';
    }
    return 'Frame or reference of this animation. Keep identity, palette, and camera continuous.';
  };
  const sections = [
    {
      title: 'Objective',
      directives: [
        directive(
          'Goal',
          correcting
            ? `Correct frame ${frame.ordinal} of ${contract.frameCount} of ${contract.cyclic ? 'a looping' : 'an'} animation. Fix it so it fits between its neighbours; keep everything else.`
            : `Draw frame ${frame.ordinal} of ${contract.frameCount} of ${contract.cyclic ? 'a looping' : 'an'} animation as one finished still image.`,
        ),
        directive(
          'Consistency',
          contract.styleLock
            ? 'Same character, camera, framing, palette, and lighting as the other frames. Only the motion changes.'
            : 'Same character and camera as the other frames. Only the motion changes.',
        ),
        directive(
          'Output',
          createAnimationSequenceOutputDirective(frame.id, frame.ordinal, contract.frameCount),
        ),
      ],
    },
    {
      title: 'Animation Sequence',
      directives: [
        directive('FPS', contract.fps),
        directive('Method', contract.method),
        directive('Continuity', contract.continuity),
        directive('Identity Anchor', contract.identityAnchor),
        directive('Motion Driver', contract.motionDriver),
      ],
    },
    {
      title: 'Frame Target',
      directives: [
        directive('Strategy', frame.strategy),
        pose
          ? directive('Pose and continuity', pose)
          : directive('Semantic Phase', frame.semanticPhase),
        directive(
          'References',
          pose
            ? 'Use the motion instruction for mechanics. Match the first pose for identity. Earlier and later poses guide the transition when attached.'
            : createAnimationSequenceReferenceDirective(
                Array.isArray(params.executableReferenceFrameIds)
                  ? params.executableReferenceFrameIds.map(String)
                  : frame.referenceFrameIds,
              ),
        ),
      ],
    },
  ];
  return {
    dimensions: contract.dimensions,
    task: correcting ? 'image_edit' : 'image_generate',
    prompt: params.composeFrame ? frame.prompt : prompt,
    negativePrompt,
    directives: {
      protocol: 'recipe-provider-directives/v1',
      recipeId: RECIPE_ID,
      title: 'Animation Sequence',
      sections,
    },
    quality: {
      style: contract.styleLock
        ? 'Style-locked animation frame sequence'
        : 'Animation frame sequence',
      constraints: [
        `Generate one single frame for ${frame?.id ?? 'the selected frame'}.`,
        `Keep ${contract.continuity} continuity across the frame sequence.`,
        'Do not generate a video, storyboard grid, contact sheet, UI, captions, or text.',
      ],
      negative: ['video controls', 'captions', 'watermarks', 'contact sheet', 'multi-panel grid'],
    },
    references: references.map((_, index) =>
      correcting && index === 0
        ? {
            role: 'input',
            instruction:
              'The frame to correct. Keep what already works and fix it to fit its neighbours.',
          }
        : {
            role: 'reference',
            instruction: referenceInstruction(index),
          },
    ),
  };
};
