// The Organizer's view: pick a scope, let Suggest draft a plan, review and edit it, then apply or
// undo it. Nothing changes the Library before Apply; every write goes through the server.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { OrganizerPlan, OrganizerPlanGroup } from '../shared/plan';
import { MAX_NEW_TAG_LIMIT, type OrganizerSettings } from '../shared/settings';
import { normalizeTag } from '../shared/tags';
import { organizerEn, organizerEs } from './messages';
import css from './organizer.css' with { type: 'text' };

interface ImageRow {
  id: string;
  workspaceId: string;
  prompt: string | null;
  tags: string[];
  thumbnailUrl: string | null;
}
type Mode = OrganizerPlan['mode'];
type ErrorBody = { error?: string; code?: string };
interface RuntimeSummary {
  available: boolean;
  models: { id: string; label: string; installed: boolean; recommended: boolean }[];
}

const SHOWN_IMAGES = 8;
const SHOWN_PLANS = 5;
const EDITABLE = new Set<OrganizerPlan['status']>(['pending_review', 'confirmed']);
const KNOWN_ERRORS = new Set([
  'plan_not_confirmed',
  'plan_status',
  'plan_stale',
  'too_many_images',
  'too_many_batches',
  'apply_failed',
  'newer_change',
  'no_images',
  'model_missing',
  'busy',
]);
const POLL_MS = 1000;

