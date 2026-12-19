import { useMemo, useState } from 'react';
import { defineUi, type ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents, uiComponents } from '@cozy-extensions/sdk/react';
import { getCameraZones } from '../shared/cameraAngles';
import schema from '../schemas/camera.params.json';
import { camera, cameraHostParams, createCameraRecipeParams } from '../shared/camera';
import { parseAspectRatio, useCameraViewport } from './useCameraViewport';
import en from './en.json';
import es from './es.json';
import css from './camera.css' with { type: 'text' };

const { azimuth, elevation, distance } = schema.properties;
const range = (field: typeof azimuth) => ({ min: field.minimum, max: field.maximum });
const ranges = { azimuth: range(azimuth), elevation: range(elevation), distance: range(distance) };

// One choice per zone of the prompt, at the middle of the zone, so the words and the picture agree.
// The order is a walk around the subject, with the front near the middle.
const SIDES = [
  { id: 'backLeft', azimuth: -135 },
  { id: 'left', azimuth: -90 },
  { id: 'frontLeft', azimuth: -45 },
  { id: 'front', azimuth: 0 },
  { id: 'frontRight', azimuth: 45 },
  { id: 'right', azimuth: 90 },
  { id: 'backRight', azimuth: 135 },
  { id: 'back', azimuth: 180 },
] as const;
const HEIGHTS = [
  { id: 'ground', elevation: -72 },
  { id: 'low', elevation: -40 },
  { id: 'level', elevation: 0 },
  { id: 'high', elevation: 40 },
  { id: 'overhead', elevation: 75 },
] as const;
const FRAMINGS = [
  { id: 'wide', distance: 35 },
  { id: 'medium', distance: 100 },
  { id: 'close', distance: 150 },
  { id: 'detail', distance: 185 },
] as const;

type SideId = (typeof SIDES)[number]['id'];

function sideOf(azimuth: number, zone: ReturnType<typeof getCameraZones>['orbit']): SideId {
  const right = azimuth > 0;
  if (zone === 'threeQuarter') return right ? 'frontRight' : 'frontLeft';
  if (zone === 'side') return right ? 'right' : 'left';
  if (zone === 'rearThreeQuarter') return right ? 'backRight' : 'backLeft';
  return zone;
}

