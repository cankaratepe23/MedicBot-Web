import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '../types';

const calmMilliseconds = 3000;

/** Keeps the order while somebody is using the list, so that the sound under the finger or the mouse stays the same one. */
export function useCalmList(tracks: Track[]) {
  const [held, setHeld] = useState<string[] | null>(null);
  const timer = useRef(0);
  const latest = useRef(tracks);
  latest.current = tracks;
  useEffect(() => () => clearTimeout(timer.current), []);

  const [hold] = useState(() => () => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setHeld(null), calmMilliseconds);
    setHeld(ids => ids ?? latest.current.map(track => track.id));
  });
  const shown = useMemo(() => {
    if (!held) return tracks;
    const byId = new Map(tracks.map(track => [track.id, track]));
    return held.flatMap(id => byId.get(id) ?? []);
  }, [held, tracks]);
  return [shown, { onPointerMove: hold, onPointerDown: hold, onFocus: hold, onKeyDown: hold, onScroll: hold }] as const;
}
