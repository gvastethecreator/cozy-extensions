import type { ExtensionWorkflowDefinition } from '@cozy-extensions/sdk';
import { CHARACTER_LAB_ACTIONS, type CharacterLabAction } from './characterLabCatalog.generated';
import {
  CHARACTER_LAB_ACTION_PRIORITY,
  CHARACTER_LAB_WORKFLOWS,
  resolveCharacterLabControls,
  resolveCharacterLabOutputBackground,
} from './characterLabWorkflows';
export { resolveCharacterLabOutputBackground };
export const RECIPE_ID = 'character-lab';
function buildGenerationBackgroundInstruction(
  background: 'auto' | 'opaque' | 'transparent',
  hasInputImage: boolean,
) {
  if (background === 'transparent') {
    return 'Background: remove the surrounding backdrop and use native transparent alpha in PNG. Keep the requested subject and relevant props. This takes priority over automatic workflow backgrounds or scenery. Do not paint a solid fill, chroma key, checkerboard, or simulated transparency pattern.';
  }
  if (background === 'opaque') {
    return 'Background: use the explicitly selected solid background. Keep the requested subject and apply the chosen fill.';
  }
  return hasInputImage
    ? 'Background: maintain the primary input background and its existing alpha. Follow explicit background or environment changes in the user request or selected action. Do not replace it with an automatic studio fill.'
    : 'Background: follow the background or environment described in the user request and selected action. Use the workflow background only when neither specifies one. If the request calls for no background, use native transparent alpha rather than a painted checkerboard.';
}

export interface CharacterLabPromptOptions {
  subject: string;
  style: string;
  clothing: string;
  bodyType: string;
  expression: string;
  backgroundColor: string;
  labAspectRatio: string;
  referencesCount: number;
  hasSource: boolean;
  additionalPrompt?: string;
  outputBackground?: 'workflow' | 'transparent';
}

function line(label: string, value: string | number | boolean) {
  return `${label}: ${value}`;
}

function getModeInstruction(action: CharacterLabAction) {
  if (action.mode === 'spritesheets') {
    return [
      `Create a clean spritesheet for: ${action.prompt}`,
      action.frames ? `Frame count: ${action.frames}.` : 'Frame count: infer from the action.',
      'Arrange the frames as an evenly spaced horizontal strip or compact grid suitable for extraction.',
      'Keep character scale, silhouette, outfit, palette, and camera angle consistent across frames.',
    ].join('\n');
  }

  if (action.mode === 'scenes') {
    return [
      `Place the character ${action.prompt}`,
      'Integrate the character with coherent lighting, shadows, contact with the ground, reflections when relevant, and environmental color spill.',
    ].join('\n');
  }

  if (action.mode === 'effects') {
    return [
      'Apply this transformation to the source image.',
      action.prompt,
      'Preserve the main subject identity and intent unless the selected effect explicitly changes camera, canvas, lighting, or background.',
    ].join('\n');
  }

  // Catalog pose and variant prompts are sentence tails ("in a full-body shot…", "a tarot card…").
  if (action.mode === 'special') {
    if (/^(a|an|the)\s/i.test(action.prompt)) return `Create ${action.prompt}`;
    if (/^by\s/i.test(action.prompt)) return `Create a new character ${action.prompt}`;
    return `Show the character ${action.prompt}`;
  }
  if (action.mode === 'poses' && !action.isCouplesPose) return `Show the character ${action.prompt}`;
  return action.prompt;
}

