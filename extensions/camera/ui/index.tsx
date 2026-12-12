import { useEffect, useMemo } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import schema from '../schemas/camera.params.json';
import { camera, createCameraRecipeParams } from '../shared/camera';
import { parseAspectRatio, useCameraViewport } from './useCameraViewport';
import en from './en.json';
import es from './es.json';
import css from './camera.css' with { type: 'text' };

const { azimuth, elevation, distance } = schema.properties;
const range = (field: typeof azimuth) => ({ min: field.minimum, max: field.maximum });
const ranges = { azimuth: range(azimuth), elevation: range(elevation), distance: range(distance) };

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout } = createComponents(host);
  const { Button } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams, aspectRatio, references }: ExtensionWorkflowViewProps) {
    const { mountRef, cameraState, setAzimuth, setElevation, setDistance, viewportError } = useCameraViewport({
      aspectRatio,
      initialState: params,
      ranges,
      labels: { front: t('front'), back: t('back') },
    });
    const { azimuth: orbit, elevation: height, distance: zoom } = cameraState;
    const pose = useMemo(
      () => createCameraRecipeParams({ azimuth: orbit, elevation: height, distance: zoom }),
      [orbit, height, zoom],
    );
    // The host first registers the saved params, which may predate the derived direction fields.
    useEffect(() => {
      if (Object.entries(pose).every(([key, value]) => params[key] === value)) return;
      let active = true;
      queueMicrotask(() => { if (active) setParams(pose); });
      return () => { active = false; };
    }, [params, pose, setParams]);

    const axes = [
      { key: 'azimuth', label: t('orbit'), unit: '°', set: setAzimuth },
      { key: 'elevation', label: t('height'), unit: '°', set: setElevation },
      { key: 'distance', label: t('zoom'), unit: '%', set: setDistance },
    ] as const;
    function reset() {
      setAzimuth(azimuth.default);
      setElevation(elevation.default);
      setDistance(distance.default);
    }
    const controls = (
      <div className="camera-controls">
        <style>{css}</style>
        <Button variant="secondary" type="button" onClick={reset}>{t('reset')}</Button>
        <details>
          <summary>{t('details')}</summary>
          <p>{t('virtualFramingHint')}</p>
          <dl>
            <dt>{t('position')}</dt><dd lang="en">{pose.hPos}</dd>
            <dt>{t('angle')}</dt><dd lang="en">{pose.vPos}</dd>
            <dt>{t('framing')}</dt><dd lang="en">{pose.framing}</dd>
          </dl>
        </details>
        <p data-tooltip={t('newViewTooltip')}>
          <span className={references ? 'camera-warning' : undefined}>{t(references ? 'imagesIgnored' : 'newViewHint')}</span>{' '}
          <a href="#recipe-new-view">{t('newViewLink')}</a>
        </p>
        {axes.map(({ key, label, unit, set }) => (
          <label key={key} data-axis={key}
            style={{ '--progress': ((pose[key] - ranges[key].min) / (ranges[key].max - ranges[key].min)) * 100 + '%' } as React.CSSProperties}>
            <span>{label}</span>
            <span className="camera-measure">{pose[key]}{unit}</span>
            <input type="range" aria-label={label} aria-valuetext={pose[key] + unit}
              {...ranges[key]} step={1} value={pose[key]} onChange={(e) => set(e.currentTarget.valueAsNumber)} />
          </label>
        ))}
      </div>
    );
    const ratio = parseAspectRatio(aspectRatio);
    return (
      <Layout controls={controls} editorLabel={t('editor')}>
        <div className="camera-stage" ref={mountRef}>
          <div className="camera-readout" aria-hidden="true">
            <strong>{t('orbitAndZoom')}</strong>
            {axes.map(({ key, label, unit }) => (
              <span key={key} data-axis={key}>{label}: {pose[key]}{unit}</span>
            ))}
          </div>
          <div className="camera-preview" style={{ width: Math.min(240, 180 * ratio), aspectRatio: ratio }}>
            <span>{t('camView')}</span>
          </div>
          <p className="camera-help">{t('dragToOrbit')} · {t('scrollToZoom')}</p>
          {viewportError && <p role="status">{t('unavailable')}</p>}
        </div>
      </Layout>
    );
  }
  return { workflows: { camera: { View, buildSpec: camera.buildSpec } } };
});
