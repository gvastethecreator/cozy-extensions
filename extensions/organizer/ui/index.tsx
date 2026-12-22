// The Organizer's view: pick a scope, let Suggest draft a plan, review and edit it, then apply or
// undo it. Nothing changes the Library before Apply; every write goes through the server.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { OrganizerPlan, OrganizerPlanGroup } from '../shared/plan';
import { MAX_NEW_TAG_LIMIT, MAX_VOCABULARY, type OrganizerSettings } from '../shared/settings';
import { normalizeTag } from '../shared/tags';
import { organizerEn, organizerEs } from './messages';
import { Dot, EmptyState, Icon, IconAction, Info, Notice, Progress as Bar, Segments, ViewHeader, viewCss, type Tone } from '../../shared/view';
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
const TONES: Record<OrganizerPlan['status'], Tone> = {
  analyzing: 'busy',
  applying: 'busy',
  pending_review: 'ready',
  confirmed: 'ready',
  applied: 'good',
  undone: 'off',
  cancelled: 'off',
  partially_undone: 'bad',
  failed: 'bad',
};

export default defineUi((host) => {
  host.registerMessages('en', organizerEn);
  host.registerMessages('es', organizerEs);
  const { Button, Input, Loader, icons } = uiComponents(host);
  const t = host.t;

  /** "1 image", "3 images": the count with the plural form of Studio's language. */
  function counted(kind: 'images' | 'collections' | 'tags' | 'review', count: number) {
    const form = new Intl.PluralRules(host.language()).select(count) === 'one' ? 'one' : 'other';
    return t(`count.${kind}.${form}`, { count });
  }

  /**
   * Opens and closes its content with a height and fade transition. The content stays mounted, so
   * it can animate out; while closed it is hidden from pointer, keyboard and screen readers.
   */
  function Reveal({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
    return (
      <div className={className ? `org-reveal ${className}` : 'org-reveal'} data-open={open} aria-hidden={!open}>
        <div className="org-reveal-inner">{children}</div>
      </div>
    );
  }

  class OrganizerRequestError extends Error {
    constructor(
      message: string,
      readonly code: string | null,
    ) {
      super(message);
    }
  }

  async function call<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
    const response = await host.api.fetch(
      path,
      body === undefined
        ? undefined
        : { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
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

  /** Keep selected ids removable even after their source disappears or the search changes. */
  function VocabularyPicker({
    selected, saving, change,
  }: {
    selected: string[];
    saving: boolean;
    change: (ids: string[]) => void;
  }) {
    type List = { id: string; title: string };
    const [query, setQuery] = useState('');
    const [lists, setLists] = useState<List[] | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      let live = true;
      const timer = setTimeout(() => {
        call<{ wildcardLists: List[] }>(`settings?wildcardQuery=${encodeURIComponent(query)}`).then(
          (result) => { if (live) setLists(result.wildcardLists); },
          () => { if (live) setFailed(true); },
        );
      }, 200);
      return () => { live = false; clearTimeout(timer); };
    }, [query]);
    const matches = new Map(lists?.map((list) => [list.id, list.title]));
    const ids = [...new Set([...selected, ...matches.keys()])];
    return (
      <div className="org-field org-vocabulary">
        <p className="org-hint">{t('settings.listsHint', { count: MAX_VOCABULARY })}</p>
        <Input
          type="search"
          aria-label={t('settings.findLists')}
          placeholder={t('settings.findLists')}
          value={query}
          maxLength={200}
          onChange={(event) => {
            setLists(null);
            setFailed(false);
            setQuery(event.currentTarget.value);
          }}
        />
        <div className="org-list-options">
          {ids.map((id) => (
            <label key={id} className="org-check">
              <input
                type="checkbox"
                checked={selected.includes(id)}
                aria-disabled={saving}
                disabled={!selected.includes(id) && selected.length >= MAX_VOCABULARY}
                onChange={(event) => {
                  if (!saving) change(event.currentTarget.checked ? [...selected, id] : selected.filter((key) => key !== id));
                }}
              />
              <span>{matches.get(id)} <small>{id}</small></span>
            </label>
          ))}
        </div>
        {failed ? <p className="org-hint org-error" role="alert">{t('settings.listsFailed')}</p>
          : !lists || !lists.length ? (
            <p className="org-hint" role="status">{t(lists ? 'settings.noLists' : 'settings.loadingLists')}</p>
          ) : null}
      </div>
    );
  }

  function LocalTaggerPanel({
    active,
    look,
    onLook,
    onReady,
    onSaving,
  }: {
    active: boolean;
    look: boolean;
    onLook: (next: boolean) => void;
    onReady: (ready: boolean) => void;
    onSaving: (saving: boolean) => void;
  }) {
    const [runtime, setRuntime] = useState<RuntimeSummary | null>(null);
    const [settings, setSettings] = useState<OrganizerSettings | null>(null);
    const limit = settings?.newTagLimit ?? null;
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!active) return;
      const load = () => call<RuntimeSummary>('vision-status').then(setRuntime, () => setRuntime(null));
      void load();
      let live = true;
      call<OrganizerSettings>('settings').then(
        (value) => { if (live) setSettings(value); },
        () => { if (live) setFailed(true); },
      );
      const unsubscribe = host.events.subscribe('extensions.runtime', () => void load());
      return () => { live = false; unsubscribe(); };
    }, [active]);
    const save = async (patch: Partial<OrganizerSettings>) => {
      if (saving) return;
      setSaving(true);
      onSaving(true);
      try {
        setSettings(await call<OrganizerSettings>('settings', patch, 'PUT'));
        setFailed(false);
      } catch {
        setFailed(true);
      } finally {
        setSaving(false);
        onSaving(false);
      }
    };
    const model = runtime?.models.find((entry) => entry.installed) ?? null;
    const state = !runtime?.available ? 'unavailable' : model ? 'ready' : 'missing';
    useEffect(() => onReady(state === 'ready'), [state]);
    // No engine build for this computer: nothing here can help, so the block stays out of the way.
    if (state === 'unavailable') return null;
    return (
      <fieldset className="org-field org-tagger" data-tagger-state={state}>
        <legend className="org-sr">{t('tagger.title')}</legend>
        {state === 'ready' ? (
          <label className="org-row org-switch">
            <span className="org-row-label">{t('look')}</span>
            <Info text={t('look.info', { model: model?.label ?? '' })} label={t('look')} />
            <IconAction icon="settings" label={t('tagger.manage')} onClick={() => host.openSettings()} />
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
        <Reveal open={state === 'ready' && look && limit !== null}>
          <div className="org-row">
            <span className="org-row-label" id="org-limit-label">
              {t('settings.newTagLimit')}
            </span>
            <Info
              text={limit === 0 ? t('settings.newTagLimitNone') : t('settings.newTagLimitHint', { count: limit ?? 0 })}
              label={t('settings.newTagLimit')}
            />
            <div className="org-stepper org-row-end" role="group" aria-labelledby="org-limit-label">
              <button
                type="button"
                aria-label={t('settings.decrease')}
                disabled={saving || (limit ?? 0) <= 0}
                onClick={() => void save({ newTagLimit: (limit ?? 0) - 1 })}
              >
                <Icon name="minus" size={14} />
              </button>
              <output aria-live="polite">{limit ?? 0}</output>
              <button
                type="button"
                aria-label={t('settings.increase')}
                disabled={saving || (limit ?? 0) >= MAX_NEW_TAG_LIMIT}
                onClick={() => void save({ newTagLimit: (limit ?? 0) + 1 })}
              >
                <Icon name="plus" size={14} />
              </button>
            </div>
          </div>
          <label className="org-row org-switch">
            <span>{t('settings.useLists')}</span>
            <input
              type="checkbox"
              role="switch"
              className="org-row-end"
              checked={settings?.useWildcardLists ?? false}
              aria-disabled={saving}
              onChange={(event) => void save({ useWildcardLists: event.currentTarget.checked })}
            />
          </label>
          {active && look && settings?.useWildcardLists && (settings.newTagLimit === 0 ? (
            <p className="org-hint">{t('settings.listsPaused')}</p>
          ) : (
            <VocabularyPicker selected={settings.wildcardListIds} saving={saving} change={(ids) => void save({ wildcardListIds: ids })} />
          ))}
        </Reveal>
        {failed ? (
          <p className="org-hint org-error" role="alert">
            {t('settings.saveFailed')}
          </p>
        ) : null}
      </fieldset>
    );
  }

  type ViewError = { text: string; code: string | null };
  const viewError = (error: unknown): ViewError => ({
    text: errorText(error),
    code: error instanceof OrganizerRequestError ? error.code : null,
  });

  const openSettings = () => (
    <Button type="button" size="sm" variant="secondary" onClick={() => host.openSettings()}>
      <Icon name="settings" size={14} />
      {t('openSettings')}
    </Button>
  );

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
    return <Dot tone={TONES[status]} />;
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
    const [operation, setOperation] = useState<
      | { kind: 'idle' }
      | { kind: 'suggesting' }
      | { kind: 'applying'; planId: string }
      | { kind: 'undoing'; planId: string }
    >({ kind: 'idle' });
    // One operation at a time: the kind says what is running and for which plan, so the header
    // never calls an apply "Analyzing" and a settlement lands only on its own plan.
    const busy = operation.kind !== 'idle';
    const [error, setError] = useState<ViewError | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [allPlans, setAllPlans] = useState(false);
    const [expanded, setExpanded] = useState<Set<string>>(new Set());
    const [look, setLook] = useState(true);
    const [lookReady, setLookReady] = useState(false);
    const [savingSettings, setSavingSettings] = useState(false);
    const shownPlanId = useRef<string | null>(null);
    const mainRef = useRef<HTMLDivElement | null>(null);
    // The last error stays in the alert while it closes.
    const lastError = useRef<ViewError | null>(null);

    const showPlan = useCallback((next: OrganizerPlan | null) => {
      shownPlanId.current = next?.id ?? null;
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
        setError((current) => (current?.code === 'load' ? null : current));
      } catch {
        setError({ text: t('error.load'), code: 'load' });
      } finally {
        setLoaded(true);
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
        (reason: unknown) => setError(viewError(reason)),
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

    // Cancel stays out of the operation union: it is not gated by busy, so sharing the state
    // would release the buttons of an Apply or Undo still in flight when the cancel settles.
    const [cancellingId, setCancellingId] = useState<string | null>(null);
    const cancel = async (planId: string) => {
      setCancellingId(planId);
      try {
        const next = await call<OrganizerPlan>(`plans/${encodeURIComponent(planId)}/cancel`, {});
        if (shownPlanId.current === planId) showPlan(next);
      } catch (reason) {
        setError(viewError(reason));
      } finally {
        setCancellingId(null);
        void reload();
      }
    };

    const run = async (
      work: () => Promise<OrganizerPlan>,
      done: ((next: OrganizerPlan) => void) | undefined,
      op: { kind: 'suggesting' } | { kind: 'applying'; planId: string } | { kind: 'undoing'; planId: string },
    ) => {
      setOperation(op);
      setError(null);
      // A write settles on its own plan only: opening another plan meanwhile must not be
      // overwritten by the answer of the one the operation belongs to.
      const guard = 'planId' in op ? op.planId : null;
      const settle = (next: OrganizerPlan) => {
        if (guard === null || shownPlanId.current === guard) showPlan(next);
      };
      try {
        const next = await work();
        settle(next);
        done?.(next);
      } catch (reason) {
        setError(viewError(reason));
        // The plan may have changed (drifted images left it, a batch failed): show its new state,
        // but only while it is still the plan on screen — never over one the user opened since.
        const failedId = plan?.id;
        if (failedId)
          await call<OrganizerPlan>(`plans/${encodeURIComponent(failedId)}`).then((next) => {
            if (shownPlanId.current === failedId) showPlan(next);
          }, () => {});
      } finally {
        setOperation({ kind: 'idle' });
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
        revealPlan,
        { kind: 'suggesting' },
      );

    /** In a narrow view the plan sits below the scope and the plans list: bring it into view. */
    function revealPlan() {
      const main = mainRef.current;
      const side = main?.previousElementSibling;
      if (!main || !(side instanceof HTMLElement) || main.offsetLeft > side.offsetLeft) return;
      const still =
        document.documentElement.dataset.motion === 'reduced' ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() =>
        main.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' }),
      );
    }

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
        { kind: 'applying', planId },
      );
    const undo = (planId: string) =>
      run(
        () => call<OrganizerPlan>(`plans/${encodeURIComponent(planId)}/undo`, {}),
        afterWrite,
        { kind: 'undoing', planId },
      );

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

    const sourceLabel = (item: OrganizerPlan) =>
      item.source === 'agent'
        ? (item.agentLabel ?? t('plan.agentSource'))
        : item.engine === 'agent'
          ? t('plan.agentSource')
          : item.engine === 'local'
            ? t('plan.localSource')
            : t('plan.suggestSource');
    const planRow = (item: OrganizerPlan) => (
      <li key={item.id}>
        <button
          type="button"
          aria-current={plan?.id === item.id ? 'true' : undefined}
          onClick={() => {
            showPlan(item);
            revealPlan();
          }}
        >
          <StatusDot status={item.status} />
          <span>
            <strong>{t(`status.${item.status}`)}</strong>
            <small>
              {sourceLabel(item)} · {counted('images', item.totalImages)} · {ago(item.updatedAt)}
            </small>
          </span>
        </button>
      </li>
    );
    const scopes = (['selection', 'unorganized', 'full'] as const).filter(
      (value) => value !== 'selection' || selection.length > 0,
    );
    if (error) lastError.current = error;

    const analyzing = plans.find((item) => TONES[item.status] === 'busy');
    const review = plans.filter((item) => EDITABLE.has(item.status)).length;
    const operationState =
      operation.kind === 'suggesting'
        ? t('state.planning')
        : operation.kind === 'applying'
          ? t('status.applying')
          : operation.kind === 'undoing'
            ? t('state.undoing')
            : t('status.analyzing');
    const [tone, state]: [Tone, string] = busy || analyzing || cancellingId
      ? [
          'busy',
          cancellingId
            ? t('state.cancelling')
            : analyzing
              ? t(`status.${analyzing.status}`)
              : operationState,
        ]
      : error?.code === 'load'
        ? ['bad', t('state.offline')]
        : !loaded
          ? ['busy', t('state.loading')]
          : review ? ['ready', counted('review', review)] : ['off', t('state.idle')];
    const fix = !error ? null
      : error.code === 'load' ? (
        <Button type="button" size="sm" variant="secondary" onClick={() => void reload()}>
          <icons.refresh size={14} />
          {t('retryLoad')}
        </Button>
      ) : error.code === 'model_missing' ? openSettings()
      : error.code === 'busy' && analyzing ? (
        <Button type="button" size="sm" variant="secondary" onClick={() => { setError(null); showPlan(analyzing); }}>
          {t('showPlan')}
        </Button>
      ) : null;

    return (
      <section className="cv org-ext" data-testid="organizer-ext-view">
        <style>{viewCss + css}</style>
        <ViewHeader icon={<icons.tags size={18} />} title={t('title')} info={t('help')} tone={tone} state={state}
          badge={
            <span className="org-beta" data-tooltip={t('beta.hint')}>
              {t('beta')}
              <span className="org-sr">{t('beta.hint')}</span>
            </span>
          } />
        <div className="org-layout">
          <aside className="org-side">
            <div className="org-card">
              <header className="org-card-head">
                <h3>{t('setup.title')}</h3>
              </header>
              <div className="org-card-body">
                <div className="org-field">
                  <span className="org-label">{t('scope')}</span>
                  <Segments
                    label={t('scope')}
                    value={mode}
                    options={scopes.map((value) => ({
                      value,
                      label: t(`scope.${value}`, { count: selection.length }),
                    }))}
                    onChange={setMode}
                  />
                </div>
                <Reveal open={mode !== 'selection' && workspaces.length > 1}>
                  <fieldset className="org-field">
                    <legend>{t('workspaces')}</legend>
                    <div className="org-spaces">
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
                        <span>{space.name}</span>
                      </label>
                    ))}
                    </div>
                  </fieldset>
                </Reveal>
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
                <LocalTaggerPanel active={active} look={look} onLook={setLook} onReady={setLookReady} onSaving={setSavingSettings} />
              </div>
              <footer className="org-card-foot">
                <Button
                  type="button"
                  className="org-suggest"
                  variant={editable && groups.length ? 'secondary' : 'default'}
                  disabled={busy || savingSettings || plan?.status === 'analyzing'}
                  data-tooltip={look && lookReady ? t('suggest.hintLook') : t('suggest.hint')}
                  onClick={() => void suggest()}
                >
                  <icons.sparkles size={16} />
                  {t('suggest')}
                </Button>
              </footer>
            </div>
            {plans.length ? (
              <div className="org-card">
                <header className="org-card-head">
                  <h3>{t('plans')}</h3>
                  <span className="org-count">{plans.length}</span>
                </header>
                <ul className="org-plans">{plans.slice(0, SHOWN_PLANS).map(planRow)}</ul>
                {plans.length > SHOWN_PLANS ? (
                  <>
                    <Reveal open={allPlans}>
                      <ul className="org-plans">{plans.slice(SHOWN_PLANS).map(planRow)}</ul>
                    </Reveal>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="org-more"
                      aria-expanded={allPlans}
                      onClick={() => setAllPlans((current) => !current)}
                    >
                      {allPlans ? t('group.showLess') : t('group.showAll', { count: plans.length })}
                    </Button>
                  </>
                ) : null}
              </div>
            ) : null}
          </aside>

          <div className="org-card org-main" ref={mainRef}>
            <Reveal open={Boolean(error)}>
              <div className="org-error-slot">
                <Notice action={fix}>{lastError.current?.text}</Notice>
              </div>
            </Reveal>
            {busy && !plan ? (
              <div className="org-placeholder">
                <Loader label={operationState} />
                <p>{operationState}</p>
              </div>
            ) : null}
            {!plan && !busy ? (
              <EmptyState icon={<icons.tags size={22} />} title={t('empty.title')} text={t('empty')} />
            ) : null}
            {plan ? (
              <div className="org-plan" key={plan.id}>
                <header className="org-card-head org-plan-head">
                  <StatusDot status={plan.status} />
                  <h3 aria-live="polite">{t(`status.${plan.status}`)}</h3>
                  {plan.modelLabel ? <span>{plan.modelLabel}</span> : null}
                  <span>{counted('images', plan.totalImages)}</span>
                  {plan.unchangedIds.length ? (
                    <span>{t('summary.unchanged', { count: plan.unchangedIds.length })}</span>
                  ) : null}
                  {plan.skippedImageIds.length ? (
                    <span>{t('summary.skipped', { count: plan.skippedImageIds.length })}</span>
                  ) : null}
                  {groups.length ? <Info text={t('image.legend')} label={t('image.legendLabel')} /> : null}
                </header>
                {plan.truncated ? <p className="org-hint">{t('summary.truncated', { count: plan.totalImages })}</p> : null}
                <Reveal open={plan.status === 'analyzing'}>
                  <Progress
                    plan={plan}
                    cancelling={cancellingId === plan.id}
                    onCancel={() => void cancel(plan.id)}
                  />
                </Reveal>
                {groups.length === 0 && plan.status === 'failed' ? (
                  <div className="org-error-slot">
                    <Notice action={plan.error === 'model_missing' ? openSettings() : undefined}>
                      {footerText(plan, totals)}
                    </Notice>
                  </div>
                ) : groups.length === 0 && plan.status !== 'analyzing' ? (
                  plan.status === 'cancelled' ? (
                    <EmptyState icon={<Icon name="close" size={22} />} title={t('status.cancelled')} text={t('nothingChanged')} />
                  ) : (
                    <EmptyState icon={<icons.check size={22} />} title={t('noGroups')} text={t('noGroups.info')} />
                  )
                ) : null}
                {groups.length ? (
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
                ) : null}
                {plan.status === 'analyzing' || (groups.length === 0 && plan.operationIds.length === 0) ? null : (
                  <footer className="org-footer" data-failed={plan.status === 'failed'}>
                    <span>
                      {plan.status === 'failed' ? <icons.alert size={16} /> : null}
                      {footerText(plan, totals)}
                    </span>
                    <div className="org-actions">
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
                          <icons.refresh size={16} />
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
                          <icons.check size={16} />
                          {t('apply', { images: counted('images', totals.images) })}
                        </Button>
                      ) : null}
                    </div>
                  </footer>
                )}
              </div>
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
        {starting ? (
          <div className="cv-progress org-starting" role="progressbar" aria-label={t('progress.starting')}>
            <span />
          </div>
        ) : (
          <Bar label={t('progress.looking')} done={progress.done} total={progress.total} />
        )}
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
    const imageRow = (id: string) => {
            const row = images.get(id);
            const out = excluded.has(id);
            const own = group.imageTags?.[id] ?? [];
            return (
              <li key={id} data-out={out}>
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
    };
    return (
      <li className="org-group" data-off={!group.included}>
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
          <span className="org-count">{counted('images', kept)}</span>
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
                  <Icon name="close" size={12} />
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
        <ul className="org-images">{group.imageIds.slice(0, SHOWN_IMAGES).map(imageRow)}</ul>
        {group.imageIds.length > SHOWN_IMAGES ? (
          <Reveal open={expanded}>
            <ul className="org-images">{group.imageIds.slice(SHOWN_IMAGES).map(imageRow)}</ul>
          </Reveal>
        ) : null}
        {group.imageIds.length > SHOWN_IMAGES ? (
          <Button type="button" variant="ghost" size="sm" className="org-more" aria-expanded={expanded} onClick={onExpand}>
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
    return t('footer.ready', {
      images: counted('images', totals.images),
      collections: counted('collections', totals.collections),
      tags: counted('tags', totals.tags),
    });
  }

  return { views: { main: Main } };
});
