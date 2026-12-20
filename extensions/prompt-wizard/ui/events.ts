import { host } from './host';
import type { PromptWizardAnalysisProgressEventPayload } from './images';
export type StudioEventStream = ReturnType<typeof createStudioEventStream>;
const progress = new Set<(event: PromptWizardAnalysisProgressEventPayload) => void>();
export function reportProgress(event: PromptWizardAnalysisProgressEventPayload) {
  for (const listen of progress) listen(event);
}
export function createStudioEventStream() {
  const stops: (() => void)[] = [];
  return {
    onCatalogChanged: (fn: (event: { type: string }) => void) =>
      host.events.subscribe('catalog.*', fn),
    onPromptWizardLibraryChanged: (fn: (event: { revision: number }) => void) =>
      host.events.subscribe('ext.' + host.extensionId + '.library_changed', (event) =>
        fn(event.payload as { revision: number }),
      ),
    onRevisionGap: (fn: () => void) => {
      window.addEventListener('focus', fn);
      return () => window.removeEventListener('focus', fn);
    },
    onPromptWizardAnalysisProgress: (
      fn: (event: PromptWizardAnalysisProgressEventPayload) => void,
    ) => {
      progress.add(fn);
      stops.push(() => progress.delete(fn));
    },
    close() {
      for (const stop of stops) stop();
    },
  };
}
