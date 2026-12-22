// The parts every Cozy view shares: a header that says what the view is and how it is doing, rows,
// notices with their fix and empty states. A view adds `viewCss` to its own <style>.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import viewCss from './view.css' with { type: 'text' };

export { viewCss };

// Paths from Tabler Icons (MIT), the set Studio draws with.
const LINES = {
  download: ['M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2', 'M7 11l5 5l5 -5', 'M12 4v12'],
  left: ['M15 6l-6 6l6 6'],
  right: ['M9 6l6 6l-6 6'],
  info: ['M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0', 'M12 9h.01', 'M11 12h1v4h1'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  close: ['M18 6l-12 12', 'M6 6l12 12'],
  repeat: ['M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3', 'M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3'],
  sort: ['M3 9l4 -4l4 4m-4 -4v14', 'M21 15l-4 4l-4 -4m4 4v-14'],
  braces: [
    'M7 4a2 2 0 0 0 -2 2v3a2 3 0 0 1 -2 3a2 3 0 0 1 2 3v3a2 2 0 0 0 2 2',
    'M17 4a2 2 0 0 1 2 2v3a2 3 0 0 0 2 3a2 3 0 0 0 -2 3v3a2 2 0 0 1 -2 2',
  ],
  check: ['M5 12l5 5l10 -10'],
  down: ['M6 9l6 6l6 -6'],
  undo: ['M9 14l-4 -4l4 -4', 'M5 10h11a4 4 0 1 1 0 8h-1'],
  folder: [
    'M5 19l2.757 -7.351a1 1 0 0 1 .936 -.649h12.307a1 1 0 0 1 .986 1.164l-.996 5.211a2 2 0 0 1 -1.964 1.625h-14.026a2 2 0 0 1 -2 -2v-11a2 2 0 0 1 2 -2h4l3 3h7a2 2 0 0 1 2 2v2',
  ],
  wand: [
    'M6 21l15 -15l-3 -3l-15 15l3 3',
    'M15 6l3 3',
    'M9 3a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
    'M19 13a2 2 0 0 0 2 2a2 2 0 0 0 -2 2a2 2 0 0 0 -2 -2a2 2 0 0 0 2 -2',
  ],
  robot: [
    'M6 6a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v4a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2l0 -4',
    'M12 2v2',
    'M9 12v9',
    'M15 12v9',
    'M5 16l4 -2',
    'M15 14l4 2',
    'M9 18h6',
    'M10 8v.01',
    'M14 8v.01',
  ],
  spinner: ['M12 3a9 9 0 1 0 9 9'],
  refresh: ['M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4', 'M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4'],
  stop: ['M5 7a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2l0 -10'],
  link: ['M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6', 'M11 13l9 -9', 'M15 4h5v5'],
  history: ['M12 7v5l3 3', 'M13 20.94a9 9 0 1 0 -4.087 -.49', 'M4 21h5v-5'],
  adjust: [
    'M12 6a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    'M4 6l8 0',
    'M16 6l4 0',
    'M6 12a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    'M4 12l2 0',
    'M10 12l10 0',
    'M15 18a2 2 0 1 0 4 0a2 2 0 1 0 -4 0',
    'M4 18l11 0',
    'M19 18l1 0',
  ],
  picker: ['M11 7l6 6', 'M4 16l11.7 -11.7a1 1 0 0 1 1.4 0l2.6 2.6a1 1 0 0 1 0 1.4l-11.7 11.7h-4v-4'],
} as const;
const SHAPES = {
  photo:
    'M8.813 11.612c.457 -.38 .918 -.38 1.386 .011l.108 .098l4.986 4.986l.094 .083a1 1 0 0 0 1.403 -1.403l-.083 -.094l-1.292 -1.293l.292 -.293l.106 -.095c.457 -.38 .918 -.38 1.386 .011l.108 .098l4.674 4.675a4 4 0 0 1 -3.775 3.599l-.206 .005h-12a4 4 0 0 1 -3.98 -3.603l6.687 -6.69l.106 -.095zm9.187 -9.612a4 4 0 0 1 3.995 3.8l.005 .2v9.585l-3.293 -3.292l-.15 -.137c-1.256 -1.095 -2.85 -1.097 -4.096 -.017l-.154 .14l-.307 .306l-2.293 -2.292l-.15 -.137c-1.256 -1.095 -2.85 -1.097 -4.096 -.017l-.154 .14l-5.307 5.306v-9.585a4 4 0 0 1 3.8 -3.995l.2 -.005h12zm-2.99 5l-.127 .007a1 1 0 0 0 0 1.986l.117 .007l.127 -.007a1 1 0 0 0 0 -1.986l-.117 -.007z',
  table:
    'M4 11h4a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-2a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-6a1 1 0 0 1 1 -1zM21 12v6a3 3 0 0 1 -2.824 2.995l-.176 .005h-6a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h8a1 1 0 0 1 1 1zM18 3a3 3 0 0 1 2.995 2.824l.005 .176v2a1 1 0 0 1 -1 1h-8a1 1 0 0 1 -1 -1v-4a1 1 0 0 1 1 -1h6zM9 4v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1v-2a3 3 0 0 1 2.824 -2.995l.176 -.005h2a1 1 0 0 1 1 1z',
  settings:
    'M14.647 4.081a.724 .724 0 0 0 1.08 .448c2.439 -1.485 5.23 1.305 3.745 3.744a.724 .724 0 0 0 .447 1.08c2.775 .673 2.775 4.62 0 5.294a.724 .724 0 0 0 -.448 1.08c1.485 2.439 -1.305 5.23 -3.744 3.745a.724 .724 0 0 0 -1.08 .447c-.673 2.775 -4.62 2.775 -5.294 0a.724 .724 0 0 0 -1.08 -.448c-2.439 1.485 -5.23 -1.305 -3.745 -3.744a.724 .724 0 0 0 -.447 -1.08c-2.775 -.673 -2.775 -4.62 0 -5.294a.724 .724 0 0 0 .448 -1.08c-1.485 -2.439 1.305 -5.23 3.744 -3.745a.722 .722 0 0 0 1.08 -.447c.673 -2.775 4.62 -2.775 5.294 0zm-2.647 4.919a3 3 0 1 0 0 6a3 3 0 0 0 0 -6',
  play: 'M6 4v16a1 1 0 0 0 1.524 .852l13 -8a1 1 0 0 0 0 -1.704l-13 -8a1 1 0 0 0 -1.524 .852z',
  pause:
    'M9 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2zM17 4h-2a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h2a2 2 0 0 0 2 -2v-12a2 2 0 0 0 -2 -2z',
  alert:
    'M12 1.67c.955 0 1.845 .467 2.39 1.247l.105 .16l8.114 13.548a2.914 2.914 0 0 1 -2.307 4.363l-.195 .008h-16.225a2.914 2.914 0 0 1 -2.582 -4.2l.099 -.185l8.11 -13.538a2.914 2.914 0 0 1 2.491 -1.403zm.01 13.33l-.127 .007a1 1 0 0 0 0 1.986l.117 .007l.127 -.007a1 1 0 0 0 0 -1.986l-.117 -.007zm-.01 -7a1 1 0 0 0 -.993 .883l-.007 .117v4l.007 .117a1 1 0 0 0 1.986 0l.007 -.117v-4l-.007 -.117a1 1 0 0 0 -.993 -.883z',
} as const;
export type ViewIcon = keyof typeof LINES | keyof typeof SHAPES;

export function Icon({ name, size = 16 }: { name: ViewIcon; size?: number }) {
  const lines = name in LINES ? LINES[name as keyof typeof LINES] : null;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {lines ? (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {lines.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      ) : (
        <path d={SHAPES[name as keyof typeof SHAPES]} fill="currentColor" />
      )}
    </svg>
  );
}

/** An explanation that stays out of the way: Studio shows `text` as a tooltip. */
export function Info({ text, label = text }: { text: string; label?: string }) {
  return (
    <button type="button" className="cv-info" data-tooltip={text} aria-label={label}>
      <Icon name="info" size={14} />
    </button>
  );
}

/** An icon that acts, with its name as a tooltip. */
export function IconAction({
  icon,
  label,
  disabled,
  pressed,
  onClick,
}: {
  icon: ViewIcon | ReactNode;
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="cv-action"
      data-tooltip={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {typeof icon === 'string' ? <Icon name={icon as ViewIcon} /> : icon}
    </button>
  );
}

export type Tone = 'off' | 'busy' | 'ready' | 'good' | 'bad';

export function Dot({ tone }: { tone: Tone }) {
  return <span className="cv-dot" data-tone={tone} aria-hidden="true" />;
}

/** What the view is (icon and title), how it is doing (one quiet line) and what it can do. */
export function ViewHeader({
  icon,
  title,
  info,
  badge,
  tone,
  state,
  children,
}: {
  icon: ReactNode;
  title: string;
  info?: string;
  badge?: ReactNode;
  tone: Tone;
  state: string;
  children?: ReactNode;
}) {
  return (
    <header className="cv-header">
      <span className="cv-well" aria-hidden="true">
        {icon}
      </span>
      <div className="cv-header-text">
        <h2>
          {title}
          {badge}
          {info ? <Info text={info} label={title} /> : null}
        </h2>
        <p role="status">
          <Dot tone={tone} />
          <span>{state}</span>
        </p>
      </div>
      {children ? <div className="cv-header-actions">{children}</div> : null}
    </header>
  );
}

/** A label on the left, its value or control on the right. */
export function Row({ label, info, children }: { label: ReactNode; info?: string; children: ReactNode }) {
  return (
    <div className="cv-row">
      <span className="cv-row-label">
        {label}
        {info ? <Info text={info} /> : null}
      </span>
      <div className="cv-row-value">{children}</div>
    </div>
  );
}

/** A reason with its fix beside it. `error` interrupts a screen reader; `note` waits. */
export function Notice({
  tone = 'error',
  children,
  action,
}: {
  tone?: 'error' | 'warning' | 'note';
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="cv-notice" data-tone={tone} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={tone === 'note' ? 'info' : 'alert'} />
      <div>
        <p>{children}</p>
        {action}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon: ReactNode;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className="cv-empty">
      <span className="cv-well" aria-hidden="true">
        {icon}
      </span>
      <strong>{title}</strong>
      {text ? <p>{text}</p> : null}
      {children}
    </div>
  );
}

/** A few choices side by side; the chosen one gets the accent tint. Arrow keys move the choice. */
export function Segments<Value extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly {
    value: Value;
    label: ReactNode;
    /** The option's name when its label is a picture. */
    name?: string;
    tip?: string;
    /** Stays in reach, so its tooltip can say why. */
    off?: boolean;
  }[];
  disabled?: boolean;
  onChange: (value: Value) => void;
}) {
  const id = useId();
  return (
    <div className="cv-segments" role="radiogroup" aria-label={label}>
      {options.map((option, index) => (
        <button
          key={option.value}
          id={id + option.value}
          type="button"
          role="radio"
          aria-label={option.name}
          aria-checked={option.value === value}
          aria-disabled={option.off || undefined}
          data-tooltip={option.tip ?? option.name}
          tabIndex={option.value === value ? 0 : -1}
          disabled={disabled}
          onClick={() => !option.off && onChange(option.value)}
          onKeyDown={(event) => {
            const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
            if (!step) return;
            event.preventDefault();
            const next = options[(index + step + options.length) % options.length]!;
            if (next.off) return;
            onChange(next.value);
            document.getElementById(id + next.value)?.focus();
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Progress({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div
      className="cv-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total || 1}
      aria-valuenow={done}
    >
      <span style={{ width: Math.min(100, (100 * done) / (total || 1)) + '%' }} />
    </div>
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
  label: string;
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

/**
 * A panel under the button that opens it. It stays mounted, so it can animate out; while closed it
 * is out of reach. Escape and a press outside close it, and focus returns to its button.
 */
export function Popover({
  icon,
  label,
  open,
  disabled,
  trigger,
  onOpenChange,
  children,
}: {
  icon?: ViewIcon;
  label: string;
  open: boolean;
  disabled?: boolean;
  /** The button's content when an icon alone is not enough. */
  trigger?: ReactNode;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onOpenChange);
  close.current = onOpenChange;
  useEffect(() => {
    if (!open) return;
    panel.current?.focus({ preventScroll: true });
    const press = (event: PointerEvent) => {
      const target = event.target as Element;
      // A Studio dropdown inside the panel draws its list outside of it.
      if (!root.current?.contains(target) && !target.closest?.('[role="listbox"]')) close.current(false);
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, [open]);
  return (
    <div
      ref={root}
      className="cv-pop"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open || event.defaultPrevented) return;
        event.stopPropagation();
        onOpenChange(false);
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        className={trigger ? 'cv-pop-button' : 'cv-action'}
        data-tooltip={trigger || open ? undefined : label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={id}
        disabled={disabled}
        onClick={() => onOpenChange(!open)}
      >
        {trigger ?? (icon ? <Icon name={icon} size={18} /> : null)}
      </button>
      <div
        ref={panel}
        id={id}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className="cv-pop-panel"
        data-open={open}
        inert={!open}
      >
        {children}
      </div>
    </div>
  );
}
