import { useEffect, useRef, type ComponentType } from 'react';
import type { ExtensionStyle } from '@cozy-extensions/sdk';
import { host } from '../host';
import { t } from '../i18n';
export interface PickedStyle {
  packId: string;
  presetId: string;
  name: string;
}
export default function WizardStyleCatalog({
  onPickStyle,
  onClose,
  onApply,
}: {
  onClose: () => void;
  onApply?: (text: string, signal: AbortSignal) => Promise<void>;
  onPickStyle?: (s: PickedStyle) => void;
}) {
  const Picker = host.styles.Picker as ComponentType<{
    onPick: (style: ExtensionStyle) => void;
    onClose: () => void;
  }>;
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function pick(style: ExtensionStyle) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    try {
      if (onPickStyle) onPickStyle({ packId: style.packId, presetId: style.id, name: style.name });
      else if (onApply) {
        const text = await host.styles.directions(style.packId, style.id);
        controller.signal.throwIfAborted();
        await onApply(text, controller.signal);
      }
      onClose();
    } catch {
      if (!controller.signal.aborted)
        host.open({
          kind: 'toast',
          message: t('promptWizard.shell.sessionNoNotes'),
          tone: 'error',
        });
    } finally {
      pending.current = null;
    }
  }
  return <Picker onPick={pick} onClose={onClose} />;
}
