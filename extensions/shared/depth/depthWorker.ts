// A single estimate per browser worker. The caller terminates it on completion or cancellation.
import { size } from './model';

export interface DepthRequest {
  model: ArrayBuffer;
  rgba: Uint8ClampedArray;
  engine: string;
  paths: { mjs: string; wasm: string };
}

export type DepthResponse =
  | { values: Float32Array; backend: 'webgpu' | 'wasm'; ms: number }
  | { error: true };

interface Runtime {
  env: { wasm: { numThreads: number; wasmPaths: DepthRequest['paths'] } };
  Tensor: new (type: 'float32', data: Float32Array, shape: number[]) => unknown;
  InferenceSession: {
    create(bytes: Uint8Array, options: { executionProviders: string[] }): Promise<{
      run(input: { input: unknown }): Promise<{ output: { getData(): Promise<Float32Array> } }>;
    }>;
  };
}

function inputTensor(ort: Runtime, pixels: Uint8ClampedArray) {
  const plane = size * size;
  const mean = [0.485, 0.456, 0.406];
  const std = [0.229, 0.224, 0.225];
  const data = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) data[c * plane + i] = (pixels[i * 4 + c] / 255 - mean[c]) / std[c];
  }
  return new ort.Tensor('float32', data, [1, 3, size, size]);
}

async function estimate({ model, rgba, engine, paths }: DepthRequest) {
  const ort: Runtime = await import(engine);
  ort.env.wasm.wasmPaths = paths;
  ort.env.wasm.numThreads = 1;
  const bytes = new Uint8Array(model);
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  const webgpu = gpu && await gpu.requestAdapter().catch(() => null);
  const start = (backend: 'webgpu' | 'wasm') =>
    ort.InferenceSession.create(bytes, { executionProviders: [backend] });
  const accelerated = webgpu ? await start('webgpu').catch(() => null) : null;
  const session = accelerated ?? await start('wasm');
  const started = performance.now();
  const { output } = await session.run({ input: inputTensor(ort, rgba) });
  const values = new Float32Array(await output.getData());
  if (values.length !== size * size) throw new Error();
  return { values, backend: accelerated ? 'webgpu' : 'wasm', ms: Math.round(performance.now() - started) } satisfies DepthResponse;
}

const worker = self as unknown as Worker;
worker.onmessage = ({ data }: MessageEvent<DepthRequest>) => {
  void estimate(data).then(
    (result) => worker.postMessage(result, [result.values.buffer]),
    () => worker.postMessage({ error: true } satisfies DepthResponse),
  );
};
