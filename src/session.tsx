import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, getBalance, getMe } from './api';
import type { Me } from './types';

export type PlayPlace = 'discord' | 'here';

interface Notice {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

interface Session {
  /** Null until MedicBot has answered. */
  me: Me | null;
  /** The login is missing or too old. */
  isLoggedOut: boolean;
  balance: number | null;
  refreshBalance: () => void;
  /** Asks again who you are and where: after MedicBot was away, or when it did not answer the first time. */
  refreshMe: () => void;
  /** Without a common server, sounds can only play on this device. */
  place: PlayPlace;
  setPlace: (place: PlayPlace) => void;
  guildId: string | null;
  setGuildId: (id: string) => void;
  notices: Notice[];
  notify: (text: string, kind?: Notice['kind']) => void;
  dismiss: (id: number) => void;
  /** Shows what went wrong, or the login when that is missing. */
  report: (error: unknown) => void;
}

const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}

/** Remembered in this browser. Private windows can refuse that, and then it only lasts until the page is closed. */
function useStored(key: string, initial: string) {
  const [value, setValue] = useState(() => {
    try { return localStorage.getItem(key) ?? initial; } catch { return initial; }
  });
  const store = useCallback((next: string) => {
    setValue(next);
    try { localStorage.setItem(key, next); } catch { /* Not remembered. */ }
  }, [key]);
  return [value, store] as const;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [isLoggedOut, setLoggedOut] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [place, setPlace] = useStored('place', 'discord');
  const [storedGuild, setGuildId] = useStored('guild', '');
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setNotices(all => all.filter(notice => notice.id !== id)), []);
  const notify = useCallback((text: string, kind: Notice['kind'] = 'info') => {
    const id = nextId.current++;
    // The same message again replaces the old one, so a fast clicker does not fill the screen.
    setNotices(all => [...all.filter(notice => notice.text !== text), { id, text, kind }].slice(-3));
    setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4000);
  }, [dismiss]);
  const report = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      setLoggedOut(true);
    } else if (!(error instanceof DOMException && error.name === 'AbortError')) {
      notify(error instanceof Error ? error.message : String(error), 'error');
    }
  }, [notify]);

  const refreshBalance = useCallback(() => {
    // When this fails, the last known balance stays.
    getBalance().then(setBalance).catch(() => undefined);
  }, []);

  const refreshMe = useCallback(() => {
    getMe().then(setMe).catch(report);
    refreshBalance();
  }, [report, refreshBalance]);

  useEffect(refreshMe, [refreshMe]);

  // The server where you are in voice now wins over the one you used last time.
  const guilds = me?.guilds ?? [];
  const guild = guilds.find(g => g.id === storedGuild && g.isInVoice) ?? guilds.find(g => g.isInVoice)
    ?? guilds.find(g => g.id === storedGuild) ?? guilds[0];
  const [chosenGuild, setChosenGuild] = useState<string | null>(null);
  const guildId = (guilds.some(g => g.id === chosenGuild) ? chosenGuild : guild?.id) ?? null;
  const playPlace: PlayPlace = place === 'here' || (me && guilds.length === 0) ? 'here' : 'discord';
  const chooseGuild = useCallback((id: string) => {
    setChosenGuild(id);
    setGuildId(id);
  }, [setGuildId]);

  const session = useMemo<Session>(() => ({
    me, isLoggedOut, balance, refreshBalance, refreshMe, place: playPlace, setPlace, guildId,
    setGuildId: chooseGuild, notices, notify, dismiss, report,
  }), [me, isLoggedOut, balance, refreshBalance, refreshMe, playPlace, setPlace, guildId, chooseGuild, notices, notify, dismiss, report]);

  return <SessionContext value={session}>{children}</SessionContext>;
}
