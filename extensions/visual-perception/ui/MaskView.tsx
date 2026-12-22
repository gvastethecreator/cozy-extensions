import { useEffect, useRef, useState } from 'react';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { resizeRgba, rgbaToPngDataUrl, type RgbaImage } from '../../shared/depth/depthImage';
import { maskPrompt } from '../shared/perception';
import css from './perception.css' with { type: 'text' };

function threshold(image: RgbaImage, source: RgbaImage) {
  const { width, height } = source;
  const data = resizeRgba(image, width, height);
  let white = 0;
  for (let i = 0; i < data.length; i += 4) {
    const selected = data[i + 3] > 127 && data[i] + data[i + 1] + data[i + 2] > 381;
    data.fill(selected ? 255 : 0, i, i + 3);
    data[i + 3] = 255;
    if (selected) white++;
  }
  if (!white || white === width * height) throw new Error('Empty or solid mask');
  return { width, height, data };
}

export function createMaskView(host: ExtensionUiHost) {
  const { t } = host;
  const { Layout, SourceStage } = createComponents(host).dock!;
  const { Button } = uiComponents(host);
  function Editor(props: ExtensionWorkflowViewProps) {
    const input = props.sourcePixels?.input;
    const [source, setSource] = useState<RgbaImage>();
    const [mask, setMask] = useState<RgbaImage>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [checked, setChecked] = useState(false);
    const canvas = useRef<HTMLCanvasElement>(null);
    const file = useRef<HTMLInputElement>(null);
    const active = useRef<AbortController | null>(null);
    const x = Number(props.params.x ?? 500);
    const y = Number(props.params.y ?? 500);
    useEffect(() => {
      if (!input) return;
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      void Promise.resolve().then(() => {
        signal.throwIfAborted();
        return input.read({ signal });
      }).then(({ width, height, rgba }) => {
        if (!signal.aborted) setSource({ width, height, data: rgba });
      }).catch(() => { if (!signal.aborted) setError('mask.load'); });
      return () => controller.abort();
    }, [input]);
    useEffect(() => {
      if (!source || !canvas.current) return;
      const data = new Uint8ClampedArray(source.data);
      if (mask) {
        for (let i = 0; i < data.length; i += 4) {
          if (!mask.data[i]) continue;
          data[i] = data[i] * .5 + 127;
          data[i + 1] = data[i + 1] * .5 + 91;
          data[i + 2] *= .5;
          data[i + 3] = 255;
        }
      }
      canvas.current.getContext('2d')!.putImageData(new ImageData(data, source.width, source.height), 0, 0);
    }, [source, mask]);

    const locked = busy || props.isGenerating;
    const block = mask ? '' : props.generateBlock;
    const disabled = locked || !!block || !source || (mask ? !checked : !props.reviewSteps);
    function mark(px: number, py: number) {
      if (locked) return;
      const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
      setMask(undefined);
      setError('');
      setChecked(false);
      props.setParams({ x: clamp(px), y: clamp(py) });
    }
    async function execute() {
      const signal = active.current?.signal;
      if (disabled || !input || !source || !signal) return;
      if (mask) {
        const link = document.createElement('a');
        link.href = rgbaToPngDataUrl(mask);
        link.download = 'object-mask.png';
        link.click();
        return;
      }
      if (!props.reviewSteps) return;
      setError('');
      setBusy(true);
      try {
        const result = await props.reviewSteps([{
          id: 'mask', label: t('mask.title'), sourceId: input.id, params: { x, y },
          prompt: maskPrompt, outputBackground: 'workflow',
        }], signal);
        if (signal.aborted || result.status === 'cancelled') return;
        const draft = result.results.find(item => item.id === 'mask');
        if (!draft) throw new Error('Missing draft');
        const { width, height, rgba } = await draft.image.read({ signal });
        if (!signal.aborted) setMask(threshold({ width, height, data: rgba }, source));
      } catch {
        if (!signal.aborted) setError('mask.failed');
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }
    const stage = <div className="vp-point">
      <style>{css}</style>
      {!source ? input ? (
        error
          ? <Button type="button" variant="secondary" onClick={() => file.current?.click()}>{t('mask.replace')}</Button>
          : <span role="status">{t('mask.busy')}</span>
      ) : SourceStage && <SourceStage title={t('mask.empty')} alt={t('mask.title')} /> :
        <button type="button" aria-label={t('mask.hint')} disabled={locked}
          onClick={event => {
            if (!event.detail) return;
            const rect = event.currentTarget.getBoundingClientRect();
            mark((event.clientX - rect.left) * 1000 / rect.width, (event.clientY - rect.top) * 1000 / rect.height);
          }}
          onKeyDown={event => {
            const moves: Record<string, number[]> = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] };
            const move = moves[event.key];
            if (!move) return;
            event.preventDefault();
            const step = event.shiftKey ? 1 : 10;
            mark(x + move[0] * step, y + move[1] * step);
          }}>
          <canvas ref={canvas} width={source.width} height={source.height} />
          {!mask && <i style={{ left: x / 10 + '%', top: y / 10 + '%' }} />}
        </button>}
        {mask && <label><input type="checkbox" checked={checked}
          onChange={event => setChecked(event.target.checked)} /> {t('mask.checked')}</label>}
    </div>;
    return <Layout title={t('mask.title')} stage={stage}
      rail={input && <>
        <input hidden type="file" accept="image/png,image/jpeg,image/webp" ref={file}
          onChange={event => {
            const image = event.target.files?.[0];
            if (image) props.replaceSource?.(image);
            event.target.value = '';
          }} />
        {source && <Button type="button" variant="secondary" disabled={locked} onClick={() => file.current?.click()}>{t('mask.replace')}</Button>}
      </>}
      controls={<div className="vp-controls vp-mask-status">
        <strong>{t('mask.title')}</strong>
        <p role={error ? 'alert' : 'status'}>{error ? t(error) : block || t(mask ? 'mask.review' : input ? 'mask.hint' : 'mask.empty')}</p>
      </div>}
      action={{ execute, disabled, content: <div className="workflow-run">
        <Button type="button" className="create-generate-button workflow-run-button" disabled={disabled} onClick={execute}>
          {t(busy ? 'mask.busy' : mask ? 'mask.save' : 'mask.create')}
        </Button>
      </div> }} />;
  }
  return function MaskView(props: ExtensionWorkflowViewProps) {
    return <Editor key={props.sourcePixels?.input.id ?? 'empty'} {...props} />;
  };
}
