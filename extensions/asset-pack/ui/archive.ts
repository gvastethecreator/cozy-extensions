// The pack contains encoded PNGs. Store their bytes unchanged in a single-volume ZIP.
// Names are generated here in ASCII, never supplied by the Library or by the user.
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n >>> 0;
});

function checksum(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function archive() {
  const records: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0,
    centralBytes = 0;
  return {
    async add(name: string, blob: Blob) {
      if (!/^[a-z0-9-]+(?:\/[a-z0-9-]+)*\.[a-z]+$/.test(name) || offset + blob.size > 64 * 1024 * 1024)
        throw new Error('zipLimit');
      const filename = new TextEncoder().encode(name);
      const local = new Uint8Array(30 + filename.length);
      const view = new DataView(local.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(12, 33, true); // 1980-01-01, the earliest DOS date.
      view.setUint32(14, checksum(new Uint8Array(await blob.arrayBuffer())), true);
      view.setUint32(18, blob.size, true);
      view.setUint32(22, blob.size, true);
      view.setUint16(26, filename.length, true);
      local.set(filename, 30);
      const record = new Uint8Array(46 + filename.length);
      const item = new DataView(record.buffer);
      item.setUint32(0, 0x02014b50, true);
      item.setUint16(4, 20, true);
      record.set(local.subarray(4, 30), 6);
      item.setUint32(42, offset, true);
      record.set(filename, 46);
      records.push(local, blob);
      directory.push(record);
      offset += local.length + blob.size;
      centralBytes += record.length;
    },
    finish() {
      if (offset + centralBytes + 22 > 64 * 1024 * 1024) throw new Error('zipLimit');
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true);
      end.setUint16(8, directory.length, true);
      end.setUint16(10, directory.length, true);
      end.setUint32(12, centralBytes, true);
      end.setUint32(16, offset, true);
      return new Blob([...records, ...directory, end], { type: 'application/zip' });
    },
  };
}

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
