import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { IconSparkles, IconPlayerStopFilled, IconArrowBackUp, IconX } from '@tabler/icons-react';
import type {
  ExtensionPromptActionProps,
  AnalysisOutcome,
  AnalysisClient,
} from '@cozy-extensions/sdk';
import {
  getProviderCapabilities,
  subscribeProviderCapabilities,
  loadProviderCapabilities,
} from '../shared/domain/analysis/providers';
import {
  checkReply,
  enhancement,
  models,
  ready,
  textRequest,
  type EnhancerSettings,
} from '../shared/enhance';
import { t } from './i18n';
import { host } from './host';
import { Button } from './controls';
import { ensureLibrarySettings, useSettingsStore } from './store/settingsStore';
import { inspectVisualClients } from './services/visualAnalysisClient';

const empty = { provider: '', model: '', instruction: '' };
function useEnhancer(settingsView = false) {
  const { globalSettings, settingsStatus, settingsError, updateGlobalSettings } =
    useSettingsStore();
  const settings = globalSettings.enhancer ?? empty;
  const clients: readonly AnalysisClient[] = useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
  );
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    void ensureLibrarySettings().catch(() => {});
    if (!settingsView && settings.provider) {
      let live = true;
      setChecking(true);
      void loadProviderCapabilities(inspectVisualClients).finally(() => {
        if (live) setChecking(false);
      });
      return () => {
        live = false;
      };
    }
  }, [settingsView, settings.provider]);
  const selected = clients.find((c) => c.id === settings.provider);
  const loading = checking || settingsStatus === 'idle' || settingsStatus === 'loading';
  const issue = loading
    ? t('promptWizard.enhance.checking')
    : settingsError || settingsStatus === 'error'
      ? t('promptWizard.enhance.checkSettings')
      : !settings.provider
        ? t('promptWizard.enhance.chooseProvider')
        : selected?.authentication === 'required'
          ? t('promptWizard.enhance.signIn', { provider: selected.label })
          : !selected || !ready(selected)
            ? t('promptWizard.enhance.unavailable', {
                provider: selected?.label ?? settings.provider,
              })
            : !models(selected).includes(settings.model)
              ? t('promptWizard.enhance.chooseModel')
              : '';
  const update = (change: Partial<EnhancerSettings>) =>
    updateGlobalSettings({ enhancer: { ...settings, ...change } });
  return { settings, clients, selected, loading, issue, update };
}

export function EnhancerSettingsPanel() {
  const { settings, clients, selected, issue, update } = useEnhancer(true);
  const available = clients.filter(ready);
  const options = selected && ready(selected) ? models(selected) : [];
  const defaultName = t('promptWizard.enhance.defaultModel');
  return (
    <section className="pw-enhance-settings">
      <header>
        <IconSparkles size={18} />
        <strong>{t('promptWizard.enhance.title')}</strong>
      </header>
      <label>
        {t('promptWizard.enhance.provider')}
        <select
          className="studio-field"
          value={options.length ? settings.provider : ''}
          onChange={(e) => {
            const client = available.find((c) => c.id === e.target.value);
            if (client) update({ provider: client.id, model: models(client)[0] ?? '' });
          }}
        >
          <option value="" disabled>
            {t('promptWizard.enhance.select')}
          </option>
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('promptWizard.enhance.model')}
        <select
          className="studio-field"
          disabled={!options.length || options[0] === ''}
          value={settings.model}
          onChange={(e) => update({ model: e.target.value })}
        >
          {!options.includes(settings.model) && (
            <option disabled value={settings.model}>
              {settings.model || '—'}
            </option>
          )}
          {options.map((m) => (
            <option key={m} value={m}>
              {m || defaultName}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('promptWizard.enhance.instruction')}
        <input
          className="studio-field"
          maxLength={180}
          value={settings.instruction}
          placeholder={t('promptWizard.enhance.placeholder')}
          onChange={(e) => update({ instruction: e.target.value })}
        />
      </label>
      {issue && (
        <div role="status">
          {issue} · {t('promptWizard.enhance.fix')}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadProviderCapabilities(inspectVisualClients)}
          >
            {t('promptWizard.enhance.refresh')}
          </Button>
        </div>
      )}
      <p>
        {!issue && selected && selected.label + ' · ' + (settings.model || defaultName) + '. '}
        {t('promptWizard.enhance.usage')}
      </p>
    </section>
  );
}