export default defineUi((host) => {
  host.registerMessages('en', en);
  host.registerMessages('es', es);
  const { Layout, Group, ChoiceTiles, AdvancedGroup } = createComponents(host).dock!;
  const icon = <svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M3 6h4l2-3h6l2 3h4v14H3zM12 9a4 4 0 1 0 .01 0" /></svg>;
  const { Button } = uiComponents(host);
  const { t } = host;

  function View({ params, setParams, aspectRatio, references }: ExtensionWorkflowViewProps) {
    const [preview, setPreview] = useState(true);
    const writePose = (next: { azimuth: number; elevation: number; distance: number }) =>
      setParams(cameraHostParams(next));
    const { mountRef, cameraState, setAzimuth, setElevation, setDistance, viewport } = useCameraViewport({
      aspectRatio,
      state: params,
      onStateChange: writePose,
      ranges,
      labels: { front: t('front'), back: t('back') },
    });
    const { azimuth: orbit, elevation: height, distance: zoom } = cameraState;
    const pose = useMemo(
      () => createCameraRecipeParams({ azimuth: orbit, elevation: height, distance: zoom }),
      [orbit, height, zoom],
    );

    const axes = [
      { key: 'azimuth', label: t('orbit'), hint: t('orbit.hint'), unit: '°', set: setAzimuth },
      { key: 'elevation', label: t('height'), hint: t('height.hint'), unit: '°', set: setElevation },
      { key: 'distance', label: t('zoom'), hint: t('zoom.hint'), unit: '%', set: setDistance },
    ] as const;
    const zones = getCameraZones(pose.azimuth, pose.elevation, pose.distance);
    function tiles<T extends { id: string }>(key: string, items: readonly T[], value: string, select: (item: T) => void) {
      const label = t(key === 'side' ? key : 'camera.' + key);
      return (
        <Group name={label}>
          <ChoiceTiles label={label} value={value}
            choices={items.map(({ id }) => ({
              id, label: t(key + '.' + id),
              image: host.api.url('assets/' + (id === 'level' ? 'medium' : id) + '.webp'),
            }))}
            onChange={(id) => {
              const item = items.find((choice) => choice.id === id);
              if (item) select(item);
            }} />
        </Group>
      );
    }
    function reset() {
      writePose({ azimuth: azimuth.default, elevation: elevation.default, distance: distance.default });
    }
    const advanced = (
      <div className="camera-controls">
        <details>
          <summary>{t('group.words')}</summary>
          <p>{t('words.hint')}</p>
          <dl>
            <dt>{t('position')}</dt><dd lang="en">{pose.hPos}</dd>
            <dt>{t('angle')}</dt><dd lang="en">{pose.vPos}</dd>
            <dt>{t('framing')}</dt><dd lang="en">{pose.framing}</dd>
          </dl>
        </details>
        {references > 0 && <p className="camera-warning">{t('imagesIgnored')}</p>}
        {axes.map(({ key, label, hint, unit, set }) => (
          <label key={key} data-axis={key}
            style={{ '--progress': ((pose[key] - ranges[key].min) / (ranges[key].max - ranges[key].min)) * 100 + '%' } as React.CSSProperties}>
            <span data-tooltip={hint}>{label}</span>
            <span className="camera-measure">{pose[key]}{unit}</span>
            <input type="range" aria-label={label} aria-valuetext={pose[key] + unit}
              {...ranges[key]} step={1} value={pose[key]} onChange={(e) => set(e.currentTarget.valueAsNumber)} />
          </label>
        ))}
      </div>
    );
    const ratio = parseAspectRatio(aspectRatio);
    const changed = axes.some(({ key }) => pose[key] !== schema.properties[key].default);
    return (
      <Layout title={t('editor')} icon={icon}
        stageActions={<>
          <Button type="button" size="sm" variant={preview ? 'default' : 'secondary'}
            aria-pressed={preview} disabled={viewport !== 'ready'} onClick={() => setPreview(!preview)}>
            {t('camView')}
          </Button>
          <Button variant="secondary" size="sm" type="button" disabled={!changed} onClick={reset}>{t('reset')}</Button>
        </>}
        primary={tiles('side', SIDES, sideOf(orbit, zones.orbit), (item) => setAzimuth(item.azimuth))}
        controls={<>
          {tiles('height', HEIGHTS, zones.height, (item) => setElevation(item.elevation))}
          {tiles('framing', FRAMINGS, zones.framing, (item) => setDistance(item.distance))}
        </>}
        advanced={<AdvancedGroup title={t('group.position')} icon={icon}>{advanced}</AdvancedGroup>}
        changed={changed}
        onReset={reset}
        stage={
          <div className="camera-stage" ref={mountRef} role="group" aria-label={t('stage')}>
            <style>{css}</style>
            <div className="camera-readout" aria-hidden="true">
              <strong>{t('orbitAndZoom')}</strong>
              {axes.map(({ key, label, unit }) => (
                <span key={key} data-axis={key}>{label}: {pose[key]}{unit}</span>
              ))}
            </div>
            <div className="camera-preview" data-off={!preview || undefined} style={{ width: Math.min(240, 180 * ratio), aspectRatio: ratio }}>
              <span>{t('camView')}</span>
            </div>
            <p className="camera-help">{t('dragToOrbit')} · {t('scrollToZoom')}</p>
            {viewport !== 'ready' && (
              <section role="status">
                {viewport === 'error' ? <><strong>{t('error')}</strong><span>{t('errorHint')}</span></> : t('loading')}
              </section>
            )}
          </div>
        }
      />
    );
  }
  return { workflows: { camera: { View, buildSpec: camera.buildSpec } } };
});
