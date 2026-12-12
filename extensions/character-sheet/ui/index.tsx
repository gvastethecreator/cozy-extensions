import { useEffect } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/character.params.json';
import { character } from '../shared/character';
import en from './en.json';
import es from './es.json';
import css from './character.css' with { type: 'text' };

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
  const { Layout, Results } = createComponents(host);
  const { ControlDropdown } = uiComponents(host);

  function View({ params, setParams, references }: ExtensionWorkflowViewProps) {
    const layout = String(params.layout);
    const shot = compatibleShot(layout, String(params.shot));
    const shots = layoutShots[layout] ?? controls.shot.enum;
    const hasReference = references > 0;

    // Restored jobs can have a different crop or a reference that is no longer attached.
    useEffect(() => {
      if (shot !== params.shot || hasReference !== params.hasReference)
        setParams({ ...params, shot, hasReference });
    }, [params, setParams, shot, hasReference]);

    function picker(key: 'layout' | 'shot' | 'style' | 'focus', title: string) {
      const options = key === 'shot' ? shots : controls[key].enum;
      return (
        <ControlDropdown
          title={host.t(title)}
          value={key === 'shot' ? shot : String(params[key])}
          options={options.map((value) => ({ value, label: host.t(value) }))}
          onSelect={(value) => {
            const next = { ...params, [key]: value };
            if (key === 'layout') next.shot = compatibleShot(value, shot);
            setParams(next);
          }}
        />
      );
    }

    return (
      <Layout
        controls={
          <>
            <style>{css}</style>
            {picker('layout', 'sheetType')}
            {shots.length === 1 ? (
              <div className="character-sheet-framing">
                {host.t('framing')}
                <strong>{host.t(shot)}</strong>
              </div>
            ) : picker('shot', 'framing')}
            <details className="character-sheet-advanced">
              <summary>{host.t('advanced')}</summary>
              <div>
                {picker('focus', 'detailFocus')}
                {picker('style', 'artStyle')}
              </div>
            </details>
          </>
        }
      >
        <Results />
      </Layout>
    );
  }

  return { workflows: { character: { View, buildSpec: character.buildSpec } } };
});
