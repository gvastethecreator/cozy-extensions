import { useMemo, useRef, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import {
  characterLabModes,
  characterLabCategories,
  characterLabActions,
  getFirstReadyCharacterLabAction,
  type CharacterLabAction,
  type CharacterLabModeId,
} from '../shared/characterLabView';
import { buildCharacterLabParams, createCharacterLabViewDraft } from '../shared/characterLabDraft';
import {
  CHARACTER_LAB_WORKFLOWS,
  getCharacterLabControls,
  type CharacterLabControl,
} from '../shared/characterLabWorkflows';
import {
  RECIPE_ID,
  buildSpec,
  buildCharacterLabPrompt,
  resolveCharacterLabOutputBackground,
} from '../shared/workflow';
import { actionTiles } from './shortcuts';
import { Icon, Field, Source } from './Fields';
import en from './en.json';
import es from './es.json';
import { labels, normalizeSearch } from './labels';
import css from './lab.css' with { type: 'text' };

const visibleGroups = (mode: CharacterLabModeId, query: string) => {
  const normalized = normalizeSearch(query);
  return characterLabCategories
    .filter((category) => category.mode === mode)
    .map((category) => {
      const actions = characterLabActions.filter(
        (action) =>
          action.mode === mode &&
          action.capability === 'ready' &&
          action.category === category.label &&
          (!normalized ||
            normalizeSearch(
              [
                action.label,
                action.category,
                action.prompt,
                mode,
                action.sourceId,
                labels[action.id],
                labels['category:' + category.id],
              ].join(' '),
            ).includes(normalized)),
      );
      const batch = actions.filter((action) => action.batchRecommended).slice(0, 8);
      return { category, actions, batch };
    })
    .filter((group) => group.actions.length);
};

export default defineUi((host) => {
  const { t } = host;
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { dock } = createComponents(host);
  const SourceStage = dock!.SourceStage!;
  const { Layout, TextChoice } = dock!;
  const { Button } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    const mode =
      characterLabModes.find((m) => m.id === (props.aliasView ?? props.params.mode))?.id ?? 'poses';
    const { params, setParams, prompt, generateBlock, isGenerating, reviewActions, references } =
      props;
    const [batch, setBatch] = useState<CharacterLabAction[]>([]);
    const [panel, setPanel] = useState<'catalog' | 'settings' | null>(null);
    const [loading, setLoading] = useState(false);
    const [readError, setReadError] = useState(false);
    const source = useRef<HTMLInputElement>(null);
    const description = useRef<HTMLTextAreaElement>(null);
    const catalogButton = useRef<HTMLButtonElement>(null);
    const settingsButton = useRef<HTMLButtonElement>(null);
    const [search, setSearch] = useState('');
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const groups = useMemo(() => visibleGroups(mode, search), [mode, search]);
    const selected =
      characterLabActions.find((a) => a.mode === mode && a.id === params.actionId) ??
      getFirstReadyCharacterLabAction(mode);
    const display = (id: string, label: string) =>
      host.language() === 'es' ? (labels[id] ?? label) : label;
    const selectedName = display(selected.id, selected.label);
    const selection = batch[0] === selected ? batch : [selected];
    const tiles = actionTiles(mode, selection);
    const multiple = selection.length > 1;
    const count = multiple ? selection.length : Number(params.batchCount ?? 1);
    const cardName = (action: CharacterLabAction) => display(action.id, action.label);
    const available = characterLabActions.filter(
      (a) => a.mode === mode && a.capability === 'ready',
    );
    const close = () => {
      (panel === 'catalog' ? catalogButton : settingsButton).current?.focus({
        preventScroll: true,
      });
      setPanel(null);
      setSearch('');
    };
    const workflow = CHARACTER_LAB_WORKFLOWS[mode];
    const view = createCharacterLabViewDraft(mode);
    view.actionId = selected.id;
    view.prompt = prompt;
    view.outputBackground = props.outputBackground === 'transparent' ? 'transparent' : 'workflow';
    for (const key of [
      'expression',
      'labAspectRatio',
      'style',
      'clothing',
      'bodyType',
      'backgroundColor',
    ] as const) {
      const value = params[key];
      if (typeof value === 'string') view[key] = value;
    }
    const subject = typeof params.subject === 'string' ? params.subject : '';
    const change = (patch: Record<string, string | number>) => {
      setFailed(false);
      setParams({ ...params, mode, actionId: selected.id, additionalPrompt: prompt, ...patch });
    };
    const choose = (items: CharacterLabAction[]) => {
      setBatch(items.length > 1 ? items : []);
      change({ actionId: items[0].id });
      if (panel === 'catalog') close();
    };
    const example = async () => {
      setLoading(true);
      setReadError(false);
      try {
        const response = await fetch(host.api.url('assets/example.webp'));
        if (!response.ok) throw new Error();
        const file = new File([await response.blob()], 'example.webp', { type: 'image/webp' });
        props.replaceSource?.(file);
        if (!subject.trim()) change({ subject: t('fox') });
      } catch {
        setReadError(true);
      } finally {
        setLoading(false);
      }
    };
    const request = (action: CharacterLabAction) => ({
      label: cardName(action),
      params: buildCharacterLabParams(mode, { ...view, actionId: action.id }, subject, references),
      prompt: buildCharacterLabPrompt(action, {
        ...view,
        subject,
        additionalPrompt: prompt,
        referencesCount: Math.max(0, references - 1),
        hasSource: references > 0,
      }),
      outputBackground: resolveCharacterLabOutputBackground(action.id, view.outputBackground),
    });
    const chosen = request(selected);
    const block =
      selected.capability === 'planned-video'
        ? t('video')
        : selected.capability !== 'ready'
          ? t('analysis')
          : workflow.requiresSource && !references
            ? t('requiresSource')
            : !references && !subject.trim() && !prompt.trim()
              ? t('needCharacter')
              : generateBlock || (!reviewActions ? t('unavailable') : '');
    const disabled = !!block || pending || isGenerating || loading;
    async function review(actions: CharacterLabAction[]) {
      if (disabled || !reviewActions) return;
      setPending(true);
      setFailed(false);
      try {
        await reviewActions(actions.map(request));
      } catch {
        setFailed(true);
      } finally {
        setPending(false);
      }
    }
    const allowed = getCharacterLabControls({
      mode,
      actionId: selected.id,
      category: selected.category,
    });

    const field = (key: CharacterLabControl) => (
      <Field
        key={key}
        field={key}
        host={host}
        value={view[key]}
        change={(value) => change({ [key]: value })}
        locked={
          view.outputBackground === 'transparent' || (references > 0 && mode !== 'spritesheets')
        }
      />
    );
    const execute = () => void review(selection);
    const add = () => source.current?.click();
    const missing = workflow.requiresSource && !references;
    const text = subject.trim() || prompt.trim();
    const rail = (
      <div className="cl-side lab-rail">
        <style>{css}</style>
        <label>
          {t('subject')}
          <textarea
            ref={description}
            rows={3}
            placeholder={t('subjectHint')}
            value={subject}
            onChange={(e) => change({ subject: e.target.value })}
          />
        </label>
        <Source host={host} props={props} source={source} />
        <label>
          {t('instructions')} · {t(mode)}
          <textarea
            rows={3}
            data-prompt-input
            placeholder={t('additionalInstructionsPlaceholder')}
            value={prompt}
            onChange={(e) => change({ additionalPrompt: e.target.value })}
          />
        </label>
        {field('labAspectRatio')}
        {multiple ? (
          <details className="cl-details">
            <summary>
              {t('group')} · {count}
            </summary>
            <ol>
              {selection.map((item) => (
                <li key={item.id}>{cardName(item)}</li>
              ))}
            </ol>
          </details>
        ) : (
          <div className="cl-row">
            <strong>{t('images')}</strong>
            <TextChoice
              label={t('images')}
              value={String(count)}
              choices={['1', '2', '3', '4'].map((id) => ({ id, label: id }))}
              onChange={(id) => change({ batchCount: Number(id) })}
            />
          </div>
        )}
        <details className="cl-details">
          <summary>{t('prompt')}</summary>
          {selection.map((item) => (
            <p className="cl-prompt" key={item.id}>
              {request(item).prompt}
            </p>
          ))}
        </details>
      </div>
    );
    const picture = references ? (
      <SourceStage title={t('addSource')} alt={t('source')} />
    ) : !missing && text ? (
      <div className="workflow-empty lab-description">
        <strong>{t('subject')}</strong>
        <p>{text}</p>
        <Button variant="secondary" onClick={add}>
          {t('upload')}
        </Button>
      </div>
    ) : (
      <div className="workflow-empty lab-empty">
        <div className="workflow-empty-art">
          {tiles.slice(1, 4).map((item) => (
            <Icon key={item.id} host={host} id={item.id} size={68} />
          ))}
        </div>
        <button
          type="button"
          className="cl-drop"
          onClick={add}
          disabled={isGenerating || loading}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onDrop={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const file = Array.from(event.dataTransfer.files).find((item) =>
              item.type.startsWith('image/'),
            );
            if (file) props.replaceSource?.(file);
          }}
        >
          {t(missing ? 'addSource' : 'addCharacter')}
        </button>
        <div className="workflow-empty-actions">
          {!missing && (
            <button className="workflow-empty-action" onClick={() => description.current?.focus()}>
              {t('describe')}
            </button>
          )}
          <button
            className="workflow-empty-action"
            disabled={loading || isGenerating}
            onClick={example}
          >
            {t(loading ? 'loading' : 'sample')}
          </button>
        </div>
        {readError && <p role="alert">{t('readError')}</p>}
      </div>
    );
    const stage = (
      <div className="cl-stage">
        <div className="cl-picture">{picture}</div>
        {panel && (
          <aside
            className={panel === 'catalog' ? 'cl-browser' : 'cl-side cl-settings'}
            aria-label={t(panel === 'catalog' ? 'search' : 'appearance')}
            onKeyDown={(event) => {
              if (event.key === 'Escape') close();
            }}
          >
            <div className="cl-row">
              <strong>{t(panel === 'catalog' ? mode : 'appearance')}</strong>
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('close')}
                onClick={close}
                autoFocus={panel === 'settings'}
              >
                ×
              </Button>
            </div>
            {panel === 'catalog' ? (
              <>
                <div className="cl-filter">
                  <input
                    type="search"
                    autoFocus
                    value={search}
                    aria-label={t('search')}
                    placeholder={t('search')}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  <span aria-live="polite">
                    {t('available', {
                      count: groups.reduce((n, g) => n + g.actions.length, 0),
                    })}
                  </span>
                </div>
                <div className="cl-list" key={search}>
                  {groups.map(({ category, actions, batch }) => (
                    <section key={category.id}>
                      <div className="cl-row">
                        <h3>
                          {display('category:' + category.id, category.label)}{' '}
                          <span>{actions.length}</span>
                        </h3>
                        {batch.length > 1 && (
                          <button
                            type="button"
                            title={t('batchDetail')}
                            aria-label={
                              t('group') +
                              ' · ' +
                              batch.length +
                              ' · ' +
                              display('category:' + category.id, category.label)
                            }
                            onClick={() => choose(batch)}
                          >
                            {t('group') + ' · ' + batch.length}
                          </button>
                        )}
                      </div>
                      <div className="cl-grid">
                        {actions.map((action) => (
                          <button
                            type="button"
                            key={action.id}
                            aria-pressed={selection.includes(action)}
                            data-tooltip={cardName(action)}
                            onClick={() => choose([action])}
                          >
                            <Icon host={host} id={action.id} size={36} />
                            {display(action.id, action.label)}
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                  {!groups.length && <p>{t('notFound')}</p>}
                </div>
              </>
            ) : (
              allowed.filter((key) => key !== 'labAspectRatio').map(field)
            )}
          </aside>
        )}
      </div>
    );
    const controls = (
      <div className="cl-dock">
        <div className="cl-line">
          {props.aliasView ? (
            <strong>{t(mode)}</strong>
          ) : (
            <TextChoice
              label={t('modes')}
              value={mode}
              choices={characterLabModes
                .filter((item) => !['motion', 'profile'].includes(item.id))
                .map(({ id }) => ({ id, label: t(id) }))}
              onChange={(id) => {
                if (mode !== id) setParams({ mode: id });
              }}
            />
          )}
          <button
            type="button"
            className="cl-toggle"
            ref={catalogButton}
            aria-expanded={panel === 'catalog'}
            onClick={() => (panel === 'catalog' ? close() : setPanel('catalog'))}
          >
            {t('all', { count: available.length })}
          </button>
        </div>
        <div
          className="cl-strip lab-tiles"
          role="group"
          aria-label={t('action')}
          onKeyDown={(event) => {
            const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
            const current = buttons.findIndex((button) => button === event.target);
            if (current < 0) return;
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? tiles.length - 1
                  : event.key === 'ArrowRight'
                    ? (current + 1) % tiles.length
                    : event.key === 'ArrowLeft'
                      ? (current + tiles.length - 1) % tiles.length
                      : -1;
            if (next < 0) return;
            event.preventDefault();
            buttons[next].focus();
            choose([tiles[next]]);
          }}
        >
          {tiles.map((item) => (
            <button
              type="button"
              key={item.id}
              className="dock-tile"
              tabIndex={item === selected ? 0 : -1}
              data-tooltip={cardName(item)}
              aria-pressed={selection.includes(item)}
              onClick={() => choose([item])}
            >
              <span className="dock-tile-picture">
                <Icon host={host} id={item.id} size={54} />
              </span>
              <span className="dock-tile-label">
                {Object.hasOwn(en, item.id) ? t(item.id) : cardName(item)}
              </span>
            </button>
          ))}
        </div>
        <div className="cl-line">
          <span>{t('action')}</span>
          <strong>{multiple ? t('group') + ' · ' + count : selectedName}</strong>
          {!multiple && selected.frames ? <span>{t('frames', { n: selected.frames })}</span> : null}
          {chosen.outputBackground === 'transparent' && <span>{t('transparent')}</span>}
          <button
            type="button"
            ref={settingsButton}
            className="cl-toggle"
            aria-expanded={panel === 'settings'}
            onClick={() => (panel === 'settings' ? close() : setPanel('settings'))}
          >
            {t('appearance')}
          </button>
        </div>
      </div>
    );
    return (
      <Layout
        title={t('title')}
        rail={rail}
        stage={stage}
        controls={controls}
        action={{
          execute,
          disabled,
          content: (
            <div className="workflow-run">
              <Button
                type="button"
                variant="default"
                className="create-generate-button workflow-run-button"
                disabled={disabled}
                onClick={execute}
                data-tooltip={block || selectedName}
              >
                {multiple ? t('batch', { count }) : t('review', { name: t(mode) })}
              </Button>
              {failed ? (
                <span role="alert">{t('failed')}</span>
              ) : (
                <span role="status">{block || (multiple ? t('batchHint') : selectedName)}</span>
              )}
            </div>
          ),
        }}
      />
    );
  }
  return { workflows: { [RECIPE_ID]: { View, buildSpec } } };
});