const send = (id: string, cancel = false) =>
  host.api.json<AnalysisOutcome>(cancel ? 'enhance/cancel' : 'enhance', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
  });
export function Enhance(props: ExtensionPromptActionProps) {
  const { prompt, hasStyles, hasReference, workflow, replace, undo, openSettings } = props;
  const { settings, clients, loading, issue } = useEnhancer();
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [offer, setOffer] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    setMessage('');
    setFailed(false);
  }, [prompt, settings.provider, settings.model, issue]);
  const title = t('promptWizard.enhance.title');
  const cancel = t('promptWizard.shell.confirm.cancel');
  const invalid = prompt.length > 4000;
  const status = running
    ? t('promptWizard.enhance.working')
    : message ||
      (offer
        ? t('promptWizard.enhance.edited')
        : !prompt.trim()
          ? ''
          : invalid
            ? t('promptWizard.enhance.tooLong')
            : issue);
  async function run(event: React.MouseEvent) {
    if (active.current) {
      active.current.abort();
      active.current = null;
      setRunning(false);
      setMessage(t('promptWizard.enhance.cancelled'));
      return;
    }
    const input = enhancement.safeParse({ prompt, hasStyles, hasReference, workflow });
    const request = input.success && textRequest(input.data, settings, clients);
    if (!request) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setMessage('');
    setOffer('');
    setRunning(true);
    setFailed(false);
    try {
      const { id } = await host.analysis.authorize(event.nativeEvent, { ...request, kind: 'chat' });
      const stop = () => {
        void send(id, true).catch(() => {});
      };
      if (signal.aborted) {
        stop();
        return;
      }
      signal.addEventListener('abort', stop, { once: true });
      const result = await send(id);
      if (signal.aborted) return;
      if (!result.ok) {
        if (result.code.includes('credits')) {
          setFailed(true);
          setMessage(t('promptWizard.enhance.credits'));
          return;
        }
        throw new Error(result.code);
      }
      const checked = checkReply(prompt, result.value);
      if (checked.error === 'tokens') setMessage(t('promptWizard.enhance.tokens'));
      else if (checked.error === 'unchanged') setMessage(t('promptWizard.enhance.unchanged'));
      else if (checked.error) setMessage(t('promptWizard.enhance.invalid'));
      else if (!replace(checked.prompt)) setOffer(checked.prompt);
    } catch {
      if (!signal.aborted) {
        setFailed(true);
        setMessage(t('promptWizard.enhance.failed'));
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setRunning(false);
      }
    }
  }
  const label = running ? cancel : title;
  const dismiss = t('promptWizard.enhance.dismiss');
  return (
    <div
      className="flex min-w-0 flex-wrap items-center justify-end gap-1 p-1 text-xs"
      style={{ fontSize: 'var(--type-xs)' }}
    >
      <span
        role="status"
        style={{ overflowWrap: 'anywhere', color: failed ? 'var(--wb-danger)' : 'var(--wb-muted)' }}
      >
        {status}
      </span>
      {!running && offer && (
        <>
          <span
            style={{
              width: '100%',
              maxHeight: 90,
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
            }}
          >
            {offer}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              if (replace(offer) || offer === prompt) setOffer('');
            }}
          >
            {t('promptWizard.enhance.apply')}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title={dismiss}
            aria-label={dismiss}
            onClick={() => setOffer('')}
          >
            <IconX size={15} />
          </Button>
        </>
      )}
      {!running && !loading && prompt.trim() && (issue || failed) && !offer && (
        <Button size="sm" variant="ghost" onClick={openSettings}>
          {t('promptWizard.shell.bar.settings')}
        </Button>
      )}
      {undo && (
        <Button variant="ghost" size="sm" onClick={undo}>
          <IconArrowBackUp size={15} />
          {t('promptWizard.enhance.undo')}
        </Button>
      )}
      <button
        type="button"
        className="create-icon-button"
        title={label}
        aria-label={label}
        disabled={!running && (!prompt.trim() || invalid || !!issue)}
        onClick={run}
      >
        {running ? <IconPlayerStopFilled size={15} /> : <IconSparkles size={17} />}
      </button>
    </div>
  );
}
