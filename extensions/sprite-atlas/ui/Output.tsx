import { useState, type CSSProperties } from 'react';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { usePlayback } from '../../shared/usePlayback';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import type { SpriteAtlasRunView as Run, SpriteAtlasRowView as Row } from '../shared/contract';
import { EmptyState, Dot, Icon, IconAction, Notice, Row as Line, type Tone } from '../../shared/view';
import { canReview } from './handoff';
import type { Api } from './api';
import { rowName } from './names';

export function Picture({ src, alt, fallback }: { src: string; alt: string; fallback: string }) {
  const [failed, set] = useState('');
  return failed === src ? (
    <p role="alert" className="cv-hint sa-missing">
      {fallback}
    </p>
  ) : (
    <img src={src} alt={alt} onError={() => set(src)} />
  );
}

export function Output({
  host,
  api,
  run,
  row,
  busy,
  review,
  download,
}: {
  host: ExtensionUiHost;
  api: Api;
  run: Run;
  row: Row;
  busy: boolean;
  review: () => void;
  download: (kind: 'atlas' | 'manifest' | 'fixture') => void;
}) {
  const { t } = host;
  const { Button, ControlDropdown } = uiComponents(host);
  const [matte, choose] = useState('checker');
  const repeat = row.hasRepeat;
  const { qa, hasAtlas, hasFixture } = run;
  const accepted = run.visualReview.status === 'accepted';
  const playable = hasAtlas || (row.hasStrip && run.contract.frameSemantics === 'temporal');
  const passed = qa?.technical.status === 'pass' && qa.mode !== 'fixture_smoke';
  const issues = qa ? [...new Set([...qa.issues, ...qa.technical.issues])] : [];
  const [tone, technical]: [Tone, string] = !qa
    ? ['off', 'pending']
    : qa.mode === 'fixture_smoke'
      ? ['off', 'fixtureShort']
      : passed
        ? ['good', 'passed']
        : ['bad', 'issues'];
  return (
    <section className="cv-card sa-output">
      <div className="sa-heading">
        <h3>{t('output')}</h3>
        {(hasAtlas || playable) && (
          <div className="cv-bare sa-matte-select">
            <ControlDropdown
              title={t('matteView')}
              value={matte}
              options={['checker', 'black', 'gray', 'white'].map((v) => ({ value: v, label: t(v) }))}
              onSelect={choose}
            />
          </div>
        )}
      </div>
      {hasAtlas ? (
        <>
          <div className={'sa-matte sa-' + matte}>
            <Picture src={api.url(run, 'atlas')} alt={t('atlas')} fallback={t('previewError')} />
          </div>
          <div className="sa-pair">
            <Button type="button" variant="secondary" disabled={busy} onClick={() => download('atlas')}>
              <Icon name="download" />
              PNG
            </Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => download('manifest')}>
              <Icon name="download" />
              JSON
            </Button>
          </div>
          {repeat && (
            <div className={'sa-matte sa-' + matte}>
              <Picture src={api.url(run, 'repeat', row.id)} alt={t('repeat')} fallback={t('previewError')} />
            </div>
          )}
        </>
      ) : playable ? null : (
        <EmptyState
          icon={<Icon name="table" size={22} />}
          title={t('notComposedTitle')}
          text={t('notComposed')}
        />
      )}
      {playable && (
        <RowPlayer key={row.id + ':' + row.updatedAt} api={api} run={run} row={row} t={t} matte={matte} />
      )}
      {(hasAtlas || qa) && (
        <div>
          <Line
            label={t('technical')}
            info={qa && !qa.technical.representative ? t('notRepresentative') : undefined}
          >
            <span className="sa-status" role="status">
              <Dot tone={tone} />
              {t(technical)}
            </span>
          </Line>
          <Line label={t('visual')} info={accepted ? undefined : t('visualHint')}>
            {accepted || !canReview(run) ? (
              <span className="sa-status">
                <Dot tone={accepted ? 'good' : 'off'} />
                {t(accepted ? 'approved' : 'pending')}
              </span>
            ) : (
              <Button type="button" size="sm" variant="secondary" onClick={review} disabled={busy}>
                {t('accept')}
              </Button>
            )}
          </Line>
        </div>
      )}
      {qa && issues.length > 0 && (
        <Notice tone={passed ? 'note' : 'error'}>
          {issues.map((issue) => (
            <span key={issue} className="sa-issue">
              {issue}
            </span>
          ))}
        </Notice>
      )}
      {hasFixture && (
        <details className="sa-details">
          <summary>{t('fixture')}</summary>
          <p className="cv-hint">{t('fixtureOnly')}</p>
          <Picture src={api.url(run, 'fixture')} alt={t('fixture')} fallback={t('previewError')} />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => download('fixture')}
            disabled={busy}
          >
            <Icon name="download" size={14} />
            PNG
          </Button>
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
  const name = rowName(t, row.id);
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
              alt={name + ' · ' + label}
              style={{
                width: row.frames * 100 + '%',
                transform: 'translateX(' + (-100 * frame) / row.frames + '%)',
              }}
            />
          </div>
        ) : (
          <Picture
            src={api.url(run, 'frame', row.id, frame)}
            alt={name + ' · ' + label}
            fallback={t('previewError')}
          />
        )}
      </div>
      <div className="sa-transport">
        {temporal && (
          <IconAction
            icon={playing ? 'pause' : 'play'}
            label={t(playing ? 'pause' : 'play')}
            onClick={toggle}
          />
        )}
        <IconAction
          icon="left"
          label={t('previous')}
          disabled={row.frames < 2}
          onClick={() => seek((frame + row.frames - 1) % row.frames)}
        />
        <input
          type="range"
          min={1}
          max={row.frames}
          value={frame + 1}
          aria-label={t('scrub')}
          aria-valuetext={label}
          disabled={row.frames < 2}
          style={
            { '--cv-fill': (row.frames > 1 ? (100 * frame) / (row.frames - 1) : 0) + '%' } as CSSProperties
          }
          onChange={(e) => seek(e.currentTarget.valueAsNumber - 1)}
        />
        <IconAction
          icon="right"
          label={t('next')}
          disabled={row.frames < 2}
          onClick={() => seek((frame + 1) % row.frames)}
        />
        <span className="cv-hint">
          {frame + 1}/{row.frames}
        </span>
      </div>
      <p className="cv-hint">
        {name}
        {temporal && ` · ${spec.fps} FPS · ${t(spec.loop ? 'loop' : 'once')}`}
      </p>
    </div>
  );
}
