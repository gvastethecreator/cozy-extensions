import type { ExtensionUiHost } from '@cozy-extensions/sdk';

export function canvas(width: number, height = width) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

export function png(cell: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    cell.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('unavailable'))), 'image/png'),
  );
}

export async function pixels(host: ExtensionUiHost, workspaceId: string, id: string) {
  const res = await host.api.fetch('pixels?' + new URLSearchParams({ workspaceId, imageId: id }));
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'unavailable');
  const body = await res.arrayBuffer();
  const view = new DataView(body);
  const w = view.getUint32(0),
    h = view.getUint32(4);
  if (!w || !h || w * h > 4194304 || body.byteLength !== 8 + w * h * 4) throw new Error('large');
  return { w, h, body, digest: new Uint8Array(await crypto.subtle.digest('SHA-256', body)) };
}
