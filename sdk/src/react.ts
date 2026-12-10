// React typings for the UI side. Studio's contract carries no React types, so these helpers give
// the host primitives their JSX props. React itself is never bundled: Studio supplies its copy.
import type { ButtonHTMLAttributes, FC, InputHTMLAttributes } from 'react';
import type { ExtensionUiHost } from '#studio-extension-api';

export interface ExtensionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'ghost' | 'destructive';
  size?: 'default' | 'sm';
}

export interface ExtensionUiComponents {
  Button: FC<ExtensionButtonProps>;
  Input: FC<InputHTMLAttributes<HTMLInputElement>>;
  Loader: FC<{ label?: string }>;
  icons: Record<keyof ExtensionUiHost['icons'], FC<{ size?: number }>>;
}

/** Studio's primitives with React prop types. */
export function uiComponents(host: ExtensionUiHost): ExtensionUiComponents {
  return { ...host.ui, icons: host.icons } as unknown as ExtensionUiComponents;
}
