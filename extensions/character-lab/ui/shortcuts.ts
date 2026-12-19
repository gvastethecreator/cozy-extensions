import {
  characterLabActions,
  type CharacterLabAction,
  type CharacterLabModeId,
} from '../shared/characterLabView';

const shortcuts: Partial<Record<CharacterLabModeId, string[]>> = {
  poses: [
    'poses:front',
    'poses:three_quarter',
    'poses:action_running',
    'poses:action_jumping',
    'poses:action_fighting',
    'poses:action_spellcasting',
    'poses:victory_pose',
    'poses:interaction_waving',
  ],
  spritesheets: [
    'spritesheets:walk',
    'spritesheets:run',
    'spritesheets:jump',
    'spritesheets:dash',
    'spritesheets:dodge_roll',
    'spritesheets:swimming',
    'spritesheets:climbing',
    'spritesheets:magic_spell',
  ],
  scenes: [
    'scenes:char_home',
    'scenes:forest',
    'scenes:tavern',
    'scenes:ancient_temple',
    'scenes:library',
    'scenes:cyberpunk',
    'scenes:urban_rooftop',
    'scenes:mountain',
  ],
  special: [
    'special:outfit_variations',
    'special:turnaround_sheet',
    'special:sticker_sheet',
    'special:pixel_art_portrait',
    'special:tarot_card',
    'special:collectible_figurine',
    'special:transform_cybernetic',
    'special:transform_fire',
  ],
  effects: [
    'effects:zoom_out_fill',
    'effects:low_angle',
    'effects:high_angle',
    'effects:fisheye',
    'effects:day_golden_hour',
    'effects:day_night',
    'effects:bg_remove',
    'effects:bg_blur',
  ],
};

const byId = new Map(characterLabActions.map((action) => [action.id, action]));

export function actionTiles(mode: CharacterLabModeId, selected: CharacterLabAction[]) {
  const defaults = (shortcuts[mode] ?? []).map((id) => byId.get(id)!);
  return selected.length > 1
    ? [...new Set([...selected, ...defaults])].slice(0, 8)
    : defaults.includes(selected[0])
      ? defaults
      : [selected[0], ...defaults.slice(1)];
}
