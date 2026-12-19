import { useEffect } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/character.params.json';
import { character } from '../shared/character';
import en from './en.json';
import es from './es.json';
import css from './character.css' with { type: 'text' };

const looks: Record<string, string> = {
  'Classic Turnaround': 'turnaround',
  'Isometric Sheet': 'isometric',
  'Dynamic Sheet': 'action',
  'Expression Sheet': 'expressions',
  'Wireframe Sheet': 'wireframe',
  'Anatomy Sheet': 'anatomy',
  'Clothing Layers': 'clothes',
};
const crops: Record<string, string> = {
  'Full Body': 'full', 'Knee Up': 'knee', 'Upper Body': 'torso',
  'Portrait (Headshot)': 'portrait', 'Macro Details': 'details',
};

const controls = schema.properties;
const layoutShots: Record<string, string[]> = {
  'Classic Turnaround': ['Full Body'],
  'Isometric Sheet': ['Full Body'],
  'Dynamic Sheet': ['Full Body', 'Knee Up'],
  'Expression Sheet': ['Upper Body', 'Portrait (Headshot)'],
};

function compatibleShot(layout: string, shot: string) {
  const options = layoutShots[layout] ?? controls.shot.enum;
  return options.includes(shot) ? shot : options[0];
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;
  const { SourceImage, dock } = createComponents(host);
  const { Layout, Group, ChoiceTiles, StageUpload, AdvancedGroup, AdvancedRow, OptionList } = dock!;
  const icon = <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M4 21v-4a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v4M12 3a4 4 0 1 0 .01 0" /></svg>;

  function View({ params, setParams, references, outputBackground, focusPrompt }: ExtensionWorkflowViewProps) {
    const layout = String(params.layout);
    const shot = compatibleShot(layout, String(params.shot));
    const shots = layoutShots[layout] ?? controls.shot.enum;
    const hasReference = references > 0;
    const background = outputBackground === 'transparent' ? 'transparent' : hasReference ? 'source' : 'studio';

    // Restored jobs can have a different crop or a reference that is no longer attached.
    useEffect(() => {
      if (shot !== params.shot || hasReference !== params.hasReference)
        setParams({ ...params, shot, hasReference });
    }, [params, setParams, shot, hasReference]);

    function picker(key: 'style' | 'focus', title: string) {
      return (
        <AdvancedRow label={t(title)} hint={t(key + '.hint')} stack>
          <div className="character-option">
            <OptionList label={t(title)} value={String(params[key])}
              options={controls[key].enum.map((id) => ({
                id, label: key === 'style' && id === controls.style.default
                  ? t(hasReference ? 'style.source' : 'style.prompt') : t(id),
              }))}
              onChange={(value) => setParams({ ...params, [key]: value })} />
            <button type="button" className="dock-auto" aria-label={t(title) + ' · ' + t('auto')}
              aria-pressed={params[key] === controls[key].default}
              data-tooltip={t(params[key] === controls[key].default ? 'auto.on' : 'auto.back')}
              onClick={() => setParams({ ...params, [key]: controls[key].default })}>{t('auto')}</button>
          </div>
        </AdvancedRow>
      );
    }

    return (
      <Layout title={t('title')} icon={icon}
        stage={<>
          <style>{css}</style>
          {hasReference ? (
            <div className="workflow-picture">
              <SourceImage className="sheet-reference" alt={t('picture')} />
            </div>
          ) : (
            <div className="workflow-empty">
              <div className="workflow-empty-art">
                <img src={host.api.url('assets/character.webp')} alt="" />
              </div>
              <StageUpload title={t('empty')} />
              {focusPrompt && (
                <button className="workflow-empty-action" type="button" onClick={focusPrompt}>{t('empty.prompt')}</button>
              )}
            </div>
          )}
        </>}
        primary={<Group name={t('sheetType')}>
          <ChoiceTiles label={t('sheetType')} value={layout}
            choices={controls.layout.enum.map((id) => ({
              id, label: t('sheet.' + looks[id]), hint: t('sheet.' + looks[id] + 'Hint'),
              image: host.api.url('assets/' + id.toLowerCase().replaceAll(' ', '-') + '.webp'),
            }))}
            onChange={(value) => setParams({ ...params, layout: value, shot: compatibleShot(value, shot) })} />
        </Group>}
        controls={<Group>
          <span className="dock-name" tabIndex={0} data-tooltip={t('framing.hint')}>{t('framing')}</span>
          <ChoiceTiles label={t('framing')} value={shot}
            choices={shots.map((id) => ({ id, label: t(id), image: host.api.url('assets/' + crops[id] + '.webp') }))}
            onChange={(value) => setParams({ ...params, shot: value })} />
        </Group>}
        changed={params.focus !== controls.focus.default || params.style !== controls.style.default}
        onReset={() => setParams({ ...params, focus: controls.focus.default, style: controls.style.default })}
        advanced={<>
          <AdvancedGroup title={t('group.design')} icon={icon}>
            <AdvancedRow label={t('identity')} hint={t('identity.hint')} stack>
              <span className="character-value">{t(hasReference ? 'identity.picture' : 'identity.new')}</span>
            </AdvancedRow>
            {picker('focus', 'detailFocus')}
          </AdvancedGroup>
          <AdvancedGroup title={t('group.sheet')} icon={
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M3 4h18v16H3zM9 4v16M15 4v16" />
            </svg>
          }>
            {picker('style', 'artStyle')}
            <AdvancedRow label={t('background')} hint={t('background.hint')} stack>
              <span className="character-value">{t('background.' + background)}</span>
            </AdvancedRow>
          </AdvancedGroup>
        </>}
      />
    );
  }

  return { workflows: { character: { View, buildSpec: character.buildSpec } } };
});
