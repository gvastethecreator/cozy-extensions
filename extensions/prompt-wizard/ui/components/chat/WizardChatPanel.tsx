import { useEffect, useState, useSyncExternalStore } from 'react';
import { useT } from '../../i18n';
import { Button } from '../../controls';
import {
  chatAgentChoices,
  getProviderCapabilities,
  loadProviderCapabilities,
  providerReadyForAnalysis,
  subscribeProviderCapabilities,
  type AnalysisProviderId,
} from '../../../shared/domain/analysis/providers';
import { inspectVisualClients } from '../../services/visualAnalysisClient';
import {
  applyOpenRequest,
  watchChatImages,
  chatAgentId,
  deleteChat,
  loadChats,
  newChat,
  openChat,
  setChatAgent,
  useChatStore,
} from '../../store/chatStore';
import { adoptLibrarySettings, useSettingsStore } from '../../store/settingsStore';
import type { WizardChatOpenRequest } from '../../../shared/types/chat';
import { IconHistory, IconPlus, IconTrash, IconX } from '../Icons';
import { Tooltip } from '../Tooltip';
import { NeonModelPicker } from '../AnalysisClientsSettings';
import { Select } from '../ui/Form';
import { WizardChatComposer } from './WizardChatComposer';
import { WizardChatThread } from './WizardChatThread';
import { WizardMascot, type WizardMascotState } from './WizardMascot';

/** The mascot's state from the chat's own signals. */
function useMascotState(agentReady: boolean): WizardMascotState {
  const running = useChatStore((state) => state.running);
  const awaitingCredits = useChatStore((state) => Boolean(state.pending?.usage));
  const failed = useChatStore((state) => state.lastFailed);
  const needsYou = useChatStore((state) => state.lastNeedsYou);
  const flash = useChatStore((state) => state.flash);
  const typing = useChatStore((state) => state.typing);
  if (running) return 'thinking';
  if (awaitingCredits) return 'needs-you';
  if (flash) return flash;
  if (failed) return needsYou ? 'needs-you' : 'error';
  if (!agentReady) return 'offline';
  if (typing) return 'listening';
  return 'idle';
}

