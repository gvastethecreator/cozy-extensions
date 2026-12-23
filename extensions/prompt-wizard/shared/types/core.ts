import type { AnalysisProviderId } from '../domain/analysis/contracts';
import type { ClaudeCodeEffort, ClaudeCodeModel } from '../domain/analysis/providers';

export enum MediaType {
  IMAGE = 'IMAGE',
}

export type AspectRatio = (typeof import('../domain/integrations/cozy').COZY_ASPECT_RATIOS)[number];
export type ImageSize = '512px' | '1K' | '2K' | '4K' | '8K';

export interface UploadedMedia {
  name: string;
  /** Base64, only in memory before the image enters Cozy's catalog. The library never keeps it. */
  data?: string;
  mimeType: string;
  type: MediaType;
  /** Derived from the catalog id when the session loads, or a data URL before storing. */
  previewUrl: string;
  width?: number;
  height?: number;
  aspectRatio?: AspectRatio;
  thumbnail?: string;
  storageUrl?: string;
  /** The session image, a Cozy catalog id. The Wizard reads its bytes by this id; no copy. */
  catalogImageId?: string;
}

export enum SessionMode {
  SESSIONS = 'SESSIONS',
  ANALYZER = 'ANALYZER',
  /** Every prompt of the project. Needs a project, not a session. */
  PROMPTS = 'PROMPTS',
  TRASH = 'TRASH',
}

export interface GlobalSettings {
  enhancer?: import('../enhance').EnhancerSettings;
  /** The default agent. A session can pick another one without changing this. */
  analysisProviderId?: AnalysisProviderId;
  /** The chat's agent. Absent: the default agent above. May be `chatgpt`, never `manual`. */
  chatProviderId?: AnalysisProviderId;
  /** Installed Ollama vision model for local analysis. */
  neonModel?: string;
  ollamaModel?: string;
  /** An installed model in the extension runtime. */
  localModelId?: string;
  /** Claude Code `--model` for every turn with an image. Absent: Sonnet; `null`: the account default. */
  claudeModel?: ClaudeCodeModel | null;
  /** Claude Code `--effort`. Absent or `null`: the account default. */
  claudeEffort?: ClaudeCodeEffort | null;
  /** Claude Code model for chat turns without an image. Absent: Sonnet; `null`: the account default. */
  claudeChatModel?: ClaudeCodeModel | null;
  /** Claude Code effort for chat turns without an image. Absent or `null`: the account default. */
  claudeChatEffort?: ClaudeCodeEffort | null;
  /** Image provider chosen for new Cozy requests. */
  cozyProviderId?: string;
  /** The anti-slop switch: filters filler tokens and asks for physical description. */
  enableHighFidelity: boolean;
}
