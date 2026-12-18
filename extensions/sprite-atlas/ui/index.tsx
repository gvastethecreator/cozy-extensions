import { useEffect, useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { useRuns } from '../../shared/useRuns';
import { buildSpec, RECIPE_ID } from '../shared/workflow';
import {
  createSpriteAtlasContract,
  createSpriteAtlasContractParams,
  type SpriteAtlasRunView as Run,
  type SpriteAtlasComposeResult,
} from '../shared/contract';
import { atlasApi } from './api';
import { canCompose, prepareRow } from './handoff';
import { DraftSettings, DraftPreview } from './Draft';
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
  const { Layout } = createComponents(host);
  const { Button, ControlDropdown, Loader, icons } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    return props.workspaceId ? (
      <Editor key={props.workspaceId} workspace={props.workspaceId} props={props} />
    ) : (
      <div className="cv sa-editor">
        <style>{viewCss + css}</style>
        <EmptyState icon={<Icon name="table" size={22} />} title={t('title')} text={t('workspace')} />
      </div>
    );
  }
  function Editor({ workspace, props }: { workspace: string; props: ExtensionWorkflowViewProps }) {
    const { params, setParams, prompt, outputBackground } = props;
    const api = useMemo(() => atlasApi(host, workspace), [workspace]);
    const id = typeof params.runId === 'string' ? params.runId : '';
    const { active, runs, update, refresh, fetchActive, unavailable, stale, loading, failed } = useRuns(
      host,
      api,
      workspace,
      id,
      RECIPE_ID,
    );
    const row = active?.rows.find((r) => r.id === params.rowId) ?? active?.rows[0];
    const draft = createSpriteAtlasContract({
      ...params,
      transparent: outputBackground === 'transparent',
      backgroundRemoval: 'alpha',
    });
    const variants = typeof params.variantsPerRow === 'number' ? params.variantsPerRow : 1;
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
    const busy = working || props.isGenerating;
    const blocked = busy || unavailable;
    const current = () => mounted.current && last.current.runId === params.runId;
    const pending =
      active?.compositionId && offer?.run.id === id && offer.run.compositionId === active.compositionId
        ? offer
        : null;

    function select(runId: string, rowId = '') {
      setParams({ ...last.current, runId, rowId });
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
        const run = await api.create({
          ...createSpriteAtlasContractParams(draft),
          prompt,
          title: t('preset.' + draft.presetId),
        });
        if (!current()) return null;
        update(run);
        select(run.id, run.rows[0]?.id);
        return null;
      }, 'createFailed');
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
    const controls = (
      <div className="cv sa-controls">
        <style>{viewCss + css}</style>
        <ViewHeader icon={<Icon name="table" size={18} />} title={t('title')} tone={tone} state={state}>
          <IconAction icon="sort" label={t('grid')} disabled={busy} onClick={() => showGrid(true)} />
          {(id || runs.length > 0) && (
            <IconAction
              icon={<icons.refresh size={16} />}
              label={t('refresh')}
              disabled={busy || loading}
              onClick={reload}
            />
          )}
        </ViewHeader>
        {(failed || stale) && !unavailable && <Notice action={retry}>{t(id ? 'loadError' : 'runsError')}</Notice>}
        {(id || runs.length > 0) && (
          <fieldset className="sa-recent" disabled={busy}>
            <ControlDropdown
              title={t('recent')}
              value={id}
              options={[
                { value: '', label: t('new') },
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
              onSelect={(runId) => select(runId)}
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
          <DraftSettings host={host} contract={draft} props={props} busy={busy} create={create} />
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
              </div>
              {savable && (
                <Button type="button" disabled={blocked} onClick={save}>
                  <Icon name="photo" />
                  {t('save')}
                </Button>
              )}
              <Button
                type="button"
                variant={savable || active.hasAtlas || !composable ? 'secondary' : 'default'}
                disabled={blocked || !composable}
                onClick={compose}
              >
                <Icon name="table" />
                {t(active.hasAtlas ? 'composeAgain' : 'compose')}
              </Button>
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
    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="cv sa-editor">
          {notice && (
            <Notice
              tone={notice.error ? 'error' : 'note'}
              action={notice.error && notice.key === 'updateFailed' ? retry : undefined}
            >
              {t(notice.key)}
            </Notice>
          )}
          {unavailable ? (
            <EmptyState
              icon={<Icon name="alert" size={22} />}
              title={t(failed ? 'loadError' : 'runUnavailable')}
              text={failed ? undefined : t('runUnavailableHint')}
            >
              <Button type="button" disabled={loading} onClick={reload}>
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
            <EmptyState icon={<Icon name="table" size={22} />} title={t('emptyRows')} text={t('noRows')} />
          ) : (
            <div key={id} className="sa-stack">
              <div>
                <h2 className="sa-title">{active.title}</h2>
                {composable && <p className="cv-hint">{t(active.hasAtlas ? 'reviewHint' : 'composeHint')}</p>}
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
                  generateBlock={props.generateBlock ?? (!props.generateRunItem ? t('noGenerate') : null)}
                  submit={submit}
                  variants={variants}
                  chooseVariants={(n) => setParams({ ...last.current, variantsPerRow: n })}
                  attach={(catalogImageId) =>
                    mutate(() => api.attach(id, { rowId: row.id, catalogImageId }), 'attached')
                  }
                  block={() =>
                    mutate(
                      () =>
                        api.attach(id, {
                          rowId: row.id,
                          blocked: {
                            status: 'blocked',
                            reasonKind: 'imagegen_unavailable',
                            userMessage: t('blockedMessage'),
                            suggestion: t('blockedHint'),
                          },
                        }),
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
                  review={() => mutate(() => api.action(id, 'visual-review'), 'reviewed')}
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
      </Layout>
    );
  }
  return {
    views: { main: (props) => <PixelLibrary host={host} {...props} /> },
    workflows: { [RECIPE_ID]: { View, buildSpec } },
  };
});
