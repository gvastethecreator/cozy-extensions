import synth from '../audio/zzfx.worker.js' with { type: 'text' };
import music from '../audio/zzfxm.worker.js' with { type: 'text' };
import synthesis from '../audio/synthesis.worker.js' with { type: 'text' };
import wav from '../audio/wav.worker.js' with { type: 'text' };
import type { Recipe } from '../presets';

export type Clip = {
  rate: number; channels: number; frames: number; bytes: ArrayBuffer; peaks: Float32Array;
};
export type Edit = {
  start: number; end: number; fade: number; join: number;
  silence: boolean; normalize: boolean; confirmed?: boolean;
};
export type Job = { file: File } | { recipe: Recipe } | { bytes: ArrayBuffer; edit: Edit };

export const source = [synth, music, synthesis, wav].join('\n');

export function start(job: Job, finish: (result: Clip | { error: string }) => void) {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  const release = () => URL.revokeObjectURL(url);
  let worker: Worker;
  try {
    worker = new window.Worker(url);
  } catch {
    release();
    throw Error('worker');
  }
  const stop = () => { worker.terminate(); release(); };
  worker.onmessage = event => { stop(); finish(event.data); };
  worker.onerror = () => { stop(); finish({ error: 'worker' }); };
  worker.postMessage(job);
  return stop;
}
