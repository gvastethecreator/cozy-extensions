import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { MODEL_BYTES, MODEL_SHA, type Options } from '../cutout';
import type { CutEngine, CutError, CutRequest, CutResponse, CutResult } from './cutWorker';

type API = ExtensionUiHost['api'];

export class CutFailure extends Error {
  constructor(readonly code: CutError | 'model' | 'cancelled') {
    super(code);
  }
}

// Studio verified the file when it downloaded it. Check it again before it reaches ONNX Runtime:
// it catches a file changed on disk, and it takes about 0.3 s.
async function loadModel(api: API, fileName: string) {
  const response = await api.fetch(`runtime/files/${encodeURIComponent(fileName)}`);
  if (!response.ok) throw new CutFailure('model');
  const model = await response.arrayBuffer();
  if (model.byteLength !== MODEL_BYTES) throw new CutFailure('model');
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', model));
  if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== MODEL_SHA)
    throw new CutFailure('model');
  return model;
}

/** How long an idle worker keeps the model open for the next image. */
const IDLE_MS = 30_000;

/** One worker that cuts. `stop` ends it, and with it the cut in progress; the next cut starts another. */
export function createEngine(api: API) {
  let worker: Worker | null = null;
  let source = '';
  let warm = false;
  let run = 0;
  let sequence = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const waiting = new Map<number, { resolve(result: CutResult): void; reject(error: Error): void }>();
  /** Ends every cut in progress, also one that still reads the model file. */
  const enders = new Set<(error: CutFailure) => void>();

  function stop(code: 'cancelled' | 'gpu' = 'cancelled') {
    run++;
    clearTimeout(idle);
    worker?.terminate();
    if (source) URL.revokeObjectURL(source);
    worker = null;
    source = '';
    warm = false;
    waiting.clear();
    for (const end of enders) end(new CutFailure(code));
    enders.clear();
  }

  async function start() {
    const mine = run;
    // A blob URL also works when the Studio UI and the extension assets use different local ports.
    const response = await api.fetch('assets/cutWorker.js');
    if (!response.ok) throw new CutFailure('gpu');
    const script = await response.blob();
    if (mine !== run) throw new CutFailure('cancelled');
    source = URL.createObjectURL(script);
    worker = new window.Worker(source, { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<CutResponse>) => {
      const request = waiting.get(data.id);
      waiting.delete(data.id);
      if ('error' in data) request?.reject(new CutFailure(data.error));
      else request?.resolve(data);
    };
    worker.onerror = worker.onmessageerror = () => stop('gpu');
    return worker;
  }

  async function send(image: Blob, options: Options, modelFile: string | null) {
    const mine = run;
    const target = worker ?? (await start());
    let engine: CutEngine | undefined;
    if (options.mode === 'model' && !warm) {
      if (!modelFile) throw new CutFailure('model');
      const url = (path: string) => new URL(api.url(path), window.location.href).href;
      engine = {
        script: url('assets/ort.webgpu.min.mjs'),
        paths: { mjs: url('assets/ort-wasm-simd-threaded.asyncify.mjs'), wasm: url('engine.wasm') },
        model: await loadModel(api, modelFile),
      };
    }
    if (mine !== run) throw new CutFailure('cancelled');
    const id = ++sequence;
    return new Promise<CutResult>((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      target.postMessage({ id, image, options, engine } satisfies CutRequest, engine ? [engine.model] : []);
    });
  }

  return {
    /** Whether the model is open, so the next cut does not wait for it. */
    warm: () => warm,
    stop,
    async cut(image: Blob, options: Options, modelFile: string | null): Promise<CutResult> {
      clearTimeout(idle);
      const mine = run;
      let end: ((error: CutFailure) => void) | undefined;
      try {
        const result = await Promise.race([
          send(image, options, modelFile),
          new Promise<never>((_, reject) => enders.add((end = reject))),
        ]);
        warm ||= options.mode === 'model';
        return result;
      } catch (error) {
        // A lost device or a half-open session cannot be trusted with the next image.
        if (error instanceof CutFailure && error.code === 'gpu' && mine === run) stop();
        else if (options.mode === 'model' && error instanceof CutFailure && error.code === 'empty') warm = true;
        throw error;
      } finally {
        if (end) enders.delete(end);
        if (mine === run && !waiting.size) idle = setTimeout(() => stop(), IDLE_MS);
      }
    },
  };
}
export type Engine = ReturnType<typeof createEngine>;
