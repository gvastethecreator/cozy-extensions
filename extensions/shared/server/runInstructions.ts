import { ToolError, type ExtensionServerContext } from '@cozy-extensions/sdk';

// Freeze shared text before the run writes its plan. An edited step still goes through Studio intake.
export async function resolveRunInstructions<T extends object>(
  ctx: ExtensionServerContext,
  input: T,
  fields: readonly string[],
) {
  const templates: Record<string, string> = {};
  const values: Record<string, string> = {};
  for (const key of ['prompt', ...fields]) {
    const text = input[key as keyof T];
    if (typeof text !== 'string' || !/\{|__|<(?:wc|wildcard):/.test(text)) continue;
    const roll = await ctx.wildcards.resolve(text, { count: 1 });
    if (roll.issues.length) throw new ToolError('invalid_wildcard', roll.issues[0].reason, 400);
    const result = roll.results[0];
    if (!result.picks.length) continue;
    templates[key] = text;
    values[key] = result.text;
  }
  return {
    resolved: { ...input, ...values },
    instructionTemplates: Object.keys(templates).length ? templates : undefined,
  };
}
