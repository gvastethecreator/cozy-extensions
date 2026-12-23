import { Enhance } from './Enhance';
import { useEffect, useRef } from 'react';
import { defineUi, type ExtensionViewProps } from '@cozy-extensions/sdk';
import { bindHost, receive } from './host';
import App from './App';
import { Settings } from './Settings';
import { useProjectChat, closeWizardChatPanel } from './chat';
import { WizardChatPanel } from './components/chat/WizardChatPanel';
import type { WizardChatIntent } from '../shared/types/chat';
import { useWorkspaceStore } from './store/workspaceStore';
import { navigateWizard } from './store/navigation';
import { SessionMode } from '../shared/types';
import { controlsCss } from '../../shared/controls';
import utilities from './theme.css' with { type: 'text' };
import rules from './styles.css' with { type: 'text' };
const css = utilities + controlsCss + rules;

function Main({ active, handoff, link }: ExtensionViewProps) {
  const hydrating = useWorkspaceStore((s) => s.isHydrating);
  const seen = useRef<number | null>(null);
  const chat = useProjectChat();
  useEffect(() => {
    if (!active || hydrating || !link?.project) return;
    navigateWizard({
      project: link.project,
      session: link.session ?? null,
      view: link.session ? SessionMode.ANALYZER : SessionMode.SESSIONS,
    });
  }, [active, hydrating, link?.project, link?.session]);
  useEffect(() => {
    if (!active || hydrating || !handoff || seen.current === handoff.id) return;
    seen.current = handoff.id;
    receive(handoff);
  }, [active, hydrating, handoff]);
  return (
    <div className="prompt-wizard pw-page">
      <style>{css}</style>
      <App active={active} />
      {chat && active && (
        <aside className="pw-project-chat">
          <WizardChatPanel request={chat} onClose={closeWizardChatPanel} />
        </aside>
      )}
    </div>
  );
}
function Dock({ handoff, selectedImageIds, active }: ExtensionViewProps) {
  const request =
    handoff && active
      ? {
          nonce: -1 - handoff.id,
          context: {
            imageIds: handoff.imageIds ?? selectedImageIds?.slice(0, 8),
            prompt: handoff.prompt,
          },
          intent: handoff.intent as WizardChatIntent | undefined,
        }
      : null;
  return (
    <div className="prompt-wizard pw-page">
      <style>{css}</style>
      <WizardChatPanel request={request} />
    </div>
  );
}
function Preferences() {
  return (
    <div className="prompt-wizard pw-settings">
      <style>{css}</style>
      <Settings />
    </div>
  );
}
export default defineUi((host) => {
  bindHost(host);
  return { promptAction: Enhance, views: { main: Main, dock: Dock }, settingsPanel: Preferences };
});
