import {
  type AnimationSequenceFramePlan,
  type AnimationSequenceRunView as Run,
  type AnimationSequenceFramePlanItem as Frame,
  type AnimationSequenceFrameView as State,
} from '../shared/contract';

export function accepted(frame?: State) {
  return !!frame?.catalogImageId && (frame.status === 'generated' || frame.status === 'correcting');
}

// An in-between can only depend on earlier steps of the generation plan, never a future neighbour.
export function references(
  plan: AnimationSequenceFramePlan,
  frame: Frame,
  frames: State[],
  correction: boolean,
) {
  const required = frame.referenceFrameIds.filter((id) =>
    plan.frames.some((candidate) => candidate.id === id && candidate.generationOrder < frame.generationOrder),
  );
  const order = correction ? [frame.id, ...required] : required;
  const images: string[] = [];
  const attached: string[] = [];
  const missing: string[] = [];
  for (const id of order) {
    const state = frames.find((item) => item.id === id);
    if (!accepted(state)) missing.push(id);
    else if (!images.includes(state!.catalogImageId!)) {
      images.push(state!.catalogImageId!);
      if (id !== frame.id) attached.push(id);
    }
  }
  return { required, images, attached, missing };
}

// Review and dispatch must agree even before the frame's references exist.
export function frameInput(run: Run, frame: Frame, text: string) {
  return text === frame.prompt
    ? { prompt: run.contract.prompt, params: { composeFrame: true } }
    : { prompt: text, params: { prompt: run.contract.prompt } };
}

export function prepareHandoff(run: Run, frame: Frame, prompt: string, correctionMode: boolean) {
  const { contract } = run;
  const input = frameInput(run, frame, prompt);
  const refs = references(run.framePlan, frame, run.frames, correctionMode);
  if (!prompt.trim() || refs.missing.length) return null;
  return {
    runId: run.id,
    prompt: input.prompt,
    // A reopened run keeps its own background even if the current draft is different.
    outputBackground: contract.background === 'transparent' ? 'transparent' : 'workflow',
    referenceImageIds: refs.images,
    variants: contract.variantsPerFrame,
    params: {
      runId: run.id,
      frameId: frame.id,
      runItemId: frame.id,
      dispatchId: crypto.randomUUID(),
      ...(contract.motionPreset && {
        motionPreset: contract.motionPreset,
        motionView: contract.motionView,
      }),
      ...input.params,
      identityAnchor: contract.identityAnchor,
      ...(!contract.motionFromPrompt && { motionDriver: contract.motionDriver }),
      frameCount: contract.frameCount,
      fps: contract.fps,
      aspectRatio: contract.aspectRatio,
      imageSize: contract.imageSize,
      method: contract.method,
      cyclic: contract.cyclic,
      pinEdges: contract.pinEdges,
      continuity: contract.continuity,
      styleLock: contract.styleLock,
      background: contract.background,
      matteColor: contract.matteColor,
      variantsPerFrame: contract.variantsPerFrame,
      frameIndex: frame.index,
      frameOrdinal: frame.ordinal,
      generationOrder: frame.generationOrder,
      semanticPhase: frame.semanticPhase,
      referenceFrameIds: frame.referenceFrameIds,
      executableReferenceFrameIds: contract.motionPreset ? refs.attached : refs.required,
      unresolvedReferenceFrameIds: refs.missing,
      correctionMode,
      task: correctionMode ? 'image_edit' : 'image_generate',
      outputCount: contract.variantsPerFrame,
    },
  } as const;
}
