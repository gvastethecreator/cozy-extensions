import { useEffect, useRef, useState } from 'react';
import { defineUi, type ExtensionComfyInstall, type ExtensionComfyStartResult } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { Dot, Icon, IconAction, Info, Notice, Row, Segments, viewCss, type Tone } from '../../shared/view';
import type { LauncherStatus, Profile } from '../server';
import { comfyEn, comfyEs } from './messages';
import css from './launcher.css' with { type: 'text' };

const INSTALL_URL = 'https://comfy.org/download';
const MINUTES = [5, 15, 30, 60, 120, 240];
/** A ComfyUI started or closed outside Studio sends no event. */
const LOOK_MS = 20_000;

/** ComfyUI's mark, the one Studio shows beside its providers. */
const Mark = () => (
  <svg viewBox="0 0 45 48" width={19} height={20} aria-hidden="true">
    <path
      fill="currentColor"
      d="M35.6487 36.021C35.733 35.7387 35.7791 35.4411 35.7791 35.1283C35.7791 33.3963 34.3675 31.9924 32.6262 31.9924H18.4956C17.7361 32 17.1147 31.3896 17.1147 30.6342C17.1147 30.4969 17.1377 30.3672 17.1684 30.2451L20.9734 17.0606C21.1345 16.4807 21.6715 16.0534 22.3005 16.0534L36.4848 16.0382C39.4766 16.0382 42.0005 14.0315 42.76 11.2923L44.8926 3.94468C44.9616 3.68526 45 3.40296 45 3.12065C45 1.39628 43.5961 0 41.8624 0L24.7017 0C21.7252 0 19.209 1.99142 18.4342 4.70005L16.992 9.71292C16.8232 10.2852 16.2939 10.7048 15.6648 10.7048H11.5453C8.59189 10.7048 6.0987 12.6581 5.30089 15.3362L0.11507 33.3505C0.0383566 33.6175 0 33.9075 0 34.1974C0 35.9294 1.41152 37.3333 3.15292 37.3333H7.20338C7.96284 37.3333 8.58421 37.9437 8.58421 38.7067C8.58421 38.8364 8.56887 38.9661 8.53051 39.0882L7.09598 44.0553C7.02694 44.3224 6.98091 44.597 6.98091 44.8794C6.98091 46.6037 8.38476 48 10.1185 48L27.2869 47.9847C30.2711 47.9847 32.7873 45.9857 33.5544 43.2618L35.641 36.0286L35.6487 36.021Z"
    />
  </svg>
);

