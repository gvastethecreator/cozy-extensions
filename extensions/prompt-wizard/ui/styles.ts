import { host } from './host';
import type { ExtensionStyle, ExtensionUiHost } from '@cozy-extensions/sdk';
type Input = Parameters<ExtensionUiHost['styles']['draft']>[0];
export type UserStylePresetDraft = Input['draft'];
export type UserStyleVisualDna = UserStylePresetDraft['visualDna'];
export type UserStyleVisualDnaKey = Input['pendingFields'][number];
export const USER_STYLE_VISUAL_DNA_KEYS = [
  'aesthetic',
  'subject_treatment',
  'color_and_tone',
  'lighting_and_shadow',
  'texture_and_material',
  'camera_and_composition',
  'atmosphere_and_mood',
  'rendering_and_quality',
] as const satisfies readonly UserStyleVisualDnaKey[];
export const USER_STYLE_SUPPORTED_TASKS = [
  'image_generate',
  'image_edit',
  'style_preset_card',
  'sprite_sheet',
  'texture_generate',
] as const;
export type StylePresetCatalogSearchResult = ExtensionStyle;
export const listUserStylePresets = async () => ({ styles: await host.styles.search() });
export const getInstalledStylePacksVersion = () => version;
let version = 0;
export function subscribeInstalledStylePacks(notify: () => void) {
  const refresh = () => {
    version++;
    notify();
  };
  window.addEventListener('focus', refresh);
  const off = host.events.subscribe('styles.*', refresh);
  return () => {
    off();
    window.removeEventListener('focus', refresh);
  };
}
