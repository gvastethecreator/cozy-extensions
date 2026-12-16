import { useState } from 'react';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { motionViews, type MotionPreset, type MotionView } from '../../shared/motion';
import { Info, Row } from '../../shared/view';

export type MotionProps = {
  motion: MotionPreset;
  lang: 'es' | 'en';
  t: ExtensionUiHost['t'];
};

export function MotionPlan({ motion, view, lang, t }: MotionProps & { view: MotionView }) {
  return (
    <section className="cv-card as-motion">
      <div className="as-heading">
        <h3>{motion.name[lang]}</h3>
        <span className="cv-hint">
          {motionViews[view][lang]} · {motion.fps} FPS ·{' '}
          {Math.round((1000 * motion.poses.length) / motion.fps)} ms · {t(motion.loop ? 'cycle' : 'once')}
        </span>
      </div>
      <Row label={t('drawingOrder')} info={t('firstKeys', { n: motion.keys })}>
        <span>
          <b>{motion.order.slice(0, motion.keys).join(' → ')}</b> →{' '}
          {motion.order.slice(motion.keys).join(' → ')}
        </span>
      </Row>
    </section>
  );
}

export function MotionReview({ motion, lang, t, ready }: MotionProps & { ready: boolean }) {
  const [checked, setChecked] = useState<number[]>([]);
  const checks = [...motion.checks.map((item) => item[lang]), t('cleanEdges')];
  return (
    <section className="cv-card">
      <div className="as-heading">
        <h3>
          {t('visualReview')}
          <Info text={t('manualReview')} label={t('visualReview')} />
        </h3>
        <span className="cv-hint">{ready ? checked.length + '/' + checks.length : t('reviewAfter')}</span>
      </div>
      <fieldset className="as-review" disabled={!ready}>
        {checks.map((check, i) => (
          <label key={i} className="as-check">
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
    </section>
  );
}