export default defineUi((host) => {
  host.registerMessages('en', organizerEn);
  host.registerMessages('es', organizerEs);
  const { Button, Input, Loader } = uiComponents(host);
  const t = host.t;

  class OrganizerRequestError extends Error {
    constructor(
      message: string,
      readonly code: string | null,
    ) {
      super(message);
    }
  }

  async function call<T>(path: string, body?: unknown): Promise<T> {
    const response = await host.api.fetch(
      path,
      body === undefined
        ? undefined
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
    const parsed = (await response.json().catch(() => null)) as (T & ErrorBody) | null;
    if (!response.ok)
      throw new OrganizerRequestError(parsed?.error ?? `HTTP ${response.status}`, parsed?.code ?? null);
    return parsed as T;
  }

  /** A translated text for a known error code, else the server's own message. */
  function errorText(error: unknown) {
    if (error instanceof OrganizerRequestError && error.code && KNOWN_ERRORS.has(error.code))
      return error.code === 'apply_failed'
        ? t('error.apply_failed', { detail: error.message })
        : t(`error.${error.code}`);
    return error instanceof Error ? error.message : String(error);
  }

  /** Info icon whose explanation Studio shows as a tooltip (hover or keyboard focus). */
  function Info({ text, label }: { text: string; label: string }) {
    return (
      <button type="button" className="org-info" data-tooltip={text} aria-label={label}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M12 11v5M12 8h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    );
  }

  /** Gear button that opens Settings → Extensions, where the local model is managed. */
  function SettingsButton({ label }: { label: string }) {
    return (
      <button type="button" className="org-info" data-tooltip={label} aria-label={label} onClick={() => host.openSettings()}>
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.2-1.3L14.4 3h-4l-.4 2.4a7.6 7.6 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.2 1.3l.4 2.4h4l.4-2.4a7.6 7.6 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    );
  }

  /**
   * Local tagging: whether Suggest looks at the images (only once a model is downloaded; Studio owns
   * the download, in Settings) and, while it does, the limit of new tags per image.
   */
  function LocalTaggerPanel({
    active,
    look,
    onLook,
    onReady,
  }: {
    active: boolean;
    look: boolean;
    onLook: (next: boolean) => void;
    onReady: (ready: boolean) => void;
  }) {
    const [runtime, setRuntime] = useState<RuntimeSummary | null>(null);
    const [limit, setLimit] = useState<number | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!active) return;
      const load = () => call<RuntimeSummary>('runtime').then(setRuntime, () => setRuntime(null));
      void load();
      call<OrganizerSettings>('settings').then(
        (settings) => setLimit(settings.newTagLimit),
        () => setFailed(true),
      );
      return host.events.subscribe('extensions.runtime', () => void load());
    }, [active]);
    const save = async (next: number) => {
      if (next < 0 || next > MAX_NEW_TAG_LIMIT) return;
      setLimit(next);
      const response = await host.api.fetch('settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ newTagLimit: next }),
      });
      setFailed(!response.ok);
    };
    const model = runtime?.models.find((entry) => entry.installed) ?? null;
    const state = !runtime?.available ? 'unavailable' : model ? 'ready' : 'missing';
    useEffect(() => onReady(state === 'ready'), [state]);
    // No engine build for this computer: nothing here can help, so the block stays out of the way.
    if (state === 'unavailable') return null;
    return (
      <fieldset className="org-field org-tagger" data-tagger-state={state}>
        <legend>{t('tagger.title')}</legend>
        {state === 'ready' ? (
          <label className="org-row org-switch">
            <span className="org-row-label">{t('look')}</span>
            <Info text={t('look.info', { model: model?.label ?? '' })} label={t('look')} />
            <SettingsButton label={t('tagger.manage')} />
            <input
              type="checkbox"
              role="switch"
              className="org-row-end"
              checked={look}
              onChange={(event) => onLook(event.currentTarget.checked)}
            />
          </label>
        ) : (
          <div className="org-row">
            <span className="org-row-label org-muted">{t('look')}</span>
            <Info text={t('tagger.info')} label={t('tagger.title')} />
            <Button type="button" size="sm" variant="secondary" className="org-row-end" onClick={() => host.openSettings()}>
              {t('tagger.setUp')}
            </Button>
          </div>
        )}
        {state === 'ready' && look && limit !== null ? (
          <div className="org-row">
            <span className="org-row-label" id="org-limit-label">
              {t('settings.newTagLimit')}
            </span>
            <Info
              text={limit === 0 ? t('settings.newTagLimitNone') : t('settings.newTagLimitHint', { count: limit })}
              label={t('settings.newTagLimit')}
            />
            <div className="org-stepper org-row-end" role="group" aria-labelledby="org-limit-label">
              <button
                type="button"
                aria-label={t('settings.decrease')}
                disabled={limit <= 0}
                onClick={() => void save(limit - 1)}
              >
                −
              </button>
              <output aria-live="polite">{limit}</output>
              <button
                type="button"
                aria-label={t('settings.increase')}
                disabled={limit >= MAX_NEW_TAG_LIMIT}
                onClick={() => void save(limit + 1)}
              >
                +
              </button>
            </div>
          </div>
        ) : null}
        {failed ? (
          <p className="org-hint org-error" role="alert">
            {t('settings.saveFailed')}
          </p>
        ) : null}
      </fieldset>
    );
  }

  /** "5 min ago" in Studio's language. */
  function ago(iso: string) {
    const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
    const format = new Intl.RelativeTimeFormat(host.language(), { numeric: 'auto', style: 'narrow' });
    for (const [unit, size] of [
      ['day', 86_400],
      ['hour', 3600],
      ['minute', 60],
    ] as const)
      if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return format.format(0, 'second');
  }

  function StatusDot({ status }: { status: OrganizerPlan['status'] }) {
    return <span className={`org-dot org-dot-${status}`} aria-hidden="true" />;
  }

  function Main({ active, handoff }: ExtensionViewProps) {
    const [workspaces, setWorkspaces] = useState<{ id: string; name: string }[]>([]);
    const [plans, setPlans] = useState<OrganizerPlan[]>([]);
    const [plan, setPlan] = useState<OrganizerPlan | null>(null);
    const [groups, setGroups] = useState<OrganizerPlanGroup[]>([]);
    const [excluded, setExcluded] = useState<Set<string>>(new Set());
    const [images, setImages] = useState<Map<string, ImageRow>>(new Map());
    const [mode, setMode] = useState<Mode>('unorganized');
    const [selection, setSelection] = useState<string[]>([]);
    const [scopeWorkspaces, setScopeWorkspaces] = useState<string[]>([]);
    const [guidance, setGuidance] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [allPlans, setAllPlans] = useState(false);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [look, setLook] = useState(true);
    const [lookReady, setLookReady] = useState(false);
    const [cancelling, setCancelling] = useState(false);
    const shownPlanId = useRef<string | null>(null);
    const mainRef = useRef<HTMLDivElement | null>(null);

    const showPlan = useCallback((next: OrganizerPlan | null) => {
      shownPlanId.current = next?.id ?? null;
      setCancelling(false);
      setPlan(next);
      setGroups(next ? next.groups.map((group) => ({ ...group, tags: [...group.tags] })) : []);
      setExcluded(new Set());
      setExpanded(new Set());
    }, []);

    const reload = useCallback(async () => {
      try {
        const [list, spaces] = await Promise.all([
          call<{ plans: OrganizerPlan[] }>('plans'),
          call<{ workspaces: { id: string; name: string }[] }>('workspaces'),
        ]);
        setPlans(list.plans);
        setWorkspaces(spaces.workspaces);
      } catch (reason) {
        setError(`${t('error.load')} ${errorText(reason)}`);
      }
    }, []);

    useEffect(() => {
      if (active) void reload();
    }, [active, reload]);

    // A Library action opens the view with a selection or a workspace as the scope.
    useEffect(() => {
      if (!handoff) return;
      showPlan(null);
      setError(null);
      if (handoff.imageIds?.length) {
        setSelection(handoff.imageIds);
        setMode('selection');
        setScopeWorkspaces([]);
      } else if (handoff.workspaceId) {
        setMode('unorganized');
        setScopeWorkspaces([handoff.workspaceId]);
      }
    }, [handoff?.id, showPlan]);

    // The plan's image rows: prompt, current tags and thumbnail.
    useEffect(() => {
      if (!plan) return;
      const ids = [...new Set(plan.groups.flatMap((group) => group.imageIds))].filter(
        (id) => !images.has(id),
      );
      if (ids.length === 0) return;
      call<{ images: ImageRow[] }>('images', { ids }).then(
        ({ images: rows }) =>
          setImages((current) => {
            const next = new Map(current);
            for (const row of rows) next.set(row.id, row);
            return next;
          }),
        (reason: unknown) => setError(errorText(reason)),
      );
    }, [plan?.id, plan?.updatedAt]);

    // While the local model looks at the images, follow the plan's progress.
    useEffect(() => {
      if (!active || plan?.status !== 'analyzing') return;
      const id = plan.id;
      const timer = setTimeout(() => {
        call<OrganizerPlan>(`plans/${encodeURIComponent(id)}`).then(
          (next) => {
            if (shownPlanId.current !== id) return;
            if (next.status === 'analyzing') setPlan(next);
            else {
              showPlan(next);
              void reload();
            }
          },
          () => setPlan((current) => (current ? { ...current } : current)),
        );
      }, POLL_MS);
      return () => clearTimeout(timer);
    }, [active, plan, showPlan, reload]);

    const cancel = async (planId: string) => {
      setCancelling(true);
      try {
        const next = await call<OrganizerPlan>(`plans/${encodeURIComponent(planId)}/cancel`, {});
        if (shownPlanId.current === planId) showPlan(next);
      } catch (reason) {
        setError(errorText(reason));
        setCancelling(false);
      } finally {
        void reload();
      }
    };

    const run = async (
      work: () => Promise<OrganizerPlan>,
      done?: (next: OrganizerPlan) => void,
    ) => {
      setBusy(true);
      setError(null);
      try {
        const next = await work();
        showPlan(next);
        done?.(next);
      } catch (reason) {
        setError(errorText(reason));
        // The plan may have changed (drifted images left it, a batch failed): show its new state.
        if (plan) await call<OrganizerPlan>(`plans/${encodeURIComponent(plan.id)}`).then(showPlan, () => {});
      } finally {
        setBusy(false);
        void reload();
      }
    };

    const suggest = () =>
      run(
        () =>
        call<OrganizerPlan>('plans/suggest', {
          mode,
          ...(mode === 'selection' ? { imageIds: selection } : {}),
          workspaceIds: scopeWorkspaces,
          ...(guidance.trim() ? { guidance: guidance.trim() } : {}),
          ...(look && lookReady ? { look: true } : {}),
        }),
        () => {
          // On a phone the plan sits below the scope and the plans list: bring it into view.
          if (window.matchMedia('(max-width: 760px)').matches)
            mainRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        },
      );

    /** The reviewed groups as the server takes them: left-out images removed. */
    const editedGroups = () =>
      groups.map((group) => {
        const imageIds = group.imageIds.filter((id) => !excluded.has(id));
        const imageTags = group.imageTags
          ? Object.fromEntries(Object.entries(group.imageTags).filter(([id]) => !excluded.has(id)))
          : undefined;
        return {
          ...group,
          imageIds,
          ...(imageTags ? { imageTags } : {}),
          included: group.included && imageIds.length > 0,
        };
      });

    // The plan's status line says what happened; the Library views reload.
    const afterWrite = () => host.library.changed();
    const apply = (planId: string, retry: boolean) =>
      run(
        () =>
          call<OrganizerPlan>(
            `plans/${encodeURIComponent(planId)}/confirm`,
            retry ? { apply: true } : { groups: editedGroups(), apply: true },
          ),
        afterWrite,
      );
    const undo = (planId: string) =>
      run(() => call<OrganizerPlan>(`plans/${encodeURIComponent(planId)}/undo`, {}), afterWrite);

    const editable = plan ? EDITABLE.has(plan.status) : false;
    const updateGroup = (id: string, change: Partial<OrganizerPlanGroup>) =>
      setGroups((current) => current.map((group) => (group.id === id ? { ...group, ...change } : group)));
    const toggleImage = (id: string) =>
      setExcluded((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });

    const totals = useMemo(() => {
      const included = groups.filter((group) => group.included);
      return {
        images: applyCount(groups, excluded),
        collections: new Set(included.map((group) => group.collection).filter(Boolean)).size,
        tags: new Set(
          included.flatMap((group) => [...group.tags, ...Object.values(group.imageTags ?? {}).flat()]),
        ).size,
      };
    }, [groups, excluded]);

    const newTags = useMemo(() => new Set(plan?.newTags ?? []), [plan?.newTags]);
    const workspaceName = (id: string) => workspaces.find((space) => space.id === id)?.name ?? id;

    return (
      <section className="org-ext" data-testid="organizer-ext-view">
        <style>{css}</style>
        <header className="org-head">
          <h2>{t('title')}</h2>
          <Info text={t('help')} label={t('title')} />
        </header>
        <div className="org-layout">
          <aside className="org-side">
            <fieldset className="org-field">
              <legend>{t('scope')}</legend>
              <div className="org-segments" role="radiogroup" aria-label={t('scope')}>
                {(['selection', 'unorganized', 'full'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={mode === value}
                    disabled={value === 'selection' && selection.length === 0}
                    className={mode === value ? 'is-on' : undefined}
                    onClick={() => setMode(value)}
                  >
                    {value === 'selection'
                      ? t('scope.selection', { count: selection.length })
                      : t(`scope.${value}`)}
                  </button>
                ))}
              </div>
            </fieldset>
            {mode !== 'selection' && workspaces.length > 1 ? (
              <fieldset className="org-field">
                <legend>{t('workspaces')}</legend>
                <label className="org-check">
                  <input
                    type="checkbox"
                    checked={scopeWorkspaces.length === 0}
                    onChange={() => setScopeWorkspaces([])}
                  />
                  {t('workspaces.all')}
                </label>
                {workspaces.map((space) => (
                  <label key={space.id} className="org-check">
                    <input
                      type="checkbox"
                      checked={scopeWorkspaces.includes(space.id)}
                      onChange={(event) =>
                        setScopeWorkspaces((current) =>
                          event.currentTarget.checked
                            ? [...current, space.id]
                            : current.filter((id) => id !== space.id),
                        )
                      }
                    />
                    {space.name}
                  </label>
                ))}
              </fieldset>
            ) : null}
            <label className="org-field">
              <span className="org-label">{t('guidance')}</span>
              <textarea
                value={guidance}
                maxLength={500}
                rows={2}
                placeholder={t('guidance.placeholder')}
                onChange={(event) => setGuidance(event.currentTarget.value)}
              />
            </label>
            <LocalTaggerPanel active={active} look={look} onLook={setLook} onReady={setLookReady} />
            <div className="org-row org-suggest">
              <Button type="button" disabled={busy || plan?.status === 'analyzing'} onClick={() => void suggest()}>
                {t('suggest')}
              </Button>
              <Info
                text={look && lookReady ? t('suggest.hintLook') : t('suggest.hint')}
                label={t('suggest.about')}
              />
            </div>
            <h3 className="org-label">{t('plans')}</h3>
            {plans.length === 0 ? <p className="org-hint">{t('plans.empty')}</p> : null}
            <ul className="org-plans">
              {(allPlans ? plans : plans.slice(0, SHOWN_PLANS)).map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={plan?.id === item.id ? 'is-on' : undefined}
                    onClick={() => showPlan(item)}
                  >
                    <StatusDot status={item.status} />
                    <span>
                      <strong>
                        {item.source === 'agent'
                          ? (item.agentLabel ?? t('plan.agentSource'))
                          : item.engine === 'agent'
                            ? t('plan.agentSource')
                            : item.engine === 'local'
                              ? t('plan.localSource')
                              : t('plan.suggestSource')}
                      </strong>
                      <small>
                        {t(`status.${item.status}`)} · {t('plan.meta', { images: item.totalImages })} ·{' '}
                        {ago(item.updatedAt)}
                      </small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {plans.length > SHOWN_PLANS ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="org-more"
                onClick={() => setAllPlans((current) => !current)}
              >
                {allPlans ? t('group.showLess') : t('group.showAll', { count: plans.length })}
              </Button>
            ) : null}
          </aside>

          <div className="org-main" ref={mainRef}>
            {error ? (
              <p className="org-alert" role="alert">
                {error}
              </p>
            ) : null}
            {busy && !plan ? <Loader /> : null}
            {!plan && !busy ? <p className="org-empty">{t('empty')}</p> : null}
            {plan ? (
              <>
                <div className="org-plan-head">
                  <StatusDot status={plan.status} />
                  <strong aria-live="polite">{t(`status.${plan.status}`)}</strong>
                  {plan.modelLabel ? <span>{plan.modelLabel}</span> : null}
                  <span>{t('plan.meta', { images: plan.totalImages })}</span>
                  {plan.unchangedIds.length ? (
                    <span>{t('summary.unchanged', { count: plan.unchangedIds.length })}</span>
                  ) : null}
                  {plan.skippedImageIds.length ? (
                    <span>{t('summary.skipped', { count: plan.skippedImageIds.length })}</span>
                  ) : null}
                  {groups.length ? <Info text={t('image.legend')} label={t('image.legendLabel')} /> : null}
                </div>
                {plan.truncated ? <p className="org-hint">{t('summary.truncated', { count: plan.totalImages })}</p> : null}
                {plan.status === 'analyzing' ? (
                  <Progress plan={plan} cancelling={cancelling} onCancel={() => void cancel(plan.id)} />
                ) : null}
                {groups.length === 0 && plan.status !== 'analyzing' ? (
                  <p className="org-empty">{plan.status === 'cancelled' ? t('footer.cancelled') : t('noGroups')}</p>
                ) : null}
                <ol className="org-groups">
                  {groups.map((group) => (
                    <GroupCard
                      key={group.id}
                      group={group}
                      editable={editable && !busy}
                      excluded={excluded}
                      images={images}
                      expanded={expanded.has(group.id)}
                      workspaceLabel={workspaces.length > 1 ? workspaceName(group.workspaceId) : null}
                      newTags={newTags}
                      onChange={(change) => updateGroup(group.id, change)}
                      onToggleImage={toggleImage}
                      onExpand={() =>
                        setExpanded((current) => {
                          const next = new Set(current);
                          if (next.has(group.id)) next.delete(group.id);
                          else next.add(group.id);
                          return next;
                        })
                      }
                    />
                  ))}
                </ol>
                {plan.status === 'analyzing' || (plan.status === 'cancelled' && groups.length === 0) ? null : (
                <footer className="org-footer">
                  <span>{footerText(plan, totals)}</span>
                  <div className="org-row">
                    {busy ? <Loader /> : null}
                    {plan.operationIds.length > 0 &&
                    (plan.status === 'applied' || plan.status === 'failed' || plan.status === 'partially_undone') ? (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        data-tooltip={t('undo.info')}
                        onClick={() => void undo(plan.id)}
                      >
                        {t('undo')}
                      </Button>
                    ) : null}
                    {plan.status === 'failed' && (plan.appliedBatches?.length ?? 0) > 0 ? (
                      <Button type="button" disabled={busy} onClick={() => void apply(plan.id, true)}>
                        {t('retry')}
                      </Button>
                    ) : null}
                    {editable ? (
                      <Button
                        type="button"
                        disabled={busy || totals.images === 0}
                        onClick={() => void apply(plan.id, false)}
                      >
                        {t('apply', { count: totals.images })}
                      </Button>
                    ) : null}
                  </div>
                </footer>
                )}
              </>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  /** The local model's progress on an `analyzing` plan, with Cancel. */
  function Progress({
    plan,
    cancelling,
    onCancel,
  }: {
    plan: OrganizerPlan;
    cancelling: boolean;
    onCancel: () => void;
  }) {
    const progress = plan.progress ?? { phase: 'starting' as const, done: 0, total: plan.totalImages };
    const starting = progress.phase === 'starting';
    return (
      <div className="org-progress" role="status">
        <div className="org-row">
          <span className="org-row-label">
            {starting ? t('progress.starting') : t('progress.looking')}
          </span>
          {starting ? <Info text={t('progress.startingInfo')} label={t('progress.starting')} /> : null}
          <span className="org-count">{t('progress.count', { done: progress.done, total: progress.total })}</span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="org-row-end"
            disabled={cancelling}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
        </div>
        <progress
          className="org-bar"
          max={progress.total || 1}
          value={starting ? undefined : progress.done}
          aria-label={t('progress.looking')}
        />
      </div>
    );
  }

  function GroupCard({
    group,
    editable,
    excluded,
    images,
    expanded,
    workspaceLabel,
    newTags,
    onChange,
    onToggleImage,
    onExpand,
  }: {
    group: OrganizerPlanGroup;
    editable: boolean;
    excluded: Set<string>;
    images: Map<string, ImageRow>;
    expanded: boolean;
    workspaceLabel: string | null;
    newTags: Set<string>;
    onChange: (change: Partial<OrganizerPlanGroup>) => void;
    onToggleImage: (id: string) => void;
    onExpand: () => void;
  }) {
    const [draftTag, setDraftTag] = useState('');
    const [tagError, setTagError] = useState(false);
    const shown = expanded ? group.imageIds : group.imageIds.slice(0, SHOWN_IMAGES);
    const kept = group.imageIds.filter((id) => !excluded.has(id)).length;
    const addTag = () => {
      try {
        const tag = normalizeTag(draftTag);
        if (!group.tags.includes(tag)) onChange({ tags: [...group.tags, tag] });
        setDraftTag('');
        setTagError(false);
      } catch {
        setTagError(true);
      }
    };
    return (
      <li className={`org-group${group.included ? '' : ' is-off'}`}>
        <div className="org-group-head">
          <label className="org-check">
            <input
              type="checkbox"
              checked={group.included}
              disabled={!editable}
              aria-label={t('group.include')}
              onChange={(event) => onChange({ included: event.currentTarget.checked })}
            />
          </label>
          <Input
            className="org-collection"
            value={group.collection}
            disabled={!editable || !group.included}
            maxLength={80}
            aria-label={t('group.collection')}
            placeholder={t('group.collectionPlaceholder')}
            onChange={(event) => onChange({ collection: event.currentTarget.value })}
          />
          <span className="org-count">{t('group.images', { count: kept })}</span>
          {workspaceLabel ? <span className="org-count">{workspaceLabel}</span> : null}
        </div>
        {group.reason ? <p className="org-hint">{group.reason}</p> : null}
        <div className="org-tags">
          {group.tags.map((tag) => (
            <span
              key={tag}
              className={newTags.has(tag) ? 'org-chip is-new' : 'org-chip'}
              data-tooltip={newTags.has(tag) ? t('tag.new') : undefined}
            >
              {tag}
              {editable && group.included ? (
                <button
                  type="button"
                  aria-label={t('group.removeTag', { tag })}
                  onClick={() => onChange({ tags: group.tags.filter((item) => item !== tag) })}
                >
                  ×
                </button>
              ) : null}
            </span>
          ))}
          {editable && group.included ? (
            <form
              className="org-add-tag"
              onSubmit={(event) => {
                event.preventDefault();
                addTag();
              }}
            >
              <input
                value={draftTag}
                aria-label={t('group.addTag')}
                aria-invalid={tagError || undefined}
                placeholder={t('group.tagPlaceholder')}
                onChange={(event) => {
                  setDraftTag(event.currentTarget.value);
                  setTagError(false);
                }}
              />
            </form>
          ) : null}
          {tagError ? <span className="org-alert-inline">{t('error.invalidTag')}</span> : null}
        </div>
        <ul className="org-images">
          {shown.map((id) => {
            const row = images.get(id);
            const out = excluded.has(id);
            const own = group.imageTags?.[id] ?? [];
            return (
              <li key={id} className={out ? 'is-out' : undefined}>
                <button
                  type="button"
                  className="org-thumb"
                  disabled={!editable || !group.included}
                  aria-pressed={!out}
                  aria-label={out ? t('group.includeImage') : t('group.excludeImage')}
                  data-tooltip={out ? t('group.includeImage') : t('group.excludeImage')}
                  onClick={() => onToggleImage(id)}
                >
                  {row?.thumbnailUrl ? <img src={host.library.thumbnail(row.thumbnailUrl, 96)} alt="" /> : null}
                </button>
                <div className="org-image-text">
                  {out ? (
                    <em>{t('image.excluded')}</em>
                  ) : own.length ? (
                    <span className="org-image-tags">
                      {own.map((tag) => (
                        <span
                          key={tag}
                          className={newTags.has(tag) ? 'org-mini is-new' : 'org-mini'}
                          data-tooltip={newTags.has(tag) ? t('tag.new') : undefined}
                        >
                          {tag}
                        </span>
                      ))}
                    </span>
                  ) : group.tags.length ? null : (
                    <em>{t('image.noTags')}</em>
                  )}
                  {row?.prompt ? <small>{row.prompt}</small> : null}
                </div>
              </li>
            );
          })}
        </ul>
        {group.imageIds.length > SHOWN_IMAGES ? (
          <Button type="button" variant="ghost" size="sm" onClick={onExpand}>
            {expanded ? t('group.showLess') : t('group.showAll', { count: group.imageIds.length })}
          </Button>
        ) : null}
      </li>
    );
  }

  function applyCount(groups: OrganizerPlanGroup[], excluded: Set<string>) {
    return new Set(
      groups
        .filter((group) => group.included)
        .flatMap((group) => group.imageIds.filter((id) => !excluded.has(id))),
    ).size;
  }

  function footerText(plan: OrganizerPlan, totals: { images: number; collections: number; tags: number }) {
    if (plan.status === 'failed' && plan.error === 'interrupted_apply') return t('footer.interruptedApply');
    if (plan.status === 'failed' && plan.error === 'interrupted_analysis')
      return t('footer.interruptedAnalysis');
    if (plan.status === 'failed' && plan.error === 'model_missing') return t('error.model_missing');
    if (plan.status === 'cancelled') return t('footer.cancelled');
    if (plan.status === 'failed') return plan.error ?? t('status.failed');
    if (plan.status === 'applied') return t('footer.applied', { count: plan.operationIds.length });
    if (plan.status === 'undone') return t('footer.undone');
    if (plan.status === 'partially_undone')
      return t('footer.partiallyUndone', { count: plan.undoMissingOperationIds?.length ?? 0 });
    return t('footer.ready', totals);
  }

  return { views: { main: Main } };
});
