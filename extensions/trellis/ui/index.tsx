import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents } from '@cozy-extensions/sdk/react';
import { trellis } from '../shared/trellis';

export default defineUi((host) => {
  const { Layout, Results } = createComponents(host);

  function View({ references, isGenerating, language }: ExtensionWorkflowViewProps) {
    const es = language === 'es';
    const status = isGenerating
      ? es ? 'Creando el modelo y la vista previa…' : 'Creating the model and preview…'
      : references === 1
        ? es ? 'Imagen lista. Las caras ocultas son estimaciones.' : 'Source ready. Hidden surfaces are estimated.'
        : es ? 'Elige una imagen de un solo objeto con fondo transparente.' : 'Choose one object on a transparent background.';
    const controls = (
      <section aria-live="polite">
        <strong>TRELLIS.2 · GLB</strong>
        <p>{status}</p>
        <small>{es ? 'Resolución 512 · Textura 1024' : 'Resolution 512 · Texture 1024'}</small>
      </section>
    );
    return <Layout controls={controls}><Results /></Layout>;
  }

  return { workflows: { 'cozy.trellis/model': { View, buildSpec: trellis.buildSpec } } };
});
