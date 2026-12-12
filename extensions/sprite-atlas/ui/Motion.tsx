import { useState, useEffect, useRef } from 'react';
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

// Keep the first frame still on entry and end the preview whenever the editor becomes hidden.
export function usePlayback(row: Spec) {
  const [frame, seek] = useState(0);
  const [playing, play] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  function setFrame(value: number) {
    play(false);
    seek(value);
  }
  function toggle() {
    if (!playing && frame === row.frames - 1 && !row.loop) seek(0);
    play(!playing);
  }
  useEffect(() => {
    if (!playing) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => play(false);
    const start = performance.now();
    let timer = 0;
    function advance() {
      if (document.hidden || !container.current?.getClientRects().length) {
        stop();
        return;
      }
      const elapsed = performance.now() - start;
      const steps = Math.floor((elapsed * row.fps) / 1000);
      if (!row.loop && frame + steps >= row.frames) {
        seek(row.frames - 1);
        stop();
        return;
      }
      seek((frame + steps) % row.frames);
      timer = window.setTimeout(advance, Math.ceil(((steps + 1) * 1000) / row.fps - elapsed));
    }
    advance();
    document.addEventListener('visibilitychange', stop);
    reduce.addEventListener('change', stop);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', stop);
      reduce.removeEventListener('change', stop);
    };
  }, [playing, row.fps, row.frames, row.loop]);
  return { container, frame, playing, toggle, setFrame };
}
