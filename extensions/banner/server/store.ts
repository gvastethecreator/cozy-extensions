import { ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';
import { readFile, rename, writeFile, lstat } from 'node:fs/promises';
import { bannerDraft, blankBanner, type BannerDraft } from '../shared/banner';

export function store(ctx: ExtensionServerContext) {
  const name = (workspaceId: string) => ctx.storage.file('draft-' + workspaceId + '.json');
  async function read(workspaceId: string) {
    const file = name(workspaceId);
    const stat = await lstat(file).catch((e) => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    });
    if (!stat) return blankBanner();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 128 * 1024)
      throw new ToolError('invalid_file', 'Invalid document.');
    return bannerDraft.parse(JSON.parse(await readFile(file, 'utf8')));
  }
  let tail = Promise.resolve();
  function update(workspaceId: string, change: (draft: BannerDraft) => BannerDraft) {
    const operation = tail.then(async () => {
      const current = await read(workspaceId);
      const next = change(current);
      if (next === current) return current;
      if (next.revision !== current.revision)
        throw new ToolError('stale', 'Read the latest revision.', 409);
      const saved = bannerDraft.parse({ ...next, revision: current.revision + 1 });
      const file = name(workspaceId),
        tmp = file + '-' + crypto.randomUUID();
      await writeFile(tmp, JSON.stringify(saved), { flag: 'wx' });
      await rename(tmp, file);
      ctx.events.emit('updated', { workspaceId, revision: saved.revision });
      return saved;
    });
    tail = operation.then(
      () => {},
      () => {},
    );
    return operation;
  }
  async function workspace(value: unknown) {
    if (
      typeof value !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(value) ||
      !(await ctx.catalog.workspaces()).some((w) => w.id === value)
    )
      throw new ToolError('workspace', 'Choose an existing workspace.', 404);
    return value;
  }
  return { workspace, read, update };
}
