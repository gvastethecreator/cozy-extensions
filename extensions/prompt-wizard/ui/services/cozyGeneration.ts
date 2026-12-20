import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type {
  CozyGenerationLink,
  CozyGenerateRequest,
  CozyErrorCode,
} from '../../shared/domain/integrations/cozy';
import { host, userAction } from '../host';
import { getCatalogImageDetail } from '../images';
import { getLanguage } from '../i18n';
type Generation = ExtensionUiHost['generation'];
export type CozyProviderOption = Awaited<
  ReturnType<Generation['providers']>
>['providers'][number] & { canExecute: boolean };
export type CozyProviderState = CozyProviderOption['state'];
const name = 'Prompt Wizard';
const es = () => getLanguage() === 'es';
async function ensureWorkspace(signal?: AbortSignal) {
  const workspaces = await host.generation.workspaces();
  const found = workspaces.find((w) => w.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const created = await userAction(
    es() ? 'Crear espacio de trabajo' : 'Create workspace',
    name,
    (event) => host.generation.ensureWorkspace(event, name),
    signal,
  );
  return created.id;
}
export async function importFile(
  filename: string,
  mimeType: string,
  base64: string,
  signal?: AbortSignal,
) {
  const workspaceId = await ensureWorkspace(signal);
  const file = new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], filename, {
    type: mimeType,
  });
  return userAction(
    es() ? 'Guardar referencia en la Biblioteca' : 'Save reference to Library',
    filename,
    (event) => host.generation.importReference(event, workspaceId, file),
    signal,
  );
}
export class CozyGenerationError extends Error {
  constructor(readonly code: CozyErrorCode) {
    super(code);
  }
}
export function toCozyGenerationError(error: unknown) {
  if (error instanceof CozyGenerationError) return error;
  const code = (error as { code?: string })?.code;
  return new CozyGenerationError(
    code === 'invalid_request' ||
      code === 'conflict' ||
      code === 'unavailable' ||
      code === 'rejected'
      ? code
      : 'uncertain',
  );
}
export const cozyGeneration = {
  ensureWorkspace,
  async providers() {
    const { providers, defaultProviderId } = await host.generation.providers();
    return {
      providers: providers.map((p) => ({ ...p, canExecute: p.state === 'ready' })),
      defaultProviderId: defaultProviderId ?? '',
    };
  },
  async plan(inputs: Parameters<Generation['plan']>[0][]) {
    const previews = [];
    for (const input of inputs) previews.push(await host.generation.plan(input));
    return previews;
  },
  async submit(request: CozyGenerateRequest) {
    const batch = await host.generation.submit(request);
    if (!batch) throw new CozyGenerationError('rejected');
    return batch;
  },
  batch: (link: CozyGenerationLink) => host.generation.batch(link.request),
  results: (link: CozyGenerationLink) => host.generation.results(link.request),
  cancel: (link: CozyGenerationLink) =>
    userAction(
      es() ? 'Cancelar generación' : 'Cancel generation',
      link.request.prompt.slice(0, 120),
      (event) => host.generation.cancel(event, link.request),
    ),
  image: getCatalogImageDetail,
};
