export const presets = ['coin', 'hit', 'jump', 'laser', 'wind', 'rain', 'notes'] as const;
export type Preset = (typeof presets)[number];

const words: Record<Preset, string[]> = {
  coin: ['coin', 'coins', 'moneda', 'monedas', 'treasure', 'tesoro', 'chime'],
  hit: ['hit', 'impact', 'golpe', 'impacto'],
  jump: ['jump', 'salto', 'saltar'],
  laser: ['laser', 'láser', 'zap'],
  wind: ['wind', 'viento'],
  rain: ['rain', 'lluvia'],
  notes: ['notes', 'notas', 'melody', 'melodía'],
};

export function match(text: string) {
  let preset: Preset | undefined;
  let reason = '';
  let pitch = 0;
  let seconds = 0.8;
  const ignored: string[] = [];
  for (const word of text
    .toLowerCase()
    .normalize('NFC')
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    const found = presets.find((key) => words[key].includes(word));
    if (found && !preset) {
      preset = found;
      reason = word;
    } else if (['bright', 'high', 'aguda', 'agudo', 'brillante'].includes(word)) pitch = 3;
    else if (['low', 'deep', 'grave'].includes(word)) pitch = -5;
    else if (['short', 'corta', 'corto'].includes(word)) seconds = 0.35;
    else if (['long', 'larga', 'largo'].includes(word)) seconds = 1.6;
    else if (!found || found !== preset) ignored.push(word);
  }
  return { preset, reason, pitch, seconds, ignored };
}

export type Recipe = {
  preset: Preset;
  seconds: number;
  pitch: number;
  seed: number;
  intensity: number;
  bpm: number;
  bars: number;
  notes: number[];
};
export type Picture = {
  id: string;
  workspaceId: string;
  tags: string[];
  thumbnailUrl: string | null;
};
export type Offer = { preset: Preset; id: string };
