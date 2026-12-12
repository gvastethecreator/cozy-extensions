export { archive } from '../../shared/archive';

// ICO directory entries reference separate 32-bit PNGs. Zero encodes an edge of 256.
export function ico(frames: { size: number; blob: Blob }[]) {
  const header = new DataView(new ArrayBuffer(6 + 16 * frames.length));
  header.setUint16(2, 1, true);
  header.setUint16(4, frames.length, true);
  let offset = header.byteLength;
  frames.forEach(({ size, blob }, n) => {
    const at = 6 + n * 16;
    header.setUint8(at, size % 256);
    header.setUint8(at + 1, size % 256);
    header.setUint16(at + 4, 1, true);
    header.setUint16(at + 6, 32, true);
    header.setUint32(at + 8, blob.size, true);
    header.setUint32(at + 12, offset, true);
    offset += blob.size;
  });
  return new Blob([header, ...frames.map((frame) => frame.blob)], { type: 'image/x-icon' });
}
