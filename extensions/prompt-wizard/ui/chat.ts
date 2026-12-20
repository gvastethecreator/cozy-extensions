import { useSyncExternalStore } from 'react';
import type { WizardChatOpenRequest } from '../shared/types/chat';
let nonce = 0;
let current: (WizardChatOpenRequest & { nonce: number }) | null = null;
const listeners = new Set<() => void>();
export function openWizardChatPanel(request?: WizardChatOpenRequest) {
  current = { context: {}, ...request, nonce: ++nonce };
  listeners.forEach((fn) => fn());
}
export function closeWizardChatPanel() {
  current = null;
  listeners.forEach((fn) => fn());
}
export function useProjectChat() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => current,
  );
}
