// The slider and the switch every extension uses, drawn like Studio's. A view adds `controlsCss` to
// its own <style>; `viewCss` already has it.
import type { ComponentProps, CSSProperties } from 'react';
import controlsCss from './controls.css' with { type: 'text' };

export { controlsCss };

/** A range input that fills its rail up to the value. */
export function Range({ className = '', style, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const min = Number(props.min ?? 0);
  const span = Number(props.max ?? 100) - min;
  const fill = span > 0 ? ((Number(props.value ?? min) - min) / span) * 100 : 0;
  return (
    <input
      {...props}
      type="range"
      className={`cv-range ${className}`.trim()}
      style={{ '--cv-fill': `${fill}%`, ...style } as CSSProperties}
    />
  );
}

/** An on or off choice that is saved at once. Name it with `label` or a surrounding <label>. */
export function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label?: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      role="switch"
      className="cv-switch"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
}
