import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { gifDimensions } from '../shared/contract';
import type {
  AnimationSequenceRunView as Run,
  CreateAnimationSequenceRunRequest,
  AnimationSequenceFramePromptResponse,
} from '../shared/contract';

import type { Page } from '../../shared/Attach';
import { downloadBlob } from '../../shared/download';
export type ExportResult = { run: Run; file: string; jobId: string | null };

export function sequenceApi(host: ExtensionUiHost, workspaceId: string) {
  const scope = (path: string, extra?: Record<string, string>) =>
    path + '?' + new URLSearchParams({ workspaceId, ...extra });
  const run = (id: string) => 'runs/' + encodeURIComponent(id);
  const frame = (id: string, f: string) => run(id) + '/frames/' + encodeURIComponent(f);
  const image = (id: string, f: string, revision: string) =>
    scope(frame(id, f) + '/image', { v: revision });
  const post = <T>(path: string, value: unknown = {}) =>
    host.api.json<T>(scope(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
    });
  return {
    list: () => host.api.json<{ runs: Run[] }>(scope('runs')),
    get: (id: string) => host.api.json<Run>(scope(run(id))),
    create: (input: CreateAnimationSequenceRunRequest) => post<Run>('runs', input),
    prompt: (id: string, f: string) =>
      host.api.json<AnimationSequenceFramePromptResponse>(scope(frame(id, f) + '/prompt')),
    images: (cursor: string) => host.api.json<Page>(scope('images', cursor ? { cursor } : undefined)),
    attach: (id: string, frameId: string, catalogImageId: string, expectedUpdatedAt: string) =>
      post<Run>(run(id) + '/attach-frame', { frameId, catalogImageId, expectedUpdatedAt }),
    sync: (id: string) => post<Run>(run(id) + '/reconcile'),
    qa: (id: string) => post<Run>(run(id) + '/qa'),
    gif: ({ id, contract }: Run) =>
      post<ExportResult>(run(id) + '/export-gif', {
        fps: contract.fps,
        loop: contract.cyclic,
        allowReduced: gifDimensions(contract).reduced,
      }),
    frameUrl: (id: string, f: string, revision: string) =>
      host.api.url(image(id, f, revision)),
    async framePng(id: string, f: string, revision: string, signal: AbortSignal) {
      const response = await host.api.fetch(image(id, f, revision), { signal });
      if (!response.ok) throw new Error();
      return response.blob();
    },
    async download(id: string, revision: string) {
      const response = await host.api.fetch(scope(run(id) + '/files/gif', { v: revision }));
      if (!response.ok) throw new Error();
      downloadBlob(await response.blob(), 'sequence.gif');
    },
  };
}
export type Api = ReturnType<typeof sequenceApi>;
