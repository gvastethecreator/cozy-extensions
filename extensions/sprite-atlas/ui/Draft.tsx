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

export function Background({
  host,
  contract,
  draft = false,
}: {
  host: ExtensionUiHost;
  contract: SpriteAtlasContract;
  draft?: boolean;
}) {
  const { t } = host;
  const chroma = contract.transparent && contract.backgroundRemoval === 'chroma';
  return (
    <Row label={t('matte')} info={draft && !contract.transparent ? t('background') : undefined}>
      {chroma ? t('chroma', { color: contract.chromaKey }) : t(contract.transparent ? 'transparent' : 'opaque')}
    </Row>
  );
}

export function DraftSettings({
  host,
  props,
  contract,
  busy,
}: {
  host: ExtensionUiHost;
  props: ExtensionWorkflowViewProps;
  contract: SpriteAtlasContract;
  busy: boolean;
}) {
  const { t } = host;
  const { ControlDropdown } = uiComponents(host);
  const { params, setParams } = props;
  const [kind, filter] = useState('all');
  const choices = presets.filter((p) => kind === 'all' || p.assetKind === kind);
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
                  {String(params.cellWidth ?? p.cell.width)}&nbsp;×&nbsp;{String(params.cellHeight ?? p.cell.height)}&nbsp;px
                </span>
              </div>
            </button>
          ))}
        </div>
      </fieldset>
      <div className="sa-foot">
        <Background host={host} contract={contract} draft />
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
          [
            t(temporal ? 'frames' : 'pieces'),
            String(contract.rows.reduce((n, r) => n + r.frames, 0)),
          ],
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
