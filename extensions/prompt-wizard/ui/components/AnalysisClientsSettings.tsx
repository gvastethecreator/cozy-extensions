import { clientLabel } from './analysisClientsMeta';
import React, { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { IconCheck, IconCopy, IconRefresh } from '@tabler/icons-react';
import type { GlobalSettings } from '../../shared/types';
import { AnalysisAgentMark } from './AnalysisAgentMark';
import type { AnalysisProviderId } from '../../shared/domain/analysis/contracts';
import {
  ANALYSIS_PROVIDER_REGISTRY,
  analysisClientChoices,
  CLAUDE_ANALYSIS_DEFAULT_MODEL,
  CLAUDE_CHAT_DEFAULT_EFFORT,
  CLAUDE_CHAT_DEFAULT_MODEL,
  CLAUDE_CHAT_FAST_MODEL,
  CLAUDE_CODE_EFFORTS,
  CLAUDE_CODE_MODELS,
  getProviderCapabilities,
  isClaudeCodeEffort,
  isClaudeCodeModel,
  isCustomAcpId,
  loadProviderCapabilities,
  OLLAMA_SUGGESTED_VISION_MODELS,
  visionModelFor,
  parseAnalysisProviderId,
  providerReadyForAnalysis,
  selectedAnalysisProviderId,
  providerStatusLabel,
  replaceProviderCapabilities,
  subscribeProviderCapabilities,
  type VisualProviderCapability,
} from '../../shared/domain/analysis/providers';
import { inspectVisualClients } from '../services/visualAnalysisClient';
import { useSettingsStore } from '../store/settingsStore';
import { t, translate, useT } from '../i18n';
import { SettingsInfo } from '../controls';
import { Select } from './ui/Form';

function ClaudeModelEffortRow({
  use,
  hint,
  modelLabel,
  effortLabel,
  model,
  effort,
  onModel,
  onEffort,
  fastModel,
}: {
  /** What the pair is used for, e.g. images or chat. */
  use: string;
  hint: string;
  modelLabel: string;
  effortLabel: string;
  model: string;
  effort: string;
  onModel: (next: string) => void;
  onEffort: (next: string) => void;
  /** A model to mark as the faster choice in the list. */
  fastModel?: string;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 items-center gap-(--space-2) @min-[40rem]:grid-cols-[minmax(6rem,auto)_minmax(0,1fr)_minmax(0,1fr)]">
      <span className="flex items-center gap-1 font-medium text-[color:var(--wb-ink)]">
        {use}
        <SettingsInfo label={use} text={hint} />
      </span>
      <Select
        aria-label={modelLabel}
        className="min-w-0"
        value={model}
        onValueChange={onModel}
        options={[
          { label: t('promptWizard.settings.claude.accountDefault'), value: '' },
          ...CLAUDE_CODE_MODELS.map((name) => {
            const label = name.charAt(0).toUpperCase() + name.slice(1);
            return {
              label:
                name === fastModel
                  ? t('promptWizard.settings.claude.fasterModel', { model: label })
                  : label,
              value: name,
            };
          }),
        ]}
      />
      <Select
        aria-label={effortLabel}
        className="min-w-0"
        value={effort}
        onValueChange={onEffort}
        options={[
          { label: t('promptWizard.settings.claude.defaultEffort'), value: '' },
          ...CLAUDE_CODE_EFFORTS.map((level) => ({
            label: t(`promptWizard.settings.claude.effort.${level}`),
            value: level,
          })),
        ]}
      />
    </div>
  );
}

/**
 * Claude Code's `--model` and `--effort`. Empty means the account's own default. Unset, the
 * analysis row is Sonnet for every turn with an image, and the chat row, for turns without one, is
 * Sonnet at the account's effort.
 */
export function ClaudeCodeOptions() {
  const model = useSettingsStore((state) => state.globalSettings.claudeModel);
  const effort = useSettingsStore((state) => state.globalSettings.claudeEffort);
  const chatModel = useSettingsStore((state) => state.globalSettings.claudeChatModel);
  const chatEffort = useSettingsStore((state) => state.globalSettings.claudeChatEffort);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  return (
    <div className="min-w-0 space-y-(--space-2) text-xs text-[color:var(--wb-muted)]">
      <ClaudeModelEffortRow
        use={t('promptWizard.settings.claude.images')}
        hint={t('promptWizard.settings.claude.hint')}
        modelLabel={t('promptWizard.settings.claude.model')}
        effortLabel={t('promptWizard.settings.claude.effort')}
        model={model === undefined ? CLAUDE_ANALYSIS_DEFAULT_MODEL : (model ?? '')}
        effort={effort ?? ''}
        onModel={(next) =>
          updateGlobalSettings({ claudeModel: isClaudeCodeModel(next) ? next : null })
        }
        onEffort={(next) =>
          updateGlobalSettings({ claudeEffort: isClaudeCodeEffort(next) ? next : null })
        }
      />
      <ClaudeModelEffortRow
        use={t('promptWizard.settings.claude.chat')}
        hint={t('promptWizard.settings.claude.chatHint')}
        modelLabel={t('promptWizard.settings.claude.chatModel')}
        effortLabel={t('promptWizard.settings.claude.chatEffort')}
        model={chatModel === undefined ? CLAUDE_CHAT_DEFAULT_MODEL : (chatModel ?? '')}
        effort={(chatEffort === undefined ? CLAUDE_CHAT_DEFAULT_EFFORT : chatEffort) ?? ''}
        fastModel={CLAUDE_CHAT_FAST_MODEL}
        onModel={(next) =>
          updateGlobalSettings({ claudeChatModel: isClaudeCodeModel(next) ? next : null })
        }
        onEffort={(next) =>
          updateGlobalSettings({ claudeChatEffort: isClaudeCodeEffort(next) ? next : null })
        }
      />
    </div>
  );
}

export function useProviderCapabilities() {
  return useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );
}

