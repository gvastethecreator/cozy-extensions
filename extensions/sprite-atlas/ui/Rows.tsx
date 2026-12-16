import { useState } from 'react';
import { PoseGuide } from './Motion';
import type { ExtensionUiHost } from '@cozy-extensions/sdk';
import { uiComponents } from '@cozy-extensions/sdk/react';
import { Attach } from '../../shared/Attach';
import { usePrompt } from '../../shared/useRuns';
import { Dot, Notice, Row as Line, Segments } from '../../shared/view';
import { identityAnchor } from './handoff';
import type { Api } from './api';
import type { SpriteAtlasRunView as Run, SpriteAtlasRowView as Row } from '../shared/contract';
import { Picture } from './Output';
import { blockedText, frameText, ROW_TONES, rowName } from './names';

/** Below this many rows a search field is more to read than the list itself. */
const SEARCH_FROM = 9;

export function Rows({
  run,
  row,
  select,
  host,
  busy,
}: {
  run: Run;
  row: Row;
  select: (rowId: string) => void;
  host: ExtensionUiHost;
  busy: boolean;
}) {
  const { t } = host;
  const { Button, ControlDropdown, Input } = uiComponents(host);
  const [query, search] = useState('');
  const [status, filter] = useState('all');
  const searchable = run.rows.length >= SEARCH_FROM;
  const choices = run.rows.filter(
    (r) =>
      (status === 'all' || r.status === status) &&
      [r.id, rowName(t, r.id), t(r.status), r.jobId ?? '']
        .join(' ')
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  const blocked = run.rows.filter((r) => r.status === 'blocked').length;
  return (
    <section className="cv-card">
      <div className="sa-heading">
        <h3>{t('rows')}</h3>
        <span className="cv-hint">
          {t('counts', { ready: run.rows.filter((r) => r.hasStrip).length, total: run.rows.length })}
          {blocked > 0 && ' · ' + t('blockedCount', { n: blocked })}
        </span>
      </div>
      {searchable && (
        <div className="sa-search">
          <Input
            type="search"
            value={query}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(e) => search(e.currentTarget.value)}
          />
          <div className="cv-bare">
            <ControlDropdown
              title={t('status')}
              value={status}
              options={['all', 'planned', 'generating', 'raw_imported', 'blocked', 'extracted'].map(
                (key) => ({
                  value: key,
                  label: t(key === 'all' ? 'allRows' : key),
                }),
              )}
              onSelect={filter}
            />
          </div>
        </div>
      )}
      {choices.length ? (
        <div className="sa-rows" role="group" aria-label={t('rows')}>
          {choices.map((item) => (
            <button
              type="button"
              key={item.id}
              aria-pressed={item.id === row.id}
              disabled={busy}
              title={item.id}
              onClick={() => select(item.id)}
            >
              <strong>{rowName(t, item.id)}</strong>
              <span>
                <Dot tone={ROW_TONES[item.status]} />
                {t(item.status)}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="sa-none">
          <p className="cv-hint">{t('noMatch')}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => {
              search('');
              filter('all');
            }}
          >
            {t('clearFilters')}
          </Button>
        </div>
      )}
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
  const { Button, icons } = uiComponents(host);
  const [tab, open] = useState<'guide' | 'prompt' | 'artifacts'>('guide');
  const [gallery, show] = useState(false);
  const { prompt, retry } = usePrompt(api, run.id, row.id);
  const anchor = identityAnchor(run, row.id);
  const spec = run.contract.rows.find((item) => item.id === row.id);
  const locked = busy || row.status === 'generating';
  const key = row.id + '-' + row.updatedAt;
  const name = rowName(t, row.id);
  return (
    <section className="cv-card">
      <div className="sa-heading">
        <h3 title={row.id}>{name}</h3>
        <span className="cv-hint sa-status">
          <Dot tone={ROW_TONES[row.status]} />
          {t(row.status)} · {frameText(t, row.frames, run.contract.frameSemantics === 'temporal')}
        </span>
      </div>
      <Segments
        label={name}
        value={tab}
        options={(['guide', 'prompt', 'artifacts'] as const).map((value) => ({ value, label: t(value) }))}
        onChange={open}
      />
      {tab === 'guide' ? (
        <>
          <Picture
            src={api.url(run, 'layout-guide', row.id)}
            alt={t('guide') + ' · ' + name}
            fallback={t('previewError')}
          />
          {spec?.motionPreset ? (
            <PoseGuide row={spec} t={t} lang={lang} />
          ) : (
            spec?.action && <p>{spec.action}</p>
          )}
        </>
      ) : tab === 'prompt' ? (
        <>
          <textarea readOnly rows={7} value={prompt ?? t('loading')} aria-label={t('prompt')} />
          {spec?.mirrorPair && (
            <p className="cv-hint">{t('noMirror', { pair: rowName(t, spec.mirrorPair) })}</p>
          )}
        </>
      ) : row.hasStrip ? (
        <>
          <Picture src={api.url(run, 'strip', row.id)} alt={t('strip')} fallback={t('previewError')} />
          <div>
            {row.normalization && (
              <>
                <Line label={t('original')}>
                  {row.normalization.sourceSize.w} × {row.normalization.sourceSize.h} px
                </Line>
                <Line label={t('fit')}>
                  {row.normalization.fit ? t('fit.' + row.normalization.fit) : t('unchanged')}
                </Line>
              </>
            )}
            {row.sourceSha256 && (
              <Line label="SHA-256">
                <code title={row.sourceSha256}>{row.sourceSha256.slice(0, 12)}…</code>
              </Line>
            )}
          </div>
        </>
      ) : (
        <p className="cv-hint">{t('noStrip')}</p>
      )}
      {row.blocked && <Notice>{blockedText(t, row.blocked)}</Notice>}
      {anchor === false ? (
        <Notice tone="warning">{t('missingAnchor')}</Notice>
      ) : (
        anchor && (
          <Line label={t('anchorLabel')} info={t('anchorTip')}>
            {rowName(t, run.anchor!.rowId)}
          </Line>
        )
      )}
      {generateBlock && <Notice tone="note">{generateBlock}</Notice>}
      {prompt === '' && (
        <Notice
          action={
            <Button type="button" size="sm" variant="secondary" onClick={retry}>
              <icons.refresh size={14} />
              {t('retry')}
            </Button>
          }
        >
          {t('promptFailed')}
        </Notice>
      )}
      <Line label={t('variantsCount')}>
        <Segments
          label={t('variantsCount')}
          value={String(variants)}
          disabled={locked}
          options={['1', '2', '3', '4'].map((value) => ({ value, label: value }))}
          onChange={(value) => chooseVariants(Number(value))}
        />
      </Line>
      <Button
        type="button"
        variant={row.hasStrip ? 'secondary' : 'default'}
        disabled={locked || !!generateBlock || !prompt?.trim() || anchor === false}
        onClick={() => submit(prompt!)}
      >
        <icons.sparkles size={16} />
        {t('generate')}
      </Button>
      <div className="sa-pair">
        <Button
          type="button"
          variant="secondary"
          disabled={locked}
          aria-expanded={gallery}
          onClick={() => show(!gallery)}
        >
          {t('attach')}
        </Button>
        {!row.hasStrip && row.status !== 'blocked' && (
          <Button
            type="button"
            variant="ghost"
            disabled={locked}
            data-tooltip={t('blockTip')}
            onClick={block}
          >
            {t('block')}
          </Button>
        )}
      </div>
      {!!row.dispatch?.jobs?.length && (
        <ul className="sa-jobs">
          {row.dispatch.jobs.map((job, i) => (
            <li key={job.id}>
              <span>
                {t('variant', { n: i + 1 })}{' '}
                <span className="cv-hint">
                  {t(job.status)}
                  {job.attempt > 1 && ' · ' + t('attempt', { n: job.attempt })}
                </span>
              </span>
              {job.catalogId && job.catalogId !== row.catalogImageId && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={locked}
                  onClick={() => attach(job.catalogId!)}
                >
                  {t('chooseVariant')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {gallery && <Attach key={key} host={host} api={api} busy={locked} onAttach={attach} />}
    </section>
  );
}
