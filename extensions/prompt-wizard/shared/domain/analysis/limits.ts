import {
  MAX_ANALYSIS_INSTRUCTION_CHARS,
  MAX_AGENT_TIMEOUT_MS,
  analysisAgentTimeoutMs,
  isAnalysisTimeoutOverride,
} from './clientLimits';
export {
  MAX_ANALYSIS_IMAGE_BYTES,
  ANALYSIS_IMAGE_MAX_EDGE,
  MAX_ANALYSIS_INSTRUCTION_CHARS,
  MAX_ANALYSIS_SCHEMA_BYTES,
  MAX_ANALYSIS_REPORT_CHARS,
  PROVIDER_INSPECTION_MS,
  MAX_AGENT_TIMEOUT_MS,
  type AnalysisDeadlineAgent,
  ANALYSIS_AGENT_TIMEOUT_MS,
  analysisAgentTimeoutMs,
  isAnalysisTimeoutOverride,
} from './clientLimits';
// Route and browser limits build on the client deadlines without loading any provider.

/**
 * Body of `POST /visual/analyze`: the instruction, the schema and a margin. The image travels by
 * id; the route reads its bytes.
 */
export const MAX_ANALYSIS_REQUEST_BYTES = 4 * MAX_ANALYSIS_INSTRUCTION_CHARS + 256 * 1024;
/** Wizard Chat: what one turn may carry and answer. */
export const CHAT_MESSAGE_MAX_CHARS = 4_000;
/** Earlier turns sent with a request, newest last; older ones are dropped first. */
export const CHAT_HISTORY_MAX_TURNS = 8;
export const CHAT_HISTORY_MAX_CHARS = 6_000;
/** The prompt `variations` rewrites, and each style name `compose` may name. */
export const CHAT_SOURCE_PROMPT_MAX_CHARS = 8_000;
export const CHAT_STYLE_NAMES_MAX = 4;
/** Cards in one reply, and prompts one `compose` or `variations` turn may ask for. */
export const MAX_CHAT_CARDS = 8;
export const MAX_CHAT_CARD_CHARS = 8_000;
export const MAX_CHAT_SAY_CHARS = 1_200;
/** Library limits for chats and the saved prompts shelf. */
export const MAX_CHAT_TURNS_STORED = 400;
export const MAX_CHAT_TITLE_CHARS = 120;
export const MAX_SAVED_PROMPT_CHARS = 16_000;
export const MAX_SAVED_PROMPTS_PER_WRITE = 48;
export const MAX_PROMPT_TAGS = 16;
/** Variations read at most this many Library images at once. */
export const MAX_VARIATION_SOURCES = 8;

/**
 * Output tokens the local engine may spend on one report. A full report takes 2 800 to 8 800
 * tokens; the cap leaves room for the longest one inside a 24 576 token slot.
 */
export const LOCAL_MODEL_MAX_OUTPUT_TOKENS = 12_000;

/** The route stops this long after the agent's deadline, so the agent's own timeout wins. */
const ROUTE_MARGIN_MS = 10_000;
/** The browser waits this long after the route, so it receives the route's error. */
const CLIENT_MARGIN_MS = 10_000;

export interface AnalysisDeadlines {
  /** The agent process or HTTP call. */
  agentMs: number;
  /** `POST /visual/analyze` gives up and answers `analysis_timeout`. */
  routeMs: number;
  /** The browser aborts its request. */
  clientMs: number;
}

/** `timeoutMs` is the request's "more time" override; an invalid one falls back to the default. */
export function analysisDeadlines(providerId: string, timeoutMs?: number): AnalysisDeadlines {
  const agentMs = isAnalysisTimeoutOverride(providerId, timeoutMs)
    ? (timeoutMs as number)
    : analysisAgentTimeoutMs(providerId);
  return {
    agentMs,
    routeMs: agentMs + ROUTE_MARGIN_MS,
    clientMs: agentMs + ROUTE_MARGIN_MS + CLIENT_MARGIN_MS,
  };
}

/** The longest browser deadline of any attempt, "more time" included. */
export const MAX_ANALYSIS_CLIENT_MS = MAX_AGENT_TIMEOUT_MS + ROUTE_MARGIN_MS + CLIENT_MARGIN_MS;

/** Library operations through `POST /library`. */
export const LIBRARY_REQUEST_MS = 60_000;
