// Canonical RIFF only. Check the entire layout before reading a file's payload.
function inspect(header, size) {
  if (size < 46 || size > 8 * 1024 * 1024 || header.byteLength < 44) throw Error('format');
  const view = new DataView(header);
  const u32 = offset => view.getUint32(offset, true);
  const u16 = offset => view.getUint16(offset, true);
  const channels = u16(22), rate = u32(24), stride = channels * 2;
  const frames = u32(40) / stride;
  if (view.getUint32(0) !== 0x52494646 || u32(4) !== size - 8 ||
      view.getUint32(8) !== 0x57415645 || view.getUint32(12) !== 0x666d7420 ||
      u32(16) !== 16 || u16(20) !== 1 || ![1, 2].includes(channels) ||
      ![22050, 44100, 48000].includes(rate) || u32(28) !== rate * stride ||
      u16(32) !== stride || u16(34) !== 16 || view.getUint32(36) !== 0x64617461 ||
      u32(40) !== size - 44 || !Number.isInteger(frames) || frames > rate * 30) throw Error('format');
  return { rate, channels, frames };
}

function encode(samples, rate, channels, normalize, confirmed) {
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  const gain = normalize && peak ? 10 ** (-1 / 20) / peak : 1;
  if (gain > 10 ** (12 / 20) && !confirmed) throw Error('boost');
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const u32 = (at, n) => view.setUint32(at, n, true);
  const u16 = (at, n) => view.setUint16(at, n, true);
  view.setUint32(0, 0x52494646);
  u32(4, bytes.byteLength - 8);
  view.setUint32(8, 0x57415645);
  view.setUint32(12, 0x666d7420);
  u32(16, 16);
  u16(20, 1);
  u16(22, channels);
  u32(24, rate);
  u32(28, rate * channels * 2);
  u16(32, channels * 2);
  u16(34, 16);
  view.setUint32(36, 0x64617461);
  u32(40, bytes.byteLength - 44);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.round(samples[i] * gain * 32768);
    view.setInt16(44 + i * 2, Math.max(-32768, Math.min(32767, sample)), true);
  }
  return bytes;
}

function edit(bytes, { start, end, fade, join, silence, normalize, confirmed }) {
  const { rate, channels, frames } = inspect(bytes, bytes.byteLength);
  const length = end - start;
  if (![start, end, fade, join].every(Number.isInteger) || start < 0 || length < 1 || end > frames)
    throw Error('range');
  if (join < 0 || fade < 0 || join * 2 >= length || fade * 2 > length - join || (join && fade))
    throw Error('overlap');
  const source = new DataView(bytes, 44);
  const read = (frame, channel) => source.getInt16((frame * channels + channel) * 2, true) / 32768;
  const count = silence ? frames : length - join;
  const out = new Float32Array(count * channels);
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < channels; c++) {
      let value;
      if (silence) {
        value = i >= start && i < end ? 0 : read(i, c);
      } else {
        // Blend the tail into the head, then continue from the first unblended frame.
        value = read(start + i, c);
        if (i < join) {
          const mix = (i + 1) / (join + 1);
          value = (1 - mix) * read(end - join + i, c) + mix * value;
        }
        if (fade) value *= Math.min(1, i / fade, (count - i - 1) / fade);
      }
      out[i * channels + c] = value;
    }
  }
  return encode(out, rate, channels, normalize, confirmed);
}

async function render(job) {
  let bytes;
  if (job.file) {
    if (job.file.size > 8 * 1024 * 1024) throw Error('format');
    inspect(await job.file.slice(0, 44).arrayBuffer(), job.file.size);
    bytes = await job.file.arrayBuffer();
  } else if (job.recipe) {
    bytes = encode(synthesize(job.recipe), 44100, 1, false, false);
  } else {
    bytes = edit(job.bytes, job.edit);
  }
  const info = inspect(bytes, bytes.byteLength);
  const peaks = new Float32Array(160);
  const samples = new DataView(bytes, 44);
  for (let i = 0; i < samples.byteLength; i += 2) {
    const bin = Math.floor(i * peaks.length / samples.byteLength);
    peaks[bin] = Math.max(peaks[bin], Math.abs(samples.getInt16(i, true)) / 32768);
  }
  return { ...info, bytes, peaks };
}

self.onmessage = async ({ data }) => {
  try {
    const result = await render(data);
    self.postMessage(result, [result.bytes]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
