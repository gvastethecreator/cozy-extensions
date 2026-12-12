import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { atlasDimensions, type SpriteAtlasRowState as Row } from '../shared/contract';
import { check, hasAtlas, imported, now, type Store, type RecordOfRun as Run } from './store';
import { hash, type rowFiles } from './rows';

export function framePath(run: Run, row: Row, i: number) {
  check(hasAtlas(run) && Number.isInteger(i) && i >= 0 && i < row.frames);
  return run.paths.framesDir + '/' + frameName(row, i);
}
function frameName(row: Row, i: number) {
  return row.id + '-' + String(i + 1).padStart(2, '0') + '.png';
}
function origin(run: Run) {
  const { cell, workflowLane } = run.contract;
  return workflowLane === 'tileset'
    ? { x: 0, y: 0 }
    : {
        x: Math.floor(cell.width / 2),
        y: workflowLane === 'animation' ? cell.height : Math.floor(cell.height / 2),
      };
}

export function atlasFiles(ctx: ExtensionServerContext, store: Store, files: ReturnType<typeof rowFiles>) {
  const process = ctx.images.process;
  async function intact(row: Row) {
    if (!row.rawPath || !row.sourceSha256) return false;
    const original = row.normalization;
    try {
      return (
        hash(await store.read(row.rawPath)) === row.sourceSha256 &&
        (!original?.normalized || hash(await store.read(original.sourcePath)) === original.sourceSha256)
      );
    } catch {
      return false;
    }
  }
  async function compose(run: Run, fixture = false) {
    const { columns, cell, workflowLane, frameSemantics } = run.contract;
    const shape = atlasDimensions(run.contract);
    const { width, height } = cell;
    check(
      shape.fits && columns <= 16 && width <= 512 && height <= 512,
      'Reduce cell dimensions before composing.',
    );
    if (!fixture) {
      check(workflowLane !== 'static-items' && run.rows.length, 'A regular row layout is required.');
      for (const row of run.rows)
        check(imported(row) && (await intact(row)), 'Import a complete, unchanged strip for ' + row.id + '.');
    }
    // Write a new folder first. A failed composition never replaces an earlier export.
    const dir = run.paths.runDir + '/' + (fixture ? 'fixture' : 'exports') + '/' + crypto.randomUUID();
    const framesDir = dir + '/frames';
    await store.folder(framesDir, true);
    const blank = await process({
      op: 'encode',
      source: { width: 1, height: 1, rgba: new Uint8Array(4) },
      format: 'png',
    });
    const release = await files.temporary(blank);
    try {
      const sources: { file: string }[] = [];
      const frame_layout = [];
      for (const [index, row] of run.rows.entries()) {
        const spec = run.contract.rows[index];
        const frames = [];
        for (let i = 0; i < row.frames; i++) {
          const source = frameName(row, i);
          const x = (sources.length % columns) * width,
            y = Math.floor(sources.length / columns) * height;
          const file = framesDir + '/' + source;
          if (fixture) {
            const rgba = new Uint8Array(width * height * 4);
            for (let dy = 4; dy < height - 4; dy++)
              for (let dx = 4; dx < width - 4; dx++) {
                const offset = (dy * width + dx) * 4;
                const tone = 64 + ((index * 47 + i * 19) % 160);
                rgba[offset] = rgba[offset + 1] = rgba[offset + 2] = tone;
                rgba[offset + 3] = 255;
              }
            await files.keep(
              await process({ op: 'encode', format: 'png', source: { width, height, rgba } }),
              file,
            );
          } else {
            await files.keep(
              await process({
                op: 'crop',
                source: { file: row.rawPath! },
                region: { left: i * width, top: 0, width, height },
              }),
              file,
            );
          }
          frames.push({ source, x, y, width, height, origin: origin(run) });
          sources.push({ file });
        }
        while (sources.length % columns) sources.push({ file: blank.file });
        const n = row.normalization;
        frame_layout.push({
          id: row.id,
          fps: spec.fps,
          ...(spec.motionPreset && { motionPreset: spec.motionPreset }),
          loop: spec.loop,
          ...(!fixture && n?.normalized
            ? { normalized: true, sourceSize: n.sourceSize, fit: n.fit, kernel: n.kernel }
            : { normalized: false }),
          frames,
        });
      }
      if (!sources.length) sources.push({ file: blank.file });
      const out = await process({ op: 'composite', columns, cellWidth: width, cellHeight: height, sources });
      const atlasPath = dir + '/atlas.png',
        manifestPath = dir + '/manifest.json';
      await store.write(atlasPath, await store.read(out.file));
      await store.write(
        manifestPath,
        JSON.stringify(
          {
            version: 1,
            mode: fixture ? 'fixture_smoke' : 'generated_art',
            workflow_lane: workflowLane,
            frame_semantics: frameSemantics,
            atlas: { file: 'atlas.png', width: out.width, height: out.height },
            cell,
            columns,
            frame_layout,
          },
          null,
          2,
        ),
      );
      if (fixture) {
        run.fixture = atlasPath;
        await (
          await files.temporary(out)
        )();
      } else {
        run.composition = out.file;
        run.paths = { ...run.paths, atlasPath, manifestPath, framesDir };
        run.qa = null;
        run.repeats = {};
        run.visualReview = { status: 'pending', acceptedAt: null };
        for (const row of run.rows) {
          row.status = 'extracted';
          row.updatedAt = now();
        }
      }
      return out.file;
    } finally {
      await release();
    }
  }

  async function qa(run: Run) {
    const issues: string[] = [];
    const { paths, contract } = run;
    const exists = (file: string) =>
      store.read(file).then(
        () => true,
        () => false,
      );
    const manifest = hasAtlas(run)
      ? await store
          .read(paths.manifestPath, 1024 * 1024)
          .then((b) => JSON.parse(b.toString()))
          .catch(() => null)
      : null;
    const mode = manifest?.mode === 'generated_art' ? 'generated_art' : 'fixture_smoke';
    if (!hasAtlas(run) || mode !== 'generated_art' || !(await exists(paths.atlasPath)))
      issues.push('Compose a PNG and manifest from imported strips. Test art cannot pass this check.');
    if (!(await exists(paths.requestPath))) issues.push('The request is missing.');
    for (const row of run.rows)
      if (!(await exists(row.promptPath)) || !(await exists(row.layoutGuidePath)))
        issues.push('Missing prompt or layout guide for ' + row.id + '.');
    const filesReady = !issues.length;
    if (mode === 'generated_art') {
      for (const [index, row] of run.rows.entries()) {
        if (!(await intact(row)))
          issues.push('The original image or row strip for ' + row.id + ' is missing or has changed.');
        const spec = contract.rows[index];
        let complete = true;
        for (let i = 0; i < row.frames; i++) if (!(await exists(framePath(run, row, i)))) complete = false;
        if (!complete) issues.push('Missing frames in ' + row.id + '.');
        if (contract.workflowLane === 'tileset') {
          if (!spec.repeatMode || (spec.repeatMode === 'adjacency' && !spec.tileRole?.trim()))
            issues.push('Check the repeat mode and tile role of ' + row.id + '.');
          if (spec.repeatMode === 'self' && complete) {
            const file = framePath(run, row, 0);
            const preview = await process({
              op: 'composite',
              columns: 3,
              cellWidth: contract.cell.width,
              cellHeight: contract.cell.height,
              sources: Array.from({ length: 9 }, () => ({ file })),
            });
            const target = paths.runDir + '/qa/' + row.id + '-' + crypto.randomUUID() + '.png';
            await store.folder(paths.runDir + '/qa', true);
            await files.keep(preview, target);
            (run.repeats ??= {})[row.id] = target;
          }
        }
      }
      if (
        contract.workflowLane === 'animation' &&
        (!run.anchor ||
          !run.rows.some((row) => row.id === run.anchor?.rowId && row.sourceSha256 === run.anchor.sha256))
      )
        issues.push('Import a matching idle row first.');
    }
    const ok = !issues.length && mode === 'generated_art';
    run.qa = {
      ok,
      filesReady,
      checkedAt: now(),
      mode,
      issues,
      technical: { status: ok ? 'pass' : 'fail', representative: ok, issues },
      summary: ok ? 'Technical checks passed. Review the artwork separately.' : 'Technical checks failed.',
    };
    paths.qaReportPath = paths.runDir + '/qa/' + crypto.randomUUID() + '.json';
    await store.write(paths.qaReportPath, JSON.stringify(run.qa));
  }
  return { compose, qa };
}
