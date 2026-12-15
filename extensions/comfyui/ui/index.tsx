import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionComfyStartResult } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { LauncherStatus } from '../server';
import css from './launcher.css' with { type: 'text' };

export default defineUi((host) => {
  host.registerMessages('en', {
    title: 'Local ComfyUI', refresh: 'Refresh', start: 'Start', stop: 'Stop', open: 'Open Desktop',
    allowed: 'Allowed', ask: 'Approval required', other: 'Managed outside Studio', manual: 'Open manually',
    empty: 'No ComfyUI installation detected.', profile: 'Launch profile', default: 'Default',
    lowvram: 'Low VRAM', cpu: 'CPU', idle: 'Stop new servers after idle minutes', save: 'Save',
    grant: 'Approve this installation in Studio, then start it again.',
    desktop: 'Click Launch in Comfy Desktop, then refresh here.',
    failed: 'Could not complete the action. Refresh to check the server.',
    saved: 'Idle time saved for new servers.', loading: 'Checking ComfyUI…', working: 'Waiting for ComfyUI…',
  });
  host.registerMessages('es', {
    title: 'ComfyUI local', refresh: 'Actualizar', start: 'Iniciar', stop: 'Detener', open: 'Abrir Desktop',
    allowed: 'Permitida', ask: 'Requiere permiso', other: 'Fuera de Studio', manual: 'Abrir manualmente',
    empty: 'No se detectó ninguna instalación de ComfyUI.', profile: 'Perfil de inicio', default: 'Predeterminado',
    lowvram: 'Poca VRAM', cpu: 'CPU', idle: 'Minutos de inactividad para nuevos servidores', save: 'Guardar',
    grant: 'Permite esta instalación en Studio y vuelve a iniciarla.',
    desktop: 'Pulsa Launch en Comfy Desktop y actualiza esta lista.',
    failed: 'No se pudo completar la acción. Actualiza la lista para comprobar el servidor.',
    saved: 'Tiempo guardado para nuevos servidores.', loading: 'Consultando ComfyUI…', working: 'Esperando a ComfyUI…',
  });
  const { Button, Input } = uiComponents(host);
  const { t } = host;

  function SettingsPanel() {
    const [status, setStatus] = useState<LauncherStatus | null>(null);
    const [minutes, setMinutes] = useState<string | null>(null);
    const [profile, setProfile] = useState('default');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [failed, setFailed] = useState(false);
    const latest = useRef(0);
    const refresh = async () => {
      const revision = ++latest.current;
      try {
        const next = await host.api.json<LauncherStatus>('status');
        if (revision !== latest.current) return;
        setStatus(next);
        setFailed(false);
        if (next.installs.some((install) => install.running)) setMessage('');
      } catch {
        if (revision === latest.current) setFailed(true);
      }
    };
    useEffect(() => {
      void refresh();
      return host.events.subscribe('comfy.launcher', () => void refresh());
    }, []);

    const act = async (path: 'start' | 'stop' | 'idle', args: Record<string, unknown>) => {
      setBusy(true);
      setFailed(false);
      setMessage('');
      try {
        const result = await host.api.json<ExtensionComfyStartResult | { state?: undefined }>(path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args),
        });
        await refresh();
        if (result.state === 'user_action_required') setMessage(result.reason);
        if (path === 'idle') {
          setMinutes(null);
          setMessage('saved');
        }
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    };

    return (
      <section className="comfyui-launcher" aria-label={t('title')}>
        <style>{css}</style>
        <header>
          <strong>{t('title')}</strong>
          <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={() => void refresh()}>
            {t('refresh')}
          </Button>
        </header>
        {failed ? <p role="alert">{t('failed')}</p> : busy || message || !status ?
          <p role="status">{t(busy ? 'working' : message || 'loading')}</p> : null}
        {status && !status.installs.length ? <p>{t('empty')}</p> : null}
        {status?.installs.map((install) => {
          const { installId, running } = install;
          const server = status.servers.find((entry) => entry.installId === installId);
          const desktop = install.flavor === 'desktop';
          const action = server ? 'stop' : desktop ? 'open' : 'start';
          return (
            <div className="comfyui-install" key={installId}>
              <div>
                <strong>{install.label}</strong>
                <p>{t(install.granted ? 'allowed' : 'ask')}
                  {running?.owner === 'other' && ' · ' + t('other')}</p>
                {running && <p>{running.url}</p>}
              </div>
              {server || (!running && (install.startable || desktop)) ?
                <Button type="button" variant="secondary" size="sm" disabled={busy}
                  aria-label={t(action) + ' · ' + install.label}
                  onClick={() => void (server ? act('stop', { handle: server.handle }) :
                    act('start', { installId, profile }))}>
                  {t(action)}
                </Button> : !running ? t('manual') : null}
            </div>
          );
        })}
        {status && <div className="comfyui-controls">
          <label>{t('profile')}
            <select value={profile} onChange={(event) => setProfile(event.target.value)} disabled={busy}>
              {['default', 'lowvram', 'cpu'].map((key) => <option key={key} value={key}>{t(key)}</option>)}
            </select>
          </label>
          <form onSubmit={(event) => {
            event.preventDefault();
            void act('idle', { idleMinutes: Number(minutes) });
          }}>
            <label>{t('idle')}
              <Input type="number" min={1} max={240} required disabled={busy}
                value={minutes ?? status.idleMinutes} onChange={(event) => setMinutes(event.target.value)} />
            </label>
            <Button type="submit" size="sm" variant="secondary" disabled={busy || minutes === null}>
              {t('save')}
            </Button>
          </form>
        </div>}
      </section>
    );
  }

  return { settingsPanel: SettingsPanel };
});
