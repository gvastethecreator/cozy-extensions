// React typings for the UI side. Studio's contract carries no React types, so these helpers give
// the host primitives their JSX props. React itself is never bundled: Studio supplies its copy.
import type { ButtonHTMLAttributes, FC, InputHTMLAttributes, ReactNode } from 'react';
import type { ExtensionControlDropdownProps, ExtensionUiHost } from '#studio-extension-api';

export interface ExtensionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'ghost' | 'destructive';
  size?: 'default' | 'sm';
}

export interface ExtensionUiComponents {
  InstructionEditor: FC<Parameters<ExtensionUiHost['ui']['InstructionEditor']>[0]>;
  Button: FC<ExtensionButtonProps>;
  Input: FC<InputHTMLAttributes<HTMLInputElement>>;
  Loader: FC<{ label?: string }>;
  /** API 1.3.1. */
  ControlDropdown: FC<ExtensionControlDropdownProps>;
  icons: Record<keyof ExtensionUiHost['icons'], FC<{ size?: number }>>;
}

type DockKit = NonNullable<ExtensionUiHost['create']['dock']>;

/** API 1.3.1: Create's places a workflow view draws in. */
export interface ExtensionCreateComponents {
  /** API 1.24.0. Available to workflows that declare composer.dock. */
  dock?: { [K in keyof DockKit]: FC<Parameters<NonNullable<DockKit[K]>>[0]> };
  /** `children` go in the canvas, `controls` in Create's parameter dock. */
  Layout: FC<{ controls?: ReactNode; children?: ReactNode; editorLabel?: string }>;
  /** API 1.8.0. Studio draws the first reference and owns removal. */
  ReferencePreview: FC<{ removeLabel: string }>;
  /** API 1.9.0. Without a frame id Studio shows the current reference. */
  FrameImage: FC<{ frameId?: string; alt: string; className?: string; thumbnail?: boolean }>;
  /** API 1.10.0. Studio renders the source. API 1.16.0 adds indexed references and removal. */
  SourceImage: FC<Parameters<ExtensionUiHost['create']['SourceImage']>[0]>;
  /** Create's results for the current workspace. */
  Results: FC;
}

/** Studio's primitives with React prop types. */
export function uiComponents(host: ExtensionUiHost): ExtensionUiComponents {
  return { ...host.ui, icons: host.icons } as unknown as ExtensionUiComponents;
}

/** Create's kit with React prop types (API 1.3.1). */
export function createComponents(host: ExtensionUiHost): ExtensionCreateComponents {
  return host.create as unknown as ExtensionCreateComponents;
}
