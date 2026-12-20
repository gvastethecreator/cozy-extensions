import { useRef, type ReactNode, type ComponentType, type ComponentPropsWithRef } from 'react';
import { host } from './host';
export function Button(
  props: ComponentPropsWithRef<'button'> & { size?: string; variant?: string },
) {
  const HostButton = host.ui.Button as ComponentType<typeof props>;
  return <HostButton type="button" {...props} />;
}
export function Textarea({
  size,
  containerClassName,
  ...props
}: ComponentPropsWithRef<'textarea'> & { size?: string; containerClassName?: string }) {
  return (
    <div className={containerClassName}>
      <textarea {...props} className={'studio-field w-full ' + (props.className ?? '')} />
    </div>
  );
}
export function SettingsInfo({ text, label }: { text: string; label: string }) {
  return (
    <span
      tabIndex={0}
      role="note"
      title={text}
      aria-label={label + ' · ' + text}
      className="inline-flex cursor-help text-app-muted"
    >
      ⓘ
    </span>
  );
}
export function EmptyState({
  title,
  icon,
  info,
  actions,
  className,
}: {
  title: ReactNode;
  icon?: ReactNode;
  info?: ReactNode;
  className?: string;
  titleAs?: string;
  size?: string;
  actions?: { label: string; variant?: string; onClick: () => void }[];
}) {
  return (
    <div
      className={
        'flex flex-col items-center justify-center gap-3 p-6 text-center text-app-muted ' +
        (className ?? '')
      }
    >
      {icon}
      <h3 className="font-semibold text-app-text">{title}</h3>
      {info && <p className="max-w-md text-sm">{info}</p>}
      {actions?.map(({ label, ...props }) => (
        <Button key={label} {...props}>
          {label}
        </Button>
      ))}
    </div>
  );
}
export function RatioPicker({
  value,
  ratios,
  onValueChange,
  ...rest
}: {
  value: string;
  ratios: readonly { ratio: string }[];
  onValueChange: (r: string) => void;
  'aria-label': string;
  className?: string;
}) {
  return (
    <select
      className="studio-field w-full"
      {...rest}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
    >
      {ratios.map(({ ratio }) => (
        <option key={ratio}>{ratio}</option>
      ))}
    </select>
  );
}
export function useLatestRef<T>(value: T) {
  const current = useRef(value);
  current.current = value;
  return current;
}
export function WorkbenchSplitHandle({
  label,
  controls,
  size,
  minSize,
  maxSize,
  defaultSize,
  onResize,
}: {
  label: string;
  controls: string;
  size: number;
  minSize: number;
  maxSize: number;
  defaultSize: number;
  onResize: (size: number) => void;
}) {
  const drag = useRef(0);
  const resize = (n: number) => onResize(Math.max(minSize, Math.min(n, maxSize)));
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={size}
      className="pw-split"
      onDoubleClick={() => resize(defaultSize)}
      onPointerDown={(e) => {
        drag.current = e.clientX + size;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(drag.current - e.clientX);
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          resize(size + (e.key === 'ArrowLeft' ? 12 : -12));
        }
      }}
    />
  );
}
export function toImageHashtag(value: string) {
  return (
    value
      .trim()
      .replace(/^#/, '')
      .replace(/[\s/.]+/gu, '-')
      .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || null
  );
}
