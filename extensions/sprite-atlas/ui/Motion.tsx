import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { getMotionPreset, motionPresets } from '../../shared/motion';
import {
  allowedMotion,
  rowFacing,
  type SpriteAtlasContract as Contract,
  type SpriteAtlasRowSpec as Spec,
} from '../shared/contract';

type Text = ExtensionUiHost['t'];
type Language = 'en' | 'es';
export function PlanSelector({
  contract,
  row,
  props,
  t,
}: {
  contract: Contract;
  row: Spec;
  props: ExtensionWorkflowViewProps;
  t: Text;
}) {
  const lang = props.language === 'es' ? 'es' : 'en';
  return (
    <label>
      {t('motion')}
      <select
        aria-label={t('motion') + ' · ' + row.id}
        disabled={props.isGenerating}
        value={row.motionPreset ?? 'free'}
        onChange={(e) => {
          const selected = e.currentTarget.value;
          const plans = contract.rows.map((r) => (r.id === row.id ? selected : (r.motionPreset ?? 'free')));
          const next = { ...props.params };
          if (plans.every((id) => id === 'free')) delete next.motionByRow;
          else next.motionByRow = plans;
          props.setParams(next);
        }}
      >
        <option value="free">{t('free')}</option>
        {motionPresets
          .filter((m) => allowedMotion(row.id, m))
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.name[lang]} · {m.poses.length} × {m.fps} FPS
            </option>
          ))}
      </select>
    </label>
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
