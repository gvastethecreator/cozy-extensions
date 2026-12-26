// Look at the images: the local model (Studio's llama-server, through ctx.runtime) reads a small
// copy of each image and picks tags and a collection from the workspace's own lists. The answer is
// a JSON schema whose lists are enums, plus a few words for what it sees. Then the code cleans it:
// a seen word the workspace already uses becomes that tag, no duplicates, no tag the image already
// has, none that repeats the collection, at most `newTagLimit` tags the workspace does not use yet
// and at most 8 tags in all. A nearly empty image is not asked about and gets nothing.
import { inflateSync } from 'node:zlib';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { MAX_VOCABULARY, type OrganizerSettings } from '../shared/settings';
import { singular, slugTag, tagKey } from '../shared/tags';
import type { PlanStore } from './store';

/** Long side of the copy the model reads; Qwen3-VL turns it into about 600 image tokens. */
const IMAGE_EDGE = 768;
/** Words the model names for what it sees, main subject first. */
const SEEN_WORDS = 6;
/** Allowed tags the model may pick from the workspace's list. */
const MAX_PICKED = 3;
/** Tags one image can get from one plan, seen words and picked tags together. */
const MAX_TAGS = 8;
/** Formats of a sheet that shows one subject several times; the answer's first tag when it is one. */
const SHEETS = ['turnaround', 'sprite-sheet', 'expression-sheet'] as const;
const MAX_COLLECTIONS = 60;
const PROMPT_HINT = 300;
/** Bumped when the question changes, so cached answers from an older question are not reused. */
const QUESTION_VERSION = 11;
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
  /** Tags appended from lists still count against the per-image new tag limit. */
  listTags: Set<string>;
  collections: string[];
  /** What belongs in a fallback collection, shown to the model next to its name. */
  hints: Record<string, string>;
}

export interface VisionAnswer {
  tags: string[];
  newTags: string[];
  collection: string | null;
}

