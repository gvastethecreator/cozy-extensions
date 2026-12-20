import type { ReactNode } from 'react';
export function Tooltip({
  content,
  children,
  hidden,
  className,
}: {
  content: ReactNode;
  children: ReactNode;
  hidden?: boolean;
  className?: string;
  position?: string;
  side?: string;
  delay?: number;
}) {
  return (
    <span
      className={className ?? 'inline-flex min-w-0'}
      title={!hidden && typeof content === 'string' ? content : undefined}
    >
      {children}
    </span>
  );
}
