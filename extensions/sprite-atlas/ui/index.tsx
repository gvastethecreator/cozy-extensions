import { useEffect, useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { RunDock, useOrderedRun } from '../../shared/RunDock';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { useRuns } from '../../shared/useRuns';
import { atlasForOutput, buildSpec, RECIPE_ID } from '../shared/workflow';
import {
  atlasDimensions,
  createSpriteAtlasContractParams,
  type SpriteAtlasRunView as Run,
  type SpriteAtlasComposeResult,
} from '../shared/contract';
import { atlasApi } from './api';
import { canCompose, prepareRow, identityAnchor, rowInput } from './handoff';
import { Background, DraftSettings, DraftPreview } from './Draft';
import { Rows, RowEditor } from './Rows';
import { Output } from './Output';
import { Grid } from './Grid';
import { PixelEditor } from '../../shared/PixelEditor';
import pixelEn from '../../shared/pixel.en.json';
import pixelEs from '../../shared/pixel.es.json';
import { PixelLibrary } from './PixelLibrary';
import en from './en.json';
import es from './es.json';
import {
  EmptyState,
  Icon,
  IconAction,
  Notice,
  Range,
  Row as Line,
  ViewHeader,
  viewCss,
  type Tone,
} from '../../shared/view';
import { RUN_TONES, rowName } from './names';
import css from './atlas.css' with { type: 'text' };

export default defineUi((host) => {
  host.registerMessages('en', { ...en, ...pixelEn });
  host.registerMessages('es', { ...es, ...pixelEs });
  const { t } = host;
  const { SourceImage } = createComponents(host);

  const { Button, ControlDropdown, Loader, icons } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    return props.workspaceId ? (
      <Editor key={props.workspaceId} workspace={props.workspaceId} props={props} />
    ) : (
      <div className="cv sa-editor">
        <style>{viewCss + css}</style>
        <EmptyState
          icon={<Icon name="table" size={22} />}
          title={t('title')}
          text={t('workspace')}
        />
      </div>
    );
  }
  function Editor({ workspace, props }: { workspace: string; props: ExtensionWorkflowViewProps }) {
    const { params, setParams, prompt, outputBackground } = props;
    const api = useMemo(() => atlasApi(host, workspace), [workspace]);
    const id = typeof params.runId === 'string' ? params.runId : '';
    const { active, runs, update, refresh, fetchActive, unavailable, stale, loading, failed } =
      useRuns(host, api, workspace, id, RECIPE_ID);
    const row = active?.rows.find((r) => r.id === params.rowId) ?? active?.rows[0];
    const draft = atlasForOutput(params, outputBackground);
    const variants = typeof params.variantsPerRow === 'number' ? params.variantsPerRow : 1;
    const [choosing, setChoosing] = useState(false);
    const [working, work] = useState(false);
    const [grid, showGrid] = useState(false);
    const [pixel, convert] = useState('');
    const [notice, report] = useState<{ key: string; error?: boolean } | null>(null);
    const [offer, saveOffer] = useState<SpriteAtlasComposeResult | null>(null);
    const last = useRef(params);
    last.current = params;
    const lock = useRef(false);
    const mounted = useRef(true);
    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);
    const queue = useOrderedRun(id);
    const [details, inspect] = useState(false);
    const [position, seek] = useState(0);
    const [playing, play] = useState(false);
    const [speed, rate] = useState(8);
    const contract = active?.contract ?? draft;
    const selected =
      contract.rows.find((item) => item.id === (row?.id ?? params.rowId)) ?? contract.rows[0];
    const count = selected?.frames ?? 1;
    const index = position % count;
    useEffect(() => {
      seek(0);
      play(false);
    }, [id, selected?.id, contract.presetId]);
    useEffect(() => {
      if (!playing || details) return;
      const timer = setInterval(() => {
        if (!document.hidden) seek((n) => (n + 1) % count);
      }, 1000 / speed);
      return () => clearInterval(timer);
    }, [playing, count, speed, details]);
    const busy = !!queue.step || working || props.isGenerating;
    const blocked = busy || unavailable;
    const current = () => mounted.current && last.current.runId === params.runId;
    const pending =
      active?.compositionId &&
      offer?.run.id === id &&
      offer.run.compositionId === active.compositionId
        ? offer
        : null;

    function select(runId: string, rowId = '') {
      // A saved dispatch describes one job, never the next row or an editable draft.
      const next: Record<string, unknown> = { ...last.current, runId, rowId };
      delete next.runItemId;
      delete next.dispatchId;
      delete next.background;
      setParams(next);
      report(null);
    }
    async function perform(action: () => Promise<string | null>, error = 'updateFailed') {
      if (lock.current || busy) return;
      lock.current = true;
      work(true);
      report(null);
      try {
        const key = await action();
        if (key && current()) report({ key });
      } catch {
        if (current()) report({ key: error, error: true });
      } finally {
        lock.current = false;
        if (mounted.current) work(false);
      }
    }
    function create() {
      void perform(async () => {
        setChoosing(!!active);
        const run = await api.create({
          ...createSpriteAtlasContractParams(contract),
          prompt: active?.basePrompt ?? prompt,
          title: t('preset.' + contract.presetId),
          ...active?.instructionTemplates,
        });
        if (!current()) return null;
        update(run);
        select(run.id, run.rows[0]?.id);
        return null;
      }, 'createFailed').finally(() => setChoosing(false));
    }
    function mutate(request: () => Promise<Run>, key: string) {
      void perform(async () => {
        const run = await request();
        if (current() && run.id === id) update(run);
        return key;
      });
    }
    function submit(text: string) {
      if (!active || !row || !props.generateRunItem || props.generateBlock) return;
      const request = prepareRow(active, row.id, text, variants);
      const send = props.generateRunItem;
      if (request)
        void perform(async () => {
          const accepted = await send(request);
          if (accepted && current()) void fetchActive();
          return accepted ? 'sent' : 'dismissed';
        }, 'submitFailed');
    }
    function compose() {
      void perform(async () => {
        const result = await api.compose(id);
        if (!current() || result.run.id !== id) return null;
        queue.clearError();
        update(result.run);
        saveOffer(result);
        return result.jobId && props.captureOutput ? 'composedNotice' : 'downloadOnly';
      }, 'composeFailed');
    }
    function save() {
      if (!pending?.jobId || !props.captureOutput) return;
      const capture = props.captureOutput;
      const request = { jobId: pending.jobId, runId: id, file: pending.file };
      void perform(async () => {
        const result = await capture(request);
        if (current() && result) saveOffer(null);
        return result ? 'saved' : 'cancelled';
      }, 'saveFailed');
    }
    if (grid) return <Grid host={host} api={api} close={() => showGrid(false)} />;
    const spec = active?.contract.rows.find((s) => s.id === row?.id);
    const pixelKey =
      active?.hasAtlas && spec && active.contract.frameSemantics !== 'tiles'
        ? JSON.stringify([id, active.compositionId ?? 'legacy', spec.id])
        : '';
    if (pixel && pixel === pixelKey && active && spec) {
      const semantics = active.contract.frameSemantics;
      return (
        <PixelEditor
          host={host}
          workspaceId={workspace}
          close={() => convert('')}
          subject={{
            source: { runId: id, rowId: spec.id, compositionId: active.compositionId },
            ...active.contract.cell,
            frames: spec.frames,
            title: active.title + ' · ' + rowName(t, spec.id),
            thumbnail: api.url(active, 'frame', spec.id, 0),
            semantics:
              semantics === 'temporal'
                ? spec.motionPreset === 'vfx-sequence'
                  ? 'effects'
                  : 'animation'
                : semantics === 'variants'
                  ? 'variants'
                  : 'still-assets',
            fps: spec.fps,
            loop: spec.loop,
          }}
        />
      );
    }
    const reload = () => {
      void refresh();
      void fetchActive();
    };
    const retry = (
      <Button type="button" size="sm" variant="secondary" disabled={loading} onClick={reload}>
        <icons.refresh size={14} />
        {t('retry')}
      </Button>
    );
    const imported = active?.rows.filter((r) => r.hasStrip).length ?? 0;
    const [tone, state]: [Tone, string] = busy
      ? ['busy', t('working')]
      : unavailable || (failed && id)
        ? ['bad', t('unavailable')]
        : !id
          ? ['off', t('draft')]
          : active
            ? [
                RUN_TONES[active.status],
                active.status === 'blocked'
                  ? t('runBlocked')
                  : t(active.status) +
                    (canCompose(active)
                      ? ''
                      : ' · ' + t('counts', { ready: imported, total: active.rows.length })),
              ]
            : ['busy', t('loading')];
    const savable = !!pending?.jobId && !!props.captureOutput;
    const composable = !!active && canCompose(active);
    const remaining = active?.rows.filter((r) => !r.hasStrip || r.blocked) ?? [];
    function generate() {
      if (!active || !props.reviewRun || blocked) return;
      const prompts = new Map<string, string>();
      let previous = '';
      const sync = async () => {
        const run = await api.action(id, 'reconcile');
        if (!current() || run.id !== id || run.workspaceId !== workspace)
          throw new Error(t('runChanged'));
        update(run);
        if (previous && !run.rows.some((r) => r.id === previous && r.hasStrip && !r.blocked))
          throw new Error(t('submitFailed'));
        return run;
      };
      void queue.start(
        async () => {
          const items = [];
          for (const r of remaining) {
            const response = await api.prompt(id, r.id);
            if (response.rowId !== r.id) throw new Error(t('runChanged'));
            prompts.set(r.id, response.prompt);
            const anchor = identityAnchor(active, r.id);
            items.push({
              id: r.id,
              prompt: rowInput(active, r, response.prompt).prompt,
              variants,
              referenceImageIds: anchor ? [anchor] : [],
            });
          }
          return items;
        },
        props.reviewRun,
        async (key) => {
          const run = await sync();
          const initial = remaining.find((r) => r.id === key);
          const live = run.rows.find((r) => r.id === key);
          if (
            !initial ||
            !live ||
            live.status !== initial.status ||
            live.jobId !== initial.jobId ||
            live.updatedAt !== initial.updatedAt
          )
            throw new Error(t('runChanged'));
          const request = prepareRow(run, key, prompts.get(key)!, variants);
          if (!request) throw new Error(t('submitFailed'));
          previous = key;
          return request;
        },
        async () => {
          const run = await sync();
          if (!canCompose(run)) throw new Error(t('needRows'));
          const result = await api.compose(id);
          if (!current()) return;
          saveOffer(result);
          update(result.run);
          const checked = await api.action(id, 'qa');
          if (current()) {
            update(checked);
            inspect(true);
          }
        },
        fetchActive,
        t('submitFailed'),
      );
    }
    const controls = (
      <div className="cv sa-controls">
        <style>{viewCss + css}</style>
        <ViewHeader
          icon={<Icon name="table" size={18} />}
          title={t('title')}
          tone={tone}
          state={state}
        >
          <IconAction
            icon="sort"
            label={t('grid')}
            disabled={busy}
            onClick={() => showGrid(true)}
          />
          {(id || runs.length > 0) && (
            <IconAction
              icon={<icons.refresh size={16} />}
              label={t('refresh')}
              disabled={busy || loading}
              onClick={reload}
            />
          )}
        </ViewHeader>
        {(failed || stale) && !unavailable && (
          <Notice action={retry}>{t(id ? 'loadError' : 'runsError')}</Notice>
        )}
        {(id || runs.length > 0) && (
          <fieldset className="sa-recent" disabled={busy}>
            <ControlDropdown
              title={t('recent')}
              value={choosing ? '@choices' : id}
              options={[
                { value: '', label: t('new') },
                ...(active?.instructionTemplates ? [{ value: '@choices', label: t('newChoices') }] : []),
                ...(id && !runs.some((r) => r.id === id)
                  ? [{ value: id, label: t(unavailable ? 'unavailable' : 'loading') }]
                  : []),
                ...runs.map((r) => ({
                  value: r.id,
                  label:
                    r.title +
                    ' · ' +
                    new Date(r.createdAt).toLocaleString(props.language, {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                })),
              ]}
              onSelect={(runId) => runId === '@choices' ? create() : select(runId)}
            />
            {id && (
              <Button
                type="button"
                variant="secondary"
                aria-label={t('new')}
                data-tooltip={t('new')}
                onClick={() => select('')}
              >
                <Icon name="plus" />
              </Button>
            )}
          </fieldset>
        )}
        {!id ? (
          <DraftSettings host={host} contract={draft} props={props} busy={busy} />
        ) : (
          active && (
            <>
              <div>
                <Line label={t('preset')}>{t('preset.' + active.contract.presetId)}</Line>
                <Line label={t('content')}>{t(active.contract.frameSemantics)}</Line>
                <Line label={t('cell')}>
                  {active.contract.cell.width} × {active.contract.cell.height} px
                </Line>
                <Line label={t('view')}>{t('camera.' + active.contract.camera)}</Line>
                <Background host={host} contract={active.contract} />
              </div>
              {savable && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked || !composable}
                  onClick={compose}
                >
                  <Icon name="table" />
                  {t('composeAgain')}
                </Button>
              )}
              {!composable && <p className="cv-hint">{t('needRows')}</p>}
              <div className="sa-pair">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked}
                  data-tooltip={t('syncTip')}
                  onClick={() => mutate(() => api.action(id, 'reconcile'), 'synced')}
                >
                  {t('sync')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked}
                  data-tooltip={t('technicalTip')}
                  onClick={() => mutate(() => api.action(id, 'qa'), 'checked')}
                >
                  {t('technical')}
                </Button>
              </div>
              {pixelKey && spec && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked}
                  data-tooltip={t('pixelTip')}
                  onClick={() => convert(pixelKey)}
                >
                  {t('pixel')}
                </Button>
              )}
              <details className="sa-details">
                <summary>{t('diagnostics')}</summary>
                <p className="cv-hint">{t('fixtureHint')}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={blocked}
                  onClick={() => mutate(() => api.action(id, 'compose-fixture'), 'fixtureReady')}
                >
                  {t('test')}
                </Button>
              </details>
            </>
          )
        )}
      </div>
    );
    const need = !id
      ? !contract.rows.length
        ? t('noRows')
        : !atlasDimensions(contract).fits
          ? t('tooLarge')
          : !prompt.trim() && !props.references
            ? t('needInput')
            : null
      : !active
        ? t('loading')
        : active.rows.some((r) => r.status === 'generating')
          ? t('working')
          : !remaining.length && !composable
            ? t('needRows')
            : remaining.length
              ? props.generateBlock || (!props.reviewRun ? t('noGenerate') : null)
              : null;
    const execute = !id ? create : remaining.length ? generate : savable ? save : compose;
    const label = !id
      ? t('prepare')
      : remaining.length
        ? t(
            queue.error ? 'runRetry' : remaining.length * variants === 1 ? 'runSingle' : 'runStart',
            { n: remaining.length * variants },
          )
        : savable
          ? t('save')
          : t(active?.hasAtlas ? 'composeAgain' : 'compose');
    const examples = ['idle', 'run', 'jump', 'fall', 'land', 'attack', 'hurt', 'death'];
    const line = examples.indexOf(selected?.id);
    const example =
      !id &&
      contract.presetId === 'platformer-character' &&
      !props.references &&
      line >= 0 &&
      (!prompt || prompt === t('runSample'));
    const picture = (n: number) => {
      const url =
        active && row?.hasStrip
          ? api.url(active, 'strip', row.id)
          : example
            ? host.api.url('assets/atlas-example.webp')
            : null;
      const columns = example ? 8 : count;
      return url ? (
        <span
          className="sa-art"
          style={{
            aspectRatio: example ? '1' : contract.cell.width + '/' + contract.cell.height,
            backgroundImage: 'url("' + url + '")',
            backgroundSize: columns * 100 + '% ' + (example ? 800 : 100) + '%',
            backgroundPosition:
              (n * 100) / Math.max(1, columns - 1) + '% ' + (example ? (line * 100) / 7 : 0) + '%',
          }}
        />
      ) : (
        <span>{n + 1}</span>
      );
    };
    const dock = (
      <>
        <div className="run-line">
          <Button type="button" size="sm" variant="secondary" onClick={() => inspect(!details)}>
            {t(details ? 'runViewer' : id ? 'runDetails' : 'runPlan')}
          </Button>
          {selected && (
            <>
              <strong>{rowName(t, selected.id)}</strong>
              {contract.frameSemantics === 'temporal' && (
                <>
                  <IconAction
                    icon={playing ? 'pause' : 'play'}
                    label={t(playing ? 'pause' : 'play')}
                    onClick={() => {
                      inspect(false);
                      play(!playing);
                    }}
                  />
                  <Range
                    aria-label="FPS"
                    min={1}
                    max={24}
                    value={speed}
                    onChange={(ev) => rate(ev.target.valueAsNumber)}
                  />
                  <span>{speed} FPS</span>
                </>
              )}
              <span>
                {index + 1} / {count}
              </span>
            </>
          )}
        </div>
        <div className="run-track" role="group" aria-label={t('frames')}>
          {Array.from({ length: count }, (_, n) => (
            <button
              type="button"
              key={n}
              aria-label={t('frame', { n: n + 1, total: count })}
              aria-pressed={index === n}
              onClick={() => {
                seek(n);
                play(false);
                inspect(false);
              }}
            >
              {picture(n)}
            </button>
          ))}
        </div>
      </>
    );
    return (
      <RunDock
        host={host}
        props={props}
        title={t('title')}
        rail={controls}
        queue={queue}
        controls={
          unavailable ? (
            <div className="run-line">
              <strong>{t('preset.' + draft.presetId)}</strong>
              {selected && <span>{rowName(t, selected.id)}</span>}
              <span>
                {draft.cell.width} × {draft.cell.height} px
              </span>
            </div>
          ) : (
            dock
          )
        }
        execute={unavailable ? () => select('', selected?.id) : execute}
        label={unavailable ? t('useSettings') : label}
        disabled={unavailable ? busy || loading : blocked || !!need}
        hint={unavailable ? state : need || state}
      >
        <div className="cv sa-editor">
          {notice && (
            <Notice
              tone={notice.error ? 'error' : 'note'}
              action={notice.error && notice.key === 'updateFailed' ? retry : undefined}
            >
              {t(notice.key)}
            </Notice>
          )}
          {!details && selected && !unavailable && (!id || active) ? (
            <div className="sa-viewer">
              <div className="sa-screen">
                {example || row?.hasStrip ? (
                  picture(index)
                ) : active && row ? (
                  <img src={api.url(active, 'layout-guide', row.id)} alt={t('guide')} />
                ) : props.references ? (
                  <SourceImage index={0} alt={t('runSubject')} />
                ) : (
                  <strong>{t('preset.' + contract.presetId)}</strong>
                )}
                {example && <small>{t('runPreview')}</small>}
                {!id && !prompt && !props.references && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      props.setPrompt(t('runSample'));
                      select('', 'run');
                    }}
                  >
                    {t('runExample')}
                  </Button>
                )}
              </div>
              <div className="sa-picker" role="group" aria-label={t('rows')}>
                {contract.rows.map((item) => {
                  const stored = active?.rows.find((r) => r.id === item.id);
                  return (
                    <button
                      type="button"
                      key={item.id}
                      aria-pressed={selected.id === item.id}
                      disabled={busy}
                      onClick={() => select(id, item.id)}
                    >
                      <strong>{rowName(t, item.id)}</strong>
                      <span>{stored ? t(stored.status) : item.frames + ' · ' + t('frames')}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : unavailable ? (
            <EmptyState
              icon={<Icon name="alert" size={22} />}
              title={t(failed ? 'loadError' : 'runUnavailable')}
              text={failed ? undefined : t('runUnavailableHint')}
            >
              <Button type="button" variant="secondary" disabled={loading} onClick={reload}>
                {t('retry')}
              </Button>
            </EmptyState>
          ) : !id ? (
            <DraftPreview host={host} contract={draft} props={props} />
          ) : !active ? (
            <div className="cv-empty">
              <Loader label={t('loading')} />
              <p>{t('loading')}</p>
            </div>
          ) : !row ? (
            <EmptyState
              icon={<Icon name="table" size={22} />}
              title={t('emptyRows')}
              text={t('noRows')}
            />
          ) : (
            <div key={id} className="sa-stack">
              <div>
                <h2 className="sa-title">{active.title}</h2>
                {composable && (
                  <p className="cv-hint">{t(active.hasAtlas ? 'reviewHint' : 'composeHint')}</p>
                )}
              </div>
              <Rows run={active} row={row} select={(r) => select(id, r)} busy={busy} host={host} />
              <div className="sa-stage">
                <RowEditor
                  lang={props.language === 'es' ? 'es' : 'en'}
                  key={row.id + ':' + row.updatedAt}
                  host={host}
                  api={api}
                  run={active}
                  row={row}
                  busy={blocked}
                  generateBlock={
                    props.generateBlock ?? (!props.generateRunItem ? t('noGenerate') : null)
                  }
                  submit={submit}
                  variants={variants}
                  chooseVariants={(n) => setParams({ ...last.current, variantsPerRow: n })}
                  attach={(catalogImageId) =>
                    mutate(
                      () => api.attach(id, { rowId: row.id, catalogImageId }, row.updatedAt),
                      'attached',
                    )
                  }
                  block={() =>
                    mutate(
                      () =>
                        api.attach(
                          id,
                          {
                            rowId: row.id,
                            blocked: {
                              status: 'blocked',
                              reasonKind: 'imagegen_unavailable',
                              userMessage: t('blockedMessage'),
                              suggestion: t('blockedHint'),
                            },
                          },
                          row.updatedAt,
                        ),
                      'rowBlocked',
                    )
                  }
                />
                <Output
                  host={host}
                  api={api}
                  run={active}
                  row={row}
                  busy={blocked}
                  review={() => mutate(() => api.review(active), 'reviewed')}
                  download={(kind) =>
                    void perform(async () => {
                      await api.download(active, kind);
                      return null;
                    }, 'downloadFailed')
                  }
                />
              </div>
            </div>
          )}
        </div>
      </RunDock>
    );
  }
  return {
    views: { main: (props) => <PixelLibrary host={host} {...props} /> },
    workflows: { [RECIPE_ID]: { View, buildSpec } },
  };
});
