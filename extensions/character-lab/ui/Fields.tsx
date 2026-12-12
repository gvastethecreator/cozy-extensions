import { useRef, useState } from 'react';
import type { ExtensionUiHost, ExtensionWorkflowViewProps } from '@cozy-extensions/sdk';
import { createComponents } from '@cozy-extensions/sdk/react';
import {
  characterLabGlobalOptions as options,
  characterLabIconAtlas,
  characterLabIconAtlasSize,
  characterLabOptionIconAtlas,
  getCharacterLabIconFrame,
  getCharacterLabOptionIconFrame,
} from '../shared/characterLabView';
import type { CharacterLabControl } from '../shared/characterLabWorkflows';

export function Icon({ host, id, size = 24 }: { host: ExtensionUiHost; id: string; size?: number }) {
  const option = id.startsWith('option:');
  const frame = option ? getCharacterLabOptionIconFrame(id) : getCharacterLabIconFrame(id);
  if (!frame) return null;
  const atlas = option ? characterLabOptionIconAtlas : characterLabIconAtlas;
  const { width, height } = option ? characterLabOptionIconAtlas : characterLabIconAtlasSize;
  const scale = size / atlas.cellSize;
  return (
    <span
      aria-hidden="true"
      className="cl-icon"
      style={{
        width: size,
        height: size,
        backgroundImage: 'url("' + host.api.url(atlas.url) + '")',
        backgroundPosition: `${-frame.x * scale}px ${-frame.y * scale}px`,
        backgroundSize: `${width * scale}px ${height * scale}px`,
      }}
    />
  );
}

const choices = {
  expression: ['', ...options.expressions],
  labAspectRatio: options.aspectRatios.flatMap((group) => group.ratios),
  style: options.styles,
  clothing: options.clothing,
  bodyType: options.bodyTypes,
};
type OptionKey = keyof typeof choices;
function iconId(field: OptionKey, value: string) {
  const key = field === 'labAspectRatio' ? 'aspect-ratio' : field === 'bodyType' ? 'body-type' : field;
  const slug = (field === 'style' ? value.split(': ')[0] : value)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return 'option:' + key + ':' + slug;
}

export function Field({
  host,
  field,
  value,
  locked,
  change,
}: {
  host: ExtensionUiHost;
  field: CharacterLabControl;
  value: string;
  locked: boolean;
  change: (value: string) => void;
}) {
  const { t } = host;
  const ref = useRef<HTMLDetailsElement>(null);
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState('');
  if (field === 'backgroundColor')
    return (
      <fieldset className="cl-colors" disabled={locked}>
        <legend>{t(field)}</legend>
        {options.palettes.map(({ name, backgroundColor, swatches }) => (
          <button
            type="button"
            key={name}
            title={name}
            aria-label={name}
            aria-pressed={value === backgroundColor}
            onClick={() => change(backgroundColor)}
          >
            {swatches.map((c) => (
              <span key={c} style={{ backgroundColor: c }} />
            ))}
          </button>
        ))}
        {locked && <p>{t('locked')}</p>}
      </fieldset>
    );
  const items: readonly string[] = choices[field];
  const title = (option: string) =>
    !option
      ? t('follow')
      : option.startsWith('Preserve Original')
        ? t('defaultLabel')
        : option.split(': ')[0];
  const filtered = items.filter((item) =>
    (title(item) + ' ' + item).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const close = () => {
    if (ref.current) {
      ref.current.open = false;
      ref.current.querySelector('summary')?.focus();
    }
  };
  return (
    <details
      className="cl-field"
      ref={ref}
      onToggle={(e) => {
        setOpened(e.currentTarget.open);
        if (!e.currentTarget.open) setQuery('');
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && ref.current?.open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <summary>
        <span>{t(field)}</span>
        <strong>
          <Icon host={host} id={iconId(field, value)} />
          {title(value)}
        </strong>
      </summary>
      {opened && (
        <div className="cl-options">
          {items.length > 12 && (
            <input
              type="search"
              placeholder={t('filter', { field: t(field) })}
              aria-label={t('filter', { field: t(field) })}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {filtered.map((option) => (
            <button
              type="button"
              key={option}
              aria-pressed={option === value}
              title={option}
              onClick={() => {
                change(option);
                close();
              }}
            >
              <Icon host={host} id={iconId(field, option)} />
              <span>
                {title(option)}
                {option.includes(': ') && <small>{option.slice(option.indexOf(': ') + 2)}</small>}
              </span>
            </button>
          ))}
          {!filtered.length && <p>{t('noOptions')}</p>}
        </div>
      )}
    </details>
  );
}

export function Source({ host, props }: { host: ExtensionUiHost; props: ExtensionWorkflowViewProps }) {
  const { SourceImage } = createComponents(host);
  const { t } = host;
  const { references, addReferences, replaceSource, isGenerating } = props;
  const source = useRef<HTMLInputElement>(null);
  const extras = useRef<HTMLInputElement>(null);
  return (
    <div className="cl-source">
      <input
        ref={source}
        hidden
        type="file"
        accept="image/*"
        aria-label={t('source')}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) replaceSource?.(file);
          e.target.value = '';
        }}
      />
      <input
        ref={extras}
        hidden
        type="file"
        accept="image/*"
        multiple
        aria-label={t('addRefs', { count: Math.max(0, references - 1) })}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) addReferences?.(files.slice(0, 4 - references));
          e.target.value = '';
        }}
      />
      {references > 0 && (
        <div className="cl-images">
          {Array.from({ length: references }, (_, index) => (
            <div key={index} className="cl-image">
              <SourceImage
                index={index}
                className="cl-photo"
                alt={index ? t('reference', { n: index }) : t('source')}
                removeLabel={index ? t('removeRef', { n: index }) : t('removeSource')}
              />
            </div>
          ))}
        </div>
      )}
      <div className="cl-actions">
        <button
          type="button"
          disabled={!replaceSource || isGenerating}
          onClick={() => source.current?.click()}
        >
          {t(references ? 'replace' : 'upload')}
        </button>
        {references > 0 && (
          <button
            type="button"
            disabled={references >= 4 || !addReferences || isGenerating}
            onClick={() => extras.current?.click()}
          >
            {t('addRefs', { count: references - 1 })}
          </button>
        )}
      </div>
      {references !== 1 && <p>{t(references ? 'refsHint' : 'sourceHint')}</p>}
    </div>
  );
}
