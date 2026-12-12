import { useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { motionViews, type MotionPreset, type MotionView } from '../../shared/motion';

export type MotionProps = {
  motion: MotionPreset;
  lang: 'es' | 'en';
  t: ExtensionUiHost['t'];
};

export function MotionPlan({ motion, view, lang, t }: MotionProps & { view: MotionView }) {
  return (
    <div className="as-motion">
      <strong>
        {motion.name[lang]} · {motionViews[view][lang]}
      </strong>
      <span>
        {t('firstKeys', { n: motion.keys })} <b>{motion.order.slice(0, motion.keys).join(' → ')}</b> →{' '}
        {motion.order.slice(motion.keys).join(' → ')}
      </span>
      <span>
        {t('playbackOrder')} {motion.poses.map((_, i) => i + 1).join(' → ')} · {motion.fps} FPS ·{' '}
        {Math.round((1000 * motion.poses.length) / motion.fps)} ms · {t(motion.loop ? 'cycle' : 'once')}
      </span>
    </div>
  );
}

export function MotionReview({ motion, lang, t, ready }: MotionProps & { ready: boolean }) {
  const [checked, setChecked] = useState<number[]>([]);
  const checks = [...motion.checks.map((item) => item[lang]), t('cleanEdges')];
  return (
    <fieldset className="as-motion" disabled={!ready}>
      <legend>{t('visualReview', { n: checked.length, total: checks.length })}</legend>
      <p>{t(ready ? 'manualReview' : 'reviewAfter')}</p>
      {checks.map((check, i) => (
        <label key={i}>
          <input
            type="checkbox"
            checked={checked.includes(i)}
            onChange={(e) => {
              const on = e.currentTarget.checked;
              setChecked((prev) => (on ? [...prev, i] : prev.filter((v) => v !== i)));
            }}
          />
          {check}
        </label>
      ))}
    </fieldset>
  );
}
