import { useState } from 'react';
import { getMotionPreset, motionPresets, motionViews } from '../../shared/motion';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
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
    <label className="as-number">
      {label}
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
  const { Button, ControlDropdown } = uiComponents(host);
  const { t } = host;
  const { params, prompt, setParams } = props;
  const patch = (key: string, value: unknown) => setParams({ ...params, [key]: value });
  const motion = getMotionPreset(contract.motionPreset);
  const lang = props.language === 'es' ? 'es' : 'en';
  const picker = (
    key: 'aspectRatio' | 'imageSize' | 'method' | 'continuity' | 'background',
    options: readonly string[],
  ) => (
    <ControlDropdown
      title={t(key)}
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
      <Button type="button" disabled={busy || !prompt.trim()} onClick={prepare}>
        {t('prepare')}
      </Button>
      {!prompt.trim() && <p role="status">{t('needPrompt')}</p>}
      <fieldset className="as-settings" disabled={busy}>
        <label>
          {t('motionPreset')}
          <select
            value={motion?.id ?? ''}
            onChange={(e) => {
              const next = { ...params };
              delete next.motionView;
              if (e.currentTarget.value) next.motionPreset = e.currentTarget.value;
              else delete next.motionPreset;
              setParams(next);
            }}
          >
            <option value="">{t('freeMotion')}</option>
            {motionPresets.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name[lang]}
              </option>
            ))}
          </select>
        </label>
        {motion ? (
          <>
            {motion.views.length > 1 && (
              <label>
                {t('motionView')}
                <select
                  value={contract.motionView}
                  onChange={(e) => patch('motionView', e.currentTarget.value)}
                >
                  {motion.views.map((view) => (
                    <option value={view} key={view}>
                      {motionViews[view][lang]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>{t('presetNote')}</p>
          </>
        ) : (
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
        {(['identityAnchor', 'motionDriver'] as const).map((key) => (
          <label key={key}>
            {t(key)}
            <textarea
              rows={2}
              value={String(params[key] ?? '')}
              placeholder={t(key + 'Hint')}
              onChange={(e) => patch(key, e.currentTarget.value)}
            />
          </label>
        ))}
        {picker('aspectRatio', ANIMATION_SEQUENCE_ASPECT_RATIOS)}
        {picker('imageSize', ['1K', '2K', '4K'])}
        {!motion && picker('method', ANIMATION_SEQUENCE_METHODS)}
        {!motion && picker('continuity', ANIMATION_SEQUENCE_CONTINUITY)}
        <NumberInput
          label={t('variants')}
          min={1}
          max={4}
          value={contract.variantsPerFrame}
          commit={(n) => patch('variantsPerFrame', n)}
        />
        {!motion &&
          (['cyclic', 'pinEdges', 'styleLock'] as const).map((key) => (
            <label className="as-toggle" key={key}>
              <input
                type="checkbox"
                checked={contract[key]}
                onChange={(e) => patch(key, e.currentTarget.checked)}
              />
              {t(key)}
            </label>
          ))}
        {props.outputBackground === 'transparent' ? (
          <p>{t('transparent')}</p>
        ) : (
          picker('background', ['preserve', 'solid'])
        )}
        {contract.background === 'solid' && (
          <label className="as-toggle">
            {t('color')}{' '}
            <input
              type="color"
              value={contract.matteColor}
              onChange={(e) => patch('matteColor', e.currentTarget.value)}
            />
          </label>
        )}
        <p>{t('backgroundHint')}</p>
      </fieldset>
    </>
  );
}
