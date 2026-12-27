import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import {
  applyPlan,
  cancelPlan,
  confirmPlan,
  suggestPlan,
  undoPlan,
  type PlanContext,
} from './plans';
import { openPlanStore, type PlanStore } from './store';
import type { OrganizerPlan } from '../shared/plan';

let store: PlanStore;

beforeEach(() => {
  store = openPlanStore(':memory:');
});

afterEach(() => {
  store.close();
});

function createContext(
  overrides: {
    organize?: (input: unknown) => Promise<{ operationId: string | null }>;
    undo?: (operationId: string) => Promise<{ skippedImageIds: string[] } | null>;
    checkUndo?: (operationIds: string[]) => Promise<{ blockingOperationId: string | null }>;
    runtimeStatusDelayMs?: number;
    images?: Array<{ id: string; prompt: string; tags?: string[] }>;
  } = {},
): PlanContext {
  const images = overrides.images?.map((image) => ({
    ...image,
    workspaceId: 'ws-1',
    tags: image.tags ?? [],
    collectionNames: [],
    thumbnailUrl: `/thumb/${image.id}`,
    createdAt: '2026-12-10T00:00:00.000Z',
  })) ?? [
    {
      id: 'img-1',
      workspaceId: 'ws-1',
      prompt: 'portrait of a knight in forest',
      tags: [],
      collectionNames: [],
      thumbnailUrl: '/thumb/img-1',
      createdAt: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 'img-2',
      workspaceId: 'ws-1',
      prompt: 'portrait of a mage in castle',
      tags: [],
      collectionNames: [],
      thumbnailUrl: '/thumb/img-2',
      createdAt: '2026-12-10T00:00:01.000Z',
    },
  ];
  return {
    store,
    catalog: {
      page: async () => ({
        images,
        nextCursor: null,
      }),
      tags: async () => [],
      collections: async () => [],
      organize: async (input: Parameters<PlanContext['catalog']['organize']>[0]) =>
        overrides.organize ? overrides.organize(input) : { operationId: 'op-1' },
      undo: async (operationId: Parameters<PlanContext['catalog']['undo']>[0]) =>
        overrides.undo ? overrides.undo(operationId) : { skippedImageIds: [] },
      checkUndo: async (operationIds: Parameters<PlanContext['catalog']['checkUndo']>[0]) =>
        overrides.checkUndo ? overrides.checkUndo(operationIds) : { blockingOperationId: null },
      image: async (id: Parameters<PlanContext['catalog']['image']>[0]) =>
        images.find((img) => img.id === id) ?? null,
      workspaces: async () => [{ id: 'ws-1', name: 'Default' }],
    } as unknown as PlanContext['catalog'],
    runtime: {
      status: async () => {
        if (overrides.runtimeStatusDelayMs) {
          await new Promise((resolve) => setTimeout(resolve, overrides.runtimeStatusDelayMs));
        }
        return {
          available: true,
          engineInstalled: true,
          models: [{ id: 'model-a', installed: true }],
        };
      },
    } as unknown as PlanContext['runtime'],
    wildcards: {} as PlanContext['wildcards'],
    settings: async () => ({
      useWildcardLists: false,
      newTagLimit: 2,
      wildcardListIds: [],
    }),
    log: { info: () => undefined, warn: () => undefined, error: () => undefined },
  };
}

