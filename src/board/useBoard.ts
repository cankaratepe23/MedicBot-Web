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
  const { report } = useSession();
  const [tracks, setTracks] = useState<Track[] | null>(null);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [frequentIds, setFrequentIds] = useState<string[]>([]);
  const [litIds, setLitIds] = useState<ReadonlySet<string>>(new Set());
  const [hasFailed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setFailed(false);
      setTracks((await getTracks()).sort(byName));
    } catch (error) {
      setFailed(true);
      report(error);
      return;
    }
    // The board is usable without these two.
    getRecents().then(recents => setRecentIds(recents.map(track => track.id))).catch(() => undefined);
    getFrequent().then(frequent => setFrequentIds(frequent.map(track => track.id))).catch(() => undefined);
  }, [report]);

  useEffect(() => { void load(); }, [load]);

  const lightUp = useCallback((id: string) => {
    setLitIds(ids => new Set(ids).add(id));
    setTimeout(() => setLitIds(ids => {
      const left = new Set(ids);
      left.delete(id);
      return left;
    }), litMilliseconds);
  }, []);

  // In a ref, so that a new function does not close and open the connection.
  const live = useRef({ load, lightUp });
  live.current = { load, lightUp };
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
    connection.onreconnected(loadSoon);

    let isOver = false;
    let again = 0;
    // Reconnecting only works after the first connection.
    const start = () => connection.start().catch(() => { if (!isOver) again = window.setTimeout(start, 10_000); });
    void start();
    return () => {
      isOver = true;
      clearTimeout(again);
      clearTimeout(reload);
      void connection.stop();
    };
  }, []);

  const changeTrack = useCallback((id: string, change: Partial<Track>) =>
    setTracks(all => all?.map(track => track.id === id ? { ...track, ...change } : track).sort(byName) ?? null), []);
  const dropTrack = useCallback((id: string) => setTracks(all => all?.filter(track => track.id !== id) ?? null), []);

  const toggleFavorite = useCallback(async (track: Track) => {
    const isFavorite = !track.isFavorite;
    changeTrack(track.id, { isFavorite });
    try {
      await setFavorite(track.id, isFavorite);
    } catch (error) {
      changeTrack(track.id, { isFavorite: !isFavorite });
      report(error);
    }
  }, [changeTrack, report]);

  const byId = useMemo(() => new Map(tracks?.map(track => [track.id, track])), [tracks]);
  const pick = (ids: string[]) => ids.flatMap(id => byId.get(id) ?? []);
  return {
    tracks, byId, litIds, hasFailed, load, changeTrack, dropTrack, toggleFavorite,
    recents: useMemo(() => pick(recentIds), [recentIds, byId]),
    frequent: useMemo(() => pick(frequentIds), [frequentIds, byId]),
  };
}