/** Read literal phrases once per local plan. Never expand a token or send list prose to the model. */
export async function wildcardTags(
  wildcards: Pick<ExtensionServerContext['wildcards'], 'get'>,
  settings: OrganizerSettings,
  signal: AbortSignal,
): Promise<string[]> {
  if (!settings.useWildcardLists || !settings.newTagLimit) return [];
  const tags = new Map<string, string>();
  for (const id of settings.wildcardListIds) {
    let offset = 0;
    for (;;) {
      signal.throwIfAborted();
      const page = await wildcards.get(id, { offset, limit: 500 });
      if (page.list.id !== id || page.list.kind !== 'list')
        throw new Error(`Select a wildcard list instead of a template: ${id}`);
      for (const { text } of page.entries) {
        if (!/^#?[\p{L}\p{M}\p{N}_ -]+$/u.test(text.trim()) || /__.+__/.test(text)) continue;
        const tag = slugTag(text);
        if (!tag || !/[\p{L}\p{N}]/u.test(tag)) continue;
        const key = tagKey(tag);
        if (!tags.has(key)) tags.set(key, tag);
        if (tags.size === MAX_VOCABULARY) return [...tags.values()];
      }
      offset += page.entries.length;
      if (!page.entries.length || offset >= page.total) break;
    }
  }
  return [...tags.values()];
}

/** Workspace tags keep their spelling and priority. Only unfilled slots can use selected lists. */
export function visionVocabulary(
  existingTags: readonly string[],
  existingCollections: readonly string[],
  fallback: { collections: readonly string[]; hints: Record<string, string> },
  extraTags: readonly string[] = [],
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
  const collections = unique(
    [...existingCollections.slice(0, MAX_COLLECTIONS), ...fallback.collections],
    MAX_COLLECTIONS + 10,
  );
  const tags = unique(existingTags, MAX_VOCABULARY);
  const known = new Set(tags.map(tagKey));
  const listTags = new Set<string>();
  for (const tag of extraTags) {
    if (tags.length >= MAX_VOCABULARY) break;
    const key = tagKey(tag);
    if (known.has(key)) continue;
    known.add(key);
    tags.push(tag);
    listTags.add(tag);
  }
  return {
    tags,
    listTags,
    collections,
    hints: Object.fromEntries(
      Object.entries(fallback.hints).filter(([name]) => collections.includes(name)),
    ),
  };
}

export function visionSchema(vocabulary: VisionVocabulary) {
  const picks = vocabulary.tags.length > 0;
  return {
    type: 'object',
    // Sheet, name, then classify, then pick: the model writes the keys in this order. The collection
    // comes before the picked tags so a weak pick (character on an object) cannot pull it along.
    properties: {
      // Its own field: asked as a line of the question, the model rarely named a sheet's format.
      sheet: { enum: ['none', ...SHEETS] },
      seen: {
        type: 'array',
        items: { type: 'string', pattern: '^[a-z][a-z0-9-]{2,23}$' },
        // At least two: a model left free names only the subject, or nothing at all.
        minItems: 2,
        maxItems: SEEN_WORDS,
      },
      collection: { enum: vocabulary.collections },
      ...(picks
        ? { tags: { type: 'array', items: { enum: vocabulary.tags }, maxItems: MAX_PICKED } }
        : {}),
    },
    required: picks ? ['sheet', 'seen', 'collection', 'tags'] : ['sheet', 'seen', 'collection'],
    additionalProperties: false,
  };
}

/** Words that name no content: never a tag, whatever the model says. */
const EMPTY_WORDS = new Set([
  'background',
  'foreground',
  'image',
  'picture',
  'photo',
  'scene',
  'object',
  'thing',
  'mood',
]);

/** A color alone says little about an image. */
const COLOR_WORDS = new Set(
  'red orange yellow green blue purple violet pink brown black white gray grey gold golden silver teal cyan magenta beige colorful dark bright pale'.split(
    ' ',
  ),
);
/** Parts of a subject, which people do not search for. */
const PART_WORDS = new Set(
  'eye ear nose mouth face hair whisker head hand finger arm leg foot feet body handle blade hilt pommel crossguard grip lid cap cork stem rim'.split(
    ' ',
  ),
);

/** A color (green, dark-blue), a part (eyes, sword-handle, brown-hair) or filler (dark-background): never a seen tag. */
function vagueWord(tag: string) {
  const words = tag.split('-').map(singular);
  const last = words.at(-1)!;
  return (
    words.every((word) => COLOR_WORDS.has(word)) || PART_WORDS.has(last) || EMPTY_WORDS.has(last)
  );
}

/** A tag whose every word is in the collection's name (character in Characters & Portraits) adds nothing. */
function repeatsCollection(tag: string, collection: string | null) {
  if (!collection) return false;
  const words = new Set(
    collection
      .toLowerCase()
      .normalize('NFC')
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter(Boolean)
      .map(singular),
  );
  return tag
    .toLowerCase()
    .split('-')
    .every((word) => words.has(singular(word)));
}

/** An imported image's "prompt" is its file name, which says nothing about what it shows. */
const FILE_NAME = /^[^\s/\\]+\.(?:png|jpe?g|webp|gif|bmp|tiff?|avif|heic)$/i;

function question(image: VisionImage, vocabulary: VisionVocabulary, guidance: string | null) {
  const prompt = image.prompt?.trim() ?? '';
  const picks = vocabulary.tags.length > 0;
  const lines = [
    'First, in sheet, say whether the image repeats one subject side by side: turnaround (the same figure from several sides), sprite-sheet (several sprites, poses or views of one thing), expression-sheet (several faces of one character), or none (the usual case: a single figure, a scene or a design, even when a shape appears twice).',
    `Next, in seen, name 2 to ${SEEN_WORDS} things someone would search for to find this image: the main subject first, then other things in it, the place or setting, and the time of day or weather when they show. Not colors, not clothing, and not parts of the subject. Use short lowercase words with hyphens, such as lighthouse, dragon, teapot, harbor or snow.`,
    picks
      ? `Then, the collection this image fits best. Last, in tags, pick up to ${MAX_PICKED} allowed tags that are clearly true for this image; leave out any that only might fit. A style tag such as pixel-art fits only when you can see the square pixels of that style.`
      : 'Then, the collection this image fits best.',
    prompt && !FILE_NAME.test(prompt)
      ? `The image was made from this prompt: "${prompt.slice(0, PROMPT_HINT)}"`
      : null,
    guidance ? `The user's note: ${guidance}` : null,
    picks ? `Allowed tags: ${vocabulary.tags.join(', ')}.` : null,
    `Collections: ${vocabulary.collections
      .map((name) => (vocabulary.hints[name] ? `${name} (${vocabulary.hints[name]})` : name))
      .join('; ')}.`,
  ];
  return lines.filter(Boolean).join('\n');
}

const SYSTEM =
  'You tag images for a personal image library. Name only what is visible in the image.';

/**
 * The model's answer, cleaned. A selected list tag uses a new tag slot first. A word the workspace
 * uses keeps its spelling. New tags share the same `newTagLimit` across lists and seen words.
 * Filler words, colors and parts of the subject are dropped.
 * Picked tags follow. No duplicates, none the image already has, none that repeats the collection,
 * at most 8 in all, and the collection only when it is one of the allowed ones.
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
  const collection =
    typeof body.collection === 'string' && vocabulary.collections.includes(body.collection)
      ? body.collection
      : null;
  const tags: string[] = [];
  const taken = new Set<string>();
  const take = (tag: string, list: string[], max: number) => {
    const key = tagKey(tag);
    if (taken.has(key) || has.has(key) || list.length >= max || repeatsCollection(tag, collection))
      return;
    taken.add(key);
    list.push(tag);
  };
  const newTags: string[] = [];
  const room = () => MAX_TAGS - tags.length - newTags.length;
  const picked = strings(body.tags)
    .slice(0, MAX_PICKED)
    .map((raw) => known.get(tagKey(raw)));
  // Give explicitly picked list words priority over guesses, within the same new-tag budget.
  for (const tag of picked)
    if (tag && vocabulary.listTags.has(tag) && room() > 0) take(tag, newTags, newTagLimit);
  const sheet = SHEETS.find((format) => format === body.sheet);
  for (const raw of [...(sheet ? [sheet] : []), ...strings(body.seen).slice(0, SEEN_WORDS)]) {
    const tag = slugTag(raw);
    if (!tag || EMPTY_WORDS.has(tag) || vagueWord(tag) || room() <= 0) continue;
    const existing = known.get(tagKey(tag));
    // A seen word the workspace already uses is that tag, whatever the spelling.
    if (existing && !vocabulary.listTags.has(existing)) take(existing, tags, MAX_TAGS);
    else take(existing ?? tag, newTags, newTagLimit);
  }
  for (const tag of picked)
    if (tag && !vocabulary.listTags.has(tag) && room() > 0) take(tag, tags, MAX_TAGS);
  return { tags, newTags, collection };
}

/** Grey spread (standard deviation, 0 to 255) under which a 32-pixel version counts as nearly empty. */
const EMPTY_SPREAD = 8;

/** The grey level of each pixel of an 8-bit, non-interlaced PNG; null for any other kind. */
function pngGrey(png: Uint8Array): number[] | null {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const channels = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[png[25]!];
  if (png[24] !== 8 || !channels || png[28] !== 0) return null;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length;) {
    const length = view.getUint32(at);
    if (String.fromCharCode(...png.subarray(at + 4, at + 8)) === 'IDAT')
      parts.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const data = inflateSync(Buffer.concat(parts));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = data[y * (stride + 1)];
    const row = y * stride;
    for (let x = 0; x < stride; x += 1) {
      const raw = data[y * (stride + 1) + 1 + x]!;
      const a = x >= channels ? pixels[row + x - channels]! : 0;
      const b = y > 0 ? pixels[row - stride + x]! : 0;
      const c = x >= channels && y > 0 ? pixels[row - stride + x - channels]! : 0;
      const p = a + b - c;
      const paeth =
        Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
          ? a
          : Math.abs(p - b) <= Math.abs(p - c)
            ? b
            : c;
      const predicted = [0, a, b, (a + b) >> 1, paeth][filter ?? 0] ?? 0;
      pixels[row + x] = (raw + predicted) & 0xff;
    }
  }
  const grey: number[] = [];
  for (let at = 0; at < pixels.length; at += channels)
    grey.push(channels >= 3 ? (pixels[at]! + pixels[at + 1]! + pixels[at + 2]!) / 3 : pixels[at]!);
  return grey;
}

