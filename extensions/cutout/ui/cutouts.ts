// The images open in the view: their sources, their cuts and which one is cut next.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { nextCut, startMode, type Job, type Mode, type Options } from '../cutout';
import { createEngine, CutFailure, type Engine } from './engine';
import { openImage, type Source } from './images';

export interface ImageRow {
  id: string;
  workspaceId: string;
  name: string;
  width: number | null;
  height: number | null;
  thumbnailUrl: string | null;
}
export interface Cut {
  options: Options;
  png: Blob;
  studio: object;
  aseprite: object;
  url: string;
  thumb: string;
  /** Its id in the Library, once the user saved it. */
  savedId?: string;
}
export type Failure = 'image' | 'gpu' | 'model' | 'empty';
export interface Item {
  key: string;
  imageId: string | null;
  workspaceId: string | null;
  name: string;
  thumbnailUrl: string | null;
  width: number | null;
  height: number | null;
  source: Source | null;
  mode: Mode;
  color: string | null;
  tolerance: number;
  /** One result for each mode, kept until the view closes. */
  cuts: Partial<Record<Mode, Cut>>;
  failed: Partial<Record<Mode | 'source', Failure>>;
  job: Job | null;
}
export interface Run {
  key: string;
  startedAt: number;
  /** Seconds the last cut like this one took here; null before the first. */
  expected: number | null;
  /** The model still has to open. */
  first: boolean;
}

export const START_TOLERANCE = 18;
export const colorOptions = (item: Item): Options | null => {
  const color = item.color ?? item.source?.corner;
  return color ? { mode: 'color', color, tolerance: item.tolerance } : null;
};
const same = (a: Options | undefined, b: Options) => JSON.stringify(a) === JSON.stringify(b);
/** The result on screen. One that no longer matches the settings is not a result. */
export const cutOf = (item: Item | undefined) =>
  item && !item.failed[item.mode] ? item.cuts[item.mode] : undefined;
export const isSaved = (item: Item) => Object.values(item.cuts).some((cut) => cut.savedId);

/** How long a cut takes on this computer: opening the model makes the first one slower. */
const timing = (id: string, warm: boolean) => ({
  read() {
    const value = Number(localStorage.getItem(`${id}.seconds.${warm ? 'next' : 'first'}`));
    return value > 0 ? value : null;
  },
  write: (seconds: number) =>
    localStorage.setItem(`${id}.seconds.${warm ? 'next' : 'first'}`, seconds.toFixed(1)),
});

let made = 0;

