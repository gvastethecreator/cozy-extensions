import { t } from '../i18n';
/** Manual exchange is no installed client, so its name and line come from Cozy's i18n. */
export const clientLabel = (id: string, fallback: string) => {
  if (id === 'manual') return t('promptWizard.analysis.manual.option');
  if (id === 'codex') return 'Codex CLI';
  if (id === 'local-model') return 'Built-in Local Vision';
  return fallback;
};
