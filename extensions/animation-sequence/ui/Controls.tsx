import { useState, type ReactNode } from 'react';
import { getMotionPreset, motionPresets, motionViews } from '../../shared/motion';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { Info, Row, Segments } from '../../shared/view';
import {
  ANIMATION_SEQUENCE_METHODS,
  ANIMATION_SEQUENCE_ASPECT_RATIOS,
  ANIMATION_SEQUENCE_CONTINUITY,
  type AnimationSequenceContract as Contract,
} from '../shared/contract';

export function NumberInput({
  label,
  value,
  min,
  max,
  commit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  commit: (n: number) => void;
}) {
  const [text, edit] = useState<string | null>(null);
  return (
    <label className="as-field">
      <span>{label}</span>
      <input
        type="number"
        min={min}
        max={max}
        value={text ?? String(value)}
        onChange={(e) => {
          const { value, valueAsNumber: n } = e.currentTarget;
          edit(value);
          if (Number.isInteger(n) && n >= min && n <= max) commit(n);
        }}
        onBlur={() => {
          if (text?.trim() && Number.isFinite(Number(text))) {
            const n = Math.min(max, Math.max(min, Math.round(Number(text))));
            if (n !== value) commit(n);
          }
          edit(null);
        }}
      />
    </label>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="as-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.currentTarget.checked)} />
      {label}
    </label>
  );
}

export function Settings({
  host,
  props,
  contract,
  busy,
  prepare,
}: {
  host: ExtensionUiHost;
  props: ExtensionWorkflowViewProps;
  contract: Contract;
  busy: boolean;
  prepare: () => void;
}) {
  const { Button, ControlDropdown, icons } = uiComponents(host);
  const { t } = host;
  const { params, prompt, setParams } = props;
  const patch = (key: string, value: unknown) => setParams({ ...params, [key]: value });
  const motion = getMotionPreset(contract.motionPreset);
  const lang = props.language === 'es' ? 'es' : 'en';
  const picker = (
    key: 'aspectRatio' | 'imageSize' | 'method' | 'continuity' | 'background',
    options: readonly string[],
    title = t(key),
  ) => (
    <ControlDropdown
      title={title}
      value={contract[key]}
      options={options.map((value) => ({
        value,
        label: key === 'imageSize' || key === 'aspectRatio' ? value : t(value),
      }))}
      onSelect={(v) => patch(key, v)}
    />
  );
  return (
    <>
      <fieldset className="as-settings" disabled={busy}>
        <div className={motion && motion.views.length > 1 ? 'as-pair' : undefined}>
          <ControlDropdown
            title={t('motionPreset')}
            tooltip={t('presetNote')}
            value={motion?.id ?? ''}
            options={[
              { value: '', label: t('freeMotion') },
              ...motionPresets.map((item) => ({ value: item.id, label: item.name[lang] })),
            ]}
            onSelect={(id) => {
              const next = { ...params };
              delete next.motionView;
              if (id) next.motionPreset = id;
              else delete next.motionPreset;
              setParams(next);
            }}
          />
          {motion && motion.views.length > 1 && (
            <ControlDropdown
              title={t('motionView')}
              value={contract.motionView ?? motion.views[0]!}
              options={motion.views.map((view) => ({ value: view, label: motionViews[view][lang] }))}
              onSelect={(view) => patch('motionView', view)}
            />
          )}
        </div>
        {!motion && (
          <div className="as-pair">
            <NumberInput
              label={t('frames')}
              min={2}
              max={48}
              value={contract.frameCount}
              commit={(n) => patch('frameCount', n)}
            />
            <NumberInput
              label={t('fps')}
              min={1}
              max={30}
              value={contract.fps}
              commit={(n) => patch('fps', n)}
            />
          </div>
        )}
        <div className="as-pair">
          {picker('aspectRatio', ANIMATION_SEQUENCE_ASPECT_RATIOS)}
          {picker('imageSize', ['1K', '2K', '4K'])}
        </div>
        {(['identityAnchor', 'motionDriver'] as const).map((key) => (
          <label key={key} className="as-field">
            <span>{t(key)}</span>
            <textarea
              rows={2}
              value={String(params[key] ?? '')}
              placeholder={t(key + 'Hint')}
              onChange={(e) => patch(key, e.currentTarget.value)}
            />
          </label>
        ))}
        <Row label={t('variants')}>
          <Segments
            label={t('variants')}
            value={String(contract.variantsPerFrame)}
            disabled={busy}
            options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))}
            onChange={(value) => patch('variantsPerFrame', Number(value))}
          />
        </Row>
        {!motion && (
          <Check label={t('cyclic')} checked={contract.cyclic} onChange={(on) => patch('cyclic', on)} />
        )}
        <details className="as-details">
          <summary>{t('more')}</summary>
          {!motion && (
            <>
              <div className="as-pair">
                {picker('method', ANIMATION_SEQUENCE_METHODS)}
                {picker('continuity', ANIMATION_SEQUENCE_CONTINUITY)}
              </div>
              {(['pinEdges', 'styleLock'] as const).map((key) => (
                <Check key={key} label={t(key)} checked={contract[key]} onChange={(on) => patch(key, on)} />
              ))}
            </>
          )}
          {props.outputBackground === 'transparent' ? (
            <Row label={t('background')}>{t('transparent')}</Row>
          ) : (
            <div className="as-background">
              {picker('background', ['preserve', 'solid'])}
              {contract.background === 'solid' && (
                <input
                  type="color"
                  aria-label={t('color')}
                  data-tooltip={t('color')}
                  value={contract.matteColor}
                  onChange={(e) => patch('matteColor', e.currentTarget.value)}
                />
              )}
              <Info text={t('backgroundHint')} label={t('background')} />
            </div>
          )}
        </details>
      </fieldset>
      <div className="as-foot">
        <Button
          type="button"
          disabled={busy || !prompt.trim()}
          data-tooltip={t('draftNote')}
          onClick={prepare}
        >
          <icons.sparkles size={16} />
          {t('prepare')}
        </Button>
        {!prompt.trim() && (
          <p role="status" className="cv-hint">
            {t('needPrompt')}
          </p>
        )}
      </div>
    </>
  );
}