function getReferenceLine(action: CharacterLabAction, referencesCount: number) {
  if (referencesCount === 0) return 'No additional reference images supplied.';
  if (!action.isCouplesPose) {
    return `Use ${referencesCount} additional reference image(s) for style, detail, or accessory guidance.`;
  }
  return [
    'Treat the second image as the identity source for Character B.',
    referencesCount > 1 ? 'Treat the third image as the identity source for Character C.' : '',
    referencesCount > 2 ? 'Treat the fourth image as the identity source for Character D.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function buildCharacterLabPrompt(action: CharacterLabAction, options: CharacterLabPromptOptions) {
  const outputBackground = resolveCharacterLabOutputBackground(action.id, options.outputBackground);
  // Sprite sheets need a clean extraction backdrop even when a source image is attached.
  const keepsBackgroundColor = action.mode === 'spritesheets' || !options.hasSource;
  const controls = resolveCharacterLabControls({
    ...options,
    backgroundColor:
      outputBackground === 'transparent' || !keepsBackgroundColor ? '' : options.backgroundColor,
    mode: action.mode,
    category: action.category,
    actionId: action.id,
  });
  const background =
    outputBackground === 'transparent'
      ? 'transparent'
      : action.mode === 'spritesheets' && controls.backgroundColor
        ? 'opaque'
        : 'auto';

  // The action leads: it is the request. Identity, options, and background rules follow.
  const characterOptions = Object.entries({
    Style: controls.style,
    Clothing: controls.clothing,
    'Body type': controls.bodyType,
    Expression: controls.expression,
    'Background color': controls.backgroundColor,
  }).filter(([, value]) => value);
  return [
    getModeInstruction(action),
    line('Subject', options.subject || 'Use the composer prompt as the subject'),
    '',
    'Character identity:',
    options.hasSource
      ? `Treat the first image as the primary identity source${action.isCouplesPose ? ' for Character A' : ''}. Preserve the recognizable identity; the selected action may change body proportions, costume, or surroundings.`
      : 'Create one cohesive original character from the subject description and keep all generated details internally consistent.',
    getReferenceLine(action, options.referencesCount),
    'Do not add text, captions, watermarks, UI chrome, labels, or unrelated extra characters unless the selected action explicitly asks for them.',
    ...(characterOptions.length > 0 ? ['', 'Character options:'] : []),
    ...characterOptions.map(([label, value]) => line(label, value)),
    '',
    buildGenerationBackgroundInstruction(background, options.hasSource),
    CHARACTER_LAB_ACTION_PRIORITY,
    ...(options.additionalPrompt?.trim()
      ? ['', 'Additional instructions:', options.additionalPrompt.trim()]
      : []),
  ].join('\n');
}

export const buildSpec: ExtensionWorkflowDefinition['buildSpec'] = ({
  params,
  task,
  prompt,
  negativePrompt,
  outputBackground,
  references,
}) => {
  const action = CHARACTER_LAB_ACTIONS.find((item) => item.id === params.actionId);
  if (!action || action.capability !== 'ready' || (params.mode !== undefined && action.mode !== params.mode))
    throw new Error('Choose an available Character Lab action in the active mode.');
  if (CHARACTER_LAB_WORKFLOWS[action.mode].requiresSource && !references.length)
    throw new Error('Add a source image to transform.');
  const directives = [
    { label: 'Mode', value: action.mode },
    { label: 'Action', value: action.label },
    { label: 'Action ID', value: action.id },
    ...(action.frames ? [{ label: 'Frames', value: String(action.frames) }] : []),
    ...(action.isCouplesPose
      ? [
          {
            label: 'Couples Or Group Pose',
            value: 'yes: every attached character image is a separate person in the same image.',
          },
        ]
      : []),
  ];
  const instructionFields: string[] = [];
  // Create also stored actionPrompt in older recipes. Its brief may have been edited or expanded.
  if (typeof params.actionPrompt !== 'string') {
    const hasSource = references.length > 0;
    const controls = resolveCharacterLabControls({
      ...params,
      mode: action.mode,
      category: action.category,
      actionId: action.id,
      hasSource,
    });
    const transparent = resolveCharacterLabOutputBackground(action.id, outputBackground === 'transparent' ? 'transparent' : 'workflow') === 'transparent';
    instructionFields.push('subject', 'additionalPrompt');
    for (const [key, value] of Object.entries(controls)) {
      if (!value || key === 'labAspectRatio') continue;
      if (key === 'backgroundColor' && (transparent || (hasSource && action.mode !== 'spritesheets'))) continue;
      instructionFields.push(key);
    }
    const value = buildCharacterLabPrompt(action, {
      ...controls,
      subject: typeof params.subject === 'string' ? params.subject : '',
      additionalPrompt: typeof params.additionalPrompt === 'string' ? params.additionalPrompt : '',
      outputBackground: outputBackground === 'transparent' ? 'transparent' : 'workflow',
      hasSource,
      referencesCount: Math.max(0, references.length - 1),
    });
    directives.push({ label: 'Instructions', value });
  }
  return {
    instructionFields,
    task:
      task ??
      (action.task === 'sprite_sheet'
        ? 'sprite_sheet'
        : action.task === 'image_edit' && references.length
          ? 'image_edit'
          : 'image_generate'),
    prompt,
    negativePrompt,
    directives: {
      protocol: 'recipe-provider-directives/v1',
      recipeId: RECIPE_ID,
      title: 'Character Lab',
      sections: [{ title: 'Character Lab Action', directives }],
    },
    references: references.map((_, i) => ({
      role: i === 0 ? 'input' : 'reference',
      instruction:
        i === 0
          ? 'Use as the primary character identity source.'
          : action.isCouplesPose
            ? 'Identity source for character ' +
              String.fromCharCode(65 + i) +
              ', a separate person in the same image.'
            : 'Style, detail, or accessory reference for the same character.',
    })),
  };
};
