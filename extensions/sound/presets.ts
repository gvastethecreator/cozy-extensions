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
  const tokens =
    text
      .toLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const reason = tokens.find((word) => presets.some((key) => words[key].includes(word))) ?? '';
  const preset = presets.find((key) => words[key].includes(reason));
  const effect = preset !== 'wind' && preset !== 'rain' && preset !== 'notes';
  let pitch = 0;
  let seconds = 0.8;
  const ignored: string[] = [];
  for (const word of tokens) {
    if (preset && words[preset].includes(word)) continue;
    if (!effect) ignored.push(word);
    else if (['bright', 'high', 'aguda', 'agudo', 'brillante'].includes(word)) pitch = 3;
    else if (['low', 'deep', 'grave'].includes(word)) pitch = -5;
    else if (['short', 'corta', 'corto'].includes(word)) seconds = 0.35;
    else if (['long', 'larga', 'largo'].includes(word)) seconds = 1.6;
    else ignored.push(word);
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
