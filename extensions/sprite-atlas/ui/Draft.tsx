import { useState } from 'react';
import { PlanSelector, PoseGuide } from './Motion';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import {
  atlasDimensions,
  createSpriteAtlasContract,
  createSpriteAtlasPresetSummaries,
  SPRITE_ATLAS_ASSET_KINDS,
  type SpriteAtlasContract,
} from '../shared/contract';

const presets = createSpriteAtlasPresetSummaries();
const styles = ['pixel-art', 'illustration', 'painterly', 'realistic', 'anime', 'vector', 'custom'];

export function DraftSettings({
  host,
  props,
  contract,
  busy,
  create,
}: {
  host: ExtensionUiHost;
  props: ExtensionWorkflowViewProps;
  contract: SpriteAtlasContract;
  busy: boolean;
  create: () => void;
}) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const { prompt, params, setParams, references } = props;
  const [kind, filter] = useState('all');
  const choices = presets.filter((p) => kind === 'all' || p.assetKind === kind);
  const reason = !contract.rows.length
    ? 'noRows'
    : !atlasDimensions(contract).fits
      ? 'tooLarge'
      : !prompt.trim() && !references
        ? 'needInput'
        : null;
  return (
    <>
      <Button type="button" disabled={busy || !!reason} onClick={create}>
        {t('prepare')}
      </Button>
      {reason && <p role="status">{t(reason)}</p>}
      <fieldset disabled={busy} className="sa-stack">
        <label>
          {t('filterPresets')}
          <select value={kind} onChange={(e) => filter(e.currentTarget.value)}>
            {['all', ...SPRITE_ATLAS_ASSET_KINDS].map((k) => (
              <option key={k} value={k}>
                {t(k)}
              </option>
            ))}
          </select>
        </label>
        <div role="group" aria-label={t('preset')} className="sa-presets">
          {choices.map((p) => (
            <button
              type="button"
              key={p.id}
              aria-pressed={p.id === contract.presetId}
              onClick={() => {
                const next = createSpriteAtlasContract({ presetId: p.id });
                const nextParams = { ...params };
                if (p.id !== contract.presetId) delete nextParams.motionByRow;
                setParams({ ...nextParams, presetId: p.id, stylePreset: next.stylePreset });
              }}
            >
              <strong>{t('preset.' + p.id)}</strong>
              <span>
                {t('metrics', { rows: p.rows, frames: p.frames })} · {p.cell.width} × {p.cell.height}
              </span>
            </button>
          ))}
        </div>
        <label>
          {t('style')}
          <select
            value={contract.stylePreset}
            onChange={(e) => setParams({ ...params, stylePreset: e.currentTarget.value })}
          >
            {styles.map((s) => (
              <option key={s} value={s}>
                {t('style.' + s)}
              </option>
            ))}
          </select>
        </label>
        {contract.stylePreset === 'custom' && (
          <label>
            {t('customStyle')}
            <textarea
              rows={3}
              value={String(params.customStyle ?? '')}
              onChange={(e) => setParams({ ...params, customStyle: e.currentTarget.value })}
            />
          </label>
        )}
        <p>{t(contract.transparent ? 'transparent' : 'background')}</p>
      </fieldset>
    </>
  );
}

export function DraftPreview({
  host,
  contract,
  props,
}: {
  host: ExtensionUiHost;
  contract: SpriteAtlasContract;
  props: ExtensionWorkflowViewProps;
}) {
  const { t } = host;
  const { width, height } = atlasDimensions(contract);
  return (
    <section className="sa-stack">
      <h3>{t('preset.' + contract.presetId)}</h3>
      <p>{t('description.' + contract.presetId)}</p>
      <div className="sa-bar">
        <span>
          {t('metrics', {
            rows: contract.rows.length,
            frames: contract.rows.reduce((n, r) => n + r.frames, 0),
          })}
        </span>
        <span>
          {t('cell')} · {contract.cell.width} × {contract.cell.height} px
        </span>
        <span>
          {t('atlas')} · {width} × {height} px
        </span>
      </div>
      <p>
        {t(contract.frameSemantics)} · {t(contract.extractionMode)} · {t('camera.' + contract.camera)}
      </p>
      <p>
        {t('planHint')} {contract.frameSemantics === 'temporal' && t('motionHint')}
      </p>
      <div className="sa-plan">
        {contract.rows.map((r) => (
          <div key={r.id}>
            <strong>{r.id}</strong>
            <span>
              {r.frames} × {contract.cell.width} px
            </span>
            <div className="sa-slots" aria-hidden="true">
              {Array.from({ length: r.frames }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            {contract.frameSemantics === 'temporal' && (
              <PlanSelector contract={contract} props={props} row={r} t={t} />
            )}
            <PoseGuide row={r} t={t} lang={props.language === 'es' ? 'es' : 'en'} />
          </div>
        ))}
      </div>
    </section>
  );
}
