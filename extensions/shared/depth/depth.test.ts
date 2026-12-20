import { expect, test } from 'bun:test';
import type { ExtensionRuntimeUiStatus } from '@cozy-extensions/sdk';
import { file, model, modelState, verifyModel } from './model';
import { normalizeDepth, resampleDepth } from './depthField';
import { depthToRgba, loadRgba } from './depthImage';
import { maskToRgba } from './masks';

test('only the verified model in this extension can be ready, including offline', async () => {
  const entry = { id: model.id, label: model.label, license: model.license, bytes: file.size, installed: false, files: [file.fileName] };
  const status: ExtensionRuntimeUiStatus = { kind: 'files', models: [entry], job: null };
  expect(modelState(status).state).toBe('missing');
  status.job = {
    modelId: model.id, state: 'running', phase: 'downloading', bytesDone: file.size / 2,
    totalBytes: file.size, bytesPerSecond: 0, error: null,
  };
  expect(modelState(status)).toMatchObject({ state: 'downloading', percent: 50 });
  status.job.state = 'failed';
  status.job.error = 'network';
  expect(modelState(status)).toEqual({ state: 'failed', reason: 'network' });
  entry.installed = true;
  expect(modelState(status).state).toBe('ready');
  entry.files = ['other.onnx'];
  expect(modelState(status).state).toBe('unavailable');
  expect(await verifyModel(new ArrayBuffer(4))).toBe(false);
});

test('upright pixels and masks stay aligned when depth is resampled to a wide source', async () => {
  const image = await loadRgba({ id: 'fixture.input', async read() {
    return { width: 4, height: 1, rgba: maskToRgba(new Uint8Array([0, 0, 1, 1])) };
  } });
  const field = { width: 2, height: 1, values: normalizeDepth([2, 6]) };
  const values = resampleDepth(field, image.width, image.height);
  expect(Array.from(values)).toEqual([0, 0.25, 0.75, 1]);
  const preview = depthToRgba({ ...image, values });
  expect(Array.from(preview.data, (n): number => n > 127 ? 255 : 0)).toEqual(Array.from(image.data));
});
