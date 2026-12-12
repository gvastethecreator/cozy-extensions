import { useState } from 'react';
import { usePlayback } from '../../shared/usePlayback';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { SpriteAtlasRunView as Run, SpriteAtlasRowView as Row } from '../shared/contract';
import { canReview } from './handoff';
import type { Api } from './api';

export function Picture({ src, alt, fallback }: { src: string; alt: string; fallback: string }) {
  const [failed, set] = useState('');
  return failed === src ? (
    <p role="alert">{fallback}</p>
  ) : (
    <img src={src} alt={alt} onError={() => set(src)} />
  );
}

export function Output({
  api,
  run,
  row,
  t,
  busy,
  review,
  download,
}: {
  api: Api;
  run: Run;
  row: Row;
  t: ExtensionUiHost['t'];
  busy: boolean;
  review: () => void;
  download: (kind: 'atlas' | 'manifest' | 'fixture') => void;
}) {
  const [matte, choose] = useState('checker');
  const repeat = row.hasRepeat;
  const { qa, hasAtlas, hasFixture } = run;
  const accepted = run.visualReview.status === 'accepted';
  return (
    <section className="sa-output sa-stack">
      <div className="sa-heading">
        <h3>{t('output')}</h3>
        <label>
          {t('matte')}
          <select value={matte} onChange={(e) => choose(e.currentTarget.value)}>
            {['checker', 'black', 'gray', 'white'].map((v) => (
              <option value={v} key={v}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {hasAtlas ? (
        <div className="sa-stack">
          <div className={'sa-matte sa-' + matte}>
            <Picture src={api.url(run, 'atlas')} alt={t('atlas')} fallback={t('previewError')} />
          </div>
          <div className="sa-bar">
            <button type="button" disabled={busy} onClick={() => download('atlas')}>
              {t('getAtlas')}
            </button>
            <button type="button" disabled={busy} onClick={() => download('manifest')}>
              {t('manifest')}
            </button>
          </div>
          {repeat && (
            <div className={'sa-matte sa-' + matte}>
              <Picture src={api.url(run, 'repeat', row.id)} alt={t('repeat')} fallback={t('previewError')} />
            </div>
          )}
        </div>
      ) : (
        <p>{t('notComposed')}</p>
      )}
      {(hasAtlas || (row.hasStrip && run.contract.frameSemantics === 'temporal')) && (
        <RowPlayer key={row.id + ':' + row.updatedAt} api={api} run={run} row={row} t={t} matte={matte} />
      )}
      <div className="sa-report">
        <strong>{t('technical')}</strong>
        {qa ? (
          <div role="status">
            <p>
              {t(
                qa.mode === 'fixture_smoke'
                  ? 'fixtureOnly'
                  : qa.technical.status === 'pass'
                    ? 'passed'
                    : 'issues',
              )}
            </p>
            {!qa.technical.representative && <p>{t('notRepresentative')}</p>}
            {[...new Set([...qa.issues, ...qa.technical.issues])].map((issue) => (
              <p key={issue}>{issue}</p>
            ))}
          </div>
        ) : (
          <p>{t('pending')}</p>
        )}
      </div>
      <div className="sa-report">
        <strong>{t('visual')}</strong>
        <p>{t(accepted ? 'approved' : 'visualHint')}</p>
        {!accepted && (
          <button type="button" onClick={review} disabled={busy || !canReview(run)}>
            {t('accept')}
          </button>
        )}
      </div>
      {hasFixture && (
        <details>
          <summary>{t('fixture')}</summary>
          <p>{t('fixtureOnly')}</p>
          <Picture src={api.url(run, 'fixture')} alt={t('fixture')} fallback={t('previewError')} />
          <button type="button" onClick={() => download('fixture')} disabled={busy}>
            {t('getFixture')}
          </button>
        </details>
      )}
    </section>
  );
}

function RowPlayer({
  api,
  run,
  row,
  t,
  matte,
}: {
  api: Api;
  run: Run;
  row: Row;
  t: ExtensionUiHost['t'];
  matte: string;
}) {
  const spec = run.contract.rows.find((r) => r.id === row.id)!;
  const temporal = run.contract.frameSemantics === 'temporal';
  const { frame, setFrame: seek, container, playing, toggle } = usePlayback(spec);
  const label = t('frame', { n: frame + 1, total: row.frames });
  return (
    <div className="sa-player" ref={container}>
      <div className={'sa-matte sa-' + matte}>
        {temporal ? (
          <div
            className="sa-film"
            style={{
              aspectRatio: run.contract.cell.width + '/' + run.contract.cell.height,
              maxWidth: (190 * run.contract.cell.width) / run.contract.cell.height,
            }}
          >
            <img
              src={api.url(run, 'strip', row.id)}
              alt={row.id + ' · ' + label}
              style={{
                width: row.frames * 100 + '%',
                transform: 'translateX(' + (-100 * frame) / row.frames + '%)',
              }}
            />
          </div>
        ) : (
          <Picture
            src={api.url(run, 'frame', row.id, frame)}
            alt={row.id + ' · ' + label}
            fallback={t('previewError')}
          />
        )}
      </div>
      <div className="sa-stack">
        <span>
          {row.id} · {label}
        </span>
        {temporal && (
          <div className="sa-bar">
            <button type="button" onClick={toggle}>
              {t(playing ? 'pause' : 'play')}
            </button>
            <span>
              {spec.fps} FPS · {t(spec.loop ? 'loop' : 'once')}
            </span>
          </div>
        )}
        <input
          type="range"
          min={1}
          max={row.frames}
          value={frame + 1}
          aria-label={t('scrub')}
          aria-valuetext={label}
          disabled={row.frames < 2}
          onChange={(e) => seek(e.currentTarget.valueAsNumber - 1)}
        />
        <div className="sa-bar">
          <button
            type="button"
            disabled={row.frames < 2}
            onClick={() => seek((frame + row.frames - 1) % row.frames)}
          >
            {t('previous')}
          </button>
          <button type="button" disabled={row.frames < 2} onClick={() => seek((frame + 1) % row.frames)}>
            {t('next')}
          </button>
        </div>
      </div>
    </div>
  );
}
