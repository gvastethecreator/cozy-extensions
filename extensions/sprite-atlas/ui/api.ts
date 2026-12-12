import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { Page } from '../../shared/Attach';
import type { GridInfo, GridPiece } from '../shared/grid';
import type {
  CreateSpriteAtlasRunRequest,
  ImportSpriteAtlasRowRequest,
  SpriteAtlasRunView as Run,
  SpriteAtlasComposeResult,
} from '../shared/contract';

type FileKind = 'layout-guide' | 'atlas' | 'manifest' | 'frame' | 'strip' | 'fixture' | 'repeat';

export function atlasApi(host: ExtensionUiHost, workspaceId: string) {
  const scope = (path: string, extra?: Record<string, string>) =>
    path + '?' + new URLSearchParams({ workspaceId, ...extra });
  const run = (id: string) => 'runs/' + encodeURIComponent(id);
  const file = (record: Run, kind: FileKind, row?: string, index?: number) =>
    scope(
      run(record.id) +
        '/files/' +
        kind +
        (row ? '/' + encodeURIComponent(row) : '') +
        (index === undefined ? '' : '/' + index),
      { v: record.updatedAt },
    );
  const post = <T = Run>(path: string, body: unknown = {}) =>
    host.api.json<T>(scope(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  return {
    inspect: (catalogImageId: string, columns: number, rows: number) =>
      post<GridInfo>('grid/inspect', { catalogImageId, columns, rows }),
    source: (catalogImageId: string, hash: string) =>
      host.api.url(scope('grid/source/' + encodeURIComponent(catalogImageId), { v: hash })),
    exportGrid: (
      catalogImageId: string,
      sourceHash: string,
      columns: number,
      rows: number,
      pieces: GridPiece[],
    ) =>
      host.api.fetch(scope('grid/export'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ catalogImageId, sourceHash, columns, rows, pieces }),
      }),
    list: () => host.api.json<{ runs: Run[] }>(scope('runs')),
    get: (id: string) => host.api.json<Run>(scope(run(id))),
    prompt: (id: string, row: string) =>
      host.api.json<{ rowId: string; prompt: string }>(
        scope(run(id) + '/rows/' + encodeURIComponent(row) + '/prompt'),
      ),
    images: (cursor: string) => host.api.json<Page>(scope('images', cursor ? { cursor } : undefined)),
    create: (input: CreateSpriteAtlasRunRequest) => post('runs', input),
    attach: (id: string, input: ImportSpriteAtlasRowRequest) => post(run(id) + '/import-row', input),
    action: (id: string, name: 'visual-review' | 'qa' | 'reconcile' | 'compose-fixture') =>
      post(run(id) + '/' + name),
    compose: (id: string) => post<SpriteAtlasComposeResult>(run(id) + '/compose'),
    url: (record: Run, kind: FileKind, row?: string, index?: number) =>
      host.api.url(file(record, kind, row, index)),
    async download(record: Run, kind: 'atlas' | 'manifest' | 'fixture') {
      const res = await host.api.fetch(file(record, kind));
      if (!res.ok) throw new Error();
      downloadBlob(await res.blob(), kind + (kind === 'manifest' ? '.json' : '.png'));
    },
  };
}
export type Api = ReturnType<typeof atlasApi>;

export function downloadBlob(blob: Blob, name: string) {
  const anchor = document.createElement('a');
  anchor.download = name;
  anchor.href = URL.createObjectURL(blob);
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}
