import { host } from '../host';
import { promptWizardEn } from './en';
import { promptWizardEs } from './es';
export type PluralForms = { one: string; other: string };
export type PromptWizardMessages = typeof promptWizardEn;
export type WizardMessageKey = keyof PromptWizardMessages;
export type TranslationKey = WizardMessageKey;
export const getLanguage = () => host.language();
const locale = () => (getLanguage() === 'es' ? 'es-ES' : 'en-US');
export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  new Intl.NumberFormat(locale(), options).format(value);
export const formatPercent = (value: number, options?: Intl.NumberFormatOptions) =>
  formatNumber(value / 100, { style: 'percent', ...options });
const formatDate = (value: number | string | Date, options?: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale(), options).format(new Date(value));
const messages: Record<'en' | 'es', Record<string, string | PluralForms>> = {
  en: promptWizardEn,
  es: promptWizardEs,
};
export function translate(key: `promptWizard.${string}`, params: Record<string, unknown> = {}) {
  const msg = messages[getLanguage()][key] ?? messages.en[key] ?? key;
  const text = typeof msg === 'string' ? msg : Number(params.count) === 1 ? msg.one : msg.other;
  return text.replace(/\{([\w.]+)\}/g, (raw, name: string) => {
    const v = params[name];
    return typeof v === 'number' ? formatNumber(v) : v == null ? raw : String(v);
  });
}
export const t: (key: WizardMessageKey, params?: Record<string, unknown>) => string = translate;
export const useT = () => ({ t, formatDate, formatNumber });
