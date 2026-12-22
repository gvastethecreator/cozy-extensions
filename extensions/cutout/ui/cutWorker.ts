// Cuts images outside the page: the view stays smooth, and ending the worker stops a cut at once and
// gives its GPU memory back. The model session stays open between images, so only the first one waits
// for it.
import { describe, removeColor, type Options } from '../cutout';
import { findAdapter, hardware, type Adapter, type AdapterInfo } from './gpu';

const SIZE = 1024;
const PIXELS = SIZE * SIZE;
const THUMB = 152;

export interface CutEngine {
  script: string;
  paths: { mjs: string; wasm: string };
  model: ArrayBuffer;
}
export interface CutRequest {
  id: number;
  image: Blob;
  options: Options;
  /** Sent once, before the first cut with the model. */
  engine?: CutEngine;
}
export type CutError = 'gpu' | 'empty' | 'image';
export interface CutResult {
  png: Blob;
  thumb: Blob;
  studio: object;
  aseprite: object;
}
export type CutResponse = { id: number } & (CutResult | { error: CutError });

// Narrow types for the external, hash-pinned browser bundle. Never resolve a second ORT package.
interface Device {
  adapterInfo: AdapterInfo;
  features: ReadonlySet<string>;
  pushErrorScope(type: 'validation' | 'out-of-memory'): void;
  popErrorScope(): Promise<unknown>;
  queue: { onSubmittedWorkDone(): Promise<void> };
}
interface Tensor {
  data: Float32Array;
  dispose(): void;
}
interface Session {
  run(input: { input_image: Tensor }): Promise<{ output_image: Tensor }>;
}
interface Runtime {
  env: {
    logLevel: string;
    webgpu: { adapter?: Adapter; device?: Device };
    wasm: { numThreads: number; proxy: boolean; wasmPaths: { mjs: string; wasm: string } };
  };
  Tensor: new (type: 'float32', data: Float32Array, shape: number[]) => Tensor;
  InferenceSession: {
    create(bytes: Uint8Array, options: { executionProviders: ['webgpu'] }): Promise<Session>;
  };
}

class Failure extends Error {
  constructor(readonly code: CutError) {
    super(code);
  }
}

async function open({ script, paths, model }: CutEngine) {
  const adapter = await findAdapter();
  if (!adapter) throw new Failure('gpu');
  const ort: Runtime = await import(script);
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = paths;
  ort.env.webgpu.adapter = adapter;
  // The native WebGPU backend keeps auxiliary integer indexing on CPU. No secondary provider.
  const session = await ort.InferenceSession.create(new Uint8Array(model), { executionProviders: ['webgpu'] });
  const device = ort.env.webgpu.device;
  if (!device || !hardware(device.adapterInfo) || !device.features.has('shader-f16')) throw new Failure('gpu');
  return { ort, session, device };
}
let opened: ReturnType<typeof open> | undefined;

/** Draws the model's mask over `context`: what it leaves out becomes transparent. */
async function removeBackground(context: OffscreenCanvasRenderingContext2D) {
  if (!opened) throw new Failure('gpu');
  const { ort, session, device } = await opened;
  const { canvas } = context;
  const square = new OffscreenCanvas(SIZE, SIZE);
  const mask = square.getContext('2d')!;
  mask.drawImage(canvas, 0, 0, SIZE, SIZE);
  const bitmap = mask.getImageData(0, 0, SIZE, SIZE);
  const values = new Float32Array(PIXELS * 3);
  const mean = [0.485, 0.456, 0.406], deviation = [0.229, 0.224, 0.225];
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < PIXELS; i++)
      values[c * PIXELS + i] = (bitmap.data[4 * i + c] / 255 - mean[c]) / deviation[c];
  }
  const input = new ort.Tensor('float32', values, [1, 3, SIZE, SIZE]);
  let output: Tensor | undefined;
  let visible = false;
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  try {
    output = (await session.run({ input_image: input })).output_image;
    await device.queue.onSubmittedWorkDone();
    const logits = output.data;
    if (logits.length !== PIXELS) throw new Failure('gpu');
    for (let i = 0; i < PIXELS; i++) {
      if (!Number.isFinite(logits[i])) throw new Failure('gpu');
      const alpha = 255 / (1 + Math.exp(-logits[i]));
      bitmap.data[4 * i + 3] = alpha;
      if (alpha > 127) visible = true;
    }
  } finally {
    input.dispose();
    output?.dispose();
    const errors = await Promise.all([device.popErrorScope(), device.popErrorScope()]);
    if (errors.some(Boolean)) throw new Failure('gpu');
  }
  if (!visible) throw new Failure('empty');
  mask.putImageData(bitmap, 0, 0);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(square, 0, 0, canvas.width, canvas.height);
}

async function thumbnail(source: OffscreenCanvas) {
  const scale = Math.min(1, THUMB / Math.max(source.width, source.height));
  const small = new OffscreenCanvas(
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  );
  const context = small.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, small.width, small.height);
  return small.convertToBlob({ type: 'image/png' });
}

async function cut({ image, options, engine }: CutRequest): Promise<CutResult> {
  if (engine) opened = open(engine);
  const bitmap = await createImageBitmap(image).catch(() => {
    throw new Failure('image');
  });
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: options.mode === 'color' })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  if (options.mode === 'model') await removeBackground(context);
  const pixels = context.getImageData(0, 0, width, height);
  if (options.mode === 'color') {
    removeColor(pixels.data, options.color, options.tolerance);
    context.putImageData(pixels, 0, 0);
  }
  const { studio, aseprite } = describe(pixels.data, width, height, options);
  if (!studio.bounds) throw new Failure('empty');
  const [png, thumb] = await Promise.all([canvas.convertToBlob({ type: 'image/png' }), thumbnail(canvas)]);
  return { png, thumb, studio, aseprite };
}

// One cut at a time: the GPU and its error scopes are shared.
let queue: Promise<unknown> = Promise.resolve();
const worker = self as unknown as Worker;
worker.onmessage = ({ data }: MessageEvent<CutRequest>) => {
  queue = queue
    .then(() => cut(data))
    .then(
      (result) => worker.postMessage({ id: data.id, ...result } satisfies CutResponse),
      (error) =>
        worker.postMessage({
          id: data.id,
          error: error instanceof Failure ? error.code : data.options.mode === 'model' ? 'gpu' : 'image',
        } satisfies CutResponse),
    );
};
