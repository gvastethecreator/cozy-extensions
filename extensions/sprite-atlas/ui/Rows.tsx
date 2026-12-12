import { useState } from 'react';
import { PoseGuide } from './Motion';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { Attach } from '../../shared/Attach';
import { usePrompt } from '../../shared/useRuns';
import { identityAnchor } from './handoff';
import type { Api } from './api';
import type { SpriteAtlasRunView as Run, SpriteAtlasRowView as Row } from '../shared/contract';
import { Picture } from './Output';

export function Rows({
  run,
  row,
  select,
  t,
  busy,
}: {
  run: Run;
  row: Row;
  select: (rowId: string) => void;
  t: ExtensionUiHost['t'];
  busy: boolean;
}) {
  const [query, search] = useState('');
  const [status, filter] = useState('all');
  const choices = run.rows.filter(
    (r) =>
      (status === 'all' || r.status === status) &&
      [r.id, r.status, t(r.status), r.jobId ?? '']
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  return (
    <section className="sa-stack">
      <div className="sa-heading">
        <h3>{t('rows')}</h3>
        <span>
          {t('counts', {
            ready: run.rows.filter((r) => r.hasStrip).length,
            total: run.rows.length,
            blocked: run.rows.filter((r) => r.status === 'blocked').length,
          })}
        </span>
      </div>
      <div className="sa-bar">
        <input
          type="search"
          value={query}
          aria-label={t('search')}
          placeholder={t('search')}
          onChange={(e) => search(e.currentTarget.value)}
        />
        <select value={status} aria-label={t('status')} onChange={(e) => filter(e.currentTarget.value)}>
          {['all', 'planned', 'generating', 'raw_imported', 'blocked', 'extracted'].map((key) => (
            <option key={key} value={key}>
              {t(key)}
            </option>
          ))}
        </select>
      </div>
      <div className="sa-rows" role="group" aria-label={t('rows')}>
        {choices.map((item) => (
          <button
            type="button"
            key={item.id}
            aria-pressed={item.id === row.id}
            disabled={busy}
            onClick={() => select(item.id)}
          >
            <strong>{item.id}</strong>
            <span>
              {item.frames} · {t(item.status)}
            </span>
          </button>
        ))}
      </div>
      {!choices.length && <p>{t('noMatch')}</p>}
    </section>
  );
}

export function RowEditor({
  lang,
  run,
  row,
  host,
  api,
  busy,
  generateBlock,
  submit,
  attach,
  block,
  variants,
  chooseVariants,
}: {
  run: Run;
  row: Row;
  host: ExtensionUiHost;
  lang: 'en' | 'es';
  api: Api;
  busy: boolean;
  generateBlock?: string | null;
  submit: (text: string) => void;
  attach: (catalogId: string) => void;
  block: () => void;
  variants: number;
  chooseVariants: (count: number) => void;
}) {
  const { t } = host;
  const { Button } = uiComponents(host);
  const [tab, open] = useState('guide');
  const [gallery, show] = useState(false);
  const { prompt, retry } = usePrompt(api, run.id, row.id);
  const anchor = identityAnchor(run, row.id);
  const spec = run.contract.rows.find((item) => item.id === row.id);
  const locked = busy || row.status === 'generating';
  const key = row.id + '-' + row.updatedAt;
  return (
    <section className="sa-stack sa-row">
      <div className="sa-heading">
        <h3>{row.id}</h3>
        <span>
          {t(row.status)} · {row.frames} × {run.contract.cell.width} px
        </span>
      </div>
      <div className="sa-bar">
        {['guide', 'prompt', 'artifacts'].map((name) => (
          <button type="button" key={name} aria-pressed={name === tab} onClick={() => open(name)}>
            {t(name)}
          </button>
        ))}
      </div>
      {tab === 'guide' ? (
        <>
          <Picture
            src={api.url(run, 'layout-guide', row.id)}
            alt={t('guide') + ' · ' + row.id}
            fallback={t('previewError')}
          />
          {spec?.motionPreset ? <PoseGuide row={spec} t={t} lang={lang} /> : <p>{spec?.action}</p>}
        </>
      ) : tab === 'prompt' ? (
        <>
          <textarea readOnly rows={7} value={prompt ?? t('loading')} aria-label={t('prompt')} />
          {spec?.mirrorPair && <p>{t('noMirror', { pair: spec.mirrorPair })}</p>}
        </>
      ) : (
        <>
          {row.hasStrip ? (
            <Picture src={api.url(run, 'strip', row.id)} alt={t('strip')} fallback={t('previewError')} />
          ) : (
            <p>{t('noStrip')}</p>
          )}
          {row.sourceSha256 && <p>SHA-256 · {row.sourceSha256}</p>}
          {row.normalization && (
            <p>
              {t('original')} · {row.normalization.sourceSize.w} × {row.normalization.sourceSize.h} px ·{' '}
              {row.normalization.fit ?? t('unchanged')} {row.normalization.kernel}
            </p>
          )}
        </>
      )}
      {row.blocked && (
        <p role="alert">
          {row.blocked.userMessage} {row.blocked.suggestion}
        </p>
      )}
      {anchor === false ? (
        <p role="alert">{t('missingAnchor')}</p>
      ) : (
        anchor && <p>{t('anchor', { name: run.anchor!.rowId })}</p>
      )}
      {generateBlock && <p role="status">{generateBlock}</p>}
      {prompt === '' && (
        <button type="button" onClick={retry}>
          {t('retryPrompt')}
        </button>
      )}
      <div className="sa-bar">
        <label>
          {t('variantsCount')}
          <select
            disabled={locked}
            value={variants}
            onChange={(e) => chooseVariants(Number(e.currentTarget.value))}
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          disabled={locked || !!generateBlock || !prompt?.trim() || anchor === false}
          onClick={() => submit(prompt!)}
        >
          {t('generate')}
        </Button>
      </div>
      {row.dispatch?.jobs?.map((job, i) => (
        <div className="sa-bar" key={job.id}>
          <span>
            {t('variant', { n: i + 1, attempt: job.attempt })} · {t(job.status)}
          </span>
          {job.catalogId && job.catalogId !== row.catalogImageId && (
            <button type="button" disabled={locked} onClick={() => attach(job.catalogId!)}>
              {t('chooseVariant')}
            </button>
          )}
        </div>
      ))}
      <div className="sa-bar">
        <button type="button" disabled={locked} aria-expanded={gallery} onClick={() => show(!gallery)}>
          {t('attach')}
        </button>
        {!row.hasStrip && row.status !== 'blocked' && (
          <button type="button" disabled={locked} onClick={block}>
            {t('block')}
          </button>
        )}
      </div>
      {gallery && <Attach key={key} host={host} api={api} busy={locked} onAttach={attach} />}
    </section>
  );
}
