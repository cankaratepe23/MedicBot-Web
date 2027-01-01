import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addTrack, ApiError, getTracks } from '../api';
import { useSession } from '../session';
import { toStoredName } from '../text';
import type { Track } from '../types';
import { fileToSend, toChecked, type Item } from './items';
import { findProblems, kindOf, nameFromFile, type Problem } from './names';
import { previewOf } from './peaks';
import { forEachOf } from './queue';
import { loadSound, TooLongError } from './sounds';
import { unpackZip, ZipError } from './zip';

export const previewBars = 48;

export interface Summary {
  added: string[];
  failed: { name: string; why: string }[];
  isCancelled: boolean;
}

/** Never the same as before a reload: the browser remembers which row was open, and that row is gone then. */
let nextId = Date.now();

/** The list of sounds that will be added, and everything that happens to it. */
export function useItems() {
  const { report } = useSession();
  const [items, setItems] = useState<Item[]>([]);
  /** More than one sound was chosen. It stays a list until it is empty, also when only one is left. */
  const [isList, setList] = useState(false);
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [hasTracks, setHasTracks] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [unpacking, setUnpacking] = useState<string | null>(null);
  const [commonTags, setCommonTags] = useState<string[]>([]);
  /** The last one is the first to come back. */
  const [removed, setRemoved] = useState<{ item: Item; index: number }[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [isStopping, setStopping] = useState(false);
  const stopped = useRef(false);
  const sending = useRef<AbortController | null>(null);
  // Somebody who leaves the page during an upload wants to stop it.
  useEffect(() => () => sending.current?.abort(), []);
  /** Always the newest items, also when React has not drawn them yet. */
  const latest = useRef(items);
  const update = useCallback((change: (all: Item[]) => Item[]) => {
    latest.current = change(latest.current);
    setItems(latest.current);
  }, []);

  const loadTracks = useCallback(async () => {
    try {
      const loaded = await getTracks();
      setTracks(loaded);
      return loaded;
    } catch (error) {
      // The server checks the names too, so the page is still useful without the list.
      report(error);
      return null;
    } finally {
      setHasTracks(true);
    }
  }, [report]);
  useEffect(() => { void loadTracks(); }, [loadTracks]);

  const taken = useMemo(() => new Set(tracks?.map(track => track.name)), [tracks]);
  const knownTags = useMemo(() => {
    const uses = new Map<string, number>();
    tracks?.forEach(track => track.tags.forEach(tag => uses.set(tag, (uses.get(tag) ?? 0) + 1)));
    return [...uses].sort((a, b) => b[1] - a[1]).map(([tag]) => tag);
  }, [tracks]);
  const problems = useMemo(() => problemsOf(items, taken), [items, taken]);
  const ready = withoutProblems(items, problems);

  const patch = useCallback((id: number, change: Partial<Item>) =>
    update(all => all.map(item => item.id === id ? { ...item, ...change } : item)), [update]);

  const read = useCallback(async (item: Item) => {
    try {
      const { buffer, peaks, rate, length } = await loadSound(item.file, false);
      patch(item.id, {
        reading: 'ready',
        info: { seconds: length / rate, length, rate, channels: buffer.numberOfChannels, preview: previewOf(peaks, previewBars) },
      });
    } catch (error) {
      patch(item.id, error instanceof TooLongError
        ? { reading: 'tooLong', info: { seconds: error.seconds, length: 0, rate: 1, channels: 1, preview: [] } }
        : { reading: 'unreadable' });
    }
  }, [patch]);

  const append = useCallback((files: File[], details?: Partial<Item>) => {
    const added = files.map<Item>(file => ({
      id: nextId++, file, name: nameFromFile(file.name), aliases: [], tags: [], reading: 'waiting', info: null, edit: null,
      sending: 'no', error: null, ...details,
    }));
    if (added.length === 0) return;
    // These tags belonged to the sounds of the last time.
    if (latest.current.length === 0) setCommonTags([]);
    if (latest.current.length + added.length > 1) setList(true);
    update(all => [...all, ...added]);
    setSummary(null);
    setRemoved([]);
    added.forEach(item => void read(item));
  }, [read, update]);

  const addFiles = useCallback(async (files: File[]) => {
    const left: string[] = [];
    append(files.filter(file => kindOf(file) === 'sound'));

    const others = files.filter(file => kindOf(file) === 'other');
    if (others.length > 0) left.push(`Not a sound: ${listNames(others.map(file => file.name))}.`);
    const archives = files.filter(file => kindOf(file) === 'archive');
    if (archives.length > 0) {
      left.push(`This page can't unpack ${listNames(archives.map(file => file.name))}. MedicBot can: send the file with *add in Discord. Or unpack it yourself and drop the sounds here.`);
    }
    setNotes(left);

    for (const file of files.filter(other => kindOf(other) === 'zip')) {
      setUnpacking(file.name);
      try {
        const { files: sounds, failed } = await unpackZip(file);
        append(sounds);
        if (failed.length > 0) left.push(`Some sounds in ${file.name} could not be unpacked: ${listNames(failed)}.`);
      } catch (error) {
        left.push(`${file.name} was not unpacked. ${error instanceof ZipError ? error.message : 'The file is damaged or not a zip file.'}`);
      }
      setNotes([...left]);
    }
    setUnpacking(null);
  }, [append]);

  const remove = useCallback((id: number) => {
    const index = latest.current.findIndex(item => item.id === id);
    if (index < 0) return;
    const item = latest.current[index];
    setRemoved(all => [...all, { item, index }]);
    update(all => all.filter(other => other.id !== id));
  }, [update]);
  const putBack = () => {
    const last = removed.at(-1);
    if (!last) return;
    const { item, index } = last;
    if (latest.current.length > 0) setList(true);
    update(all => [...all.slice(0, index), item, ...all.slice(index)]);
    setRemoved(removed.slice(0, -1));
    // What was read meanwhile found no row to write it to.
    if (item.reading === 'waiting') void read(item);
  };
  const isEmpty = items.length === 0;
  useEffect(() => { if (isEmpty) setList(false); }, [isEmpty]);

  const addAll = async () => {
    if (sending.current) return;
    const chosen = withoutProblems(latest.current, problemsOf(latest.current, taken));
    if (chosen.length === 0) return;
    const { signal } = sending.current = new AbortController();
    const tagsForAll = isList ? commonTags : [];
    const ids = new Set(chosen.map(item => item.id));
    const known = taken;
    const why = new Map<number, string>();
    /** The server may have added these, but its answer did not arrive. */
    const unsure = new Set<number>();
    const done = new Set<number>();
    stopped.current = false;
    setStopping(false);
    setSummary(null);
    setRemoved([]);
    setNotes([]);
    setProgress({ done: 0, total: chosen.length });
    update(all => all.map(item => ids.has(item.id) ? { ...item, sending: 'waiting', error: null } : item));

    await forEachOf(chosen, 2, () => stopped.current || signal.aborted, async item => {
      patch(item.id, { sending: 'now' });
      try {
        const { file, name } = await fileToSend(item);
        await addTrack(file, name, { name: toStoredName(item.name), aliases: item.aliases, tags: [...new Set([...item.tags, ...tagsForAll])] }, signal);
        done.add(item.id);
        patch(item.id, { sending: 'added' });
      } catch (error) {
        if (signal.aborted) return;
        const isAnswer = error instanceof ApiError;
        if (isAnswer && error.status === 401) {
          stopped.current = true;
          report(error);
        }
        if (isAnswer && (error.status === 0 || error.status >= 500)) unsure.add(item.id);
        const text = isAnswer ? error.message : 'The cut sound could not be made. Open it with Edit and try again.';
        why.set(item.id, text);
        patch(item.id, { sending: 'no', error: text });
      }
      setProgress({ done: done.size + why.size, total: chosen.length });
    });

    if (signal.aborted) return;
    // Asking again keeps a sound from being sent twice when only the answer got lost.
    const now = await loadTracks();
    if (now) {
      const names = new Set(now.map(track => track.name));
      for (const item of chosen) {
        const name = toStoredName(item.name);
        if (unsure.has(item.id) && names.has(name) && !known.has(name)) {
          done.add(item.id);
          why.delete(item.id);
        }
      }
    }
    setSummary({
      added: chosen.filter(item => done.has(item.id)).map(item => toStoredName(item.name)),
      failed: chosen.filter(item => why.has(item.id)).map(item => ({ name: toStoredName(item.name), why: why.get(item.id)! })),
      isCancelled: done.size + why.size < chosen.length,
    });
    update(all => all.filter(item => !done.has(item.id)).map(item => ({ ...item, sending: 'no' })));
    setProgress(null);
    sending.current = null;
  };

  const cancel = () => {
    stopped.current = true;
    setStopping(true);
  };

  return {
    items, isList, tracks, hasTracks, taken, knownTags, problems, ready, patch, append, addFiles, unpacking, notes, clearNotes: () => setNotes([]),
    remove, removed, putBack, commonTags, setCommonTags, addAll, cancel, isStopping, progress, summary,
  };
}

const problemsOf = (items: Item[], taken: ReadonlySet<string>) => findProblems(items.filter(item => item.sending !== 'added').map(toChecked), taken);
const withoutProblems = (items: Item[], problems: Map<number, Problem[]>) =>
  items.filter(item => !problems.get(item.id)?.some(problem => problem.isBlocking));

/** Names the first few only, because there can be hundreds. */
function listNames(names: string[]): string {
  const shown = names.slice(0, 4).join(', ');
  return names.length > 4 ? `${shown} and ${names.length - 4} more` : shown;
}