describe('Organizer plan lifecycle & concurrency', () => {
  it('rejects concurrent look-at-images suggestPlan calls before the first await', async () => {
    const context = createContext({ runtimeStatusDelayMs: 30 });
    await expect(
      suggestPlan(context, { mode: 'selection', imageIds: [] }, 'agent'),
    ).rejects.toMatchObject({ code: 'invalid_request' });
    const first = suggestPlan(context, { look: true, mode: 'full' }, 'ui');
    const second = expect(
      suggestPlan(context, { lookAtImages: true, mode: 'full' }, 'agent'),
    ).rejects.toMatchObject({ code: 'busy' });
    const plan = await first;
    await second;
    await cancelPlan(context, plan.id);
  });

  it('serializes concurrent applyPlan calls so organize runs once per batch', async () => {
    let organizeCalls = 0;
    const context = createContext({
      organize: async () => {
        organizeCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return { operationId: `op-${organizeCalls}` };
      },
    });
    const plan = await suggestPlan(context, { mode: 'full' });
    await confirmPlan(context, plan.id);

    const [a, b] = await Promise.all([
      applyPlan(context, plan.id, 'ui'),
      applyPlan(context, plan.id, 'agent'),
    ]);
    expect(a.status).toBe('applied');
    expect(b.status).toBe('applied');
    expect(organizeCalls).toBe(a.operationIds.length);
  });

  it('matches whole words across scripts in prompts, guidance and topics', async () => {
    const context = createContext({
      images: [{ id: 'img-1', prompt: 'Cometa en el oce\u0301ano con maní y 東京タワー' }],
    });
    const plan = await suggestPlan(context, {
      mode: 'selection',
      imageIds: ['img-1'],
      guidance: 'ano océano 東京タワー',
      locale: 'es',
    });
    expect(plan.newTags).toEqual(['océano', '東京タワー']);
    const plurals = await suggestPlan(
      createContext({ images: [{ id: 'img-2', prompt: 'retratos de knights y autorretratos' }] }),
      { mode: 'selection', imageIds: ['img-2'], guidance: 'retrato knight autorre' },
    );
    expect(plurals.newTags).toEqual(['retrato', 'knight']);
    expect(plan.groups.map((group) => group.collection)).toEqual(['Entornos y mundos']);
    const tagged = await suggestPlan(
      createContext({
        images: [
          { id: 'a', prompt: '', tags: ['retrato-familiar'] },
          { id: 'b', prompt: 'Una ciudad con niebla', tags: ['retrato'] },
          { id: 'c', prompt: 'Un autorretrato' },
        ],
      }),
      { mode: 'full', locale: 'es' },
    );
    expect(tagged.groups.map(({ collection, imageIds }) => [collection, imageIds])).toEqual([
      ['Personajes y retratos', ['a']],
      ['Entornos y mundos', ['b']],
    ]);
    expect(tagged.unchangedIds).toEqual(['c']);
  });

  it('applies its own plan for 40 varied images in one run, also after a failed first write', async () => {
    const subjects = ['knight', 'castle', 'poster', 'sword', 'watercolor', 'neon', 'fox', 'harbor'];
    let failNext = true;
    const operations: unknown[] = [];
    const context = createContext({
      // Every prompt has words that no other prompt has, as real prompts do.
      images: Array.from({ length: 40 }, (_, i) => ({
        id: `img-${i}`,
        prompt: `alpha${i} bravo${i} delta${i} ${subjects[i % subjects.length]} lantern árbol café`,
      })),
      organize: async (input) => {
        if (failNext) {
          failNext = false;
          throw new Error('The Library is busy.');
        }
        operations.push(input);
        return { operationId: `op-${operations.length}` };
      },
    });
    const plan = await suggestPlan(context, { mode: 'full', draft: true, locale: 'es' });
    expect(plan.groups.map((group) => group.collection)).toContain('Entornos y mundos');
    expect(plan.newTags).toEqual(expect.arrayContaining(['árbol', 'café']));
    expect(store.list(10)).toEqual([]);

    await confirmPlan(context, plan.id);
    await expect(applyPlan(context, plan.id, 'ui')).rejects.toMatchObject({ code: 'apply_failed' });
    const again = store.read(plan.id)!;
    expect(again).toMatchObject({ status: 'pending_review', error: 'The Library is busy.' });
    expect(store.list(10)).toEqual([]);

    await confirmPlan(context, plan.id, { groups: again.groups });
    const applied = await applyPlan(context, plan.id, 'ui');
    expect(applied.status).toBe('applied');
    expect(applied.operationIds.length).toBeLessThanOrEqual(90);
    expect(store.list(10).map((stored) => stored.id)).toEqual([plan.id]);
  });

  it('continues undoPlan after a mid-way newer_change without false partially_undone', async () => {
    const undoneOps: string[] = [];
    let blockOp1 = true;
    const context = createContext({
      undo: async (operationId) => {
        if (operationId === 'op-1' && blockOp1) {
          throw Object.assign(new Error('Newer change active'), { code: 'newer_change' });
        }
        if (undoneOps.includes(operationId)) return null;
        undoneOps.push(operationId);
        return { skippedImageIds: [] };
      },
    });
    // Seed a legacy-shaped applied plan (no undoneOperationIds field).
    const now = new Date().toISOString();
    const legacyApplied: OrganizerPlan = {
      id: 'org_legacy_1',
      source: 'ui',
      agentLabel: 'Suggest',
      status: 'applied',
      workspaceIds: ['ws-1'],
      mode: 'full',
      guidance: null,
      totalImages: 2,
      groups: [],
      unchangedIds: [],
      operationIds: ['op-1', 'op-2'],
      skippedImageIds: [],
      error: null,
      createdAt: now,
      updatedAt: now,
      confirmedAt: now,
      appliedAt: now,
      undoneAt: null,
    };
    store.save(legacyApplied);

    await expect(undoPlan(context, legacyApplied.id)).rejects.toMatchObject({
      code: 'newer_change',
    });
    expect(undoneOps).toEqual(['op-2']);
    expect(store.read(legacyApplied.id)?.undoneOperationIds).toEqual(['op-2']);

    blockOp1 = false;
    const finalPlan = await undoPlan(context, legacyApplied.id);
    expect(finalPlan.status).toBe('undone');
    expect(finalPlan.undoMissingOperationIds).toEqual([]);
    expect(undoneOps).toEqual(['op-2', 'op-1']);
  });

  it('refuses to confirm an analysis-failed plan and cancels orphaned analyzing plans', async () => {
    const context = createContext();
    const now = new Date().toISOString();
    const analysisFailed: OrganizerPlan = {
      id: 'org_failed_analysis',
      source: 'ui',
      agentLabel: 'Suggest',
      status: 'failed',
      workspaceIds: ['ws-1'],
      mode: 'full',
      guidance: null,
      totalImages: 2,
      groups: [],
      unchangedIds: [],
      operationIds: [],
      skippedImageIds: [],
      error: 'model_missing',
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
      appliedAt: null,
      undoneAt: null,
    };
    store.save(analysisFailed);
    await expect(confirmPlan(context, analysisFailed.id)).rejects.toMatchObject({
      code: 'plan_status',
    });

    const orphanedAnalyzing: OrganizerPlan = {
      ...analysisFailed,
      id: 'org_orphaned',
      status: 'analyzing',
      error: null,
      progress: { phase: 'looking', done: 1, total: 2 },
    };
    store.save(orphanedAnalyzing);
    const cancelled = await cancelPlan(context, orphanedAnalyzing.id);
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.progress).toBeUndefined();
  });
});
