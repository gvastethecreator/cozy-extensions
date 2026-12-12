import { useMemo, useState } from 'react';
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
      const batch = actions
        .filter((action) => action.capability === 'ready' && action.batchRecommended)
        .slice(0, 8);
      return { category, actions, batch };
    })
    .filter((group) => group.actions.length);
};

export default defineUi((host) => {
  const { t } = host;
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout } = createComponents(host);
  const { Button } = uiComponents(host);
  function View(props: ExtensionWorkflowViewProps) {
    const mode =
      characterLabModes.find((m) => m.id === (props.aliasView ?? props.params.mode))?.id ?? 'poses';
    const { params, setParams, prompt, generateBlock, isGenerating, reviewActions, references } =
      props;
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
    const categoryId = characterLabCategories.find(
      (c) => c.mode === mode && c.label === selected.category,
    )?.id;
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
    const change = (patch: Record<string, string>) => {
      setFailed(false);
      setParams({ ...params, mode, actionId: selected.id, additionalPrompt: prompt, ...patch });
    };
    const request = (action: CharacterLabAction) => ({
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
            : generateBlock || (!reviewActions ? t('unavailable') : '');
    const disabled = !!block || pending || isGenerating;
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
    const extra = allowed.filter((key) => !workflow.primaryControls.includes(key));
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
    const controls = (
      <div className="cl-side">
        <style>{css}</style>
        <div className="cl-choice">
          <Icon host={host} id={selected.id} size={52} />
          <div>
            <b>{selectedName}</b>
            <p>
              {display('category:' + categoryId, selected.category)}
              {selected.frames ? ' · ' + t('frames', { n: selected.frames }) : ''}
            </p>
          </div>
        </div>
        {block && <p role="status">{block}</p>}
        {chosen.outputBackground === 'transparent' && <p>{t('transparent')}</p>}
        <Source host={host} props={props} />
        <label>
          {t('subject')}
          <textarea
            rows={2}
            placeholder={t('subjectHint')}
            value={subject}
            onChange={(e) => change({ subject: e.target.value })}
          />
        </label>
        {workflow.primaryControls.filter((key) => allowed.includes(key)).map(field)}
        {extra.length > 0 && (
          <details className="cl-details">
            <summary>{t('appearance')}</summary>
            {extra.map(field)}
          </details>
        )}
        <details className="cl-details">
          <summary>{t('prompt')}</summary>
          <p className="cl-prompt">{chosen.prompt}</p>
        </details>
        {failed && <p role="alert">{t('failed')}</p>}
        <Button disabled={disabled} onClick={() => void review([selected])}>
          {block && selected.capability !== 'ready'
            ? t('unavailable')
            : t('review', { name: selectedName })}
        </Button>
      </div>
    );
    return (
      <Layout controls={controls} editorLabel={t('title')}>
        <div className="cl-browser">
          <div className="cl-head">
            {!props.aliasView && (
              <div className="cl-actions">
                {characterLabModes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={m.id === mode}
                    onClick={() => {
                      if (m.id !== mode) setParams({ mode: m.id });
                    }}
                  >
                    <Icon host={host} id={CHARACTER_LAB_WORKFLOWS[m.id].actionId} />
                    {t(m.id)}
                  </button>
                ))}
              </div>
            )}
            <div className="cl-filter">
              {props.aliasView && <strong>{t(mode)}</strong>}
              <input
                type="search"
                value={search}
                aria-label={t('search')}
                placeholder={t('search')}
                onChange={(e) => setSearch(e.target.value)}
              />
              <span aria-live="polite">
                {t('available', {
                  count: groups.reduce(
                    (n, g) => n + g.actions.filter((a) => a.capability === 'ready').length,
                    0,
                  ),
                })}
              </span>
            </div>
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
                      disabled={disabled}
                      title={t('batchDetail')}
                      aria-label={
                        t('batch', { count: batch.length }) +
                        ' · ' +
                        display('category:' + category.id, category.label)
                      }
                      onClick={() => void review(batch)}
                    >
                      {t('batch', { count: batch.length })}
                    </button>
                  )}
                </div>
                <div className="cl-grid">
                  {actions.map((action) => (
                    <button
                      type="button"
                      key={action.id}
                      aria-pressed={action.id === selected.id}
                      title={action.prompt}
                      onClick={() => change({ actionId: action.id })}
                    >
                      <Icon host={host} id={action.id} size={58} />
                      {display(action.id, action.label)}
                      {action.capability !== 'ready' && <small>{t('unavailable')}</small>}
                    </button>
                  ))}
                </div>
              </section>
            ))}
            {!groups.length && <p>{t('notFound')}</p>}
          </div>
        </div>
      </Layout>
    );
  }
  return { workflows: { [RECIPE_ID]: { View, buildSpec } } };
});
