import type { ExtensionUiHost, ExtensionViewHandoff } from '@cozy-extensions/sdk';
export let host: ExtensionUiHost;
export function bindHost(value: ExtensionUiHost) {
  host = value;
}
export function requestStudioOpen(request: Parameters<ExtensionUiHost['open']>[0]) {
  return host.open(request);
}
export function addToastToStore(
  message: string,
  tone: 'info' | 'success' | 'warning' | 'error' = 'info',
  _duration?: number,
) {
  host.open({ kind: 'toast', message, tone });
}
export const CATALOG_IMAGE_DRAG_TYPE = 'application/x-cozy-catalog-image';
export class StudioApiError extends Error {
  readonly code?: string;
  readonly status: number;
  readonly reason?: string;
  readonly payload?: Record<string, unknown>;
  constructor(
    message: string,
    options: { status: number; code?: string; reason?: string; payload?: Record<string, unknown> },
  ) {
    super(message);
    this.status = options.status;
    this.payload = options.payload;
    this.code = options.code;
    this.reason = options.reason;
  }
}
export const STUDIO_OFFLINE = 'offline';
export const isStudioOfflineError = (error: unknown) => error instanceof TypeError;
export const WIZARD_ANALYZE_EVENT = 'cozy.prompt-wizard.intake';
let pending: ExtensionViewHandoff | undefined;
export function receive(handoff: ExtensionViewHandoff) {
  pending = handoff;
  window.dispatchEvent(new Event(WIZARD_ANALYZE_EVENT));
}
export function takePendingWizardSource() {
  const source = pending?.reference;
  if (source) pending = undefined;
  return source;
}
export function takePendingWizardBatch() {
  const imageIds = pending?.imageIds ?? [];
  pending = undefined;
  return { imageIds, analyze: imageIds.length > 1 };
}

export function userAction<T>(
  label: string,
  detail: string,
  run: (event: Event) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const dialog = document.createElement('dialog');
    dialog.className = 'pw-approval';
    const title = document.createElement('h2');
    title.textContent = label;
    dialog.setAttribute('aria-label', label);
    const info = document.createElement('p');
    info.textContent = detail;
    const row = document.createElement('div');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = host.language() === 'es' ? 'Cancelar' : 'Cancel';
    const accept = document.createElement('button');
    accept.type = 'button';
    accept.textContent = host.language() === 'es' ? 'Continuar' : 'Continue';
    row.append(cancel, accept);
    dialog.append(title, info, row);
    const remove = () => {
      signal?.removeEventListener('abort', abort);
      dialog.close();
      dialog.remove();
    };
    const abort = () => {
      remove();
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    cancel.onclick = abort;
    dialog.oncancel = abort;
    accept.onclick = (event) => {
      try {
        resolve(run(event));
      } catch (error) {
        reject(error);
      } finally {
        remove();
      }
    };
    document.body.append(dialog);
    dialog.showModal();
  });
}
