import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Output,
  WebMOutputFormat,
} from 'mediabunny';

type VideoSettings = { width: number; height: number; fps: number; matte: string };
type Frame = { ordinal: number; load: (signal: AbortSignal) => Promise<Blob> };

export class MissingFrame extends Error {
  constructor(readonly ordinal: number) {
    super('Unreadable frame');
  }
}

export function cycle<T>(frames: T[], pingPong: boolean) {
  return pingPong ? frames.concat(frames.slice(1, -1).reverse()) : frames;
}

function config({ width, height, fps }: VideoSettings): VideoEncoderConfig {
  return {
    codec: 'vp09.00.51.08',
    width,
    height,
    framerate: fps,
    bitrate: Math.min(50_000_000, Math.max(1_000_000, Math.round(width * height * fps * 0.3))),
  };
}

export async function supportsWebM(settings: VideoSettings) {
  try {
    return (
      typeof VideoFrame !== 'undefined' &&
      typeof createImageBitmap === 'function' &&
      !!(await VideoEncoder.isConfigSupported(config(settings))).supported
    );
  } catch {
    return false;
  }
}

async function read(frame: Frame, signal: AbortSignal) {
  try {
    const png = await frame.load(signal);
    signal.throwIfAborted();
    return await createImageBitmap(png);
  } catch {
    signal.throwIfAborted();
    throw new MissingFrame(frame.ordinal);
  }
}

/** One opaque cycle. Each batch drains before more frames can enter the encoder. */
export async function encodeWebM(
  frames: Frame[],
  settings: VideoSettings,
  signal: AbortSignal,
  progress: (completed: number) => void,
): Promise<Blob> {
  signal.throwIfAborted();
  const { width, height, fps, matte } = settings;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx || frames.length < 2) throw new Error('Cannot render sequence');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = matte;
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const source = new EncodedVideoPacketSource('vp9');
  output.addVideoTrack(source, { frameRate: fps });

  const batch: [EncodedVideoChunk, EncodedVideoChunkMetadata?][] = [];
  let failure: DOMException | undefined;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => batch.push([chunk, meta]),
    error: (error) => {
      failure = error;
    },
  });
  const close = () => {
    if (encoder.state !== 'closed') encoder.close();
  };
  signal.addEventListener('abort', close, { once: true });
  const time = (index: number) => Math.round((index * 1_000_000) / fps);
  let written = 0;
  try {
    encoder.configure(config(settings));
    await output.start();
    for (const [index, frame] of frames.entries()) {
      signal.throwIfAborted();
      const image = await read(frame, signal);
      try {
        signal.throwIfAborted();
        if (image.width !== width || image.height !== height) throw new MissingFrame(frame.ordinal);
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0);
      } finally {
        image.close();
      }
      if (failure) throw failure;
      const sample = new VideoFrame(canvas, {
        timestamp: time(index),
        duration: time(index + 1) - time(index),
      });
      try {
        encoder.encode(sample, { keyFrame: index % (fps * 2) === 0 });
      } finally {
        sample.close();
      }
      if ((index + 1) % 4 === 0 || index + 1 === frames.length) {
        await encoder.flush();
        for (const [chunk, meta] of batch) {
          signal.throwIfAborted();
          await source.add(EncodedPacket.fromEncodedChunk(chunk), meta);
          written++;
        }
        batch.length = 0;
      }
      progress(index + 1);
    }
    signal.throwIfAborted();
    if (written !== frames.length) throw new Error('Incomplete video');
    await output.finalize();
    signal.throwIfAborted();
    if (!target.buffer?.byteLength) throw new Error('Empty video');
    return new Blob([target.buffer], { type: 'video/webm' });
  } finally {
    signal.removeEventListener('abort', close);
    close();
    canvas.width = 0;
    if (output.state !== 'finalized') await output.cancel();
  }
}
