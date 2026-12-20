import type { ExtensionRuntimeUiStatus } from '@cozy-extensions/sdk';
import catalog from './catalog.json';

// Distill Any Depth Small (Apache-2.0), community ONNX export. Only Studio downloads it.
export const model = catalog.models[0];
export const file = model.files[0];
export const size = 518;

export function modelState(status: ExtensionRuntimeUiStatus) {
  const entry = status.models.find((item) => item.id === model.id);
  if (status.kind !== 'files' || !entry?.files.includes(file.fileName) ||
      entry.bytes !== file.size || entry.license !== model.license) return { state: 'unavailable' } as const;
  const job = status.job?.modelId === model.id ? status.job : null;
  if (job?.state === 'running') {
    const percent = Math.min(100, Math.max(0, Math.floor(job.bytesDone * 100 / file.size)));
    return { state: 'downloading', percent, checking: job.phase === 'checking' } as const;
  }
  if (entry.installed) return { state: 'ready' } as const;
  if (job?.state === 'failed') {
    const reason = job.error === 'network' ? 'network'
      : job.error === 'disk_full' ? 'disk'
      : job.error === 'mismatch' ? 'mismatch' : 'failed';
    return { state: 'failed', reason } as const;
  }
  return { state: 'missing' } as const;
}

export async function verifyModel(bytes: ArrayBuffer) {
  if (bytes.byteLength !== file.size) return false;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (n) => n.toString(16).padStart(2, '0')).join('') === file.sha256;
}
