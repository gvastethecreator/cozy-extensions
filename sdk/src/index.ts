// The SDK for Cozy Studio code extensions. The contract (manifest, ctx, host and protocol types)
// lives in Studio's `packages/shared/src/extensionApi`; the SDK re-exports its types by path, so
// this repo never keeps a second copy. See README.md → "Studio checkout" for the path override.
import type {
  ExtensionServerContext,
  ExtensionServerDefinition,
  ExtensionServerParts,
  ExtensionToolHandler,
  ExtensionUiDefinition,
  ExtensionUiHost,
  ExtensionUiParts,
  ExtensionWorkflowDefinition,
} from '#studio-extension-api';

export type * from '#studio-extension-api';
export type AnalysisInput = Exclude<
  Parameters<ExtensionUiHost['analysis']['authorize']>[1],
  { confirmationId: string }
>;
export type AnalysisOutcome = Awaited<ReturnType<ExtensionServerContext['analysis']['run']>>;

/** The default export of a server entry: Studio calls it once per process start with `ctx`. */
export function defineServer(
  definition: (ctx: ExtensionServerContext) => ExtensionServerParts | Promise<ExtensionServerParts>,
): ExtensionServerDefinition {
  return definition;
}

/** The default export of a UI entry: Studio calls it once per page load with `host`. */
export function defineUi(definition: (host: ExtensionUiHost) => ExtensionUiParts): ExtensionUiDefinition {
  return definition;
}

/**
 * A Create workflow's definition (API 1.3.0), registered under `workflows[recipeId]` in
 * `defineServer`. `buildSpec` must be pure: no I/O, no clock, no randomness. It answers only the
 * workflow's part of the spec; Studio checks every field and picks the provider, model and output.
 * From API 1.3.1 the UI bundle registers the same `buildSpec` next to its Create `View`.
 */
export function defineWorkflow(definition: ExtensionWorkflowDefinition): ExtensionWorkflowDefinition {
  return definition;
}

/**
 * An error a tool or route answers on purpose. Studio passes `code` and `status` on to the agent
 * (`{ error, code, details? }` with that HTTP status), so an agent can act on `plan_stale` or `newer_change`.
 */
export class ToolError extends Error {
  readonly code: string;
  readonly status: 400 | 404 | 408 | 409 | 413;
  constructor(
    code: string,
    message: string,
    status: ToolError['status'] = 400,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
    this.status = status;
  }
}

/**
 * A handler for one tool the manifest declares. Studio checks Agent access before the call;
 * the handler still validates its arguments, which come from an agent.
 */
export function defineTool<Args extends Record<string, unknown>>(
  handler: (args: Args) => unknown,
): ExtensionToolHandler {
  return handler as ExtensionToolHandler;
}
