import {
  visualTransportIsAutomatic,
  type VisualAnalysisCall,
} from '../../shared/domain/analysis/contracts';
import {
  analysisDeadlines,
  LIBRARY_REQUEST_MS,
  PROVIDER_INSPECTION_MS,
} from '../../shared/domain/analysis/limits';
import { ANALYSIS_PROVIDER_REGISTRY } from '../../shared/domain/analysis/providers';
import { t, type TranslationKey, getLanguage } from '../i18n';
import { reportProgress } from '../events';
import { host, StudioApiError, STUDIO_OFFLINE, userAction } from '../host';
import type { AnalysisInput, ExtensionRuntimeSummary } from '@cozy-extensions/sdk';
const CLIENT_MARGIN_MS = 5_000;
export const LIBRARY_CLIENT_MS = LIBRARY_REQUEST_MS + CLIENT_MARGIN_MS;

/** A library route error in Cozy's language, by its `reason`; the English text when untranslated. */
export function libraryErrorText(payload: Record<string, unknown>): string {
  const key = `promptWizard.library.error.${String(payload.reason)}` as TranslationKey;
  const params: Record<string, string | number> = {};
  if (payload.params && typeof payload.params === 'object') {
    for (const [name, value] of Object.entries(payload.params)) {
      if (typeof value === 'string' || typeof value === 'number') params[name] = value;
    }
  }
  const text = typeof payload.reason === 'string' ? t(key, params) : key;
  return (text === key ? String(payload.error) : text).slice(0, 500);
}

export async function wizardRequest(
  path: string,
  { body, signal, timeoutMs }: { body?: unknown; signal?: AbortSignal; timeoutMs: number },
) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const response = await host.api.fetch(path.replace(/^\//, ''), {
      signal: combined,
      ...(body !== undefined
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const result = (await response.json()) as Record<string, unknown>;
    if (!response.ok)
      throw new StudioApiError(libraryErrorText(result), {
        status: response.status,
        code: String(result.code),
        payload: result,
      });
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    if (timeout.aborted)
      throw new StudioApiError(t('promptWizard.client.timeout'), {
        status: 0,
        code: 'analysis_timeout',
      });
    if (error instanceof TypeError)
      throw new StudioApiError(t('promptWizard.client.offline'), {
        status: 0,
        code: STUDIO_OFFLINE,
      });
    throw error;
  }
}

export async function inspectVisualClients(signal?: AbortSignal) {
  const { clients, runtime } = (await wizardRequest('visual/providers', {
    signal,
    timeoutMs: PROVIDER_INSPECTION_MS + CLIENT_MARGIN_MS,
  })) as { clients: Record<string, unknown>[]; runtime: ExtensionRuntimeSummary };
  const ready =
    runtime.available && runtime.engineInstalled && runtime.models.some((model) => model.installed);
  return [
    ...clients.map((item) => ({
      ...ANALYSIS_PROVIDER_REGISTRY.find((p) => p.id === item.id),
      ...item,
    })),
    {
      ...ANALYSIS_PROVIDER_REGISTRY.find((p) => p.id === 'local-model'),
      protocol: 'v1',
      image: 'supported',
      text: 'supported',
      availability: ready ? 'detected' : 'not-detected',
      localState: !runtime.available ? 'unsupported' : ready ? 'ready' : 'missing',
    },
  ];
}

async function execute(
  request: VisualAnalysisCall,
  signal?: AbortSignal,
  confirmation?: Promise<{ id: string }>,
) {
  if (!visualTransportIsAutomatic(request.providerId))
    throw new Error(t('promptWizard.client.manualTransport'));
  let grantId: string | undefined;
  if (confirmation) grantId = (await confirmation).id;
  else if (request.providerId !== 'local-model') {
    const input = (await wizardRequest('visual/prepare', {
      body: request,
      signal,
      timeoutMs: LIBRARY_CLIENT_MS,
    })) as unknown as AnalysisInput;
    const es = getLanguage() === 'es';
    const label =
      ANALYSIS_PROVIDER_REGISTRY.find((provider) => provider.id === input.providerId)?.label ??
      input.providerId;
    const detail = es
      ? input.referenceImage
        ? 'Se enviarán dos imágenes y las instrucciones.'
        : input.image
          ? 'Se enviarán una imagen y las instrucciones.'
          : 'Se enviarán el mensaje y el contexto del chat.'
      : input.referenceImage
        ? 'Send two images and instructions.'
        : input.image
          ? 'Send one image and instructions.'
          : 'Send your message and chat context.';
    grantId = (
      await userAction(
        (es ? 'Autorizar a ' : 'Authorize ') + label,
        detail,
        (event) => host.analysis.authorize(event, input),
        signal,
      )
    ).id;
  }
  const timeoutMs = analysisDeadlines(request.providerId, request.timeoutMs).clientMs;
  const deadline = AbortSignal.timeout(timeoutMs);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const off = host.events.subscribe('ext.' + host.extensionId + '.analysis_progress', (event) => {
    const { jobId, phase } = event.payload as {
      jobId: string;
      phase: 'starting' | 'thinking' | 'writing';
    };
    if (request.sessionId && grantId && jobId === grantId)
      reportProgress({ sessionId: request.sessionId, phase, elapsedMs: 0 });
  });
  let id: string | undefined;
  try {
    stop.throwIfAborted();
    // Wait for the handle even if cancellation races the start, so the turn can be stopped.
    const start = await wizardRequest('visual/analyze', {
      body: { request, grantId },
      timeoutMs: LIBRARY_CLIENT_MS,
    });
    id = String(start.id);
    for (;;) {
      stop.throwIfAborted();
      const result = await wizardRequest('visual/result/' + id, {
        signal: stop,
        timeoutMs: LIBRARY_CLIENT_MS,
      });
      if (result.pending) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        continue;
      }
      if (result.ok && result.report) return result.report;
      throw new StudioApiError(String(result.code), {
        code: String(result.code),
        status: 409,
        payload: result,
      });
    }
  } finally {
    off();
    if (id && stop.aborted)
      void host.api.fetch('visual/cancel/' + id, { method: 'POST' }).catch(() => {});
  }
}
export function executeVisualAnalysis(request: VisualAnalysisCall, signal?: AbortSignal) {
  return execute(request, signal);
}
export function confirmTurn(event: Event, confirmationId: string) {
  const approval = host.analysis.authorize(event, { confirmationId });
  void approval.catch(() => {});
  return (request: VisualAnalysisCall, signal?: AbortSignal) => execute(request, signal, approval);
}
