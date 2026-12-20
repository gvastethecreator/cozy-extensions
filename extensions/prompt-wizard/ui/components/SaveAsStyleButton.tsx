import { useState } from 'react';
import { useT } from '../i18n';
import { host } from '../host';
import { createStyleDraft } from '../domain/analysis/styleDraft';
import { runScopedAnalysis } from '../services/ai/scopedAnalysisRun';
import { getCatalogImageDetail } from '../images';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { Session } from '../../shared/types';
import type { UserStyleVisualDnaKey } from '../styles';
import type { TransferableStyleField } from '../../shared/services/ai/analysisRequest';
import { IconPalette } from './Icons';
import { Button } from './ui/Button';

export function SaveAsStyleButton({ session }: { session: Session }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);
  const result = createStyleDraft({
    sessionName: session.name,
    transferableStyle: session.visualAnalysis?.transferableStyle,
    detectedTags: session.detectedTags,
  });

  if (!result) {
    return (
      <p className="text-sm text-app-muted" role="note">
        {t('promptWizard.report.style.oldReport')}
      </p>
    );
  }

  const open = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const media = session.media;
      const image = media?.catalogImageId
        ? (await getCatalogImageDetail(media.catalogImageId)).thumbnailUrl
        : undefined;
      const place = readWizardNavigation();
      host.styles.draft({
        draft: result.draft,
        pendingFields: result.missingVisualDna,
        suggestedFields: result.suggestedFields,
        assets: image ? { referenceImage: image, previewImage: image } : {},
        returnTo: { project: place.project ?? undefined, session: session.id },
        data: { sessionId: session.id, sessionName: session.name },
        requestFields: async (fields: UserStyleVisualDnaKey[]) => {
          const answer = await runScopedAnalysis({
            session,
            scope: 'transferable_style',
            input: { styleFields: fields as TransferableStyleField[] },
          });
          if (answer.scope !== 'transferable_style') throw new Error('scope_mismatch');
          const texts: Partial<Record<UserStyleVisualDnaKey, string>> = {};
          for (const key of fields) {
            const text = answer.transferableStyle[key];
            if (typeof text === 'string' && text.trim()) texts[key] = text.trim();
          }
          // The session keeps what was asked for, so the next draft starts complete.
          await useWorkspaceStore.getState().updateSessionById(session.id, (current) => ({
            ...current,
            visualAnalysis: current.visualAnalysis?.transferableStyle
              ? {
                  ...current.visualAnalysis,
                  transferableStyle: { ...current.visualAnalysis.transferableStyle, ...texts },
                }
              : current.visualAnalysis,
          }));
          return texts;
        },
      });
      setStatus({ text: t('promptWizard.report.style.opened') });
    } catch {
      setStatus({ text: t('promptWizard.report.style.failed'), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-1 @min-[40rem]:max-w-xs">
      <Button
        variant="secondary"
        size="sm"
        className="w-full"
        onClick={() => void open()}
        disabled={busy}
        isLoading={busy}
        loadingText={t('promptWizard.report.style.preparing')}
        icon={<IconPalette className="size-4" />}
      >
        {t('promptWizard.report.style.save')}
      </Button>
      <p className="text-xs leading-relaxed text-app-muted">
        {result.missingVisualDna.length > 0
          ? t('promptWizard.report.style.hint', { count: result.missingVisualDna.length })
          : t('promptWizard.report.style.hintAll')}
      </p>
      {status && (
        <p
          role={status.error ? 'alert' : 'status'}
          className={`text-xs ${status.error ? 'text-app-danger' : 'text-app-muted'}`}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
