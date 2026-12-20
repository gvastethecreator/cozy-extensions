import type { MeasuredImage } from '../../../shared/types/session';

import { MEASURE_MAX_SIDE, measurePixels } from './pixels';
export {
  HISTOGRAM_BANDS,
  HISTOGRAM_BINS,
  MAX_MEASURED_COLORS,
  MEASURE_MAX_SIDE,
  histogramBands,
  measurePixels,
} from './pixels';

export async function measureImage(image: Blob): Promise<MeasuredImage> {
  const bitmap = await createImageBitmap(image);
  try {
    const scale = Math.min(1, MEASURE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('No 2D canvas in this browser.');
    context.drawImage(bitmap, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    return measurePixels({ data, width, height });
  } finally {
    bitmap.close();
  }
}
