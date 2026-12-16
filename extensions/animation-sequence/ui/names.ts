import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type {
  AnimationSequenceBlockedReason as Blocked,
  AnimationSequenceFramePlan as Plan,
  AnimationSequenceFrameStatus,
  AnimationSequenceRunStatus,
} from '../shared/contract';
import type { Tone } from '../../shared/view';

type Text = ExtensionUiHost['t'];

export const FRAME_TONES: Record<AnimationSequenceFrameStatus, Tone> = {
  planned: 'off',
  prompt_ready: 'off',
  generating: 'busy',
  generated: 'good',
  correcting: 'busy',
  blocked: 'bad',
};

export const RUN_TONES: Record<AnimationSequenceRunStatus, Tone> = {
  draft: 'off',
  planned: 'ready',
  generating: 'busy',
  waiting_for_frame: 'ready',
  ready_for_review: 'ready',
  correcting: 'busy',
  exported: 'good',
  qa_passed: 'good',
  blocked: 'bad',
};

/** "2, 5" for frame ids: the plan shows ordinals, never ids. */
export function ordinals(plan: Plan, ids: string[]) {
  return plan.frames
    .filter((item) => ids.includes(item.id))
    .map((item) => item.ordinal)
    .join(', ');
}

/** Why a frame is blocked, in the interface language. An unknown reason keeps the saved text. */
export function blockedText(t: Text, { reasonKind, userMessage, suggestion }: Blocked) {
  return ['geometry_mismatch', 'no_image_returned', 'runner_failed'].includes(reasonKind)
    ? t('reason.' + reasonKind) + ' ' + t('reason.fix')
    : userMessage + ' ' + suggestion;
}

/** The technical check writes these lines in English; the view says them in its own language. */
export function issueLines(t: Text, plan: Plan, issues: string[]) {
  const frames: string[] = [];
  const lines: string[] = [];
  for (const issue of issues) {
    const frame = /^(frame-\d+): missing or incorrect dimensions\.$/.exec(issue)?.[1];
    if (frame) frames.push(frame);
    else if (issue === 'The GIF is missing or damaged.') lines.push(t('issue.gif'));
    else if (issue === 'Export a GIF to check the sequence.') lines.push(t('issue.noGif'));
    else lines.push(issue);
  }
  return frames.length ? [t('issue.frames', { ids: ordinals(plan, frames) }), ...lines] : lines;
}

/** The server names an untitled sequence in English; any other title belongs to the user. */
export function runTitle(t: Text, title: string) {
  const n = /^(\d+)-frame animation$/.exec(title)?.[1];
  return n ? t('title', { n }) : title;
}
