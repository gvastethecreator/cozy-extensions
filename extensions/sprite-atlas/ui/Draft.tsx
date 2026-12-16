import { useState } from 'react';
import { PlanSelector, PoseGuide } from './Motion';
import { uiComponents } from '@cozy-extensions/sdk/react';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { Info, Row } from '../../shared/view';
import { frameText, rowName } from './names';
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
  const { Button, ControlDropdown } = uiComponents(host);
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
      <fieldset disabled={busy} className="sa-stack">
        <div className="sa-pair">
          <ControlDropdown
            title={t('filterPresets')}
            value={kind}
            options={['all', ...SPRITE_ATLAS_ASSET_KINDS].map((k) => ({ value: k, label: t(k) }))}
            onSelect={filter}
          />
          <ControlDropdown
            title={t('style')}
            value={contract.stylePreset}
            options={[
              ...(styles.includes(contract.stylePreset)
                ? []
                : [{ value: contract.stylePreset, label: t('style.preset') }]),
              ...styles.map((s) => ({ value: s, label: t('style.' + s) })),
            ]}
            onSelect={(stylePreset) => setParams({ ...params, stylePreset })}
          />
        </div>
        {contract.stylePreset === 'custom' && (
          <textarea
            rows={3}
            aria-label={t('customStyle')}
            placeholder={t('customStyle')}
            value={String(params.customStyle ?? '')}
            onChange={(e) => setParams({ ...params, customStyle: e.currentTarget.value })}
          />
        )}
        <div role="group" aria-label={t('preset')} className="sa-presets">
          {choices.map((p) => (
            <button
              type="button"
              key={p.id}
              aria-pressed={p.id === contract.presetId}
              data-tooltip={t('description.' + p.id)}
              onClick={() => {
                const next = createSpriteAtlasContract({ presetId: p.id });
                const nextParams = { ...params };
                if (p.id !== contract.presetId) delete nextParams.motionByRow;
                setParams({ ...nextParams, presetId: p.id, stylePreset: next.stylePreset });
              }}
            >
              <strong>{t('preset.' + p.id)}</strong>
              <div className="sa-metrics">
                <span>{t('rowCount', { n: p.rows })}</span>
                <span>
                  {p.cell.width}&nbsp;×&nbsp;{p.cell.height}&nbsp;px
                </span>
              </div>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="sa-foot">
        <Row label={t('matte')} info={contract.transparent ? undefined : t('background')}>
          {t(contract.transparent ? 'transparent' : 'opaque')}
        </Row>
        <Button type="button" disabled={busy || !!reason} data-tooltip={t('prepareTip')} onClick={create}>
          {t('prepare')}
        </Button>
        {reason && (
          <p role="status" className="cv-hint">
            {t(reason)}
          </p>
        )}
      </div>
    </>
  );
}

/** Short facts: the label over its value, in aligned columns. */
export function Facts({ items }: { items: [label: string, value: string][] }) {
  return (
    <dl className="sa-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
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
  const temporal = contract.frameSemantics === 'temporal';
  return (
    <section className="sa-stack">
      <div>
        <h2 className="sa-title">{t('preset.' + contract.presetId)}</h2>
        <p className="cv-hint">{t('description.' + contract.presetId)}</p>
      </div>
      <Facts
        items={[
          [t('atlas'), `${width} × ${height} px`],
          [t('cell'), `${contract.cell.width} × ${contract.cell.height} px`],
          [t(temporal ? 'frames' : 'pieces'), String(contract.rows.reduce((n, r) => n + r.frames, 0))],
          [t('content'), t(contract.frameSemantics)],
          [t('view'), t('camera.' + contract.camera)],
          [t('cut'), t(contract.extractionMode)],
        ]}
      />
      <div className="cv-card sa-plan" data-temporal={temporal}>
        <div className="sa-plan-head">
          <h3>
            {t('rows')} <span className="cv-hint">{contract.rows.length}</span>
            <Info text={t('planHint')} label={t('rows')} />
          </h3>
          {temporal && (
            <span className="cv-hint">
              {t('motion')} <Info text={t('motionHint')} label={t('motion')} />
            </span>
          )}
        </div>
        {contract.rows.map((r) => (
          <div key={r.id} className="sa-plan-row">
            <strong title={r.id}>{rowName(t, r.id)}</strong>
            <div
              className="sa-slots"
              aria-hidden="true"
              style={{
                gridTemplateColumns: `repeat(${Math.max(contract.columns, r.frames)}, minmax(0, 1fr))`,
              }}
            >
              {Array.from({ length: r.frames }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            <span className="cv-hint">{frameText(t, r.frames, temporal)}</span>
            {temporal && <PlanSelector host={host} contract={contract} props={props} row={r} />}
            <PoseGuide row={r} t={t} lang={props.language === 'es' ? 'es' : 'en'} />
          </div>
        ))}
      </div>
    </section>
  );
}
