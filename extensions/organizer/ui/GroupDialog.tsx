// One collection of the plan, opened: every image, to leave some out, and its tags.
import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { OrganizerPlanGroup } from '../shared/plan';
import { slugTag } from '../shared/tags';
import { Icon, IconAction } from '../../shared/view';
import type { ImageRow } from './api';

export function groupDialog(host: ExtensionUiHost, counted: (key: string, count: number) => string) {
  const t = host.t;

  function Tags({
    group,
    editable,
    onChange,
  }: {
    group: OrganizerPlanGroup;
    editable: boolean;
    onChange: (change: Partial<OrganizerPlanGroup>) => void;
  }) {
    const [draft, setDraft] = useState('');
    const [invalid, setInvalid] = useState(false);
    const extras = [...new Set(Object.values(group.imageTags ?? {}).flat())].filter((tag) => !group.tags.includes(tag));
    const usesOf = (tag: string) =>
      group.tags.includes(tag)
        ? group.imageIds.length
        : group.imageIds.filter((id) => group.imageTags?.[id]?.includes(tag)).length;
    const tags = [...group.tags, ...extras.sort((a, b) => usesOf(b) - usesOf(a))];
    const remove = (tag: string) =>
      onChange({
        tags: group.tags.filter((item) => item !== tag),
        imageTags: Object.fromEntries(
          Object.entries(group.imageTags ?? {})
            .map(([id, own]) => [id, own.filter((item) => item !== tag)] as const)
            .filter(([, own]) => own.length),
        ),
      });
    return (
      <div className="org-tags">
        {tags.map((tag) => (
          <span key={tag} className="org-tag" data-editable={editable || undefined} data-tooltip={counted('count.images', usesOf(tag))}>
            {tag}
            {/* The last tag of a group without a name stays: the group needs one of the two. */}
            {editable && (tags.length > 1 || group.collection.trim()) ? (
              <button type="button" aria-label={t('group.removeTag', { tag })} onClick={() => remove(tag)}>
                <Icon name="close" size={12} />
              </button>
            ) : null}
          </span>
        ))}
        {editable ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!draft.trim()) return;
              const tag = slugTag(draft);
              setInvalid(!tag);
              if (!tag) return;
              if (!group.tags.includes(tag)) onChange({ tags: [...group.tags, tag] });
              setDraft('');
            }}
          >
            <input
              value={draft}
              aria-label={t('group.addTag')}
              aria-invalid={invalid || undefined}
              placeholder={t('group.tagPlaceholder')}
              maxLength={64}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
                setInvalid(false);
              }}
            />
          </form>
        ) : null}
        {invalid ? (
          <span className="cv-hint org-problem" role="alert">
            {t('group.invalidTag')}
          </span>
        ) : null}
      </div>
    );
  }

  return function GroupDialog({
    group,
    rows,
    excluded,
    editable,
    onClose,
    onToggle,
    onChange,
  }: {
    group: OrganizerPlanGroup | null;
    rows: Map<string, ImageRow>;
    excluded: Set<string>;
    editable: boolean;
    onClose: () => void;
    onToggle: (id: string) => void;
    onChange: (change: Partial<OrganizerPlanGroup>) => void;
  }) {
    const dialog = useRef<HTMLDialogElement>(null);
    // The last group stays drawn while the dialog closes.
    const last = useRef(group);
    if (group) last.current = group;
    const shown = group ?? last.current;
    useEffect(() => {
      const node = dialog.current;
      if (group && !node?.open) node?.showModal();
      if (!group && node?.open) node.close();
    }, [group]);
    const kept = shown?.imageIds.filter((id) => !excluded.has(id)).length ?? 0;
    return (
      <dialog
        ref={dialog}
        className="cv org-dialog"
        aria-label={shown?.collection || t('card.noName')}
        onClose={onClose}
        onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        {shown ? (
          <div className="org-group">
            <header className="org-head">
              <h2>{shown.collection || t('card.noName')}</h2>
              <span className="org-count">{counted('count.images', kept)}</span>
              <span className="org-gap" />
              <IconAction icon="close" label={t('group.close')} onClick={onClose} />
            </header>
            <Tags key={shown.id} group={shown} editable={editable} onChange={onChange} />
            <ul className="org-images">
              {shown.imageIds.map((id) => {
                const row = rows.get(id);
                const out = excluded.has(id);
                const image = row?.thumbnailUrl ? (
                  <img src={host.library.thumbnail(row.thumbnailUrl, 480)} alt={row.prompt?.slice(0, 160) ?? ''} loading="lazy" />
                ) : (
                  <span className="org-blank" />
                );
                return (
                  <li key={id} data-out={out || undefined}>
                    {image}
                    {editable ? (
                      <button
                        type="button"
                        aria-pressed={out}
                        aria-label={t(out ? 'group.putBack' : 'group.leaveOut')}
                        data-tooltip={t(out ? 'group.putBack' : 'group.leaveOut')}
                        onClick={() => onToggle(id)}
                      >
                        <Icon name={out ? 'plus' : 'close'} size={14} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </dialog>
    );
  };
}
