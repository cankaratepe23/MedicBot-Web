import { expect, test } from 'vitest';
import { fold, search, tagHue, toSearchEntry, toStoredName } from './text';
import type { Track } from './types';

const track = (name: string, aliases: string[] = [], tags: string[] = []): Track => ({ id: name, name, aliases, tags, isFavorite: false });
const find = (query: string, ...tracks: Track[]) => search(tracks.map(toSearchEntry), query).map(t => t.name);

test('fold removes capitals, Turkish letters and punctuation', () => {
  expect(fold('IŞIK İzmir')).toBe('isik izmir');
  expect(fold("Çay var mı? (2)")).toBe('cay var mi 2');
  expect(fold('kâğıt')).toBe('kagit');
  expect(fold("don't ankara’nın")).toBe('dont ankaranin');
  expect(fold('f.b.i. open up... yok')).toBe('fbi open up yok');
  expect(fold('dur.git')).toBe('dur git');
});

test('names are stored in lower case by Turkish rules', () => {
  expect(toStoredName('  IŞIK   İki ')).toBe('ışık iki');
});

test('search finds words in any order, and in aliases and tags', () => {
  const all = [track('ışık hızı'), track('hızlı ve öfkeli', ['fast furious']), track('ne', [], ['radyo'])];
  expect(find('hizi isik', ...all)).toEqual(['ışık hızı']);
  expect(find('furious', ...all)).toEqual(['hızlı ve öfkeli']);
  expect(find('RADYO', ...all)).toEqual(['ne']);
  expect(find('nothing', ...all)).toEqual([]);
});

test('names of only signs can be found', () => {
  const all = [track('???'), track('🤣🤣'), track('ne dedin?')];
  expect(find('🤣', ...all)).toEqual(['🤣🤣']);
  expect(find('??', ...all)).toEqual(['???']);
});

test('search puts the closest name first', () => {
  expect(find('alo', track('kavalo'), track('yok alo'), track('alo alo'), track('alo'))).toEqual(['alo', 'alo alo', 'yok alo', 'kavalo']);
});

test('a tag keeps its color', () => {
  expect(tagHue('radyo')).toBe(tagHue('radyo'));
  expect(tagHue('radyo')).not.toBe(tagHue('maç'));
});
