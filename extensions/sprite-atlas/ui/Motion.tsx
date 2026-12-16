import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { getMotionPreset, motionPresets } from '../../shared/motion';
import {
  allowedMotion,
  rowFacing,
  type SpriteAtlasContract as Contract,
  type SpriteAtlasRowSpec as Spec,
} from '../shared/contract';
import { rowName } from './names';

type Text = ExtensionUiHost['t'];
type Language = 'en' | 'es';
export function PlanSelector({
  host,
  contract,
  row,
  props,
}: {
  host: ExtensionUiHost;
  contract: Contract;
  row: Spec;
  props: ExtensionWorkflowViewProps;
}) {
  const { t } = host;
  const { ControlDropdown } = uiComponents(host);
  const lang = props.language === 'es' ? 'es' : 'en';
  const plans = motionPresets.filter((m) => allowedMotion(row.id, m));
  if (!plans.length) return <span className="cv-hint sa-motion">{t('free')}</span>;
  return (
    <fieldset className="cv-bare sa-motion" disabled={props.isGenerating}>
      <ControlDropdown
        title={t('motion') + ' · ' + rowName(t, row.id)}
        value={row.motionPreset ?? 'free'}
        options={[
          { value: 'free', label: t('free') },
          ...plans.map((m) => ({ value: m.id, label: `${m.name[lang]} · ${m.poses.length} × ${m.fps} FPS` })),
        ]}
        onSelect={(selected) => {
          const chosen = contract.rows.map((r) => (r.id === row.id ? selected : (r.motionPreset ?? 'free')));
          const next = { ...props.params };
          if (chosen.every((id) => id === 'free')) delete next.motionByRow;
          else next.motionByRow = chosen;
          props.setParams(next);
        }}
      />
    </fieldset>
  );
}
export function PoseGuide({ row, t, lang }: { row: Spec; t: Text; lang: Language }) {
  const motion = getMotionPreset(row.motionPreset);
  if (!motion) return null;
  const facing = rowFacing(row.id);
  return (
    <details className="sa-poses">
      <summary>
        {motion.name[lang]} · {row.fps} FPS · {t(row.loop ? 'loop' : 'once')}
      </summary>
      <p>
        {t('chronological')} {facing && t('facing.' + facing)}
      </p>
      <ol>
        {motion.poses.map((pose, i) => (
          <li key={i}>
            {pose[lang]}{' '}
            {motion.order.slice(0, motion.keys).includes(i + 1) && <strong> · {t('key')}</strong>}
          </li>
        ))}
      </ol>
      <strong>{t('visual')}</strong>
      <ul>
        {motion.checks.map((check) => (
          <li key={check.en}>{check[lang]}</li>
        ))}
      </ul>
    </details>
  );
}
