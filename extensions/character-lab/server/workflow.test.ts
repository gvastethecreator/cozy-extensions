import { expect, test } from 'bun:test';
import manifest from '../extension.json';
import { characterLabActions, characterLabModes } from '../shared/characterLabView';
import { createCharacterLabViewDraft } from '../shared/characterLabDraft';
import { CHARACTER_LAB_WORKFLOWS } from '../shared/characterLabWorkflows';
import { buildSpec, RECIPE_ID } from '../shared/workflow';
import { labels } from '../ui/labels';

test('each view offers only its ready actions, with translated names and matching defaults', async () => {
  const { views } = manifest.code.contributes.workflows[0];
  for (const { id } of characterLabModes) {
    const view = views.find((item) => item.mode === id);
    const actions = characterLabActions.filter((item) => item.mode === id && item.capability === 'ready');
    expect(view?.actions ?? []).toEqual(actions.map((item) => item.id));
    if (!actions.length) continue;
    expect(view?.alias).toBeTruthy();
    expect(view?.requiresSource ?? false).toBe(CHARACTER_LAB_WORKFLOWS[id].requiresSource);
    expect(view?.sheetFillParam).toBe(id === 'spritesheets' ? 'backgroundColor' : undefined);
    const { prompt, batchCount, outputBackground, ...defaults } = createCharacterLabViewDraft(id);
    expect(view?.defaults).toEqual(defaults);
    const selected = actions[0];
    const spec = await buildSpec({
      recipeId: RECIPE_ID, task: null, prompt: 'A courier', negativePrompt: null,
      params: { ...defaults, mode: id, actionId: selected.id },
      references: view?.requiresSource ? [{ id: 'example.subject' }] : [],
    });
    expect(spec.prompt).toBe('A courier');
    expect(spec.directives.sections[0].directives).toContainEqual({ label: 'Action ID', value: selected.id });
    expect(spec.directives.sections[0].directives).toContainEqual({ label: 'Mode', value: id });
    expect(actions.every(({ id }) => labels[id]?.trim())).toBe(true);
  }
});
