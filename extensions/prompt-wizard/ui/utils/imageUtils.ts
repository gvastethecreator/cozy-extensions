import { t } from '../i18n';
import type { UploadedMedia } from '../../shared/types';

export async function ensureBase64Data(media: UploadedMedia): Promise<string> {
  if (media.data && media.data.length > 0) return media.data;
  if (media.previewUrl && media.previewUrl.startsWith('data:')) {
    return media.previewUrl.split(',')[1];
  }
  if (!media.previewUrl) throw new Error(t('promptWizard.shell.media.noData'));
  try {
    const response = await fetch(media.previewUrl);
    if (!response.ok)
      throw new Error(t('promptWizard.shell.media.fetchFailed', { status: response.status }));
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        resolve(result.split(',')[1]);
      };
      reader.onerror = () => reject(new Error(t('promptWizard.shell.media.readFailed')));
      reader.readAsDataURL(blob);
    });
  } catch (error) {
    console.error('Prompt Wizard: Image read failed.');
    throw new Error(t('promptWizard.shell.media.remoteFailed'));
  }
}