/**
 * Whether a copy shows almost nothing (blank panels, one flat color): its 32-pixel version barely
 * varies. Asked about, the model reads tiny text or guesses, so such an image gets no tags. Any
 * failure counts as not empty.
 */
async function nearlyEmpty(bytes: Uint8Array) {
  if (typeof Bun.Image !== 'function') return false;
  try {
    const png = await new Bun.Image(bytes)
      .resize(32, 32, { fit: 'inside' })
      .png({ compressionLevel: 0 })
      .bytes();
    const grey = pngGrey(png);
    if (!grey?.length) return false;
    const mean = grey.reduce((sum, value) => sum + value, 0) / grey.length;
    const spread = Math.sqrt(
      grey.reduce((sum, value) => sum + (value - mean) ** 2, 0) / grey.length,
    );
    return spread < EMPTY_SPREAD;
  } catch {
    return false;
  }
}

/**
 * A grey BMP as large as the copies: the first image of a size compiles the engine's shaders, which
 * can take a minute, so that wait belongs to "Starting the model" and not to the first image.
 */
function warmUpImage() {
  const size = IMAGE_EDGE;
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
        q: question(image, vocabulary, guidance),
        listTags: vocabulary.listTags.size ? [...vocabulary.listTags] : undefined,
        limit: newTagLimit,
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
        ...(schema
          ? { response_format: { type: 'json_schema', json_schema: { name: 'tags', schema } } }
          : {}),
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
      if (await nearlyEmpty(copy.bytes)) {
        const nothing: VisionAnswer = { tags: [], newTags: [], collection: null };
        store.saveAnswer(keyOf(image), JSON.stringify(nothing));
        answers.set(image.id, nothing);
        continue;
      }
      // eslint-disable-next-line no-await-in-loop -- one image at a time on one engine.
      const text = await ask(
        [
          {
            type: 'image_url',
            image_url: {
              url: `data:${copy.mimeType};base64,${Buffer.from(copy.bytes).toString('base64')}`,
            },
          },
          { type: 'text', text: question(image, vocabulary, guidance) },
        ],
        visionSchema(vocabulary),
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
