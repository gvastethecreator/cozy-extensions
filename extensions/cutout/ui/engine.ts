import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { MODEL_BYTES, MODEL_SHA } from '../cutout';

const SIZE = 1024;
const PIXELS = SIZE * SIZE;

// Narrow types for the external, hash-pinned browser bundle. Never resolve a second ORT package.
interface AdapterInfo { isFallbackAdapter?: boolean; vendor?: string; description?: string }
interface Adapter { info: AdapterInfo; features: ReadonlySet<string> }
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
interface Runtime {
  env: {
    logLevel: string;
    webgpu: { adapter?: Adapter; device?: Device };
    wasm: { numThreads: number; proxy: boolean; wasmPaths: { mjs: string; wasm: string } };
  };
  Tensor: new (type: 'float32', data: Float32Array, shape: number[]) => Tensor;
  InferenceSession: {
    create(bytes: Uint8Array, options: { executionProviders: ['webgpu'] }): Promise<{
      run(input: { input_image: Tensor }): Promise<{ output_image: Tensor }>;
      release(): Promise<void>;
    }>;
  };
}

function hardware(info: AdapterInfo) {
  return info?.isFallbackAdapter === false &&
    !/swiftshader|llvmpipe|software|lavapipe|warp/i.test([info.vendor, info.description].join(' '));
}

export async function findAdapter() {
  const gpu = (navigator as { gpu?: { requestAdapter(options: object): Promise<Adapter | null> } }).gpu;
  const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance', forceFallbackAdapter: false });
  return adapter && hardware(adapter.info) && adapter.features.has('shader-f16') ? adapter : null;
}

// Studio verified the file when it downloaded it. Check it again before it reaches ONNX Runtime:
// it catches a file changed on disk, and it takes about 0.3 s.
export async function loadModel(api: ExtensionUiHost['api'], fileName: string) {
  const response = await api.fetch(`runtime/files/${encodeURIComponent(fileName)}`);
  if (!response.ok) throw new Error('missing');
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== MODEL_BYTES) throw new Error('size');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== MODEL_SHA)
    throw new Error('sha256');
  return bytes;
}

export async function loadRuntime(api: ExtensionUiHost['api']) {
  const ort: Runtime = await import(api.url('assets/ort.webgpu.min.mjs'));
  ort.env.logLevel = 'error';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = {
    mjs: api.url('assets/ort-wasm-simd-threaded.asyncify.mjs'),
    wasm: api.url('engine.wasm'),
  };
  return ort;
}

// One session per explicit cutout. Release it even on a bad mask or a lost device.
export async function removeBackground(api: ExtensionUiHost['api'], bytes: Uint8Array,
  source: HTMLCanvasElement, result: CanvasRenderingContext2D) {
  const adapter = await findAdapter();
  if (!adapter) throw new Error('gpu');
  const ort = await loadRuntime(api);
  ort.env.webgpu.adapter = adapter;
  // The native WebGPU backend keeps auxiliary integer indexing on CPU. No secondary provider.
  const session = await ort.InferenceSession.create(bytes, { executionProviders: ['webgpu'] });
  try {
    const device = ort.env.webgpu.device;
    if (!device || !hardware(device.adapterInfo) || !device.features.has('shader-f16'))
      throw new Error('gpu');
    const square = document.createElement('canvas');
    square.width = square.height = SIZE;
    const mask = square.getContext('2d')!;
    mask.drawImage(source, 0, 0, SIZE, SIZE);
    const bitmap = mask.getImageData(0, 0, SIZE, SIZE);
    const values = new Float32Array(PIXELS * 3);
    const mean = [0.485, 0.456, 0.406], deviation = [0.229, 0.224, 0.225];
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < PIXELS; i++)
        values[c * PIXELS + i] = (bitmap.data[4 * i + c] / 255 - mean[c]) / deviation[c];
    }
    const input = new ort.Tensor('float32', values, [1, 3, SIZE, SIZE]);
    let output: Tensor | undefined;
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    try {
      output = (await session.run({ input_image: input })).output_image;
      await device.queue.onSubmittedWorkDone();
      const logits = output.data;
      if (logits.length !== PIXELS) throw new Error('mask');
      let visible = false;
      for (let i = 0; i < PIXELS; i++) {
        if (!Number.isFinite(logits[i])) throw new Error('mask');
        const alpha = 255 / (1 + Math.exp(-logits[i]));
        bitmap.data[4 * i + 3] = alpha;
        if (alpha > 127) visible = true;
      }
      if (!visible) throw new Error('mask');
    } finally {
      input.dispose();
      output?.dispose();
      const errors = await Promise.all([device.popErrorScope(), device.popErrorScope()]);
      if (errors.some(Boolean)) throw new Error('gpu');
    }
    mask.putImageData(bitmap, 0, 0);
    result.globalCompositeOperation = 'destination-in';
    result.drawImage(square, 0, 0, source.width, source.height);
  } finally {
    await session.release();
  }
}
