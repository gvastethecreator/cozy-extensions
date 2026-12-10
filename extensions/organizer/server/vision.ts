// Look at the images: the local model (Studio's llama-server, through ctx.runtime) reads a small
// copy of each image and picks tags and a collection from the workspace's own lists. The answer is
// a JSON schema whose lists are enums, then the code cleans it: known spellings, no duplicates, no
// tag the image already has, and at most `newTagLimit` tags the workspace does not use yet.
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { slugTag, tagKey } from '../shared/tags';
import type { PlanStore } from './store';

/** Long side of the copy the model reads; Qwen3-VL turns it into about 600 image tokens. */
const IMAGE_EDGE = 768;
const MAX_TAGS = 5;
const MAX_VOCABULARY = 200;
const MAX_COLLECTIONS = 60;
const PROMPT_HINT = 300;
/** Bumped when the question changes, so cached answers from an older question are not reused. */
const QUESTION_VERSION = 4;
const WARM_UP_TIMEOUT = 240_000;
const IMAGE_TIMEOUT = 120_000;
/** Consecutive failed images that end the run instead of falling back image by image. */
const MAX_FAILURES_IN_A_ROW = 3;

export interface VisionImage {
  id: string;
  workspaceId: string;
  prompt: string | null;
  tags: string[];
}

export interface VisionVocabulary {
  tags: string[];
  collections: string[];
}

export interface VisionAnswer {
  tags: string[];
  newTags: string[];
  collection: string | null;
}

/** The workspace's lists for the model: its tags first, then the fallback words, capped. */
export function visionVocabulary(
  existingTags: readonly string[],
  existingCollections: readonly string[],
  fallback: { tags: readonly string[]; collections: readonly string[] },
): VisionVocabulary {
  const unique = (values: readonly string[], max: number) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const value of values) {
      const key = value.toLocaleLowerCase();
      if (!value.trim() || seen.has(key)) continue;
      seen.add(key);
      out.push(value);
      if (out.length >= max) break;
    }
    return out;
  };
  return {
    tags: unique([...existingTags.slice(0, MAX_VOCABULARY), ...fallback.tags], MAX_VOCABULARY + 10),
    collections: unique(
      [...existingCollections.slice(0, MAX_COLLECTIONS), ...fallback.collections],
      MAX_COLLECTIONS + 10,
    ),
  };
}

export function visionSchema(vocabulary: VisionVocabulary, newTagLimit: number) {
  return {
    type: 'object',
    // Name, describe, then classify: the model writes the keys in this order.
    properties: {
      ...(newTagLimit > 0
        ? {
            newTags: {
              type: 'array',
              items: { type: 'string', pattern: '^[a-z][a-z0-9-]{2,23}$' },
              // Always one: a model left free writes [] here even for a sword or a cat.
              minItems: 1,
              maxItems: newTagLimit,
            },
          }
        : {}),
      tags: { type: 'array', items: { enum: vocabulary.tags }, minItems: 1, maxItems: MAX_TAGS },
      collection: { enum: vocabulary.collections },
    },
    required: [...(newTagLimit > 0 ? ['newTags'] : []), 'tags', 'collection'],
    additionalProperties: false,
  };
}

function question(image: VisionImage, vocabulary: VisionVocabulary, newTagLimit: number, guidance: string | null) {
  const lines = [
    newTagLimit > 0
      ? `First, in newTags, name the main subject in 1 to ${newTagLimit} short words (lowercase, hyphens), such as lighthouse, dragon or teapot.`
      : null,
    `Then pick 1 to ${MAX_TAGS} allowed tags that describe what is visible, and the collection this image fits best.`,
    image.prompt?.trim() ? `The image was made from this prompt: "${image.prompt.trim().slice(0, PROMPT_HINT)}"` : null,
    guidance ? `The user's note: ${guidance}` : null,
    `Allowed tags: ${vocabulary.tags.join(', ')}.`,
    `Collections: ${vocabulary.collections.join('; ')}.`,
  ];
  return lines.filter(Boolean).join('\n');
}

const SYSTEM =
  'You tag images for a personal image library. Pick only tags that describe what is visible in the image.';

/**
 * The model's answer, cleaned: allowed tags in the workspace's spelling, no duplicates, none the
 * image already has, at most 5; new tags only when the workspace has no tag with that meaning,
 * at most `newTagLimit`; the collection only when it is one of the allowed ones.
 */
export function cleanAnswer(
  raw: unknown,
  vocabulary: VisionVocabulary,
  imageTags: readonly string[],
  newTagLimit: number,
): VisionAnswer {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const known = new Map(vocabulary.tags.map((tag) => [tagKey(tag), tag]));
  const has = new Set(imageTags.map(tagKey));
  const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  const tags: string[] = [];
  const taken = new Set<string>();
  const take = (tag: string, list: string[], max: number) => {
    const key = tagKey(tag);
    if (taken.has(key) || has.has(key) || list.length >= max) return;
    taken.add(key);
    list.push(tag);
  };
  for (const raw of strings(body.tags)) {
    const tag = known.get(tagKey(raw));
    if (tag) take(tag, tags, MAX_TAGS);
  }
  const newTags: string[] = [];
  for (const raw of strings(body.newTags)) {
    const tag = slugTag(raw);
    if (!tag) continue;
    const existing = known.get(tagKey(tag));
    // A "new" tag the workspace already has is an allowed tag in another spelling.
    if (existing) take(existing, tags, MAX_TAGS);
    else take(tag, newTags, newTagLimit);
  }
  const collection =
    typeof body.collection === 'string' && vocabulary.collections.includes(body.collection)
      ? body.collection
      : null;
  return { tags, newTags, collection };
}