function ChatHistory({ onPick }: { onPick: () => void }) {
  const { t } = useT();
  const chats = useChatStore((state) => state.chats);
  const activeChatId = useChatStore((state) => state.activeChatId);
  const turnActive = useChatStore((state) => state.turn.kind !== 'idle');
  const turnActiveHint = t('promptWizard.chat.turnActiveHint');
  if (!chats.length)
    return <p className="p-4 text-sm text-app-muted">{t('promptWizard.chat.historyEmpty')}</p>;
  return (
    <ul className="flex flex-col gap-0.5 p-2">
      {chats.map((chat) => (
        <li key={chat.id} className="group flex items-center gap-1">
          <Tooltip content={turnActiveHint} hidden={!turnActive} className="min-w-0 flex-1">
            <button
              type="button"
              aria-current={chat.id === activeChatId ? 'true' : undefined}
              disabled={turnActive}
              onClick={() =>
                void openChat(chat.id).then((opened) => {
                  if (opened) onPick();
                })
              }
              className="w-full truncate rounded-lg px-2 py-1.5 text-left text-sm text-app-text hover:bg-app-inset aria-[current=true]:bg-app-inset disabled:opacity-50"
            >
              {chat.title}
            </button>
          </Tooltip>
          <Tooltip content={turnActive ? turnActiveHint : t('promptWizard.chat.deleteChat')}>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t('promptWizard.chat.deleteChat')}
              disabled={turnActive}
              onClick={() => void deleteChat(chat.id)}
              className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            >
              <IconTrash />
            </Button>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}

export interface WizardChatPanelProps {
  /** The latest open request from an entry point; applied once per `nonce`. */
  request?: (WizardChatOpenRequest & { nonce: number }) | null;
  /** Shown as a close button in the header when set (the dock); the Wizard page leaves it out. */
  /** Leave it out in the side panel: Studio already draws the title and the close button there. */
  onClose?: () => void;
  className?: string;
}

/**
 * The Wizard Chat: header with the mascot and the agent, the thread, and the composer. The
 * same panel serves Cozy's dock and the Wizard's page.
 */
export function WizardChatPanel({ request = null, onClose, className = '' }: WizardChatPanelProps) {
  const { t } = useT();
  const [showHistory, setShowHistory] = useState(false);
  const capabilities = useSyncExternalStore(
    subscribeProviderCapabilities,
    getProviderCapabilities,
    getProviderCapabilities,
  );
  const chosen = useSettingsStore(
    (state) => state.globalSettings.chatProviderId ?? state.globalSettings.analysisProviderId,
  );
  const turnActive = useChatStore((state) => state.turn.kind !== 'idle');
  const agentId = chatAgentId();
  const agentReady = providerReadyForAnalysis(agentId, capabilities);
  const hasError = useChatStore((state) => Boolean(state.error));
  const mascot = useMascotState(agentReady);
  const chatgptLabel =
    agentId === 'chatgpt' && agentReady ? t('promptWizard.chat.hostUsage') : null;
  const choices = chatAgentChoices(chosen, capabilities);

  useEffect(() => {
    void adoptLibrarySettings();
    void loadProviderCapabilities(() => inspectVisualClients()).catch(() => undefined);
    void loadChats();
  }, []);

  useEffect(() => applyOpenRequest(request), [request]);
  const imageIds = useChatStore((state) => state.context.imageIds);
  useEffect(() => {
    if (imageIds?.length) return watchChatImages(imageIds);
  }, [imageIds]);

  const agentMissing = !agentReady && !hasError && !turnActive;
  const agentSelect = (
    <Tooltip
      content={
        turnActive ? t('promptWizard.chat.turnActiveHint') : t('promptWizard.chat.agentHint')
      }
    >
      <Select
        aria-label={t('promptWizard.chat.agent')}
        value={agentId}
        disabled={turnActive}
        options={choices.map((choice) => ({
          value: choice.id,
          label: choice.id === 'chatgpt' && chatgptLabel ? chatgptLabel : choice.label,
        }))}
        onValueChange={(value) => setChatAgent(value as AnalysisProviderId)}
        className="!min-w-0 !text-xs"
      />
    </Tooltip>
  );

  return (
    <section
      className={`wizard-chat-panel flex h-full min-h-0 flex-col bg-app-base text-app-text ${className}`}
      aria-label={t('promptWizard.chat.title')}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-app-line px-3 py-2">
        <span
          role="img"
          aria-label={t(`promptWizard.chat.mascot.${mascot}`)}
          className="text-app-accent"
        >
          <WizardMascot state={mascot} />
        </span>
        {onClose ? (
          <h2 className="min-w-0 flex-1 text-sm font-semibold">{t('promptWizard.chat.title')}</h2>
        ) : (
          <div className="flex min-w-0 flex-1">{agentSelect}</div>
        )}
        <Tooltip content={t('promptWizard.chat.history')}>
          <Button
            size="icon-sm"
            variant={showHistory ? 'secondary' : 'ghost'}
            aria-pressed={showHistory}
            aria-label={t('promptWizard.chat.history')}
            onClick={() => setShowHistory((value) => !value)}
          >
            <IconHistory />
          </Button>
        </Tooltip>
        <Tooltip
          content={
            turnActive ? t('promptWizard.chat.turnActiveHint') : t('promptWizard.chat.newChat')
          }
        >
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('promptWizard.chat.newChat')}
            disabled={turnActive}
            onClick={() => {
              newChat();
              setShowHistory(false);
            }}
          >
            <IconPlus />
          </Button>
        </Tooltip>
        {onClose && (
          <Tooltip content={t('promptWizard.chat.close')}>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t('promptWizard.chat.close')}
              data-icon-action=""
              onClick={onClose}
            >
              <IconX />
            </Button>
          </Tooltip>
        )}
        {(onClose || agentMissing) && (
          <div className="flex w-full items-center gap-2">
            {onClose && agentSelect}
            {agentMissing && (
              <p role="status" className="text-xs text-app-muted">
                {t('promptWizard.analysis.toast.agentNotReady')}
              </p>
            )}
          </div>
        )}
        {agentId === 'neon' && (
          <NeonModelPicker
            capability={capabilities.find((item) => item.id === 'neon')}
            disabled={turnActive}
          />
        )}
      </header>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {showHistory ? (
          <ChatHistory onPick={() => setShowHistory(false)} />
        ) : (
          <WizardChatThread mascot={mascot} />
        )}
      </div>
      {agentId === 'neon' && (
        <p role="status" className="px-3 py-1 text-xs break-words text-app-muted">
          {t(agentReady ? 'promptWizard.settings.client.neon' : 'promptWizard.settings.neon.setup')}
        </p>
      )}
      {chatgptLabel && (
        <p role="status" className="px-3 py-1 text-xs break-words text-app-muted">
          {chatgptLabel}
        </p>
      )}
      <WizardChatComposer />
    </section>
  );
}
