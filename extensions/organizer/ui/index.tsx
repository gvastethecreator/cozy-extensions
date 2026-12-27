// The Organizer's view. It opens with a plan already made for the untidy images of the workspace
// on screen: one card per collection. Nothing changes the Library before the main button, and
// every run can be undone. All writes go through the server.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { MAX_ORGANIZER_IMAGES, type OrganizerPlan, type OrganizerPlanGroup } from '../shared/plan';
import { Dot, EmptyState, Icon, IconAction, Info, Notice, Popover, Progress, viewCss, type Tone } from '../../shared/view';
import { addressWorkspace, onAddressChange } from '../../shared/workspace';
import { codeOf, organizerApi, type ImageRow, type LookStatus, type Space } from './api';
import { groupDialog, tagUses } from './GroupDialog';
import { organizerEn, organizerEs } from './messages';
import { planSettings } from './PlanSettings';
import css from './organizer.css' with { type: 'text' };

/** Thumbnails of a card: four, or three and how many more there are. */
const CARD_IMAGES = 4;
const CARD_TAGS = 3;
const REST_IMAGES = 6;
const POLL_MS = 1000;
const REVIEW = new Set<OrganizerPlan['status']>(['pending_review', 'confirmed']);
const RUNNING = new Set<OrganizerPlan['status']>(['analyzing', 'applying']);
const KNOWN_ERRORS = new Set([
  'plan_status',
  'apply_failed',
  'too_many_images',
  'too_many_batches',
  'newer_change',
  'model_missing',
  'busy',
]);
const TONES: Partial<Record<OrganizerPlan['status'], Tone>> = {
  pending_review: 'ready',
  confirmed: 'ready',
  applying: 'busy',
  applied: 'good',
  partially_undone: 'bad',
  failed: 'bad',
};

/** What a plan is made for. Changing any of it prepares a new one. */
interface Query {
  scope: { kind: 'workspace'; id: string } | { kind: 'all' } | { kind: 'selection'; ids: string[] };
  /** Also the images that already have tags or a collection. */
  everything: boolean;
  guidance: string;
  look: boolean;
}
type Message = { tone: 'error' | 'warning' | 'note'; text: string; retry?: () => void };

/** Images of the plan that were written, by a run that stopped halfway. */
const writtenImages = (plan: OrganizerPlan) =>
  new Set((plan.appliedBatches ?? []).map((unit) => unit.slice(unit.lastIndexOf('|') + 1)));

const wroteSomething = (plan: OrganizerPlan) => plan.operationIds.length > 0;
const stopped = (plan: OrganizerPlan) =>
  plan.status === 'failed' && !!plan.confirmedAt && plan.groups.length > 0;

