import { useEffect, useMemo, useState } from 'react';
import type { ExtensionUiHost, WorkflowPixelSource } from '@cozy-extensions/sdk';
import { estimateLocalDepth, type RgbaImage } from '../../shared/depth/depthImage';
import type { DepthField } from '../../shared/depth/depthField';
import type { RelightParams } from '../shared/light';
import { blurField, normalsFromDepth, shadeRelight } from './relightShading';
import { shadeTiles, tileImage } from './relightPictures';

const levels = [0, 3, 6, 10];

export function usePreview(
  host: ExtensionUiHost,
  input: WorkflowPixelSource | undefined,
  light: RelightParams,
  ready: boolean,
) {
  const [loaded, setLoaded] = useState<{ source: WorkflowPixelSource; image?: RgbaImage }>();
  const [depth, setDepth] = useState<{ image: RgbaImage; field?: DepthField }>();
  useEffect(() => {
    setLoaded(undefined);
    setDepth(undefined);
    if (!input) return;
    const controller = new AbortController();
    const { signal } = controller;
    // Defer the read until mount has settled. Each handle accepts only one read at a time.
    void Promise.resolve().then(async () => {
      if (signal.aborted) return;
      try {
        const { width, height, rgba } = await input.read({ maxEdge: 1024, signal });
        if (!signal.aborted) setLoaded({ source: input, image: { width, height, data: rgba } });
      } catch {
        if (!signal.aborted) setLoaded({ source: input });
      }
    });
    return () => controller.abort();
  }, [input]);

  const current = input && loaded?.source === input ? loaded : undefined;
  const image = current?.image;
  const level = ready ? (light.relief ?? 2) : 0;
  const measured = image && depth?.image === image ? depth : undefined;
  const reading = !!image && level > 0 && !measured;
  useEffect(() => {
    if (!reading || !image) return;
    const controller = new AbortController();
    void estimateLocalDepth(host, image, controller.signal).then(
      ({ field }) => {
        if (!controller.signal.aborted) setDepth({ image, field });
      },
      () => {
        if (!controller.signal.aborted) setDepth({ image });
      },
    );
    return () => controller.abort();
  }, [host, reading, image]);

  const field = level ? measured?.field : undefined;
  const relief = field ? levels[level] : 0;
  const normals = useMemo(() => {
    if (!image) return;
    const { width, height } = image;
    const radius = Math.max(1, Math.round(Math.max(width, height) * 0.006));
    return normalsFromDepth(
      field ? blurField(field.values, width, height, radius) : null,
      width,
      height,
      relief,
    );
  }, [image, field, relief]);
  const shaded = useMemo(
    () =>
      image &&
      normals && {
        width: image.width,
        height: image.height,
        data: shadeRelight({
          rgba: image.data,
          width: image.width,
          height: image.height,
          normals,
          light,
        }),
      },
    [image, light, normals],
  );
  const tiles = useMemo(
    () => image && shadeTiles(tileImage(image), field ?? null, relief),
    [image, field, relief],
  );
  return {
    image,
    shaded,
    tiles,
    field,
    reading,
    loadError: !!current && !image,
    failed: !!level && !!measured && !field,
    retry: () => setDepth(undefined),
  };
}