const address = (url: string) => url.replace(/^https?:\/\//, '');

export default defineUi((host) => {
  host.registerMessages('en', comfyEn);
  host.registerMessages('es', comfyEs);
  const { Button, ControlDropdown } = uiComponents(host);
  const { t } = host;

  const send = <Result,>(path: string, body: Record<string, unknown>) =>
    host.api.json<Result>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  /** Seconds, then minutes and seconds: a first start can take a few minutes. */
  function Elapsed({ from }: { from: number }) {
    const [begin] = useState(() => Date.now() - from * 1000);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
      const timer = window.setInterval(() => setNow(Date.now()), 1000);
      return () => window.clearInterval(timer);
    }, []);
    const seconds = Math.max(0, Math.round((now - begin) / 1000));
    const time = seconds < 60 ? seconds + ' s' : Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    return <>{t('starting', { time })}</>;
  }

  function SettingsPanel() {
    const [status, setStatus] = useState<LauncherStatus | null>(null);
    const [lost, setLost] = useState(false);
    const [error, setError] = useState('');
    /** The install whose button waits for an answer. */
    const [busy, setBusy] = useState('');
    /** Comfy Desktop opened; the user clicks Launch there. */
    const [opened, setOpened] = useState('');
    /** Studio asks above for permission to start this one: its Allow is the main action. */
    const [asked, setAsked] = useState('');
    const latest = useRef(0);

    const refresh = async () => {
      const revision = ++latest.current;
      try {
        const next = await host.api.json<LauncherStatus>('status');
        if (revision !== latest.current) return;
        setStatus(next);
        setLost(false);
      } catch {
        if (revision === latest.current) setLost(true);
      }
    };
    useEffect(() => {
      const look = () => {
        if (document.visibilityState === 'visible') void refresh();
      };
      void refresh();
      const stop = host.events.subscribe('comfy.launcher', () => {
        setAsked('');
        void refresh();
      });
      const timer = window.setInterval(look, LOOK_MS);
      window.addEventListener('focus', look);
      return () => {
        stop();
        window.clearInterval(timer);
        window.removeEventListener('focus', look);
      };
    }, []);

    /** The server keeps why a start failed, so the next read shows it and nothing clears it. */
    const start = async (installId: string) => {
      setBusy(installId);
      setError('');
      setOpened('');
      setStatus((old) => old && { ...old, failure: null });
      try {
        const result = await send<ExtensionComfyStartResult>('start', { installId });
        if (result.state === 'user_action_required')
          (result.reason === 'desktop' ? setOpened : setAsked)(installId);
      } catch {
        // Its reason comes with the status.
      }
      await refresh();
      setBusy('');
    };
    const stop = async (installId: string, handle: string) => {
      setBusy(installId);
      setError('');
      await send('stop', { handle }).catch(() => setError('error.stop'));
      await refresh();
      setBusy('');
    };
    const save = async (change: { profile?: Profile; idleMinutes?: number }) => {
      const before = status;
      latest.current++;
      setError('');
      setStatus((old) => old && { ...old, ...change });
      try {
        await send('settings', change);
      } catch {
        setStatus(before);
        setError('error.save');
      }
    };

    const describe = (install: ExtensionComfyInstall) => {
      const { installId, running } = install;
      const desktop = install.flavor === 'desktop';
      const server = status!.servers.find((entry) => entry.installId === installId);
      const failure = status!.failure?.installId === installId ? status!.failure.reason : null;
      const begin = (icon: 'play' | 'refresh', label: string) => (
        <Button
          type="button"
          size="sm"
          // One main action: with several installs the others are secondary.
          variant={!asked && status!.installs[0]!.installId === installId ? 'default' : 'secondary'}
          disabled={busy === installId}
          onClick={() => void start(installId)}
        >
          <Icon name={icon} />
          {label}
        </Button>
      );
      if (status!.starting?.installId === installId)
        return { tone: 'busy' as Tone, state: <Elapsed from={status!.starting.seconds} />, starting: true };
      if (running && !server)
        return {
          tone: 'good' as Tone,
          outside: true,
          state: t('running.other', { address: address(running.url) }),
          info: t('running.other.info'),
        };
      if (server)
        return {
          tone: 'good' as Tone,
          state: t('running', { address: address(server.url) }),
          action: (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy === installId}
              onClick={() => void stop(installId, server.handle)}
            >
              <Icon name="stop" />
              {t('stop')}
            </Button>
          ),
        };
      if (failure)
        return {
          tone: 'bad' as Tone,
          state: t('failed.' + failure),
          info:
            failure === 'exited' || failure === 'no_answer'
              ? t('failed.log')
              : failure === 'other_running'
                ? t('failed.other_running.info')
                : undefined,
          action: begin('refresh', t('retry')),
        };
      if (desktop)
        return {
          tone: (opened === installId ? 'busy' : 'off') as Tone,
          state: t(opened === installId ? 'desktop.next' : 'desktop'),
          action: begin('play', t('open')),
        };
      return install.startable
        ? { tone: 'off' as Tone, state: t('off'), action: begin('play', t('start')) }
        : { tone: 'off' as Tone, state: t('manual'), info: t('manual.info') };
    };

    if (!status)
      return (
        <section className="cv cui" aria-label={t('title')}>
          <style>{viewCss + css}</style>
          {lost ? (
            <Notice
              action={
                <Button type="button" size="sm" variant="secondary" onClick={() => void refresh()}>
                  {t('retry')}
                </Button>
              }
            >
              {t('loading.failed')}
            </Notice>
          ) : (
            <header className="cv-header">
              <span className="cv-well">
                <Mark />
              </span>
              <div className="cv-header-text">
                <strong>ComfyUI</strong>
                <p role="status">
                  <Dot tone="busy" />
                  <span>{t('loading')}</span>
                </p>
              </div>
            </header>
          )}
        </section>
      );

    const minutes = [...new Set([...MINUTES, status.idleMinutes])].sort((a, b) => a - b);
    return (
      <section className="cv cui" aria-label={t('title')}>
        <style>{viewCss + css}</style>
        {status.installs.length ? null : (
          <header className="cv-header">
            <span className="cv-well">
              <Mark />
            </span>
            <div className="cv-header-text">
              <strong>ComfyUI</strong>
              <p role="status">
                <Dot tone="off" />
                <span>{t('none')}</span>
              </p>
            </div>
            <div className="cv-header-actions">
              <IconAction icon="refresh" label={t('look')} onClick={() => void refresh()} />
              <a className="cui-link" href={INSTALL_URL} target="_blank" rel="noreferrer" data-tooltip={t('install.info')}>
                <Icon name="link" />
                {t('install')}
              </a>
            </div>
          </header>
        )}
        {status.installs.map((install) => {
          const view = describe(install);
          return (
            <div key={install.installId} className="cui-install" data-comfy-install={install.installId}>
              <header className="cv-header">
                <span className="cv-well">
                  <Mark />
                </span>
                <div className="cv-header-text">
                  <strong>{install.label}</strong>
                  <p role="status" data-outside={view.outside}>
                    <Dot tone={view.tone} />
                    <span>{view.state}</span>
                    {view.info ? <Info text={view.info} /> : null}
                  </p>
                </div>
                {view.action ? <div className="cv-header-actions">{view.action}</div> : null}
              </header>
              {view.starting ? <div className="cui-starting" aria-hidden="true" /> : null}
            </div>
          );
        })}
        {error ? <Notice>{t(error)}</Notice> : null}
        {status.installs.some((install) => install.startable) ? (
          <div>
            <Row label={t('memory')} info={t('memory.info')}>
              <Segments
                label={t('memory')}
                value={status.profile}
                options={(['default', 'lowvram', 'cpu'] as const).map((value) => ({ value, label: t('memory.' + value) }))}
                onChange={(profile) => void save({ profile })}
              />
            </Row>
            <Row label={t('idle')} info={t('idle.info')}>
              <div className="cv-bare">
                <ControlDropdown
                  title={t('idle')}
                  value={String(status.idleMinutes)}
                  options={minutes.map((value) => ({ value: String(value), label: t('idle.after', { minutes: value }) }))}
                  onSelect={(value) => void save({ idleMinutes: Number(value) })}
                />
              </div>
            </Row>
          </div>
        ) : null}
      </section>
    );
  }

  return { settingsPanel: SettingsPanel };
});