export default defineUi((host) => {
  host.registerMessages('en', organizerEn);
  host.registerMessages('es', organizerEs);
  const { Button, Loader, icons } = uiComponents(host);
  const t = host.t;
  const call = organizerApi(host);
  /** "1 image", "3 images": the text of `key` with the plural form of Studio's language. */
  const counted = (key: string, count: number) => {
    const form = new Intl.PluralRules(host.language()).select(count) === 'one' ? 'one' : 'other';
    return t(`${key}.${form}`, { count });
  };
  const PlanSettings = planSettings(host, call, counted);
  const GroupDialog = groupDialog(host, counted);

  const errorText = (error: unknown) => {
    const code = codeOf(error);
    if (code && KNOWN_ERRORS.has(code)) return t(`error.${code}`);
    return t('error.nothingWritten', { detail: error instanceof Error ? error.message : String(error) });
  };

  /** "5 min ago" in Studio's language. */
  function ago(iso: string) {
    const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
    const format = new Intl.RelativeTimeFormat(host.language(), { numeric: 'auto', style: 'short' });
    for (const [unit, size] of [
      ['day', 86_400],
      ['hour', 3600],
      ['minute', 60],
    ] as const)
      if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return format.format(0, 'second');
  }

  const duration = (seconds: number) => {
    const [value, unit] = seconds < 90 ? [Math.max(5, Math.ceil(seconds / 5) * 5), 'second'] : [Math.round(seconds / 60), 'minute'];
    return new Intl.NumberFormat(host.language(), { style: 'unit', unit: unit as string, unitDisplay: 'short' }).format(value as number);
  };

  function Thumb({ row, className }: { row: ImageRow | undefined; className?: string }) {
    if (!row?.thumbnailUrl) return <span className={`org-blank ${className ?? ''}`} />;
    return (
      <img
        src={host.library.thumbnail(row.thumbnailUrl, 320)}
        alt=""
        className={className}
        loading="lazy"
        decoding="async"
      />
    );
  }

  /** A line of state with its actions, once a plan is more than a proposal. */
  function ResultBar({
    tone,
    icon,
    title,
    text,
    children,
  }: {
    tone: 'good' | 'off' | 'bad';
    icon: ReactNode;
    title: string;
    text: string;
    children?: ReactNode;
  }) {
    return (
      <header className="org-result" data-tone={tone}>
        <span className="cv-well" aria-hidden="true">
          {icon}
        </span>
        <div tabIndex={-1} role="status">
          <h2>{title}</h2>
          <p className="cv-hint">{text}</p>
        </div>
        <div className="org-actions">{children}</div>
      </header>
    );
  }

  function GroupCard({
    group,
    imageIds,
    rows,
    place,
    editable,
    done,
    onRename,
    onInclude,
    onOpen,
    index,
  }: {
    group: OrganizerPlanGroup;
    imageIds: string[];
    rows: Map<string, ImageRow>;
    /** The workspace's name, when the plan covers several. */
    place: string | null;
    editable: boolean;
    done: boolean;
    onRename: (name: string) => void;
    onInclude: (included: boolean) => void;
    onOpen: () => void;
    index: number;
  }) {
    const before = useRef(group.collection);
    const name = group.collection || t('card.noName');
    const shown = imageIds.length > CARD_IMAGES ? imageIds.slice(0, CARD_IMAGES - 1) : imageIds;
    const uses = tagUses(group, imageIds);
    const more = uses.slice(CARD_TAGS);
    return (
      <article
        className="org-card"
        data-out={!group.included || !imageIds.length || undefined}
        aria-label={name}
        style={{ '--org-index': Math.min(index, 8) } as CSSProperties}
      >
        <div className="org-head">
          {editable ? (
            <span className="org-name" data-value={group.collection || t('card.noName')} data-tooltip={t('card.rename')}>
              <input
                value={group.collection}
                size={1}
                maxLength={80}
                aria-label={t('card.name')}
                placeholder={t('card.noName')}
                onFocus={() => {
                  before.current = group.collection;
                }}
                onChange={(event) => onRename(event.currentTarget.value)}
                onBlur={() => {
                  // A group needs a name or a tag: without tags, the name it had comes back.
                  if (!group.collection.trim() && !uses.length) onRename(before.current);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    onRename(before.current);
                    requestAnimationFrame(() => (event.target as HTMLElement).blur());
                  }
                }}
              />
            </span>
          ) : (
            <strong className="org-title">{name}</strong>
          )}
          <span className="org-count">{imageIds.length}</span>
          {place ? <span className="org-place">{place}</span> : null}
          {done ? (
            <span className="org-ok" aria-hidden="true">
              <Icon name="check" size={18} />
            </span>
          ) : editable ? (
            <label className="org-include">
              <input
                type="checkbox"
                checked={group.included && imageIds.length > 0}
                disabled={!imageIds.length}
                aria-label={t('card.include', { name })}
                onChange={(event) => onInclude(event.currentTarget.checked)}
              />
            </label>
          ) : null}
        </div>
        <button type="button" className="org-details" aria-label={t(editable ? 'card.edit' : 'card.open', { name })} onClick={onOpen}>
          <span className="org-mosaic">
            {shown.map((id) => (
              <Thumb key={id} row={rows.get(id)} />
            ))}
            {imageIds.length > shown.length ? <span className="org-plus">+{imageIds.length - shown.length}</span> : null}
          </span>
          <span className="org-tags">
            {uses.slice(0, CARD_TAGS).map(([tag, count]) => (
              <span key={tag} className="org-tag" data-tooltip={t('card.tagUses', { tag, images: counted('count.images', count) })}>
                {tag}
              </span>
            ))}
            {more.length ? (
              <span className="org-tag" data-tooltip={more.map(([tag]) => tag).join(', ')}>
                +{more.length}
              </span>
            ) : null}
            {editable ? <span className="org-edit">{t('card.editLabel')} <Icon name="right" size={14} /></span> : null}
          </span>
        </button>
      </article>
    );
  }

  /** Cards in the place the plan will take. */
  const Skeleton = () => (
    <div className="org-grid" aria-hidden="true">
      {Array.from({ length: 6 }, (_, card) => (
        <div key={card} className="org-card">
          <div className="org-head">
            <span className="cv-skeleton" style={{ width: 120 + ((card * 37) % 70), height: 14 }} />
          </div>
          <div className="org-mosaic">
            {Array.from({ length: CARD_IMAGES }, (_, cell) => (
              <span key={cell} className="cv-skeleton" />
            ))}
          </div>
          <div className="org-tags">
            <span className="cv-skeleton" style={{ width: 76, height: 24, borderRadius: 999 }} />
            <span className="cv-skeleton" style={{ width: 54, height: 24, borderRadius: 999 }} />
          </div>
        </div>
      ))}
    </div>
  );

  function Main({ active, handoff }: ExtensionViewProps) {
    const [spaces, setSpaces] = useState<Space[]>([]);
    const [runs, setRuns] = useState<OrganizerPlan[]>([]);
    const [lookStatus, setLookStatus] = useState<LookStatus | null>(null);
    const [query, setQuery] = useState<Query | null>(null);
    const [selection, setSelection] = useState<string[]>([]);
    const [plan, setPlan] = useState<OrganizerPlan | null>(null);
    const [groups, setGroups] = useState<OrganizerPlanGroup[]>([]);
    const [excluded, setExcluded] = useState<Set<string>>(new Set());
    const [rows, setRows] = useState<Map<string, ImageRow>>(new Map());
    const [phase, setPhase] = useState<'preparing' | 'ready' | 'empty' | 'tidy' | 'offline' | 'refused'>('preparing');
    const [work, setWork] = useState<'applying' | 'undoing' | 'dismissing' | null>(null);
    const [message, setMessage] = useState<Message | null>(null);
    const [panel, setPanel] = useState<'settings' | 'history' | null>(null);
    const [openGroup, setOpenGroup] = useState<string | null>(null);
    /** A plan opened from the history or made by an agent, over the view's own. */
    const [visiting, setVisiting] = useState(false);
    /** The user edited the plan, so nothing replaces it on its own. */
    const touched = useRef(false);
    const turn = useRef(0);
    const shownId = useRef<string | null>(null);
    const seenHandoff = useRef<number | null>(null);
    const seenAgentPlans = useRef(new Set<string>());
    const address = useRef<string | null>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const top = useRef<HTMLDivElement>(null);
    const focusResult = () => requestAnimationFrame(() =>
      top.current?.querySelector<HTMLElement>('[role="status"]')?.focus({ preventScroll: true }),
    );

    const show = useCallback((next: OrganizerPlan | null, keepEdits = false) => {
      shownId.current = next?.id ?? null;
      setPlan(next);
      if (keepEdits) return;
      touched.current = false;
      setGroups(next?.groups ?? []);
      setExcluded(new Set());
      setOpenGroup(null);
    }, []);

    const prepare = useCallback(
      async (request: Query, after?: Message) => {
        const mine = ++turn.current;
        setPhase('preparing');
        setMessage(null);
        setVisiting(false);
        try {
          const next = await call<OrganizerPlan>('plans/suggest', {
            draft: true,
            locale: host.language(),
            mode: request.scope.kind === 'selection' ? 'selection' : request.everything ? 'full' : 'unorganized',
            ...(request.scope.kind === 'selection' ? { imageIds: request.scope.ids } : {}),
            workspaceIds: request.scope.kind === 'workspace' ? [request.scope.id] : [],
            ...(request.guidance ? { guidance: request.guidance } : {}),
            ...(request.look ? { look: true } : {}),
          });
          if (mine !== turn.current) {
            // A newer change of the settings won: free the model for it.
            if (next.status === 'analyzing') void call(`plans/${next.id}/cancel`, {}).catch(() => {});
            return;
          }
          show(next);
          setPhase('ready');
          if (after) setMessage(after);
        } catch (error) {
          if (mine !== turn.current) return;
          if (codeOf(error) === 'no_images' || codeOf(error) === 'all_tidy') {
            show(null);
            setPhase(codeOf(error) === 'all_tidy' ? 'tidy' : 'empty');
            if (after) setMessage(after);
          } else if (codeOf(error)) {
            // Never offer to apply the previous scope when a new selection was refused.
            show(null);
            setPhase('refused');
            setMessage({ tone: 'error', text: errorText(error) });
          } else {
            show(null);
            setPhase('offline');
          }
        }
      },
      [show],
    );

    const reloadRuns = useCallback(async () => {
      const list = await call<{ plans: OrganizerPlan[]; running: OrganizerPlan | null }>('plans');
      setRuns(list.plans);
      return list;
    }, []);

    const visit = useCallback(
      (next: OrganizerPlan) => {
        turn.current += 1;
        show(next);
        setVisiting(true);
        setPhase('ready');
        setMessage(null);
        setPanel(null);
      },
      [show],
    );

    /** The scope of the workspace on screen in Studio, or every workspace. */
    const studioScope = (known: Space[]): Query['scope'] => {
      address.current = addressWorkspace();
      return known.some((space) => space.id === address.current)
        ? { kind: 'workspace', id: address.current! }
        : { kind: 'all' };
    };

    const open = useCallback(async () => {
      const fresh = handoff && handoff.id !== seenHandoff.current ? handoff : null;
      // A repeated open can finish after its successor. Only the winning load consumes
      // the handoff, or a workspace draft can replace an explicit Library selection.
      const mine = ++turn.current;
      if (fresh) {
        address.current = addressWorkspace();
        show(null);
        setPhase('preparing');
        setMessage(null);
        setPanel(null);
      }
      try {
        const [list, places] = await Promise.all([
          reloadRuns(),
          call<{ workspaces: Space[] }>('workspaces'),
        ]);
        if (mine !== turn.current) return;
        setSpaces(places.workspaces);
        if (fresh) {
          seenHandoff.current = fresh.id;
          const ids = fresh.imageIds ?? [];
          setSelection(ids);
          setQuery({
            scope: ids.length
              ? { kind: 'selection', ids }
              : fresh.workspaceId
                ? { kind: 'workspace', id: fresh.workspaceId }
                : studioScope(places.workspaces),
            everything: false,
            guidance: '',
            look: false,
          });
          return;
        }
        if (touched.current || (plan && RUNNING.has(plan.status))) return;
        const unfinished = list.running ?? list.plans.find((item) =>
          item.status === 'applying' || stopped(item) || (item.status === 'pending_review' && item.error === 'interrupted_apply'),
        );
        if (!query && unfinished) {
          visit(unfinished);
          return;
        }
        // An agent asked for a review: its plan comes first, once.
        const waiting = list.plans.find(
          (item) => item.source === 'agent' && REVIEW.has(item.status) && !seenAgentPlans.current.has(item.id),
        );
        if (waiting) {
          seenAgentPlans.current.add(waiting.id);
          visit(waiting);
          return;
        }
        // Back in the view: a plan nobody edited is made again, with the images of now.
        if (query && !visiting) setQuery({ ...query });
        else if (!plan)
          setQuery({ scope: studioScope(places.workspaces), everything: false, guidance: '', look: false });
      } catch {
        if (mine !== turn.current) return;
        show(null);
        setPhase('offline');
      }
    }, [handoff, plan, query, visiting, reloadRuns, show, visit]);

    const latestOpen = useRef(open);
    latestOpen.current = open;
    useEffect(() => {
      if (active) void latestOpen.current();
    }, [active, handoff?.id]);

    useEffect(() => {
      if (query) void prepare(query);
    }, [query, prepare]);

    // The header's workspace menu also chooses what to tidy.
    useEffect(() => {
      if (!active) return;
      return onAddressChange(() => {
        const next = addressWorkspace();
        if (next === address.current || !next) return;
        address.current = next;
        setQuery((current) => ({
          everything: false,
          guidance: '',
          look: false,
          ...current,
          scope: { kind: 'workspace', id: next },
        }));
      });
    }, [active]);

    useEffect(() => {
      if (!active) return;
      const load = () => call<LookStatus>('vision-status').then(setLookStatus, () => setLookStatus(null));
      void load();
      return host.events.subscribe('extensions.runtime', () => void load());
    }, [active]);

    // Thumbnails and prompts of the plan's images.
    useEffect(() => {
      if (!plan) return;
      const ids = [...new Set([...plan.groups.flatMap((group) => group.imageIds), ...plan.unchangedIds])].filter(
        (id) => !rows.has(id),
      );
      if (!ids.length) return;
      call<{ images: ImageRow[] }>('images', { ids }).then(
        ({ images }) => setRows((current) => new Map([...current, ...images.map((row) => [row.id, row] as const)])),
        () => {},
      );
    }, [plan]);

    // A plan that looks at images, or that an agent is applying, moves on its own.
    const [startedAt, setStartedAt] = useState(0);
    useEffect(() => {
      if (!active || !plan || work || !RUNNING.has(plan.status)) return;
      const timer = setTimeout(() => {
        call<OrganizerPlan>(`plans/${encodeURIComponent(plan.id)}`).then(
          (next) => {
            if (shownId.current !== plan.id) return;
            if (next.status === 'cancelled') setQuery((current) => asText(current));
            else show(next, RUNNING.has(next.status));
          },
          (error: unknown) => {
            if (codeOf(error) === 'plan_not_found') setQuery((current) => asText(current));
            else setPlan((current) => (current ? { ...current } : current));
          },
        );
      }, POLL_MS);
      return () => clearTimeout(timer);
    }, [active, plan, show, work]);
    const looking = plan?.status === 'analyzing' && plan.progress?.phase === 'looking';
    useEffect(() => setStartedAt(looking ? Date.now() : 0), [looking, plan?.id]);

    /** The same question without the model, in the workspace on screen when there was none yet. */
    const asText = (current: Query | null): Query => ({
      ...(current ?? { scope: studioScope(spaces), everything: false, guidance: '' }),
      look: false,
    });

    const edit = (id: string, change: Partial<OrganizerPlanGroup>) => {
      touched.current = true;
      setGroups((current) => current.map((group) => (group.id === id ? { ...group, ...change } : group)));
    };
    const toggleImage = (id: string) => {
      touched.current = true;
      setExcluded((current) => {
        const next = new Set(current);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    };
    const imagesOf = (group: OrganizerPlanGroup) => group.imageIds.filter((id) => !excluded.has(id));

    const tidied = useMemo(
      () => new Set(groups.filter((group) => group.included).flatMap(imagesOf)),
      [groups, excluded],
    );
    const names = useMemo(() => {
      const used = groups.filter((group) => group.included && group.collection.trim() && imagesOf(group).length);
      return new Set(used.map((group) => `${group.workspaceId}\n${group.collection.trim().toLocaleLowerCase()}`));
    }, [groups, excluded]);
    const known = useMemo(
      () =>
        new Set(
          Object.entries(plan?.existingCollections ?? {}).flatMap(([id, list]) =>
            list.map((name) => `${id}\n${name.toLocaleLowerCase()}`),
          ),
        ),
      [plan?.existingCollections],
    );
    const newNames = [...names].filter((name) => !known.has(name)).length;

    const write = async (
      kind: 'applying' | 'undoing',
      request: () => Promise<OrganizerPlan>,
      failed: (error: unknown, planId: string) => Promise<void>,
    ) => {
      const id = plan!.id;
      setWork(kind);
      setMessage(null);
      setPanel(null);
      try {
        const next = await request();
        host.library.changed();
        scroller.current?.scrollTo({ top: 0 });
        if (kind === 'undoing' && !visiting && next.status === 'undone' && query) {
          // The images are untidy again: the view goes back to its plan for them.
          await prepare(query, { tone: 'note', text: `${t('done.undone')}. ${t('done.undoneText')}` });
        } else show(next);
        focusResult();
      } catch (error) {
        await failed(error, id);
      } finally {
        setWork(null);
        void reloadRuns().catch(() => {});
      }
    };

    const apply = (rest = false) =>
      write(
        'applying',
        () =>
          call<OrganizerPlan>(`plans/${encodeURIComponent(plan!.id)}/confirm`, {
            apply: true,
            ...(rest
              ? {}
              : {
                  groups: groups.map((group) => {
                    const imageIds = imagesOf(group);
                    return { ...group, imageIds, included: group.included && imageIds.length > 0 };
                  }),
                }),
          }),
        async (error, id) => {
          if (codeOf(error) === 'plan_not_found' && query) {
            await prepare(query, { tone: 'warning', text: t('error.refreshed') });
            return;
          }
          const now = await call<OrganizerPlan>(`plans/${encodeURIComponent(id)}`).catch(() => null);
          if (now && (wroteSomething(now) || stopped(now))) {
            host.library.changed();
            show(now);
            focusResult();
            return;
          }
          // Nothing was written: the plan and its edits stay, without the images that changed.
          if (now) show({ ...now, unchangedIds: plan!.unchangedIds }, true);
          if (now && codeOf(error) === 'plan_stale') {
            const gone = new Set(now.skippedImageIds);
            setGroups((current) =>
              current
                .map((group) => ({ ...group, imageIds: group.imageIds.filter((image) => !gone.has(image)) }))
                .filter((group) => group.imageIds.length),
            );
            setMessage({
              tone: 'warning',
              text: counted('count.drifted', now.skippedImageIds.filter((image) => !plan!.skippedImageIds.includes(image)).length),
            });
          } else setMessage({ tone: 'error', text: errorText(error), retry: () => void apply() });
        },
      );
    const undo = () =>
      write(
        'undoing',
        () => call<OrganizerPlan>(`plans/${encodeURIComponent(plan!.id)}/undo`, {}),
        async (error) => setMessage({ tone: 'error', text: errorText(error) }),
      );

    const cancelLook = async () => {
      const id = plan!.id;
      setWork('dismissing');
      await call(`plans/${encodeURIComponent(id)}/cancel`, {}).catch(() => {});
      setWork(null);
      setQuery((current) => asText(current));
    };
    const back = () => setQuery((current) => ({ ...asText(current) }));
    const dismiss = async () => {
      setWork('dismissing');
      try {
        await call(`plans/${encodeURIComponent(plan!.id)}/dismiss`, {});
        back();
      } catch (error) {
        setMessage({ tone: 'error', text: errorText(error) });
      } finally {
        setWork(null);
        void reloadRuns().catch(() => {});
      }
    };

    const review = plan !== null && REVIEW.has(plan.status);
    const busy = work !== null;
    const refreshing = phase === 'preparing' && plan !== null;
    const several = plan !== null && new Set(groups.map((group) => group.workspaceId)).size > 1;
    const placeOf = (id: string) => (several ? (spaces.find((space) => space.id === id)?.name ?? null) : null);
    const restIds = plan
      ? [...new Set([...plan.unchangedIds, ...groups.flatMap((group) => group.imageIds)])].filter((id) => !tidied.has(id))
      : [];
    const history = runs.filter(
      (run) => wroteSomething(run) || stopped(run) || REVIEW.has(run.status) || run.status === 'applying',
    );
    const agentName = (item: OrganizerPlan) => t('title.agent', { name: item.agentLabel || t('title.agentUnnamed') });
    const opened = groups.find((group) => group.id === openGroup) ?? null;

    const tools = (
      <>
        <PlanSettings
          open={panel === 'settings'}
          onOpenChange={(open) => setPanel(open ? 'settings' : null)}
          spaces={spaces}
          status={lookStatus}
          disabled={busy || plan?.status === 'analyzing'}
          value={{
            place: query?.scope.kind === 'workspace' ? query.scope.id : (query?.scope.kind ?? 'all'),
            guidance: query?.guidance ?? '',
            look: query?.look ?? false,
          }}
          selected={selection.length}
          onChange={(change) => {
            if (change.look) setPanel(null);
            setQuery((current) => {
              const base = asText(current);
              const place = change.place;
              return {
                ...base,
                look: change.look ?? current?.look ?? false,
                guidance: change.guidance ?? base.guidance,
                ...(place === undefined
                  ? {}
                  : {
                      everything: false,
                      scope:
                        place === 'all'
                          ? { kind: 'all' as const }
                          : place === 'selection'
                            ? { kind: 'selection' as const, ids: selection }
                            : { kind: 'workspace' as const, id: place },
                    }),
              };
            });
          }}
        />
        <Popover
          icon="history"
          label={t('history')}
          open={panel === 'history'}
          onOpenChange={(open) => setPanel(open ? 'history' : null)}
        >
          <h3>{t('history')}</h3>
          {history.length ? (
            <ul className="org-runs">
              {history.map((run) => {
                const state = REVIEW.has(run.status)
                  ? t('history.review')
                  : run.status === 'applied' || run.status === 'applying'
                    ? null
                    : t(`history.${run.status}`);
                const count = run.groups.filter((group) => group.included).flatMap((group) => group.imageIds).length;
                return (
                  <li key={run.id}>
                    <button type="button" aria-current={run.id === plan?.id || undefined} onClick={() => visit(run)}>
                      <Dot tone={TONES[run.status] ?? 'off'} />
                      <span>{REVIEW.has(run.status) && run.source === 'agent' ? agentName(run) : counted('count.images', count)}</span>
                      <small>{[state, ago(run.appliedAt ?? run.updatedAt)].filter(Boolean).join(' · ')}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="cv-hint">{t('history.empty')}</p>
          )}
        </Popover>
      </>
    );

    const backAction = (
      <IconAction icon="left" label={t('back')} disabled={busy} onClick={back} />
    );
    const undoButton = (
      <Button type="button" variant="secondary" disabled={busy} onClick={() => void undo()}>
        {work === 'undoing' ? <Loader label={t('undoing')} /> : <Icon name="undo" />}
        {work === 'undoing' ? t('undoing') : t('undo')}
      </Button>
    );

    let header: ReactNode;
    if (plan?.status === 'analyzing') {
      const done = plan.progress?.done ?? 0;
      const left = startedAt && done > 1 ? ((Date.now() - startedAt) / 1000 / done) * (plan.totalImages - done) : null;
      header = (
        <header className="org-bar">
          <h2>{t('title.looking')}</h2>
          <span className="cv-hint" role="status">
            {plan.progress?.phase !== 'looking'
              ? t('looking.starting')
              : left === null
                ? t('looking.count', { done, total: plan.totalImages })
                : t('looking.left', { done, total: plan.totalImages, time: duration(left) })}
          </span>
          <div className="org-actions">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => void cancelLook()}>
              {t('cancel')}
            </Button>
          </div>
          <Progress label={t('title.looking')} done={done} total={plan.totalImages} />
        </header>
      );
    } else if (plan && (stopped(plan) || plan.status === 'applied' || plan.status === 'undone' || plan.status === 'partially_undone')) {
      const count = new Set(groups.filter((group) => group.included).flatMap((group) => group.imageIds)).size;
      const written = [...writtenImages(plan)];
      if (plan.status === 'applied')
        header = (
          <ResultBar
            tone="good"
            icon={<Icon name="check" size={20} />}
            title={wroteSomething(plan) ? counted('count.tidied', count) : t('done.unchanged')}
            text={[
              names.size ? counted('count.into', names.size) : ago(plan.appliedAt ?? plan.updatedAt),
              // Moved or put in the trash between the plan and the click.
              ...(plan.skippedImageIds.length ? [counted('count.changed', plan.skippedImageIds.length)] : []),
            ].join(' · ')}
          >
            {backAction}
            {wroteSomething(plan) ? undoButton : null}
            <Button
              type="button"
              disabled={busy}
              onClick={() => host.open({ kind: 'image', imageId: written[0] ?? groups[0]!.imageIds[0]!, imageIds: written })}
            >
              <Icon name="photo" />
              {t('view')}
            </Button>
          </ResultBar>
        );
      else if (plan.status === 'failed')
        header = (
          <ResultBar
            tone="bad"
            icon={<Icon name="alert" size={20} />}
            title={t('done.halfway', { done: written.length, total: count })}
            text={wroteSomething(plan) ? t('done.resume') : t('error.apply_failed')}
          >
            {backAction}
            {wroteSomething(plan) ? undoButton : null}
            <Button type="button" disabled={busy} onClick={() => void apply(true)}>
              {work === 'applying' ? <Loader label={t('tidying')} /> : <Icon name="check" />}
              {work === 'applying' ? t('tidying') : t('finish')}
            </Button>
          </ResultBar>
        );
      else
        header = (
          <ResultBar
            tone={plan.status === 'partially_undone' ? 'bad' : 'off'}
            icon={<Icon name="undo" size={20} />}
            title={t(plan.status === 'partially_undone' ? 'done.partly' : 'done.undone')}
            text={
              plan.status === 'partially_undone'
                ? t('done.partlyText', { count: plan.undoMissingOperationIds?.length ?? 0 })
                : t('done.undoneText')
            }
          >
            {backAction}
          </ResultBar>
        );
    } else {
      const title =
        plan?.status === 'applying' ? t('tidying') : plan && visiting && plan.source === 'agent'
          ? agentName(plan)
          : plan
            ? counted(`title.${plan.mode}`, plan.totalImages)
            : phase === 'preparing'
              ? t('title.preparing')
              : '';
      header = (
        <header className="org-bar">
          {visiting ? backAction : null}
          <h2>{title}</h2>
          <span className="cv-hint" role="status" tabIndex={-1}>
            {review && groups.length ? [
              t('preview'),
              names.size ? counted('count.collections', names.size) : null,
              newNames ? counted('count.new', newNames) : null,
            ].filter(Boolean).join(' · ') : null}
          </span>
          {plan?.truncated ? <Info text={t('truncated', { count: MAX_ORGANIZER_IMAGES })} /> : null}
          <div className="org-actions">
            {tools}
            {visiting && review ? (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void dismiss()}>
                {t('dismiss')}
              </Button>
            ) : null}
            {!review || !groups.length ? null : (
              <Button
                type="button"
                className="org-main"
                disabled={busy || refreshing || !tidied.size}
                onClick={() => void apply()}
              >
                {work === 'applying' ? <Loader label={t('tidying')} /> : <Icon name="check" />}
                {work === 'applying' ? t('tidying') : counted('count.tidy', tidied.size)}
              </Button>
            )}
          </div>
        </header>
      );
    }

    let body: ReactNode;
    const lookFailed = plan?.status === 'failed' && !stopped(plan);
    if (phase === 'offline')
      body = (
        <EmptyState icon={<icons.alert size={22} />} title={t('empty.offline')}>
          <Button type="button" onClick={() => (query && (!handoff || handoff.id === seenHandoff.current) ? setQuery({ ...query }) : void open())}>
            {t('retry')}
          </Button>
        </EmptyState>
      );
    else if (phase === 'refused')
      body = (
        <EmptyState icon={<icons.alert size={22} />} title={message?.text ?? t('empty.offline')}>
          <Button type="button" onClick={() => setQuery({ scope: studioScope(spaces), everything: false, guidance: '', look: false })}>
            {t('back')}
          </Button>
        </EmptyState>
      );
    else if (phase === 'empty' || phase === 'tidy') {
      const empty = phase === 'empty';
      body = (
        <EmptyState
          icon={empty ? <Icon name="photo" size={22} /> : <Icon name="check" size={22} />}
          title={t(empty ? 'empty.none' : 'empty.tidy')}
          text={t(empty ? 'empty.noneText' : 'empty.tidyText')}
        >
          {empty ? null : (
            <Button type="button" variant="secondary" onClick={() => setQuery({ ...query!, everything: true })}>
              {t('empty.reviewAll')}
            </Button>
          )}
        </EmptyState>
      );
    } else if (lookFailed)
      body = (
        <EmptyState icon={<icons.alert size={22} />} title={t('empty.lookFailed')} text={t('empty.lookFailedText')}>
          <div className="org-actions">
            <Button type="button" variant="secondary" onClick={back}>
              {t('empty.useText')}
            </Button>
            <Button type="button" onClick={() => setQuery((current) => ({ ...asText(current), look: true }))}>
              {t('retry')}
            </Button>
          </div>
        </EmptyState>
      );
    else if (!plan || plan.status === 'analyzing' || plan.status === 'applying') body = <Skeleton />;
    else if (!groups.length)
      body = (
        <EmptyState icon={<icons.tags size={22} />} title={t('empty.nothing')} text={t('empty.nothingText')}>
          {lookStatus?.available ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => (lookStatus.ready ? setQuery((current) => ({ ...asText(current), look: true })) : setPanel('settings'))}
            >
              {t('settings.look')}
            </Button>
          ) : null}
        </EmptyState>
      );
    else {
      const applied = plan.status === 'applied';
      body = (
        <div className="org-grid" aria-busy={refreshing || busy} key={plan.id}>
          {groups
            .filter((group) => review || group.included)
            .map((group, index) => (
              <GroupCard
                key={group.id}
                index={index}
                group={group}
                imageIds={review ? imagesOf(group) : group.imageIds}
                rows={rows}
                place={placeOf(group.workspaceId)}
                editable={review && !busy}
                done={applied}
                onRename={(collection) => edit(group.id, { collection })}
                onInclude={(included) => edit(group.id, { included })}
                onOpen={() => setOpenGroup(group.id)}
              />
            ))}
          {review && restIds.length ? (
            <div className="org-rest">
              {restIds.slice(0, REST_IMAGES).map((id) => (
                <Thumb key={id} row={rows.get(id)} />
              ))}
              <span>{counted('count.rest', restIds.length)}</span>
              <Info text={t('rest.info')} />
            </div>
          ) : null}
        </div>
      );
    }

    return (
      <section className="cv org-ext" aria-busy={phase === 'preparing'}>
        <style>{viewCss + css}</style>
        <div className="org-top" ref={top}>
          {header}
          {message && phase !== 'refused' ? (
            <Notice
              tone={message.tone}
              action={
                message.retry ? (
                  <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={message.retry}>
                    {t('retry')}
                  </Button>
                ) : undefined
              }
            >
              {message.text}
            </Notice>
          ) : null}
        </div>
        <div className="org-scroll" ref={scroller}>
          {body}
        </div>
        <GroupDialog
          group={opened}
          rows={rows}
          excluded={excluded}
          editable={review && !busy}
          onClose={() => setOpenGroup(null)}
          onToggle={toggleImage}
          onChange={(change) => opened && edit(opened.id, change)}
        />
      </section>
    );
  }

  return { views: { main: Main } };
});
