import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents } from '@cozy-extensions/sdk/react';
import { trellis } from '../shared/trellis';
import en from './en.json';
import es from './es.json';
import css from './trellis.css' with { type: 'text' };

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { t } = host;
  const { dock } = createComponents(host);
  const { Layout } = dock!;
  const SourceStage = dock!.SourceStage!;
  const icon = (
    <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5" />
    </svg>
  );

  function View({ references, isGenerating }: ExtensionWorkflowViewProps) {
    const source = <SourceStage title={t('empty')} alt={t('picture')} />;
    return (
      <Layout
        title={t('title')}
        icon={icon}
        stage={<>
          <style>{css}</style>
          {references ? source : (
            <div className="workflow-empty trellis-empty">
              <div className="workflow-empty-art">
                <img src={host.api.url('assets/trellis.webp')} alt="" />
              </div>
              {source}
            </div>
          )}
        </>}
        primary={
          <dl className="trellis-facts">
            <div><dt>{t('format')}</dt><dd>{t('format.value')}</dd></div>
            <div><dt>{t('geometry')}</dt><dd>512</dd></div>
            <div><dt>{t('texture')}</dt><dd>1024 px</dd></div>
          </dl>
        }
        controls={
          <p className="trellis-status" role="status">
            {t(isGenerating ? 'status.running' : references ? 'status.ready' : 'status.empty')}
          </p>
        }
      />
    );
  }

  return { workflows: { 'cozy.trellis/model': { View, buildSpec: trellis.buildSpec } } };
});
