import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { SpriteAtlasRowStatus, SpriteAtlasRunStatus } from '../shared/contract';
import type { Tone } from '../../shared/view';
import en from './en.json';
import es from './es.json';

/** A row's readable name. The id stays the name in the manifest; an unknown one shows as it is. */
export function rowName(t: ExtensionUiHost['t'], id: string) {
  const [, base = id, side] = /^(.+?)-(up|down|left|right|ne|nw|se|sw)$/.exec(id) ?? [];
  const key = 'row.' + base;
  if (!(key in en)) return id;
  return side ? t(key) + ' · ' + t('side.' + side) : t(key);
}

export const ROW_TONES: Record<SpriteAtlasRowStatus, Tone> = {
  planned: 'off',
  generating: 'busy',
  raw_imported: 'good',
  blocked: 'bad',
  extracted: 'good',
};

export const RUN_TONES: Record<SpriteAtlasRunStatus, Tone> = {
  draft: 'off',
  prepared: 'ready',
  waiting_for_rows: 'ready',
  ready_to_extract: 'ready',
  composed: 'good',
  qa_passed: 'good',
  blocked: 'bad',
};

/** How much a row holds: frames when it moves, pieces when it does not. */
export function frameText(t: ExtensionUiHost['t'], n: number, temporal: boolean) {
  return !temporal ? t('pieceCount', { n }) : n === 1 ? t('frameOne') : t('frameCount', { n });
}

/** Why a row is blocked. The text this view saved follows the current language; an agent's own text stays. */
export function blockedText(t: ExtensionUiHost['t'], blocked: { userMessage: string; suggestion: string }) {
  const own = (key: 'blockedMessage' | 'blockedHint', text: string) =>
    text === en[key] || text === es[key] ? t(key) : text;
  return own('blockedMessage', blocked.userMessage) + ' ' + own('blockedHint', blocked.suggestion);
}
