import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type {
  AnimationSequenceFramePlan as Plan,
  AnimationSequenceFramePlanItem as Item,
  AnimationSequenceRunView as Run,
} from '../shared/contract';
import { Attach } from '../../shared/Attach';
import { getMotionPreset } from '../../shared/motion';
import type { usePrompt } from '../../shared/useRuns';
import { Dot, Notice, Row } from '../../shared/view';
import type { Api } from './api';
import { accepted, type references } from './handoff';
import { blockedText, FRAME_TONES, ordinals } from './names';

/** One frame: what it draws, what it needs first, and how to get its image. */
export function FramePanel({
  host,
  api,
  run,
  plan,
  selected,
  lang,
  draftPrompt,
  text,
  refs,
  shared,
  generateBlock,
  generationDisabled,
  locked,
  submit,
  attach,
  gallery,
  showGallery,
}: {
  host: ExtensionUiHost;
  api: Api;
  run: Run | null;
  plan: Plan;
  selected: Item;
  lang: 'en' | 'es';
  /** The frame's prompt before the sequence is prepared; empty without a main prompt. */
  draftPrompt: string;
  text: ReturnType<typeof usePrompt>;
  refs: ReturnType<typeof references>;
  shared: { used: number; total: number } | null;
  generateBlock: string | null;
  generationDisabled: boolean;
  locked: boolean;
  submit: (correction: boolean) => void;
  attach: (catalogId: string) => void;
  gallery: boolean;
  showGallery: (open: boolean) => void;
}) {
  const { t } = host;
  const { Button, icons } = uiComponents(host);
  const motion = getMotionPreset(run?.contract.motionPreset);
  const frame = run?.frames.find((item) => item.id === selected.id);
  const prompt = run ? (text.prompt ?? t('loading')) : draftPrompt;
  const poseRefs = motion ? plan.frames.filter((item) => selected.referenceFrameIds.includes(item.id)) : [];
  return (
    <section className="cv-card">
      <div className="as-heading">
        <h3>{t('frame', { n: selected.ordinal })}</h3>
        {frame && (
          <span className="cv-hint as-status">
            <Dot tone={FRAME_TONES[frame.status]} />
            {t(frame.status)}
          </span>
        )}
      </div>
      <div>
        <Row label={t('phase')}>
          {motion ? motion.poses[selected.index][lang] : t(selected.semanticPhase)}
        </Row>
        <Row label={t('type')}>{t(selected.strategy)}</Row>
        <Row label={t('order')} info={motion ? t('mechanics') : t('orderTip')}>
          {t('orderOf', { n: selected.generationOrder + 1, total: plan.frames.length })}
        </Row>
        {poseRefs.map((ref) => (
          <Row
            key={ref.id}
            label={t(
              ref.index === 0 ? 'identityRef' : ref.index < selected.index ? 'previousRef' : 'nextRef',
            )}
          >
            <span className="as-status">
              <Dot tone={accepted(run?.frames.find((item) => item.id === ref.id)) ? 'good' : 'off'} />
              {t('frame', { n: ref.ordinal })}
            </span>
          </Row>
        ))}
        {!motion && refs.required.length > 0 && (
          <Row label={t('refs')} info={t('refsTip')}>
            {ordinals(plan, refs.required)}
          </Row>
        )}
        {run && shared && (
          <Row label={t('shared')} info={t('sharedTip')}>
            {t('sharedOf', { shared: shared.used, total: shared.total })}
          </Row>
        )}
      </div>
      {prompt ? (
        <label className="as-field">
          <span>{t('framePrompt')}</span>
          <textarea readOnly rows={6} value={prompt} />
        </label>
      ) : (
        !run && <p className="cv-hint">{t('hint')}</p>
      )}
      {run && frame && (
        <>
          {text.prompt === '' && (
            <Notice
              action={
                <Button type="button" size="sm" variant="secondary" onClick={text.retry}>
                  <icons.refresh size={14} />
                  {t('retry')}
                </Button>
              }
            >
              {t('promptFailed')}
            </Notice>
          )}
          {frame.blocked && <Notice>{blockedText(t, frame.blocked)}</Notice>}
          {frame.warning && <Notice tone="warning">{t('opaque')}</Notice>}
          {refs.missing.length > 0 && (
            <Notice tone="warning">{t('needs', { ids: ordinals(plan, refs.missing) })}</Notice>
          )}
          {generateBlock && <Notice tone="note">{generateBlock}</Notice>}
          <Button
            type="button"
            variant={accepted(frame) ? 'secondary' : 'default'}
            disabled={generationDisabled}
            onClick={() => submit(false)}
          >
            <icons.sparkles size={16} />
            {t('generate')}
          </Button>
          <div className="as-actions">
            {accepted(frame) && (
              <Button
                type="button"
                variant="secondary"
                disabled={generationDisabled}
                data-tooltip={t('correctTip')}
                onClick={() => submit(true)}
              >
                {t('correct')}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              aria-expanded={gallery}
              disabled={locked}
              onClick={() => showGallery(!gallery)}
            >
              {t('attach')}
            </Button>
          </div>
          {!!frame.dispatch?.jobs?.length && (
            <ul className="as-jobs">
              {frame.dispatch.jobs.map((job, i) => (
                <li key={job.id}>
                  <span>
                    {t('variant', { n: i + 1 })} <span className="cv-hint">{t(job.status)}</span>
                  </span>
                  {job.catalogId && job.catalogId !== frame.catalogImageId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={locked}
                      onClick={() => attach(job.catalogId!)}
                    >
                      {t('useVariant')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {gallery && (
            <Attach
              key={run.id + '/' + frame.id}
              host={host}
              api={api}
              busy={locked}
              onAttach={(image) => attach(image)}
            />
          )}
        </>
      )}
    </section>
  );
}
