// The view's calls to the Organizer's server, with the server's error code kept.
import type { ExtensionUiHost } from '@cozy-extensions/sdk';

export interface ImageRow {
  id: string;
  workspaceId: string;
  prompt: string | null;
  tags: string[];
  thumbnailUrl: string | null;
}
export interface Space {
  id: string;
  name: string;
}
export interface LookStatus {
  available: boolean;
  ready: boolean;
  downloadBytes: number;
}

export class OrganizerRequestError extends Error {
  constructor(
    message: string,
    readonly code: string | null,
  ) {
    super(message);
  }
}
export const codeOf = (error: unknown) => (error instanceof OrganizerRequestError ? error.code : null);

export const organizerApi =
  (host: ExtensionUiHost) =>
  async <T>(path: string, body?: unknown, method = 'POST'): Promise<T> => {
    const response = await host.api.fetch(
      path,
      body === undefined
        ? undefined
        : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    const parsed = (await response.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
    if (!response.ok)
      throw new OrganizerRequestError(parsed?.error ?? `HTTP ${response.status}`, parsed?.code ?? null);
    return parsed as T;
  };
export type OrganizerCall = ReturnType<typeof organizerApi>;
