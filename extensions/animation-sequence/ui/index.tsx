import { useEffect, useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import {
  createAnimationSequenceContract,
  createAnimationSequenceFramePlan,
  gifDimensions,
  isAnimationSequenceFrameAwaitingJob,
  ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES,
  type AnimationSequenceRunView as Run,
} from '../shared/contract';
import { buildSpec } from '../shared/workflow';
import { sequenceApi, type ExportResult } from './api';
import { prepareHandoff, accepted, selectFrame, references } from './handoff';
import { usePrompt, useRuns } from '../../shared/useRuns';
import { Settings } from './Controls';
import { Attach } from '../../shared/Attach';
import { Preview } from './Preview';
import { MotionPlan } from './MotionPlan';
import { getMotionPreset } from '../../shared/motion';
import { PixelEditor } from '../../shared/PixelEditor';
import pixelEn from '../../shared/pixel.en.json';
import pixelEs from '../../shared/pixel.es.json';
import en from './en.json';
import es from './es.json';
import css from './sequence.css' with { type: 'text' };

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
    const { params, setParams, prompt, outputBackground, generateBlock } = props;
    const api = useMemo(() => sequenceApi(host, workspace), [workspace]);
    const id = typeof params.runId === 'string' ? params.runId : '';
    const { active, runs, loading, failed, refresh, fetchActive, unavailable, update } = useRuns(
      host,
      api,
      workspace,
      id,
      'animation-sequence',
    );
    const draft = useMemo(
      () =>
        createAnimationSequenceContract({
          ...params,
          prompt,
          background:
            outputBackground === 'transparent'
              ? 'transparent'
              : params.background === 'solid'
                ? 'solid'
                : 'preserve',
        }),
      [params, prompt, outputBackground],
    );
    const contract = active?.contract ?? draft;
    const motion = getMotionPreset(contract.motionPreset);
    const lang = props.language === 'es' ? 'es' : 'en';
    const plan = useMemo(() => active?.framePlan ?? createAnimationSequenceFramePlan(draft), [active, draft]);
    const selected = selectFrame(plan, params.frameId);
    const frame = active?.frames.find((f) => f.id === selected.id);
    const text = usePrompt(api, active?.id ?? '', selected.id);
    const [working, setWorking] = useState(false);
    const [result, report] = useState<{ message: string; error?: boolean } | null>(null);
    const [attachment, attach] = useState('');
    const [output, offer] = useState<ExportResult | null>(null);
    const [pixel, convert] = useState('');
    const scope = useRef(true);
    const latest = useRef(params);
    latest.current = params;
    const lock = useRef(false);
    const busy = working || props.isGenerating;
    const key = id + '/' + selected.id;
    const generated = active?.frames.filter((f) => f.status === 'generated').length ?? 0;
    const currentJob = !!frame && isAnimationSequenceFrameAwaitingJob(frame);
    const next = plan.generationOrder.find((f) => {
      const state = active?.frames.find((item) => item.id === f);
      return state && state.status !== 'generated' && !isAnimationSequenceFrameAwaitingJob(state);
    });
    const refs = references(plan, selected, active?.frames ?? [], false);
    const capacity = Math.max(0, ANIMATION_SEQUENCE_MAX_REQUEST_IMAGES - refs.images.length);
    const shared = Math.min(props.references, capacity);
    const generationDisabled =
      busy ||
      unavailable ||
      currentJob ||
      !props.generateRunItem ||
      !!generateBlock ||
      !text.prompt?.trim() ||
      refs.missing.length > 0;
    const size = gifDimensions(contract);
    const gif = active?.exports.find((entry) => entry.format === 'gif');
    const ready = generated === plan.frames.length;
    const pending =
      output?.run.id === id && output.run.exports[0]?.createdAt === gif?.createdAt && gif ? output : null;
    useEffect(() => {
      scope.current = true;
      return () => {
        scope.current = false;
      };
    }, []);
    useEffect(() => {
      attach('');
    }, [key]);

    function select(runId: string, frameId = '') {
      setParams({ ...latest.current, runId, frameId });
      report(null);
    }
    function choose(index: number) {
      select(id, plan.frames[index].id);
    }
    async function perform(action: () => Promise<string | null>, failure: string) {
      if (lock.current || busy) return;
      lock.current = true;
      setWorking(true);
      report(null);
      try {
        const message = await action();
        if (scope.current && message) report({ message });
      } catch {
        if (scope.current) report({ message: t(failure), error: true });
      } finally {
        lock.current = false;
        if (scope.current) setWorking(false);
      }
    }
    function create() {
      void perform(async () => {
        const { dimensions, ...settings } = draft;
        const name = getMotionPreset(draft.motionPreset)?.name[lang];
        const title = t('title', { n: draft.frameCount });
        const run = await api.create({ ...settings, title: name ? name + ' · ' + title : title });
        if (!scope.current || latest.current.runId !== params.runId) return null;
        update(run);
        select(run.id, run.framePlan.frames[0].id);
        return t('created');
      }, 'createFailed');
    }
    function submit(correction: boolean) {
      if (!active || !props.generateRunItem || !text.prompt || generationDisabled) return;
      const handoff = prepareHandoff(active, selected, text.prompt, correction);
      if (!handoff) return;
      const request = props.generateRunItem;
      void perform(async () => {
        const accepted = await request(handoff);
        if (accepted && scope.current) void fetchActive();
        return t(accepted ? 'sent' : 'dismissed');
      }, 'submitFailed');
    }
    function mutate(action: () => Promise<Run>, success: string) {
      void perform(async () => {
        const run = await action();
        if (scope.current) {
          update(run);
          attach('');
        }
        return t(success);
      }, 'updateFailed');
    }
    async function save(result: ExportResult) {
      if (!scope.current || !props.captureOutput || !result.jobId) return t('downloadOnly');
      const response = await props.captureOutput({
        runId: result.run.id,
        jobId: result.jobId,
        file: result.file,
      });
      if (response) offer(null);
      return t(response ? 'captured' : 'notSaved');
    }
    function encode(run: Run) {
      void perform(async () => {
        const result = await api.gif(run);
        if (!scope.current) return null;
        update(result.run);
        offer(result);
        return save(result);
      }, 'exportFailed');
    }

    const pixelKey = active && ready ? JSON.stringify([active.id, active.updatedAt]) : '';
    if (pixel && pixel === pixelKey && active) {
      const first = active.frames.find((item) => item.index === 0);
      return (
        <PixelEditor
          host={host}
          workspaceId={workspace}
          close={() => convert('')}
          subject={{
            source: { runId: id },
            ...contract.dimensions,
            frames: contract.frameCount,
            title: active.title,
            thumbnail: first ? api.frameUrl(id, first.id, first.updatedAt) : undefined,
            semantics: contract.motionPreset === 'vfx-sequence' ? 'effects' : 'animation',
            fps: contract.fps,
            loop: contract.cyclic,
          }}
        />
      );
    }
    const controls = (
      <div className="as-controls">
        <style>{css}</style>
        <div className="as-heading">
          <strong>{t('recent')}</strong>
          <button
            type="button"
            onClick={() => {
              void refresh();
              void fetchActive();
            }}
            disabled={busy || loading}
          >
            {t('refresh')}
          </button>
        </div>
        {failed && <p role="alert">{t('loadError')}</p>}
        {!runs.length && !id ? (
          <p>{t(loading ? 'loading' : 'noRuns')}</p>
        ) : (
          <select
            value={id}
            disabled={busy}
            aria-label={t('recent')}
            onChange={(e) => select(e.currentTarget.value)}
          >
            <option value="">{t('draft')}</option>
            {id && !runs.some((r) => r.id === id) && (
              <option value={id}>{t(unavailable ? 'unavailable' : 'loading')}</option>
            )}
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.title} ·{' '}
                {new Date(run.createdAt).toLocaleString(props.language, {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </option>
            ))}
          </select>
        )}
        {id ? (
          <>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => select('')}>
              {t('new')}
            </Button>
            {active && (
              <>
                <strong>{active.title}</strong>
                <span>
                  {motion && active.status === 'qa_passed'
                    ? t('technicalPass')
                    : t(active.status === 'draft' ? 'draftStatus' : active.status)}
                </span>
                <p>
                  {t(contract.method)} · {t(contract.continuity)} · {contract.aspectRatio} ·{' '}
                  {contract.imageSize}
                </p>
                <details>
                  <summary>{t('settings')}</summary>
                  <p>{contract.prompt}</p>
                  <strong>{t('identityAnchor')}</strong>
                  <p>{contract.identityAnchor}</p>
                  <strong>{t('motionDriver')}</strong>
                  <p>{contract.motionDriver}</p>
                  <p>
                    {t(contract.background)} · {t('variants')} {contract.variantsPerFrame}
                  </p>
                </details>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => mutate(() => api.sync(id), 'synced')}
                >
                  {t('sync')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy || unavailable}
                  onClick={() => mutate(() => api.qa(id), 'checked')}
                >
                  {t(motion ? 'technicalCheck' : 'check')}
                </Button>
                {active.qa && (
                  <div role="status">
                    <strong>{t(active.qa.ok ? (motion ? 'technicalPass' : 'passed') : 'issues')}</strong>
                    {active.qa.issues.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                  </div>
                )}
                <Button type="button" disabled={!ready || busy || unavailable} onClick={() => encode(active)}>
                  {size.reduced ? t('reduce', { w: size.width, h: size.height }) : t('export')}
                </Button>
                <p>{t(size.reduced ? 'reducedNote' : 'exportNote')}</p>
                {pixelKey && (
                  <button
                    type="button"
                    className="as-download"
                    disabled={busy || unavailable}
                    onClick={() => convert(pixelKey)}
                  >
                    {t('pixel')}
                  </button>
                )}
                {gif && (
                  <button
                    type="button"
                    className="as-download"
                    disabled={busy || unavailable}
                    onClick={() =>
                      void perform(async () => {
                        await api.download(id, gif.createdAt);
                        return null;
                      }, 'exportFailed')
                    }
                  >
                    {t('download')}
                  </button>
                )}
                {pending?.jobId && props.captureOutput && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy || unavailable}
                    onClick={() => void perform(() => save(pending), 'saveFailed')}
                  >
                    {t('save')}
                  </Button>
                )}
              </>
            )}
          </>
        ) : (
          <Settings host={host} props={props} contract={draft} busy={busy} prepare={create} />
        )}
      </div>
    );
    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="as-editor">
          {result && (
            <p className="as-feedback" role={result.error ? 'alert' : 'status'}>
              {result.message}
            </p>
          )}
          {id && !active ? (
            <p role="status">{t(unavailable ? 'loadError' : 'loading')}</p>
          ) : (
            <>
              <div className="as-heading">
                <strong>{active?.title ?? t('draft')}</strong>
                <span>
                  {contract.dimensions.width} × {contract.dimensions.height} · {contract.fps} FPS ·{' '}
                  {t('done', { n: generated, total: plan.frames.length })}
                </span>
                {active && next && (
                  <button type="button" disabled={busy} onClick={() => select(id, next)}>
                    {t('nextFrame')}
                  </button>
                )}
              </div>
              {unavailable && <p role="alert">{t('loadError')}</p>}
              {motion && contract.motionView && (
                <MotionPlan motion={motion} view={contract.motionView} lang={lang} t={t} />
              )}
              <div className="as-stage">
                <Preview
                  key={id}
                  motion={motion}
                  lang={lang}
                  t={t}
                  api={api}
                  run={active}
                  plan={plan}
                  selected={selected.index}
                  choose={choose}
                  busy={busy}
                />
                <section className="as-panel">
                  <div className="as-heading">
                    <strong>{t('frame', { n: selected.ordinal })}</strong>
                    <span>{t(selected.strategy)}</span>
                  </div>
                  <p>
                    {t('order', { n: selected.generationOrder + 1 })} ·{' '}
                    {motion ? motion.poses[selected.index][lang] : t(selected.semanticPhase)}
                  </p>
                  {motion && (
                    <div className="as-roles">
                      <p>{t('mechanics')}</p>
                      {selected.referenceFrameIds.map((id) => {
                        const ref = plan.frames.find((item) => item.id === id);
                        if (!ref) return null;
                        const state = active?.frames.find((item) => item.id === id);
                        return (
                          <p key={id}>
                            {t(
                              ref.index === 0
                                ? 'identityRef'
                                : ref.index < selected.index
                                  ? 'previousRef'
                                  : 'nextRef',
                              { n: ref.ordinal },
                            )}{' '}
                            · {t(accepted(state) ? 'availableRef' : 'plannedRef')}
                          </p>
                        );
                      })}
                      <p>{t('targetRef')}</p>
                    </div>
                  )}
                  <label>
                    {t('framePrompt')}
                    <textarea
                      readOnly
                      rows={7}
                      value={
                        active ? (text.prompt ?? t('loading')) : prompt.trim() ? selected.prompt : t('hint')
                      }
                    />
                  </label>
                  {active && text.prompt === '' && (
                    <button type="button" onClick={text.retry}>
                      {t('retryPrompt')}
                    </button>
                  )}
                  {!active && <p>{t(prompt.trim() ? 'draftNote' : 'needPrompt')}</p>}
                  {active && frame && (
                    <>
                      <strong>{t(frame.status)}</strong>
                      {frame.blocked && (
                        <p role="alert">
                          {frame.blocked.userMessage} {frame.blocked.suggestion}
                        </p>
                      )}
                      {frame.warning && <p role="status">{frame.warning}</p>}
                      {frame.dispatch?.jobs?.map((job, i) => (
                        <div className="as-bar" key={job.id}>
                          <span>
                            {t('variant', { n: i + 1 })} · {t(job.status)}
                          </span>
                          {job.catalogId && job.catalogId !== frame.catalogImageId && (
                            <button
                              type="button"
                              disabled={busy || currentJob || unavailable}
                              onClick={() =>
                                mutate(() => api.attach(id, frame.id, job.catalogId!), 'attached')
                              }
                            >
                              {t('useVariant')}
                            </button>
                          )}
                        </div>
                      ))}
                      {!!refs.images.length && <p>{t('refs', { ids: refs.required.join(', ') })}</p>}
                      {!!props.references && <p>{t('shared', { shared, total: props.references })}</p>}
                      {!!refs.missing.length && (
                        <p className="as-warning">{t('needs', { ids: refs.missing.join(', ') })}</p>
                      )}
                      {generateBlock && <p role="status">{generateBlock}</p>}
                      <Button type="button" disabled={generationDisabled} onClick={() => submit(false)}>
                        {t(frame.status === 'blocked' ? 'retry' : 'generate')}
                      </Button>
                      <div className="as-bar">
                        <button
                          type="button"
                          disabled={generationDisabled || !accepted(frame)}
                          onClick={() => submit(true)}
                        >
                          {t('correct')}
                        </button>
                        <button
                          type="button"
                          aria-expanded={attachment === key}
                          disabled={busy || currentJob || unavailable}
                          onClick={() => attach(attachment === key ? '' : key)}
                        >
                          {t('attach')}
                        </button>
                      </div>
                      {attachment === key && (
                        <Attach
                          key={key}
                          host={host}
                          api={api}
                          busy={busy || currentJob || unavailable}
                          onAttach={(image) => mutate(() => api.attach(id, frame.id, image), 'attached')}
                        />
                      )}
                    </>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      </Layout>
    );
  }
  return { workflows: { 'animation-sequence': { View, buildSpec } } };
});
