import type { Track } from './types';

const turkish = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });

export const byName = (a: { name: string }, b: { name: string }) => turkish.compare(a.name, b.name);

/** The form in which MedicBot stores names: lower case by Turkish rules, so "I" becomes "ı". */
export const toStoredName = (text: string) => text.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

/** Removes what people leave out when they type fast: capitals, Turkish letters, accents and punctuation. */
export const fold = (text: string) =>
  text.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '')
    // "don't" and "f.b.i." are one word. Other signs stand between words.
    .replace(/['’‘`´]/g, '').replace(/(?:\p{L}\.){2,}/gu, letters => letters.replaceAll('.', ''))
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export interface SearchEntry {
  track: Track;
  name: string;
  others: string;
}

export const toSearchEntry = (track: Track): SearchEntry =>
  ({ track, name: fold(track.name), others: track.aliases.concat(track.tags).map(fold).join(' ') });

/** Every word must be somewhere in the name, an alias or a tag. The best matches come first. */
export function search(entries: SearchEntry[], query: string): Track[] {
  const wanted = fold(query);
  if (!wanted) {
    // Only signs or emoji.
    const signs = query.trim();
    return entries.filter(({ track }) => [track.name, ...track.aliases].some(name => name.includes(signs))).map(({ track }) => track);
  }
  const words = wanted.split(' ');
  const rank = ({ name, others }: SearchEntry) => {
    if (!words.every(word => name.includes(word) || others.includes(word))) return -1;
    if (name === wanted) return 0;
    if (name.startsWith(wanted)) return 1;
    if (` ${name}`.includes(` ${wanted}`)) return 2;
    if (name.includes(wanted)) return 3;
    return words.every(word => name.includes(word)) ? 4 : 5;
  };
  return entries.map(entry => ({ entry, rank: rank(entry) }))
    .filter(result => result.rank >= 0)
    .sort((a, b) => a.rank - b.rank || (a.rank < 4 ? a.entry.name.length - b.entry.name.length : 0) || byName(a.entry.track, b.entry.track))
    .map(result => result.entry.track);
}

/** The same tag always gets the same color, also when other tags come and go. */
export function tagHue(tag: string): number {
  let hash = 2166136261;
  for (const char of tag) hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619);
  return (hash >>> 0) % 360;
}

/** Map.groupBy is missing on iPhones from before 2024. */
export function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}