/** A 32 × 32 grey BMP: the first image request compiles the engine's shaders, so it goes first. */
function warmUpImage() {
  const size = 32;
  const row = size * 3;
  const pixels = row * size;
  const bytes = new Uint8Array(54 + pixels);
  const view = new DataView(bytes.buffer);
  bytes.set([0x42, 0x4d]);
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, size, true);
  view.setInt32(22, size, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  bytes.fill(128, 54);
  return `data:image/bmp;base64,${Buffer.from(bytes).toString('base64')}`;
}

const sha256 = (text: string) => new Bun.CryptoHasher('sha256').update(text).digest('hex');

export interface LookInput {
  runtime: ExtensionServerContext['runtime'];
  catalog: ExtensionServerContext['catalog'];
  store: PlanStore;
  images: VisionImage[];
  vocabularyFor: (workspaceId: string) => VisionVocabulary;
  newTagLimit: number;
  guidance: string | null;
  signal: AbortSignal;
  onProgress: (progress: { phase: 'starting' | 'looking'; done: number }) => void;
}

/**
 * Starts the model (Studio waits while a ComfyUI job holds the GPU), warms it up and asks about
 * each image in turn. An image the model could not read maps to null, so the caller falls back to
 * its prompt for that one. Cached answers skip the model, and the model is not started at all when
 * every answer is cached.
 */
export async function lookAtImages(input: LookInput): Promise<{
  modelLabel: string;
  answers: Map<string, VisionAnswer | null>;
}> {
  const { runtime, catalog, store, images, newTagLimit, guidance, signal } = input;
  const summary = await runtime.status();
  const installed = summary.models.filter((model) => model.installed);
  const chosen = installed.find((model) => model.recommended) ?? installed[0];
  if (!chosen) throw Object.assign(new Error('Download a model first.'), { code: 'model_missing' });

  const keyOf = (image: VisionImage) => {
    const vocabulary = input.vocabularyFor(image.workspaceId);
    return sha256(
      JSON.stringify({
        v: QUESTION_VERSION,
        model: chosen.id,
        image: image.id,
        q: question(image, vocabulary, newTagLimit, guidance),
        tags: image.tags,
      }),
    );
  };
  const answers = new Map<string, VisionAnswer | null>();
  const pending: VisionImage[] = [];
  for (const image of images) {
    const cached = store.answer(keyOf(image));
    if (cached) answers.set(image.id, JSON.parse(cached) as VisionAnswer);
    else pending.push(image);
  }
  if (pending.length === 0) return { modelLabel: chosen.label, answers };

  input.onProgress({ phase: 'starting', done: answers.size });
  const engine = await runtime.start(chosen.id);
  const ask = async (content: unknown[], schema: unknown, timeout: number, maxTokens: number) => {
    const response = await fetch(`${engine.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${engine.apiKey}`, 'content-type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      body: JSON.stringify({
        temperature: 0,
        max_tokens: maxTokens,
        ...(schema ? { response_format: { type: 'json_schema', json_schema: { name: 'tags', schema } } } : {}),
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content },
        ],
      }),
    });
    if (!response.ok) throw new Error(`The model answered HTTP ${response.status}.`);
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return body.choices?.[0]?.message?.content ?? '';
  };

  await ask(
    [
      { type: 'image_url', image_url: { url: warmUpImage() } },
      { type: 'text', text: 'Say ok.' },
    ],
    null,
    WARM_UP_TIMEOUT,
    1,
  );

  let failures = 0;
  for (const image of pending) {
    signal.throwIfAborted();
    input.onProgress({ phase: 'looking', done: answers.size });
    const vocabulary = input.vocabularyFor(image.workspaceId);
    try {
      // eslint-disable-next-line no-await-in-loop -- one image at a time on one engine.
      const copy = await catalog.imageBytes(image.id, { maxEdge: IMAGE_EDGE });
      if (!copy) {
        answers.set(image.id, null);
        continue;
      }
      // eslint-disable-next-line no-await-in-loop -- one image at a time on one engine.
      const text = await ask(
        [
          {
            type: 'image_url',
            image_url: { url: `data:${copy.mimeType};base64,${Buffer.from(copy.bytes).toString('base64')}` },
          },
          { type: 'text', text: question(image, vocabulary, newTagLimit, guidance) },
        ],
        visionSchema(vocabulary, newTagLimit),
        IMAGE_TIMEOUT,
        200,
      );
      const answer = cleanAnswer(JSON.parse(text), vocabulary, image.tags, newTagLimit);
      store.saveAnswer(keyOf(image), JSON.stringify(answer));
      answers.set(image.id, answer);
      failures = 0;
    } catch (error) {
      if (signal.aborted) throw error;
      answers.set(image.id, null);
      failures += 1;
      if (failures >= MAX_FAILURES_IN_A_ROW) throw error;
    }
  }
  input.onProgress({ phase: 'looking', done: answers.size });
  return { modelLabel: chosen.label, answers };
}