/** Local model choice and the privacy promise. Shown only while Ollama is selected or ready. */
function OllamaModelPicker({
  capability,
  disabled,
  compact,
}: {
  capability?: VisualProviderCapability;
  disabled?: boolean;
  compact?: boolean;
}) {
  const saved = useSettingsStore((state) => state.globalSettings.ollamaModel);
  const updateGlobalSettings = useSettingsStore((state) => state.updateGlobalSettings);
  const ready = capability ? providerReadyForAnalysis('ollama', [capability]) : false;
  const model = visionModelFor(saved, capability);
  const picker = (
    <Select
      aria-label={t('promptWizard.settings.ollama.modelLabel')}
      className="min-w-0"
      value={model ?? ''}
      disabled={disabled}
      onValueChange={(next) => updateGlobalSettings({ ollamaModel: next })}
      options={[
        { label: t('promptWizard.settings.ollama.choose'), value: '', disabled: true },
        ...(capability?.models ?? []).map((name) => ({ label: name, value: name })),
      ]}
    />
  );
  const gone = saved && !model && (
    <span className="block text-[color:var(--wb-warning)]">
      {t('promptWizard.settings.ollama.modelGone')}
    </span>
  );
  if (compact)
    return (
      <div className="min-w-0 space-y-1 text-xs">
        <div className="grid min-w-0 items-center gap-(--space-2) @min-[40rem]:grid-cols-[minmax(6rem,auto)_minmax(0,1fr)]">
          <span className="flex items-center gap-1 font-medium text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.ollama.modelLabel')}
            <SettingsInfo
              label={t('promptWizard.settings.ollama.modelLabel')}
              text={t('promptWizard.settings.ollama.private')}
            />
          </span>
          {ready && picker}
        </div>
        {ready && gone}
      </div>
    );
  return (
    <div className="min-w-0 space-y-(--space-2) rounded-[var(--wb-radius)] border border-[color:var(--wb-line)] bg-[var(--wb-well)] p-(--space-3) text-xs">
      <p className="leading-relaxed text-[color:var(--wb-muted)]">
        {t('promptWizard.settings.ollama.private')}
      </p>
      {ready && (
        <div className="block min-w-0 space-y-1.5">
          <span className="font-semibold text-[color:var(--wb-ink)]">
            {t('promptWizard.settings.ollama.modelLabel')}
          </span>
          {picker}
          {gone}
        </div>
      )}
    </div>
  );
}

export function NeonModelPicker({
  capability,
  disabled,
}: {
  capability?: VisualProviderCapability;
  disabled?: boolean;
}) {
  const savedNeon = useSettingsStore((state) => state.globalSettings.neonModel);
  const update = useSettingsStore((state) => state.updateGlobalSettings);
  if (!capability?.models?.length) return null;
  return (
    <Select
      containerClassName="w-full min-w-0"
      icon={<AnalysisAgentMark id="neon" size="sm" />}
      label={t('promptWizard.settings.neon.model')}
      aria-label={t('promptWizard.settings.neon.model')}
      disabled={disabled}
      value={visionModelFor(savedNeon, capability) ?? ''}
      options={capability.models.map((name) => ({ value: name, label: name }))}
      onValueChange={(next) => update({ neonModel: next })}
    />
  );
}

export function AnalysisClientSelector({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (value: AnalysisProviderId) => void;
  disabled?: boolean;
  /** Settings names it "Default agent"; a session keeps the plain label. */
  label?: string;
}) {
  useT();
  const capabilities = useProviderCapabilities();
  const choices = analysisClientChoices(value, capabilities);
  const selected = parseAnalysisProviderId(value);
  const capability = capabilities.find((item) => item.id === selected);
  const heading = label ?? t('promptWizard.settings.agent.label');
  useEffect(() => {
    void loadProviderCapabilities(() => inspectVisualClients());
  }, []);
  return (
    <div className="min-w-0 space-y-(--space-3) text-xs text-app-muted">
      <div className="block space-y-(--space-2)">
        <span className="font-semibold text-app-text">{heading}</span>
        <Select
          aria-label={heading}
          className="min-w-0"
          value={selected ?? ''}
          disabled={disabled}
          onValueChange={(nextValue) => {
            const next = parseAnalysisProviderId(nextValue);
            if (next) onChange(next);
          }}
          options={[
            ...(selected === undefined
              ? [{ label: t('promptWizard.settings.agent.unknown'), value: '' }]
              : []),
            ...choices.map((client) => {
              const name = clientLabel(
                client.id,
                capabilities.find((item) => item.id === client.id)?.label ??
                  ANALYSIS_PROVIDER_REGISTRY.find((item) => item.id === client.id)?.label ??
                  client.id,
              );
              const ready =
                client.id === 'manual' || providerReadyForAnalysis(client.id, capabilities);
              return {
                label: ready ? t('promptWizard.settings.agent.ready', { agent: name }) : name,
                value: client.id,
              };
            }),
          ]}
        />
        <span className="block text-xs leading-relaxed text-app-muted">
          {selected === 'manual'
            ? t('promptWizard.analysis.manual.status')
            : capability
              ? providerStatusLabel(capability, translate)
              : t('promptWizard.settings.agent.unchecked')}
        </span>
      </div>
      {selected === 'neon' && <NeonModelPicker capability={capability} disabled={disabled} />}
      {selected === 'ollama' && <OllamaModelPicker capability={capability} disabled={disabled} />}
    </div>
  );
}
