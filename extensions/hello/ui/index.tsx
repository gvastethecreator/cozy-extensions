// The hello sample's view. React comes from Studio's page (the build keeps it external), the
// texts register under ext.example.hello.*, and the styles are scoped to the view's root.
import { useEffect, useState } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import css from './hello.css' with { type: 'text' };

interface HelloAnswer {
  id: string;
  version: string;
  apiVersion: string;
  build: string | null;
  visits: number;
}

export default defineUi((host) => {
  host.registerMessages('en', {
    title: 'Hello from an extension',
    lead: 'This view and its server are a code extension built in cozy-extensions.',
    version: 'Version',
    build: 'Build',
    visits: 'Visits',
    again: 'Ask the server again',
  });
  host.registerMessages('es', {
    title: 'Hola desde una extensión',
    lead: 'Esta vista y su servidor son una extensión con código creada en cozy-extensions.',
    version: 'Versión',
    build: 'Compilación',
    visits: 'Visitas',
    again: 'Preguntar otra vez al servidor',
  });
  const { Button, Loader } = uiComponents(host);

  function Main({ active }: ExtensionViewProps) {
    const [answer, setAnswer] = useState<HelloAnswer | null>(null);
    const [error, setError] = useState<string | null>(null);
    const ask = () =>
      host.api.json<HelloAnswer>('hello').then(setAnswer, (reason: unknown) => setError(String(reason)));
    useEffect(() => {
      if (active) void ask();
    }, [active]);

    return (
      <section className="hello-ext" data-testid="hello-ext-view">
        <style>{css}</style>
        <h2>{host.t('title')}</h2>
        <p>{host.t('lead')}</p>
        {error ? <p role="alert">{error}</p> : null}
        {answer ? (
          <dl>
            <dt>{host.t('version')}</dt>
            <dd>{answer.version}</dd>
            <dt>{host.t('build')}</dt>
            <dd>{answer.build ?? '—'}</dd>
            <dt>{host.t('visits')}</dt>
            <dd>{answer.visits}</dd>
          </dl>
        ) : (
          <Loader />
        )}
        <div className="hello-ext-row">
          <Button type="button" variant="secondary" onClick={() => void ask()}>
            {host.t('again')}
          </Button>
        </div>
      </section>
    );
  }

  return { views: { main: Main } };
});
