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
import { prepareHandoff, selectFrame, references } from './handoff';
import { usePrompt, useRuns } from '../../shared/useRuns';
import { Settings } from './Controls';
import { Preview } from './Preview';
import { MotionPlan } from './MotionPlan';
import { FramePanel } from './FramePanel';
import { getMotionPreset } from '../../shared/motion';
import {
  Dot,
  EmptyState,
  Icon,
  IconAction,
  Notice,
  Row,
  ViewHeader,
  viewCss,
  type Tone,
} from '../../shared/view';
import { issueLines, RUN_TONES, runTitle } from './names';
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
  const { Button, ControlDropdown, Loader, icons } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    return props.workspaceId ? (
      <Editor key={props.workspaceId} workspace={props.workspaceId} props={props} />
    ) : (
      <div className="cv as-editor">
        <style>{viewCss + css}</style>
        <EmptyState icon={<Icon name="play" size={22} />} title={t('name')} text={t('workspace')} />
      </div>
    );
  }

  function Editor({ workspace, props }: { workspace: string; props: ExtensionWorkflowViewProps }) {
    const { params, setParams, prompt, outputBackground, generateBlock } = props;
    const api = useMemo(() => sequenceApi(host, workspace), [workspace]);
    const id = typeof params.runId === 'string' ? params.runId : '';
    const { active, runs, loading, failed, refresh, fetchActive, unavailable, stale, update } = useRuns(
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

    const pixelKey =
      active && ready
        ? JSON.stringify([active.id, active.frames.map((frame) => frame.catalogImageId ?? frame.id)])
        : '';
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
            title: runTitle(t, active.title),
            thumbnail: first ? api.frameUrl(id, first.id, first.updatedAt) : undefined,
            semantics: contract.motionPreset === 'vfx-sequence' ? 'effects' : 'animation',
            fps: contract.fps,
            loop: contract.cyclic,
          }}
        />
      );
    }
    const reload = () => {
      void refresh();
      void fetchActive();
    };
    const again = (onClick: () => void, disabled = loading) => (
      <Button type="button" size="sm" variant="secondary" disabled={disabled} onClick={onClick}>
        <icons.refresh size={14} />
        {t('retry')}
      </Button>
    );
    const [tone, state]: [Tone, string] = busy
      ? ['busy', t('working')]
      : unavailable || (failed && id)
        ? ['bad', t('unavailableRun')]
        : !id
          ? ['off', t('draft')]
          : active
            ? [
                RUN_TONES[active.status],
                (motion && active.status === 'qa_passed'
                  ? t('technicalPass')
                  : t(active.status === 'draft' ? 'draftStatus' : active.status)) +
                  (ready ? '' : ' · ' + t('done', { n: generated, total: plan.frames.length })),
              ]
            : ['busy', t('loading')];
    const blocked = busy || unavailable;
    const savable = pending?.jobId && props.captureOutput ? pending : null;
    const controls = (
      <div className="cv as-controls">
        <style>{viewCss + css}</style>
        <ViewHeader icon={<Icon name="play" size={18} />} title={t('name')} tone={tone} state={state}>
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
          <Notice action={again(reload)}>{t(id ? 'loadError' : 'runsError')}</Notice>
        )}
        {(id || runs.length > 0) && (
          <fieldset className="as-recent" disabled={busy}>
            <ControlDropdown
              title={t('recent')}
              value={id}
              options={[
                { value: '', label: t('draft') },
                ...(id && !runs.some((r) => r.id === id)
                  ? [{ value: id, label: t(unavailable ? 'unavailableRun' : 'loading') }]
                  : []),
                ...runs.map((run) => ({
                  value: run.id,
                  label:
                    runTitle(t, run.title) +
                    ' · ' +
                    new Date(run.createdAt).toLocaleString(props.language, {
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
                aria-label={t('draft')}
                data-tooltip={t('draft')}
                onClick={() => select('')}
              >
                <Icon name="plus" />
              </Button>
            )}
          </fieldset>
        )}
        {!id ? (
          <Settings host={host} props={props} contract={draft} busy={busy} prepare={create} />
        ) : (
          active && (
            <>
              <div>
                <Row label={t('frames')}>
                  {contract.frameCount} · {contract.fps} FPS
                </Row>
                <Row label={t('imageSize')}>
                  {contract.dimensions.width} × {contract.dimensions.height} px
                </Row>
                <Row label={t('method')}>{t(contract.method)}</Row>
                <Row label={t('continuity')}>{t(contract.continuity)}</Row>
                <Row label={t('background')}>{t(contract.background)}</Row>
                <Row label={t('variants')}>{contract.variantsPerFrame}</Row>
              </div>
              {savable && (
                <Button
                  type="button"
                  disabled={blocked}
                  onClick={() => void perform(() => save(savable), 'saveFailed')}
                >
                  <Icon name="photo" />
                  {t('save')}
                </Button>
              )}
              {gif && (
                <Button
                  type="button"
                  variant={savable ? 'secondary' : 'default'}
                  disabled={blocked}
                  onClick={() =>
                    void perform(async () => {
                      await api.download(id, gif.createdAt);
                      return null;
                    }, 'exportFailed')
                  }
                >
                  <Icon name="download" />
                  {t('download')}
                </Button>
              )}
              <Button
                type="button"
                variant={ready && !gif ? 'default' : 'secondary'}
                disabled={!ready || blocked}
                data-tooltip={t(size.reduced ? 'reducedNote' : 'exportNote')}
                onClick={() => encode(active)}
              >
                <Icon name="play" />
                {size.reduced
                  ? t('reduce', { w: size.width, h: size.height })
                  : t(gif ? 'exportAgain' : 'export')}
              </Button>
              {!ready && <p className="cv-hint">{t('needFrames')}</p>}
              {pixelKey && (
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
              <div className="as-actions">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked}
                  data-tooltip={t('syncTip')}
                  onClick={() => mutate(() => api.sync(id), 'synced')}
                >
                  {t('sync')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={blocked}
                  data-tooltip={t('checkTip')}
                  onClick={() => mutate(() => api.qa(id), 'checked')}
                >
                  {t('check')}
                </Button>
              </div>
              {active.qa &&
                (active.qa.ok ? (
                  <Row label={t('checkLabel')}>
                    <span className="as-status" role="status">
                      <Dot tone="good" />
                      {t('passed')}
                    </span>
                  </Row>
                ) : (
                  <Notice tone="warning">
                    {issueLines(t, plan, active.qa.issues).map((line) => (
                      <span key={line} className="as-issue">
                        {line}
                      </span>
                    ))}
                  </Notice>
                ))}
              <details className="as-details">
                <summary>{t('settings')}</summary>
                <dl>
                  {(['prompt', 'identityAnchor', 'motionDriver'] as const).map(
                    (key) =>
                      contract[key] && (
                        <div key={key}>
                          <dt>{t(key)}</dt>
                          <dd>{contract[key]}</dd>
                        </div>
                      ),
                  )}
                </dl>
              </details>
            </>
          )
        )}
      </div>
    );
    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="cv as-editor">
          {result && <Notice tone={result.error ? 'error' : 'note'}>{result.message}</Notice>}
          {unavailable && !active ? (
            <EmptyState
              icon={<Icon name="alert" size={22} />}
              title={t('loadError')}
              text={t('loadErrorHint')}
            >
              <Button type="button" disabled={loading} onClick={reload}>
                {t('retry')}
              </Button>
            </EmptyState>
          ) : id && !active ? (
            <div className="cv-empty">
              <Loader label={t('loading')} />
              <p>{t('loading')}</p>
            </div>
          ) : (
            <>
              <div className="as-heading">
                <div>
                  <h2>{active ? runTitle(t, active.title) : t('title', { n: plan.frames.length })}</h2>
                  <p className="cv-hint">
                    {contract.dimensions.width} × {contract.dimensions.height} px · {contract.fps} FPS
                  </p>
                </div>
                {active && next && next !== selected.id && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => select(id, next)}
                  >
                    {t('nextFrame')}
                    <Icon name="right" size={14} />
                  </Button>
                )}
              </div>
              {unavailable && <Notice action={again(reload)}>{t('loadError')}</Notice>}
              {motion && contract.motionView && (
                <MotionPlan motion={motion} view={contract.motionView} lang={lang} t={t} />
              )}
              <div className="as-stage">
                <Preview
                  key={id}
                  host={host}
                  motion={motion}
                  lang={lang}
                  api={api}
                  run={active}
                  plan={plan}
                  selected={selected.index}
                  choose={choose}
                  busy={busy}
                />
                <FramePanel
                  host={host}
                  api={api}
                  run={active}
                  plan={plan}
                  selected={selected}
                  lang={lang}
                  draftPrompt={prompt.trim() ? selected.prompt : ''}
                  text={text}
                  refs={refs}
                  shared={props.references ? { used: shared, total: props.references } : null}
                  generateBlock={generateBlock || (props.generateRunItem ? null : t('noGenerate'))}
                  generationDisabled={generationDisabled}
                  locked={blocked || currentJob}
                  submit={submit}
                  attach={(image) => {
                    if (frame) mutate(() => api.attach(id, frame.id, image), 'attached');
                  }}
                  gallery={attachment === key}
                  showGallery={(open) => attach(open ? key : '')}
                />
              </div>
            </>
          )}
        </div>
      </Layout>
    );
  }
  return { workflows: { 'animation-sequence': { View, buildSpec } } };
});
