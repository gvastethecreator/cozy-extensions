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
} from '#studio-extension-api';

export type * from '#studio-extension-api';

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
 * A handler for one tool the manifest declares. Studio checks Agent access before the call;
 * the handler still validates its arguments, which come from an agent.
 */
export function defineTool<Args extends Record<string, unknown>>(
  handler: (args: Args) => unknown,
): ExtensionToolHandler {
  return handler as ExtensionToolHandler;
}
