// The workflow's Create view (Extension API 1.3.1). Studio mounts it in place of the workflow's
// built-in view and keeps the Create state; the view reads `params` and asks for changes. On
// Generate, Studio runs the same `buildSpec` as the server and checks its answer.
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { MOODS, poster, RECIPE_ID } from '../shared/poster';

export default defineUi((host) => {
  host.registerMessages('en', {
    mood: 'Mood',
    'mood.calm': 'Calm',
    'mood.bold': 'Bold',
    'mood.tip': 'Sets the poster’s energy. Calm keeps soft contrast; bold pushes color and type.',
  });
  host.registerMessages('es', {
    mood: 'Ánimo',
    'mood.calm': 'Tranquilo',
    'mood.bold': 'Intenso',
    'mood.tip': 'Marca la energía del póster. Tranquilo mantiene contraste suave; intenso empuja color y tipografía.',
  });
  const { ControlDropdown } = uiComponents(host);
  const { Layout, Results } = createComponents(host);

  function View({ params, setParams }: ExtensionWorkflowViewProps) {
    const mood = typeof params.mood === 'string' ? params.mood : 'calm';
    return (
      <Layout
        controls={
          <ControlDropdown
            title={host.t('mood')}
            value={mood}
            options={MOODS.map((value) => ({ value, label: host.t(`mood.${value}`) }))}
            onSelect={(value) => setParams({ ...params, mood: value })}
            tooltip={host.t('mood.tip')}
            icon="sparkles"
          />
        }
      >
        <Results />
      </Layout>
    );
  }

  return { workflows: { [RECIPE_ID]: { View, buildSpec: (input) => poster.buildSpec(input) } } };
});
