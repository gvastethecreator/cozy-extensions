import { EnhancerSettingsPanel } from './Enhance';
import { useEffect, useRef, useState } from 'react';
import { AnalysisClientSelector, ClaudeCodeOptions } from './components/AnalysisClientsSettings';
import { WizardHatIcon } from './components/WizardHatIcon';
import { Button } from './controls';
import { useSettingsStore, adoptLibrarySettings } from './store/settingsStore';
import { exportDatabase, importDatabase, MAX_LIBRARY_BACKUP_BYTES } from './services/storage';
import { getLanguage, t } from './i18n';
import {
  selectedAnalysisProviderId,
  replaceProviderCapabilities,
} from '../shared/domain/analysis/providers';
import { inspectVisualClients } from './services/visualAnalysisClient';
import { host } from './host';
import type { ExtensionRuntimeSummary } from '@cozy-extensions/sdk';
function LocalModelPicker() {
  const [runtime, setRuntime] = useState<ExtensionRuntimeSummary>();
  const [failed, setFailed] = useState(false);
  const { globalSettings, updateGlobalSettings } = useSettingsStore();
  const es = getLanguage() === 'es';
  useEffect(() => {
    const abort = new AbortController();
    void host.api
      .json<{ runtime: ExtensionRuntimeSummary }>('visual/providers', { signal: abort.signal })
      .then((data) => setRuntime(data.runtime))
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, []);
  if (failed)
    return (
      <p role="alert">
        {es
          ? 'No se pudieron leer los modelos. Vuelve a abrir Ajustes.'
          : 'Could not read models. Reopen Settings to retry.'}
      </p>
    );
  if (!runtime) return <p role="status">{t('promptWizard.shell.loadingTool')}</p>;
  if (!runtime.available) return <p>{t('promptWizard.settings.status.localUnsupported')}</p>;
  const models = runtime.models.filter((model) => model.installed);
  if (!runtime.engineInstalled || !models.length)
    return (
      <p>
        {es
          ? 'Instala el motor y un modelo en Extensiones para usar el análisis local.'
          : 'Install the engine and a model in Extensions to analyze locally.'}
      </p>
    );
  const chosen = globalSettings.localModelId;
  return (
    <label>
      {es ? 'Modelo instalado' : 'Installed model'}
      <select
        className="studio-field w-full"
        value={chosen ?? ''}
        onChange={(event) => updateGlobalSettings({ localModelId: event.target.value })}
      >
        <option value="" disabled>
          {es ? 'Predeterminado del motor' : 'Engine default'}
        </option>
        {chosen && !models.some((model) => model.id === chosen) && (
          <option disabled value={chosen}>
            {es ? 'Elige otro modelo' : 'Select another model'}
          </option>
        )}
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {model.label}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Settings() {
  const { settingsError, globalSettings, settingsStatus, updateGlobalSettings } =
    useSettingsStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [backup, setBackup] = useState<File>();
  const picker = useRef<HTMLInputElement>(null);
  const es = getLanguage() === 'es';
  const load = () => adoptLibrarySettings().catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  const agent = selectedAnalysisProviderId(globalSettings.analysisProviderId);
  async function action(run: () => Promise<void>) {
    setError(false);
    setBusy(true);
    try {
      await run();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function download() {
    const data = await exportDatabase();
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const link = document.createElement('a');
    link.download = 'prompt-wizard.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function restore() {
    if (!backup || backup.size > MAX_LIBRARY_BACKUP_BYTES) throw new Error();
    await importDatabase(await backup.text());
    setBackup(undefined);
    host.library.changed();
  }
  return (
    <section aria-label="Prompt Wizard" className="pw-preferences">
      <header>
        <WizardHatIcon />
        <strong>Prompt Wizard</strong>
        <span>
          {busy || settingsStatus === 'loading'
            ? t('promptWizard.shell.loadingTool')
            : settingsError || error
              ? es
                ? 'Revisar'
                : 'Check settings'
              : es
                ? 'Activo'
                : 'Enabled'}
        </span>
      </header>
      {settingsError && (
        <div role="alert">
          {settingsError} <Button onClick={load}>{t('promptWizard.shell.library.retry')}</Button>
        </div>
      )}
      {settingsStatus === 'ready' && (
        <>
          <EnhancerSettingsPanel />
          <AnalysisClientSelector
            label={t('promptWizard.settings.agent.defaultLabel')}
            value={agent}
            onChange={(analysisProviderId) => updateGlobalSettings({ analysisProviderId })}
          />
          {agent === 'claude-code' && <ClaudeCodeOptions />}
          {agent === 'local-model' && <LocalModelPicker />}
          <label>
            <input
              type="checkbox"
              checked={globalSettings.enableHighFidelity !== false}
              onChange={(event) =>
                updateGlobalSettings({ enableHighFidelity: event.target.checked })
              }
            />
            {es
              ? 'Priorizar detalles físicos en los prompts'
              : 'Prefer physical details in prompts'}
          </label>
          <footer>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                action(async () => replaceProviderCapabilities(await inspectVisualClients()))
              }
            >
              {es ? 'Revisar agentes' : 'Refresh agents'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => action(download)}>
              {es ? 'Exportar biblioteca' : 'Export library'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => picker.current?.click()}>
              {es ? 'Restaurar copia' : 'Restore backup'}
            </Button>
          </footer>
          <input
            hidden
            type="file"
            accept=".json"
            ref={picker}
            onChange={(event) => {
              setBackup(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          {backup && (
            <div role="alert">
              <p>
                {es
                  ? 'Esta copia reemplazará los datos de la extensión.'
                  : 'This backup will replace the extension library.'}{' '}
                {backup.name}
              </p>
              <Button disabled={busy} onClick={() => action(restore)}>
                {es ? 'Reemplazar biblioteca' : 'Replace library'}
              </Button>
              <Button variant="ghost" onClick={() => setBackup(undefined)}>
                {es ? 'Cancelar' : 'Cancel'}
              </Button>
            </div>
          )}
          {error && (
            <p role="alert">
              {es
                ? 'No se pudo completar. Comprueba la conexión o el archivo y vuelve a intentarlo.'
                : 'Could not finish. Check the connection or backup and try again.'}
            </p>
          )}
        </>
      )}
    </section>
  );
}
