import { expect, test } from 'bun:test';
import type { ExtensionServerContext } from '@cozy-extensions/sdk';
import { readOrganizerSettings } from '../shared/settings';
import { cleanAnswer, visionSchema, visionVocabulary, wildcardTags } from './vision';

test('opted-in list tags fill unused workspace slots and share the new tag limit', async () => {
  const id = 'user:subjects';
  const settings = readOrganizerSettings({ wildcardListIds: [id], newTagLimit: 1 });
  const signal = new AbortController().signal;
  let reads = 0;
  const wildcards: Pick<ExtensionServerContext['wildcards'], 'get'> = {
    get: async (listId) => {
      expect(listId).toBe(id);
      reads++;
      const entries = ['Sail boats', 'Wind mill', 'wind_mills', '@{user:other}', '__other__', 'harbor'];
      return {
        list: {
          id, source: 'user', path: 'subjects', title: 'Subjects', description: null,
          kind: 'list', entryCount: entries.length, listHash: 'example', sourceVersion: null,
        },
        offset: 0,
        total: entries.length,
        entries: entries.map((text) => ({ text, weight: 1 })),
      };
    },
  };
  expect(await wildcardTags(wildcards, settings, signal)).toEqual([]);
  settings.useWildcardLists = true;
  expect(await wildcardTags(wildcards, { ...settings, newTagLimit: 0 }, signal)).toEqual([]);
  expect(reads).toBe(0);
  const words = await wildcardTags(wildcards, settings, signal);
  expect(words).toEqual(['sail-boats', 'wind-mill', 'harbor']);
  const existing = ['sail_boat', ...Array.from({ length: 198 }, (_, i) => `tag-${i}`)];
  const vocabulary = visionVocabulary(existing, [], { collections: [], hints: {} }, words);
  expect(visionSchema(vocabulary).properties.tags?.items.enum).toEqual([...existing, 'wind-mill']);
  const answer = { seen: ['mountain'], tags: ['sail_boat', 'wind-mill'] };
  expect(cleanAnswer(answer, vocabulary, [], 1)).toMatchObject({ tags: ['sail_boat'], newTags: ['wind-mill'] });
  expect(cleanAnswer(answer, vocabulary, [], 0)).toMatchObject({ tags: ['sail_boat'], newTags: [] });
});
