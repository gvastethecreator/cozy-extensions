import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { IconWand, IconPlayerStopFilled, IconArrowBackUp, IconX } from '@tabler/icons-react';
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
  const es = host.language() === 'es';
  const selected = clients.find((c) => c.id === settings.provider);
  const loading = checking || settingsStatus === 'idle' || settingsStatus === 'loading';
  const issue = loading
    ? es
      ? 'Comprobando…'
      : 'Checking…'
    : settingsError || settingsStatus === 'error'
      ? es
        ? 'Revisa los ajustes'
        : 'Check settings'
      : !settings.provider
        ? es
          ? 'Elige un proveedor'
          : 'Choose a provider'
        : selected?.authentication === 'required'
          ? (es ? 'Inicia sesión en ' : 'Sign in to ') + selected.label
          : !selected || !ready(selected)
            ? (selected?.label ?? settings.provider) +
              (es ? ' no está disponible' : ' is unavailable')
            : !models(selected).includes(settings.model)
              ? es
                ? 'Elige otro modelo'
                : 'Choose another model'
              : '';
  const update = (change: Partial<EnhancerSettings>) =>
    updateGlobalSettings({ enhancer: { ...settings, ...change } });
  return { settings, clients, selected, loading, issue, es, update };
}

export function EnhancerSettingsPanel() {
  const { settings, clients, selected, issue, es, update } = useEnhancer(true);
  const available = clients.filter(ready);
  const options = selected && ready(selected) ? models(selected) : [];
  const defaultName = es ? 'Predeterminado' : 'Provider default';
  return (
    <section className="pw-enhance-settings">
      <header>
        <IconWand size={18} />
        <strong>{es ? 'Mejorar prompt' : 'Enhance prompt'}</strong>
      </header>
      <label>
        {es ? 'Proveedor' : 'Provider'}
        <select
          className="studio-field"
          value={options.length ? settings.provider : ''}
          onChange={(e) => {
            const client = available.find((c) => c.id === e.target.value);
            if (client) update({ provider: client.id, model: models(client)[0] ?? '' });
          }}
        >
          <option value="" disabled>
            {es ? 'Selecciona…' : 'Select…'}
          </option>
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        {es ? 'Modelo' : 'Model'}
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
        {es ? 'Instrucción opcional' : 'Optional instruction'}
        <input
          className="studio-field"
          maxLength={180}
          value={settings.instruction}
          placeholder={es ? 'Siempre en inglés' : 'Keep it short'}
          onChange={(e) => update({ instruction: e.target.value })}
        />
      </label>
      {issue && (
        <div role="status">
          {issue} · {es ? 'Revisa Proveedores o elige otro.' : 'Check Providers or choose another.'}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void loadProviderCapabilities(inspectVisualClients)}
          >
            {es ? 'Revisar' : 'Refresh'}
          </Button>
        </div>
      )}
      <p>
        {!issue && selected && selected.label + ' · ' + (settings.model || defaultName) + '. '}
        {es
          ? 'Cada mejora usa la cuota del proveedor elegido.'
          : 'Each enhancement uses the selected provider’s quota.'}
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
  const { settings, clients, loading, issue, es } = useEnhancer();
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
  const title = es ? 'Mejorar prompt' : 'Enhance prompt';
  const cancel = es ? 'Cancelar' : 'Cancel';
  const invalid = prompt.length > 4000;
  const status = running
    ? es
      ? 'Mejorando…'
      : 'Enhancing…'
    : message ||
      (offer
        ? es
          ? 'Tu texto cambió'
          : 'Your text changed'
        : !prompt.trim()
          ? ''
          : invalid
            ? es
              ? 'Máximo 4000 caracteres'
              : '4000 characters maximum'
            : issue);
  async function run(event: React.MouseEvent) {
    if (active.current) {
      active.current.abort();
      active.current = null;
      setRunning(false);
      setMessage(es ? 'Cancelado' : 'Cancelled');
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
          setMessage(es ? 'Revisa el uso y los créditos.' : 'Check usage and credits.');
          return;
        }
        throw new Error(result.code);
      }
      const checked = checkReply(prompt, result.value);
      if (checked.error === 'tokens')
        setMessage(
          es
            ? 'Cambió un token o una cita. Conservamos tu texto.'
            : 'A token or quote changed. Your text is intact.',
        );
      else if (checked.error === 'unchanged') setMessage(es ? 'Sin cambios' : 'No changes');
      else if (checked.error)
        setMessage(es ? 'Respuesta inválida. Reintenta.' : 'Invalid reply. Try again.');
      else if (!replace(checked.prompt)) setOffer(checked.prompt);
    } catch {
      if (!signal.aborted) {
        setFailed(true);
        setMessage(es ? 'Falló la mejora. Reintenta.' : 'Enhancement failed. Try again.');
      }
    } finally {
      if (active.current === controller) {
        active.current = null;
        setRunning(false);
      }
    }
  }
  const label = running ? cancel : title;
  const dismiss = es ? 'Descartar' : 'Dismiss';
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
            {es ? 'Aplicar' : 'Apply'}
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
          {es ? 'Ajustes' : 'Settings'}
        </Button>
      )}
      {undo && (
        <Button variant="ghost" size="sm" onClick={undo}>
          <IconArrowBackUp size={15} />
          {es ? 'Deshacer' : 'Undo'}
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
        {running ? <IconPlayerStopFilled size={15} /> : <IconWand size={17} />}
      </button>
    </div>
  );
}
