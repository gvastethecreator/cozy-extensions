// The Relight picture: the locally shaded image (or the original, or the relief) on a canvas the
// person can drag on to move the light.
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Glyph } from './Glyph';
import type { RgbaImage } from '../../shared/depth/depthImage';
import { moveLightWithKeys, useLightDrag, type LightPosition } from './LightPad';

export function RelightStage({
  image,
  light,
  color,
  behind,
  showMarker,
  label,
  markerLabel,
  markerValue,
  onLightChange,
}: {
  image: RgbaImage;
  light: LightPosition;
  color: string;
  behind: boolean;
  showMarker: boolean;
  label: string;
  markerLabel: string;
  /** The position in words. */
  markerValue: string;
  onLightChange: (next: LightPosition) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const drag = useLightDrag(onLightChange, false);

  // Fit the image inside the stage; a canvas alone cannot size itself to a flex box.
  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setBox({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas
      .getContext('2d')
      ?.putImageData(
        new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
        0,
        0,
      );
  }, [image]);

  const scale = Math.min(box.width / image.width, box.height / image.height) || 0;
  return (
    <div ref={boxRef} className="rl-canvas">
      <div
        className="rl-picture"
        data-movable={showMarker || undefined}
        style={{ width: image.width * scale, height: image.height * scale }}
        {...(showMarker ? drag : {})}
      >
        <canvas ref={canvasRef} role="img" aria-label={label} />
        {showMarker ? (
          <span
            role="slider"
            tabIndex={0}
            aria-label={markerLabel}
            aria-valuetext={markerValue}
            // The words name the place; the number only satisfies the slider role.
            aria-valuemin={-1}
            aria-valuemax={1}
            aria-valuenow={light.x}
            data-behind={behind || undefined}
            className="rl-marker"
            onKeyDown={(event) => moveLightWithKeys(event, light, onLightChange)}
            style={
              {
                left: `${50 + light.x * 50}%`,
                top: `${50 - light.y * 50}%`,
                '--light': color,
              } as React.CSSProperties
            }
          >
            <Glyph name="sun" />
          </span>
        ) : null}
      </div>
    </div>
  );
}
