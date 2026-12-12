import spanishLabels from './labels.es.json';

export const labels: Readonly<Record<string, string>> = spanishLabels;

export function normalizeSearch(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}
