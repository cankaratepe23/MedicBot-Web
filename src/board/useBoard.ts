import { HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiUrl, getFrequent, getRecents, getTracks, setFavorite } from '../api';
import { useSession } from '../session';
import { byName } from '../text';
import type { Track } from '../types';

/** How long a pad stays lit after someone played it in Discord. */
const litMilliseconds = 2500;
const recentCount = 50;

/** All sounds, and what happens to them while the page is open. */
export function useBoard() {
  const { report, refreshMe } = useSession();
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [frequentIds, setFrequentIds] = useState<string[]>([]);
  const [litIds, setLitIds] = useState<ReadonlySet<string>>(new Set());
  const [hasFailed, setFailed] = useState(false);

  // Answers can arrive late or in another order. Only the newest list counts, and it must not undo what was changed meanwhile.
  const newestLoad = useRef(0);
  const changes = useRef(0);
  const favorites = useRef(new Map<string, { wanted: boolean; saved: boolean }>());

  const load = useCallback(async () => {
    const number = ++newestLoad.current;
    try {
      setFailed(false);
      let before: number;
      let all: Track[];
      do {
        before = changes.current;
        all = await getTracks();
        if (number !== newestLoad.current) return;
      } while (before !== changes.current);
      setTracks(all.map(track => {
        const favorite = favorites.current.get(track.id);
        return favorite ? { ...track, isFavorite: favorite.wanted } : track;
      }).sort(byName));
    } catch (error) {
      if (number !== newestLoad.current) return;
      setFailed(true);
      report(error);
      return;
    }
    // The board is usable without these two.
    getRecents().then(recents => setRecentIds(recents.map(track => track.id))).catch(() => undefined);
    getFrequent().then(frequent => setFrequentIds(frequent.map(track => track.id))).catch(() => undefined);
  }, [report]);

  useEffect(() => { void load(); }, [load]);

  const lights = useRef(new Map<string, number>());
  const lightUp = useCallback((id: string) => {
    clearTimeout(lights.current.get(id));
    setLitIds(ids => new Set(ids).add(id));
    lights.current.set(id, window.setTimeout(() => setLitIds(ids => {
      const left = new Set(ids);
      left.delete(id);
      return left;
    }), litMilliseconds));
  }, []);

  // In a ref, so that a new function does not close and open the connection.
  const live = useRef({ load, lightUp, refreshMe, isEmpty: true });
  live.current = { load, lightUp, refreshMe, isEmpty: !tracks };
  useEffect(() => {
    const connection = new HubConnectionBuilder()
      .withUrl(apiUrl + 'PlaybackHub')
      .configureLogging(LogLevel.None)
      // The bot is away for half a minute at each update. Never give up, or the page stays without live updates.
      .withAutomaticReconnect({ nextRetryDelayInMilliseconds: retry => Math.min(1000 * 2 ** retry.previousRetryCount, 30_000) })
      .build();
    connection.on('ReceiveRecentPlay', (id: string) => {
      live.current.lightUp(id);
      setRecentIds(ids => [id, ...ids.filter(other => other !== id)].slice(0, recentCount));
    });
    let reload = 0;
    const loadSoon = () => {
      clearTimeout(reload);
      reload = window.setTimeout(() => void live.current.load(), 500);
    };
    connection.on('ReceiveTracksChanged', loadSoon);
    connection.onreconnected(() => { loadSoon(); live.current.refreshMe(); });

    let isOver = false;
    let again = 0;
    // Reconnecting only works after the first connection.
    let isFirst = true;
    const start = () => connection.start().then(() => {
      // MedicBot is back after the page could not be filled.
      if (!isFirst && live.current.isEmpty) { loadSoon(); live.current.refreshMe(); }
    }, () => {
      isFirst = false;
      if (!isOver) again = window.setTimeout(start, 10_000);
    });
    void start();
    return () => {
      isOver = true;
      clearTimeout(again);
      clearTimeout(reload);
      void connection.stop();
    };
  }, []);

  const changeTrack = useCallback((id: string, change: Partial<Track>) => {
    changes.current++;
    setTracks(all => all?.map(track => track.id === id ? { ...track, ...change } : track).sort(byName) ?? null);
  }, []);
  const dropTrack = useCallback((id: string) => {
    changes.current++;
    setTracks(all => all?.filter(track => track.id !== id) ?? null);
  }, []);

  const toggleFavorite = useCallback(async (track: Track) => {
    const running = favorites.current.get(track.id);
    const favorite = running ?? { wanted: track.isFavorite, saved: track.isFavorite };
    favorite.wanted = !favorite.wanted;
    changeTrack(track.id, { isFavorite: favorite.wanted });
    if (running) return;

    // One request at a time for each sound, so that the last click wins.
    favorites.current.set(track.id, favorite);
    while (favorite.wanted !== favorite.saved) {
      const next = favorite.wanted;
      try {
        await setFavorite(track.id, next);
        favorite.saved = next;
      } catch (error) {
        favorite.wanted = favorite.saved;
        report(error);
      }
    }
    favorites.current.delete(track.id);
    changeTrack(track.id, { isFavorite: favorite.saved });
  }, [changeTrack, report]);

  const byId = useMemo(() => new Map(tracks?.map(track => [track.id, track])), [tracks]);
  const pick = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? []);
  return {
    tracks, byId, litIds, hasFailed, load, changeTrack, dropTrack, toggleFavorite,
    recents: useMemo(() => pick(recentIds), [recentIds, byId]),
    frequent: useMemo(() => pick(frequentIds), [frequentIds, byId]),
  };
}
