import { expect, test } from 'bun:test';
import { source, type Clip, type Job } from '../ui/worker';
import type { Recipe } from '../presets';

const recipe: Recipe = { preset:'coin', seed:123, pitch:3, seconds:1, intensity:80, bars:2, bpm:120,
  notes:[12,19,16,24,21,16,14,19] };

async function render(job: Job) {
  const url = URL.createObjectURL(new Blob([source], {type:'text/javascript'}));
  const worker = new Worker(url);
  try {
    return await new Promise<Clip>((resolve, reject) => {
      worker.onmessage = ({ data }) => data.error ? reject(Error(data.error)) : resolve(data);
      worker.onerror = e => reject(Error(e.message));
      worker.postMessage(job);
    });
  } finally { worker.terminate(); URL.revokeObjectURL(url); }
}

test('fixed synthesis, exact beat grid and bounded seam steps', async () => {
  const coin = await render({ recipe });
  expect(coin.frames).toBe(44100);
  expect((await render({recipe})).bytes).toEqual(coin.bytes);
  for (const preset of ['wind','notes'] as const) {
    const clip = await render({ recipe:{...recipe, preset, seconds:4} });
    expect(clip.frames).toBe(176400);
    const pcm = new Int16Array(clip.bytes, 44);
    expect(clip.peaks.some(n => n > 0)).toBe(true);
    let maxStep = 0;
    for (let i = 1; i < pcm.length; i++) maxStep = Math.max(maxStep, Math.abs(pcm[i] - pcm[i-1]));
    expect(Math.abs(pcm[0] - pcm[pcm.length - 1])).toBeLessThan(maxStep);
    if (preset === 'notes') {
      const longer = await render({recipe:{...recipe, preset, bars:4}});
      expect(new Int16Array(longer.bytes,44)).toEqual(new Int16Array([...pcm,...pcm]));
    }
  }
});

test('validate before decoding, preserve stereo, join before gain, and leave the source intact', async () => {
  const {bytes} = await render({recipe});
  const file = (data: ArrayBuffer) => new File([data], 'fixture.wav');
  await expect(render({file:file(bytes.slice(0,-1))})).rejects.toThrow('format');
  await expect(render({file:file(new ArrayBuffer(8388609))})).rejects.toThrow('format');
  const view = new DataView(bytes);
  view.setUint16(22, 2, true);
  view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true);
  const samples = new Int16Array(bytes,44);
  samples.fill(0);
  samples.set([32000,0,16000,-8000,12000,-6000,0,0,8000,-4000]);
  const original = bytes.slice(0);
  const edit = { start:1, end:5, join:1, fade:0, normalize:true, silence:false };
  const input = await render({file:file(bytes)});
  expect(input.channels).toBe(2);
  const clip = await render({bytes:input.bytes,edit});
  expect(clip.frames).toBe(3);
  expect([...new Int16Array(clip.bytes,44)]).toEqual([29205,-14602,29205,-14602,0,0]);
  expect(bytes).toEqual(original);
  const silent = await render({bytes,edit:{...edit,start:0,end:22050,join:0,silence:true}});
  expect(silent.peaks.every(n => n === 0)).toBe(true);
  await expect(render({bytes,edit:{...edit,join:2}})).rejects.toThrow('overlap');
  samples.fill(2);
  await expect(render({bytes,edit})).rejects.toThrow('boost');
});
