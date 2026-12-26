import { expect, test } from 'bun:test';
import manifest from '../extension.json';
import { characterLabActions, characterLabModes } from '../shared/characterLabView';
import { buildCharacterLabParams, createCharacterLabViewDraft } from '../shared/characterLabDraft';
import { CHARACTER_LAB_WORKFLOWS } from '../shared/characterLabWorkflows';
import { buildSpec, buildCharacterLabPrompt, RECIPE_ID } from '../shared/workflow';
import { labels } from '../ui/labels';

test('each view offers only its ready actions, with translated names and matching defaults', async () => {
  const { views } = manifest.code.contributes.workflows[0];
  expect(views.map(({ alias }) => alias)).toEqual([
    'character-poses', 'character-sprites', 'character-scenes', 'character-variants', 'character-transforms',
  ]);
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
    expect(defaults.labAspectRatio).toBe(CHARACTER_LAB_WORKFLOWS[id].aspectRatio);
    expect(view?.actions).toContain(defaults.actionId);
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

test('the action controls both the effective settings and the instructions without mutating the draft', () => {
  for (const mode of ['scenes', 'effects', 'special'] as const) {
    const draft = {
      ...createCharacterLabViewDraft(mode), backgroundColor: '#FFFFFF', expression: 'Neutral',
      clothing: 'Fantasy Knight Armor', prompt: 'Keep the red scarf',
    };
    const params = buildCharacterLabParams(mode, draft, 'A traveler', 1);
    const action = characterLabActions.find(({ id }) => id === draft.actionId)!;
    const prompt = buildCharacterLabPrompt(action, {
      ...draft, subject: params.subject, additionalPrompt: draft.prompt, referencesCount: 0, hasSource: true,
    });
    expect(prompt).toContain(draft.prompt);
    expect(prompt).toContain('selected action takes precedence');
    for (const output of [prompt, JSON.stringify(params)]) {
      if (mode === 'special') expect(output).not.toContain(draft.clothing);
      else {
        expect(output).not.toContain(draft.backgroundColor);
        expect(output).not.toContain(draft.expression);
      }
    }
    expect(draft.clothing).toBe('Fantasy Knight Armor');
    expect(createCharacterLabViewDraft(mode).prompt).toBe('');
  }
  const poses = { ...createCharacterLabViewDraft('poses'), expression: 'Happy' };
  const expressions = { ...poses, actionId: 'poses:expressions' };
  expect(buildCharacterLabParams('poses', expressions, '', 1).expression).toBe('');
  expect(buildCharacterLabParams('poses', poses, '', 1).expression).toBe('Happy');
  expect(buildCharacterLabParams('poses', { ...poses, expression: '' }, '', 1).expression).toBe('');
});

test('source roles, fill and transparency agree with the chosen action', async () => {
  function compile(id: string, count: number, subject = 'A courier') {
    const action = characterLabActions.find((entry) => entry.id === id)!;
    const draft = { ...createCharacterLabViewDraft(action.mode), actionId: id, expression: 'Happy' };
    const params = buildCharacterLabParams(action.mode, draft, subject, count);
    const prompt = buildCharacterLabPrompt(action, {
      ...draft, subject: params.subject, hasSource: params.hasSource, referencesCount: params.referencesCount,
    });
    return { recipeId: RECIPE_ID, task: null, prompt, negativePrompt: null, params,
      references: Array.from({ length: count }, (_, n) => ({ id: 'example.person-' + n })) };
  }
  const front = compile('poses:front', 0);
  expect(front.prompt).toContain('Show the character in a full-body shot from the front');
  expect(front.prompt).not.toContain('Preserve Original');
  const { actionId, subject, expression, backgroundColor } = front.params;
  const direct = await buildSpec({
    ...front,
    prompt: 'Keep $& and {{notes}}',
    params: { actionId, subject, expression, backgroundColor },
  });
  expect(direct.prompt).toBe('Keep $& and {{notes}}');
  expect(direct.directives.sections[0].directives).toContainEqual({
    label: 'Instructions',
    value: front.prompt,
  });
  const reviewed = await buildSpec(front);
  expect(reviewed.task).toBe('image_generate');
  expect(reviewed.directives.sections[0].directives.map(({ label }) => label)).not.toContain(
    'Instructions',
  );
  const composed = compile('poses:front', 0, 'a knight with {red|blue} hair');
  const resolved = { ...composed, prompt: composed.prompt.replace('{red|blue}', 'red') };
  expect(resolved.prompt).toContain('red hair');
  const first = await buildSpec(resolved);
  expect(first.prompt).toBe(resolved.prompt);
  expect(first.directives).toEqual(reviewed.directives);
  expect(await buildSpec(structuredClone(resolved))).toEqual(first);

  // A saved view recipe predating direct requests already carried this action metadata.
  const saved = {
    ...resolved,
    params: {
      actionId,
      actionLabel: 'Front',
      actionPrompt: composed.params.actionPrompt,
      subject: composed.params.subject,
    },
  };
  expect(await buildSpec(saved)).toEqual(first);
  const edited = 'Show only the blue helmet.';
  expect(await buildSpec({ ...saved, prompt: edited })).toEqual({ ...first, prompt: edited });
  expect((await buildSpec(compile('poses:front', 1))).task).toBe('image_edit');
  expect(compile('poses:expressions', 1).prompt).not.toContain('Expression: Happy');
  const pixel = compile('special:pixel_art_portrait', 1);
  expect(pixel.prompt).toContain('Create a detailed pixel art portrait');
  expect(pixel.prompt).not.toContain('Style: Preserve Original');
  expect(pixel.prompt).toContain('Clothing: Preserve Original');
  const group = compile('poses:couples_holding_hands', 4);
  expect(group.prompt).toContain('Treat the second image as the identity source for Character B. Treat the third image as the identity source for Character C.');
  expect((await buildSpec(group)).references?.[2].instruction).toContain('character C');
  expect(group.prompt).toContain('Treat the fourth image as the identity source for Character D.');
  expect((await buildSpec(group)).references?.[3].instruction).toContain('character D');
  const sprite = compile('spritesheets:walk', 2);
  expect(sprite.params.frames).toBe(4);
  expect(sprite.prompt).toContain('Background color: #FFFFFF');
  expect(sprite.prompt).toContain('use the explicitly selected solid background');
  const spec = await buildSpec(sprite);
  expect(spec.task).toBe('sprite_sheet');
  expect(spec.references).toEqual([
    { role: 'input', instruction: 'Use as the primary character identity source.' },
    { role: 'reference', instruction: 'Style, detail, or accessory reference for the same character.' },
  ]);
  expect(spec.quality).toBeUndefined();
  expect(spec.directives.sections[0].directives).toContainEqual({ label: 'Action ID', value: 'spritesheets:walk' });
  const removal = compile('effects:bg_remove', 1);
  expect(removal.prompt).toContain('native transparent alpha');
  expect(removal.prompt).not.toContain('maintain the primary input background');
  expect(() => buildSpec({ ...removal, references: [] })).toThrow('source image');
  expect(() => buildSpec({ ...front, params: { ...front.params, mode: 'scenes' } })).toThrow('active mode');
  expect(() => buildSpec({ ...front, params: { ...front.params, actionId: 'poses:retired' } })).toThrow('available');
});
