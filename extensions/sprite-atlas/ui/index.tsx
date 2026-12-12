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
import css from './atlas.css' with { type: 'text' };

export default defineUi((host) => {
  host.registerMessages('en', { ...en, ...pixelEn });
  host.registerMessages('es', { ...es, ...pixelEs });
  const { t } = host;
  const { Layout } = createComponents(host);
  const { Button } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    return props.workspaceId ? (
      <Editor key={props.workspaceId} workspace={props.workspaceId} props={props} />
    ) : (
      <p>{t('workspace')}</p>
    );
  }
  function Editor({ workspace, props }: { workspace: string; props: ExtensionWorkflowViewProps }) {
    const { params, setParams, prompt, outputBackground } = props;
    const api = useMemo(() => atlasApi(host, workspace), [workspace]);
    const id = typeof params.runId === 'string' ? params.runId : '';
    const { active, runs, update, refresh, fetchActive, unavailable, loading, failed } = useRuns(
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
        ? JSON.stringify([id, active.compositionId ?? active.updatedAt, spec.id])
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
            title: active.title + ' · ' + spec.id,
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
    const controls = (
      <div className="sa-controls sa-stack">
        <style>{css}</style>
        <button type="button" onClick={() => showGrid(true)} disabled={busy}>
          {t('grid')}
        </button>
        <div className="sa-heading">
          <strong>{t('recent')}</strong>
          <button
            type="button"
            disabled={busy || loading}
            onClick={() => {
              void refresh();
              void fetchActive();
            }}
          >
            {t('refresh')}
          </button>
        </div>
        {id || runs.length > 0 ? (
          <select
            value={id}
            disabled={busy}
            aria-label={t('recent')}
            onChange={(e) => select(e.currentTarget.value)}
          >
            <option value="">{t('new')}</option>
            {id && !runs.some((r) => r.id === id) && (
              <option value={id}>{t(unavailable ? 'unavailable' : 'loading')}</option>
            )}
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ·{' '}
                {new Date(r.createdAt).toLocaleString(props.language, {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </option>
            ))}
          </select>
        ) : (
          <p>{t(loading ? 'loading' : 'noRuns')}</p>
        )}
        {failed && <p role="alert">{t('loadError')}</p>}
        {!id ? (
          <DraftSettings host={host} contract={draft} props={props} busy={busy} create={create} />
        ) : (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => select('')}>
              {t('new')}
            </Button>
            {active && (
              <>
                <strong>{t('preset.' + active.contract.presetId)}</strong>
                <p>
                  {t(active.status)} · {t(active.contract.frameSemantics)}
                </p>
                <p>
                  {t('cell')} · {active.contract.cell.width} × {active.contract.cell.height} px ·{' '}
                  {t('camera.' + active.contract.camera)}
                </p>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => mutate(() => api.action(id, 'reconcile'), 'synced')}
                >
                  {t('sync')}
                </button>
                <Button type="button" disabled={blocked || !canCompose(active)} onClick={compose}>
                  {t('compose')}
                </Button>
                {!canCompose(active) && <p>{t('needRows')}</p>}
                {pixelKey && (
                  <button type="button" disabled={blocked} onClick={() => convert(pixelKey)}>
                    {t('pixel')} · {spec?.id}
                  </button>
                )}
                {pending?.jobId && props.captureOutput && (
                  <Button type="button" disabled={blocked} onClick={save}>
                    {t('save')}
                  </Button>
                )}
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => mutate(() => api.action(id, 'qa'), 'checked')}
                >
                  {t('technical')}
                </button>
                <details>
                  <summary>{t('diagnostics')}</summary>
                  <p>{t('fixtureHint')}</p>
                  <button
                    type="button"
                    disabled={blocked}
                    onClick={() => mutate(() => api.action(id, 'compose-fixture'), 'fixtureReady')}
                  >
                    {t('test')}
                  </button>
                </details>
              </>
            )}
          </>
        )}
      </div>
    );
    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="sa-editor sa-stack">
          {notice && <p role={notice.error ? 'alert' : 'status'}>{t(notice.key)}</p>}
          {unavailable && <p role="alert">{t('loadError')}</p>}
          {!id ? (
            <DraftPreview host={host} contract={draft} props={props} />
          ) : !active ? (
            <p>{t(unavailable ? 'unavailable' : 'loading')}</p>
          ) : !row ? (
            <p>{t('noRows')}</p>
          ) : (
            <div key={id} className="sa-stack">
              <div className="sa-heading">
                <h3>{active.title}</h3>
                <span>
                  {t(!canCompose(active) ? 'needRows' : !active.hasAtlas ? 'composeHint' : 'reviewHint')}
                </span>
              </div>
              <Rows run={active} row={row} select={(r) => select(id, r)} busy={busy} t={t} />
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
                      'blocked',
                    )
                  }
                />
                <Output
                  api={api}
                  run={active}
                  row={row}
                  busy={blocked}
                  t={t}
                  review={() => mutate(() => api.action(id, 'visual-review'), 'approved')}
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
