// What the plan is made from: the workspace, the model that looks at the images, the user's lists
// and a line of guidance. A change prepares a new plan at once.
import { useEffect, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { MAX_NEW_TAG_LIMIT, MAX_VOCABULARY, type OrganizerSettings } from '../shared/settings';
import { IconAction, Popover, Row, Switch, Icon } from '../../shared/view';
import type { LookStatus, OrganizerCall, Space } from './api';

export interface PlanChoice {
  /** A workspace id, `all` or `selection`. */
  place: string;
  guidance: string;
  look: boolean;
}

export function planSettings(
  host: ExtensionUiHost,
  call: OrganizerCall,
  counted: (key: string, count: number) => string,
) {
  const { Button, Input, ControlDropdown } = uiComponents(host);
  const t = host.t;
  const gigabytes = (bytes: number) =>
    new Intl.NumberFormat(host.language(), {
      style: 'unit',
      unit: 'gigabyte',
      maximumFractionDigits: 1,
    }).format(Math.round(bytes / 1e8) / 10);

  /** Lists to choose from. A chosen one stays in the list even when a search leaves it out. */
  function ListPicker({
    open,
    chosen,
    change,
  }: {
    open: boolean;
    chosen: string[];
    change: (ids: string[]) => void;
  }) {
    const [search, setSearch] = useState('');
    const [lists, setLists] = useState<{ id: string; title: string }[] | null>(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (!open) return;
      let live = true;
      const timer = setTimeout(() => {
        call<{ wildcardLists: { id: string; title: string }[] }>(
          `settings?wildcardQuery=${encodeURIComponent(search)}`,
        ).then(
          (result) => {
            if (!live) return;
            setLists(result.wildcardLists);
            setFailed(false);
          },
          () => live && setFailed(true),
        );
      }, 200);
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }, [open, search]);
    const titles = new Map(lists?.map((list) => [list.id, list.title]));
    const ids = [...new Set([...chosen, ...titles.keys()])];
    return (
      <div className="org-reveal" data-open={open} inert={!open}>
        <div>
          <Input
            type="search"
            aria-label={t('settings.lists.find')}
            placeholder={t('settings.lists.find')}
            value={search}
            maxLength={200}
            onChange={(event) => setSearch(event.currentTarget.value)}
          />
          <div className="org-lists">
            {ids.map((id) => (
              <label key={id} data-tooltip={id}>
                <input
                  type="checkbox"
                  checked={chosen.includes(id)}
                  disabled={!chosen.includes(id) && chosen.length >= MAX_VOCABULARY}
                  onChange={(event) =>
                    change(event.currentTarget.checked ? [...chosen, id] : chosen.filter((key) => key !== id))
                  }
                />
                <span>{titles.get(id) ?? id.slice(id.indexOf(':') + 1)}</span>
              </label>
            ))}
          </div>
          {failed || (lists && !ids.length) ? (
            <p className="cv-hint" role="status">
              {t(failed ? 'settings.lists.failed' : 'settings.lists.none')}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  return function PlanSettings({
    open,
    onOpenChange,
    spaces,
    status,
    disabled,
    value,
    selected,
    onChange,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    spaces: Space[];
    status: LookStatus | null;
    disabled: boolean;
    value: PlanChoice;
    /** How many images the Library handed over. */
    selected: number;
    onChange: (change: Partial<PlanChoice>) => void;
  }) {
    const [settings, setSettings] = useState<OrganizerSettings | null>(null);
    const [choosing, setChoosing] = useState(false);
    const [failed, setFailed] = useState(false);
    const [guidance, setGuidance] = useState(value.guidance);
    useEffect(() => setGuidance(value.guidance), [value.guidance]);
    useEffect(() => {
      if (!open) return;
      call<OrganizerSettings>('settings').then(
        (stored) => {
          setSettings(stored);
          setFailed(false);
        },
        () => setFailed(true),
      );
    }, [open]);
    /** Saves at once and shows the new value meanwhile; a refused change goes back. */
    const save = async (patch: Partial<OrganizerSettings>, prepare: boolean) => {
      const before = settings;
      setSettings((current) => (current ? { ...current, ...patch } : current));
      try {
        setSettings(await call<OrganizerSettings>('settings', patch, 'PUT'));
        setFailed(false);
        if (prepare) onChange({});
      } catch {
        setSettings(before);
        setFailed(true);
      }
    };
    const commitGuidance = () => {
      const text = guidance.trim();
      if (text !== value.guidance) onChange({ guidance: text });
    };
    const chosen = settings?.wildcardListIds ?? [];
    const lists = settings?.useWildcardLists ?? false;
    const limit = settings?.newTagLimit ?? 0;
    return (
      <Popover icon="adjust" label={t('settings')} open={open} disabled={disabled} onOpenChange={onOpenChange}>
        <h3>{t('settings')}</h3>
        <Row label={t('settings.workspace')}>
          <div className="cv-bare org-place-choice">
            <ControlDropdown
              title={t('settings.workspace')}
              value={value.place}
              options={[
                ...(selected ? [{ value: 'selection', label: t('settings.selection', { count: selected }) }] : []),
                ...spaces.map((space) => ({ value: space.id, label: space.name })),
                ...(spaces.length > 1 ? [{ value: 'all', label: t('settings.all') }] : []),
              ]}
              onSelect={(place) => onChange({ place })}
            />
          </div>
        </Row>
        {status?.available ? (
          <Row label={t('settings.look')} info={t('settings.look.info')}>
            {status.ready ? (
              <Switch label={t('settings.look')} checked={value.look} onChange={(look) => onChange({ look })} />
            ) : (
              <>
                <span className="cv-hint">{gigabytes(status.downloadBytes)}</span>
                <Button type="button" size="sm" variant="secondary" onClick={() => host.openSettings()}>
                  {t('settings.download')}
                </Button>
              </>
            )}
          </Row>
        ) : null}
        {status?.ready && value.look ? (
          <Row label={t('settings.newTags')} info={t('settings.newTags.info')}>
            <div className="org-stepper" role="group" aria-label={t('settings.newTags')}>
              <IconAction
                icon="minus"
                label={t('settings.fewer')}
                disabled={!settings || limit <= 0}
                onClick={() => void save({ newTagLimit: limit - 1 }, false)}
              />
              <output aria-live="polite">{limit}</output>
              <IconAction
                icon="plus"
                label={t('settings.more')}
                disabled={!settings || limit >= MAX_NEW_TAG_LIMIT}
                onClick={() => void save({ newTagLimit: limit + 1 }, false)}
              />
            </div>
          </Row>
        ) : null}
        <Row label={t('settings.lists')} info={t('settings.lists.info')}>
          {lists ? (
            <button type="button" className="org-choose" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
              {chosen.length ? counted('count.lists', chosen.length) : t('settings.lists.choose')}
              <Icon name="down" size={14} />
            </button>
          ) : null}
          <Switch
            label={t('settings.lists')}
            checked={lists}
            disabled={!settings}
            onChange={(on) => {
              setChoosing(on && !chosen.length);
              void save({ useWildcardLists: on }, chosen.length > 0);
            }}
          />
        </Row>
        <ListPicker
          open={open && lists && choosing}
          chosen={chosen}
          change={(wildcardListIds) => void save({ wildcardListIds }, true)}
        />
        <textarea
          rows={2}
          maxLength={500}
          value={guidance}
          aria-label={t('settings.guidance')}
          placeholder={t('settings.guidance.placeholder')}
          onChange={(event) => setGuidance(event.currentTarget.value)}
          onBlur={commitGuidance}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault();
            commitGuidance();
          }}
        />
        {failed ? (
          <p className="cv-hint org-problem" role="alert">
            {t('settings.saveFailed')}
          </p>
        ) : null}
      </Popover>
    );
  };
}