export function useCutouts(
  host: ExtensionUiHost,
  gpu: boolean | null,
  modelFile: string | null,
  report: (action: 'running' | 'preview' | 'failed' | 'saved' | 'dismissed', jobId: string) => void,
) {
  const { api } = host;
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [coloring, setColoring] = useState(false);
  // Cancel stops the whole row; the next image or a click on Cut starts it again.
  const [stopped, setStopped] = useState(false);
  // Every change starts from the newest list, also when several arrive before the next render.
  const live = useRef(items);
  const commit = useCallback((change: (list: Item[]) => Item[]) => {
    live.current = change(live.current);
    setItems(live.current);
  }, []);
  const engines = useRef<Record<Mode, Engine> | null>(null);
  engines.current ??= { model: createEngine(api), color: createEngine(api) };
  const sources = useRef(new Map<string, Promise<Source>>());
  /** Changes when the user cancels: what was waiting for that turn does not go on. */
  const turn = useRef(0);
  const current = items.find((item) => item.key === open);

  const patch = useCallback(
    (key: string, change: (item: Item) => Partial<Item>) =>
      commit((list) => list.map((item) => (item.key === key ? { ...item, ...change(item) } : item))),
    [commit],
  );

  const release = (item: Item) => {
    if (item.source) URL.revokeObjectURL(item.source.url);
    for (const cut of Object.values(item.cuts)) {
      URL.revokeObjectURL(cut.url);
      URL.revokeObjectURL(cut.thumb);
    }
    sources.current.delete(item.key);
  };
  useEffect(
    () => () => {
      engines.current?.model.stop();
      engines.current?.color.stop();
      live.current.forEach(release);
    },
    [],
  );

  // Without a GPU, what was waiting for Automatic goes to Flat color.
  useEffect(() => {
    if (gpu === false)
      commit((list) =>
        list.map((item) => (item.mode === 'model' && !item.cuts.model ? { ...item, mode: 'color' } : item)),
      );
  }, [gpu, commit]);

  const load = useCallback(
    (item: Item, file?: Blob) => {
      let pending = sources.current.get(item.key);
      if (!pending) {
        pending = openImage(api, file ?? item.imageId ?? '');
        sources.current.set(item.key, pending);
        pending.then(
          (source) => patch(item.key, () => ({ source, width: source.width, height: source.height })),
          () => patch(item.key, () => ({ failed: { source: 'image' } })),
        );
      }
      return pending;
    },
    [api, patch],
  );

  function add(
    input: ({ row: ImageRow } | { file: File })[],
    { job = null, show = true }: { job?: Job | null; show?: boolean } = {},
  ) {
    const mode = job?.options.mode ?? startMode(gpu);
    const fresh = input.map((entry): Item => {
      const row = 'row' in entry ? entry.row : null;
      return {
        key: 'image-' + ++made,
        imageId: row?.id ?? null,
        workspaceId: row?.workspaceId ?? null,
        name: 'file' in entry ? entry.file.name.replace(/\.[^.]*$/, '') : entry.row.name,
        thumbnailUrl: row?.thumbnailUrl ?? null,
        width: row?.width ?? null,
        height: row?.height ?? null,
        source: null,
        mode,
        color: job?.options.mode === 'color' ? job.options.color : null,
        tolerance: job?.options.mode === 'color' ? job.options.tolerance : START_TOLERANCE,
        cuts: {},
        failed: {},
        job,
      };
    });
    if (!fresh.length) return;
    fresh.forEach((item, index) => {
      const entry = input[index]!;
      if ('file' in entry) void load(item, entry.file).catch(() => {});
    });
    // New images take the place of the ones already saved; nothing unsaved leaves by itself.
    const gone = show && !job ? live.current.filter((item) => isSaved(item) && item.key !== run?.key) : [];
    const kept = live.current.filter((item) => !gone.includes(item));
    // An image that is already in the row opens again instead of entering twice.
    const known = (item: Item) =>
      !job && item.imageId ? kept.find((other) => other.imageId === item.imageId && !other.job) : undefined;
    const added = fresh.filter((item) => !known(item));
    gone.forEach(release);
    commit(() => [...kept, ...added]);
    if (show) {
      setOpen((known(fresh[0]!) ?? fresh[0]!).key);
      setStopped(false);
    }
  }

  function stop() {
    turn.current++;
    engines.current!.model.stop();
  }

  function remove(key: string) {
    const list = live.current;
    const index = list.findIndex((item) => item.key === key);
    const item = list[index];
    if (!item) return;
    if (item.job) report('dismissed', item.job.jobId);
    if (run?.key === key) stop();
    release(item);
    const rest = list.filter((other) => other.key !== key);
    commit(() => rest);
    if (open === key) setOpen((rest[index] ?? rest[index - 1])?.key ?? null);
  }

  const settle = useCallback(
    (item: Item, options: Options, outcome: Omit<Cut, 'options' | 'url' | 'thumb'> & { thumb: Blob }) => {
      // The user removed it meanwhile.
      if (!live.current.some((other) => other.key === item.key)) return;
      const cut: Cut = {
        options,
        png: outcome.png,
        studio: outcome.studio,
        aseprite: outcome.aseprite,
        url: URL.createObjectURL(outcome.png),
        thumb: URL.createObjectURL(outcome.thumb),
      };
      patch(item.key, (now) => {
        const old = now.cuts[options.mode];
        if (old && old.url !== cut.url)
          // After the picture on screen changed.
          setTimeout(() => {
            URL.revokeObjectURL(old.url);
            URL.revokeObjectURL(old.thumb);
          }, 1000);
        return {
          cuts: { ...now.cuts, [options.mode]: cut },
          failed: { ...now.failed, [options.mode]: undefined },
        };
      });
    },
    [patch],
  );
  const fail = useCallback(
    (item: Item, mode: Mode, error: unknown) => {
      const code = error instanceof CutFailure ? error.code : 'image';
      if (code === 'cancelled') return;
      patch(item.key, (now) => ({ failed: { ...now.failed, [mode]: code } }));
      if (item.job) report('failed', item.job.jobId);
    },
    [patch, report],
  );

  // Automatic: one image at a time, the open one first.
  useEffect(() => {
    if (run || stopped || !gpu || !modelFile) return;
    const next = nextCut(
      items.map((item) => ({
        key: item.key,
        mode: item.mode,
        agent: !!item.job,
        done: !!(item.cuts.model || item.failed.model || item.failed.source),
      })),
      open,
    );
    const item = next && items.find((other) => other.key === next.key);
    if (!item) return;
    const engine = engines.current!.model;
    const mine = turn.current;
    const time = timing(host.extensionId, engine.warm());
    setRun({ key: item.key, startedAt: Date.now(), expected: time.read(), first: !engine.warm() });
    if (item.job) report('running', item.job.jobId);
    void (async () => {
      try {
        const source = await load(item);
        if (mine !== turn.current) throw new CutFailure('cancelled');
        const startedAt = performance.now();
        const options: Options = { mode: 'model' };
        settle(item, options, await engine.cut(source.file, options, modelFile));
        time.write((performance.now() - startedAt) / 1000);
        if (item.job) report('preview', item.job.jobId);
      } catch (error) {
        fail(item, 'model', error);
      } finally {
        setRun(null);
      }
    })();
  }, [items, open, run, stopped, gpu, modelFile, host, load, settle, fail, report]);

  // Flat color follows the open image's color and tolerance: always the newest choice, one at a time.
  const wanted = current?.mode === 'color' && !current.failed.source ? colorOptions(current) : null;
  const failedFor = useRef<{ key: string; options: Options } | null>(null);
  useEffect(() => {
    if (!current || !wanted || coloring || same(current.cuts.color?.options, wanted)) return;
    if (failedFor.current?.key === current.key && same(failedFor.current.options, wanted)) return;
    const first = !current.cuts.color;
    setColoring(true);
    if (current.job && first) report('running', current.job.jobId);
    void (async () => {
      try {
        const source = await load(current);
        settle(current, wanted, await engines.current!.color.cut(source.file, wanted, null));
        if (current.job && first) report('preview', current.job.jobId);
      } catch (error) {
        failedFor.current = { key: current.key, options: wanted };
        fail(current, 'color', error);
      } finally {
        setColoring(false);
      }
    })();
  }, [current, wanted, coloring, load, settle, fail, report]);

  // The open image shows before its cut is ready.
  useEffect(() => {
    if (current && !current.source && !current.failed.source) void load(current).catch(() => {});
  }, [current, load]);

  return {
    items,
    current,
    run,
    stopped,
    coloring,
    add,
    remove,
    patch,
    show: setOpen,
    /** Ends the cut in progress and holds the rest of the row. */
    cancel() {
      stop();
      setStopped(true);
    },
    start(key: string) {
      patch(key, (item) => ({ failed: { ...item.failed, model: undefined } }));
      setStopped(false);
    },
    saved(key: string, mode: Mode, savedId: string) {
      const list = live.current;
      const index = list.findIndex((item) => item.key === key);
      const item = list[index];
      if (!item) return false;
      if (item.job) report('saved', item.job.jobId);
      patch(key, (now) => {
        const cut = now.cuts[mode];
        return cut ? { cuts: { ...now.cuts, [mode]: { ...cut, savedId } } } : {};
      });
      const next = [...list.slice(index + 1), ...list.slice(0, index)].find((other) => !isSaved(other));
      if (next) setOpen(next.key);
      return !!next;
    },
  };
}
export type Cutouts = ReturnType<typeof useCutouts>;
