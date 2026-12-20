import type { ExtensionUiHost, WorkflowPixelSource } from '@cozy-extensions/sdk';
import type { DepthRequest, DepthResponse } from './depthWorker';
import { normalizeDepth, resampleDepth, type DepthField } from './depthField';
import { file, size, verifyModel } from './model';

/** Longest side the workflow cuts and fills at. Larger sources are scaled down once. */
export const DEPTH_WORKING_MAX_SIDE = 2048;

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('depth.error.canvas');
  return { canvas, context };
}

// Input, restored guide and approved result handles have the same bounded reader.
export async function loadRgba(source: WorkflowPixelSource, signal?: AbortSignal): Promise<RgbaImage> {
  const { width, height, rgba } = await source.read({ maxEdge: DEPTH_WORKING_MAX_SIDE, signal });
  return { width, height, data: rgba };
}

export function rgbaToCanvas(image: RgbaImage) {
  const { canvas, context } = createCanvas(image.width, image.height);
  context.putImageData(
    new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
    0,
    0,
  );
  return canvas;
}

export function rgbaToPngDataUrl(image: RgbaImage) {
  return rgbaToCanvas(image).toDataURL('image/png');
}

export function rgbaToPngBlob(image: RgbaImage) {
  return new Promise<Blob>((resolve, reject) =>
    rgbaToCanvas(image).toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('depth.error.png'))),
      'image/png',
    ),
  );
}

export function resizeRgba(image: RgbaImage, width: number, height: number): Uint8ClampedArray {
  const source = rgbaToCanvas(image);
  const { context } = createCanvas(width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

/** Grayscale preview of a depth field (white = near). */
export function depthToRgba(field: DepthField): RgbaImage {
  const data = new Uint8ClampedArray(field.values.length * 4);
  for (let pixel = 0; pixel < field.values.length; pixel += 1) {
    const value = Math.round(Math.min(1, Math.max(0, field.values[pixel])) * 255);
    data[pixel * 4] = value;
    data[pixel * 4 + 1] = value;
    data[pixel * 4 + 2] = value;
    data[pixel * 4 + 3] = 255;
  }
  return { width: field.width, height: field.height, data };
}

// One browser worker owns one session. Discard it on abort, crash or completion.
// A blob URL also works when the Studio UI and the extension assets use different local ports.
export async function estimateLocalDepth(host: ExtensionUiHost, image: RgbaImage, signal?: AbortSignal) {
  const { api } = host;
  signal?.throwIfAborted();
  const response = await api.fetch('runtime/files/' + encodeURIComponent(file.fileName), { signal });
  if (!response.ok) throw new Error('depth.error.model');
  const model = await response.arrayBuffer();
  if (!(await verifyModel(model))) throw new Error('depth.model.mismatch');
  signal?.throwIfAborted();
  const script = await api.fetch('assets/depthWorker.js', { signal });
  if (!script.ok) throw new Error('depth.error.engine');
  const blob = await script.blob();
  signal?.throwIfAborted();
  const rgba = resizeRgba(image, size, size);
  const request: DepthRequest = {
    model, rgba, engine: api.url('assets/ort.webgpu.min.mjs'),
    paths: { mjs: api.url('assets/ort-wasm-simd-threaded.asyncify.mjs'), wasm: api.url('depth-engine.wasm') },
  };
  const url = URL.createObjectURL(blob);
  let worker: Worker | undefined;
  let abort: (() => void) | undefined;
  try {
    const target = new window.Worker(url, { type: 'module' });
    worker = target;
    const result = await new Promise<DepthResponse>((resolve, reject) => {
      abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      target.onmessage = (event: MessageEvent<DepthResponse>) => resolve(event.data);
      target.onerror = target.onmessageerror = () => reject(new Error('depth.error.engine'));
      target.postMessage(request, [model, rgba.buffer]);
    });
    if ('error' in result) throw new Error('depth.error.engine');
    const square = { width: size, height: size, values: normalizeDepth(result.values) };
    const { width, height } = image;
    return {
      field: { width, height, values: resampleDepth(square, width, height) },
      backend: result.backend,
      ms: result.ms,
    };
  } finally {
    if (abort) signal?.removeEventListener('abort', abort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}
