import { enhancement } from '../shared/enhance';
import { z } from 'zod';
const id = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/);
const empty = z.strictObject({});
const wizardId = z.string().min(1).max(200);
/** Every library tool except wizard_status names the library it was read from. */
const wizardTool = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject({ libraryId: z.string().uuid(), ...shape });
export const toolSchemas = {
  wizard_status: empty,
  wizard_enhance_prompt: enhancement,
  wizard_projects: wizardTool({ action: z.enum(['list', 'get']), id: wizardId.optional() }),
  wizard_create_project: wizardTool({
    name: z.string().trim().min(1).max(200),
    description: z.string().max(2000).optional(),
    color: z.string().max(32).optional(),
  }),
  wizard_create_session: wizardTool({
    workspaceId: wizardId,
    name: z.string().trim().max(200).optional(),
  }),
  wizard_attach_image: wizardTool({
    workspaceId: wizardId,
    sessionId: wizardId,
    catalogImageId: id,
    name: z.string().max(200).optional(),
  }),
  wizard_compose_request: wizardTool({
    scope: z.enum(['report', 'question', 'compose', 'variations']).optional(),
    workspaceId: wizardId.optional(),
    sessionId: wizardId.optional(),
    providerId: z.string().min(1).max(64),
    language: z.enum(['en', 'es']).optional(),
    message: z.string().trim().min(1).max(4000).optional(),
    catalogImageId: id.optional(),
    prompt: z.string().max(8000).optional(),
    styleNames: z.array(z.string().max(120)).max(4).optional(),
    format: z.enum(['natural', 'midjourney', 'video']).optional(),
    count: z.number().int().min(1).max(12).optional(),
    formats: z.array(z.string().max(100)).max(12).optional(),
    styles: z.array(z.string().max(100)).max(12).optional(),
    detailLevel: z.string().max(64).optional(),
    customInstructions: z
      .string()
      .max(64 * 1024)
      .optional(),
    enableHighFidelity: z.boolean().optional(),
    aspectRatio: z.string().max(16).optional(),
    preset: z.string().max(100).optional(),
    selectedVariants: z.array(z.string().max(64)).max(6).optional(),
    generateTechnicalReport: z.boolean().optional(),
    generateGeneralPrompts: z.boolean().optional(),
  }),
  wizard_save_report: wizardTool({
    workspaceId: wizardId,
    sessionId: wizardId,
    sessionVersion: z.number().int().min(1),
    imageSha256: z.string().regex(/^[0-9a-f]{64}$/),
    providerId: z.string().min(1).max(64),
    options: z.strictObject({
      generateTechnicalReport: z.boolean(),
      generateGeneralPrompts: z.boolean(),
      expectedPromptCount: z.number().int().min(1).max(12).optional(),
      video: z.record(z.string(), z.unknown()).optional(),
    }),
    report: z.record(z.string(), z.unknown()),
  }),
  wizard_variation_context: wizardTool({ catalogImageIds: z.array(id).min(1).max(8) }),
  wizard_prompts: wizardTool({
    workspaceId: wizardId.nullable().optional(),
    query: z.string().max(200).optional(),
    tag: z.string().max(60).optional(),
    sourceKind: z.enum(['chat', 'library', 'session', 'workflow', 'manual']).optional(),
    limit: z.number().int().min(1).max(200).optional(),
  }),
  wizard_save_prompts: wizardTool({
    workspaceId: wizardId.nullable().optional(),
    sourceKind: z.enum(['chat', 'library', 'workflow', 'manual']).optional(),
    prompts: z
      .array(
        z.strictObject({
          text: z.string().trim().min(1).max(8000),
          title: z.string().max(160).optional(),
          format: z.string().max(40).optional(),
          tags: z.array(z.string().max(60)).max(20).optional(),
          styleIds: z.array(z.string().max(200)).max(16).optional(),
        }),
      )
      .min(1)
      .max(20),
  }),
  wizard_chats: wizardTool({
    action: z.enum(['list', 'read']),
    id: wizardId.optional(),
    workspaceId: wizardId.nullable().optional(),
  }),
} as const;
