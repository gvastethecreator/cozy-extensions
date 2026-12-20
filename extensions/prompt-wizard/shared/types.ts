// Central export point for the type system
import type { Session } from './types/session';

export * from './types/core';
export * from './types/ai';
export * from './types/session';
export * from './types/system';

export type SessionUpdate = Session | ((previous: Session) => Session);
