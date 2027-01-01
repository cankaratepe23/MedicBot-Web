import { useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';
import { getSound, playInDiscord } from '../api';
import { useSession, type PlayPlace } from '../session';
import { groupBy, search, tagHue, toSearchEntry } from '../text';
import type { Effect, Track } from '../types';
import type { Point } from '../ui/Dialog';
import { Header } from './Header';
import { Pad } from './Pad';
import { DeleteDialog, DetailsDialog } from './TrackDialogs';
import { TrackMenu } from './TrackMenu';
import { movePadFocus, onPadFocus } from './padKeys';
import { useBoard } from './useBoard';
import { useCalmList } from './useCalmList';
import { useLocalPlayer } from './useLocalPlayer';
import './Board.css';

interface Group {
  id: string;
  title: string;
  tracks: Track[];
  hue: number | null;
  /** One row that does not change its height, because new sounds come in all the time. */
  isRow?: boolean;
  /** Show only so many until the rest is asked for. */
  limit?: number;
  /** Shown when the group has no sounds. Other empty groups are left out. */
  hint?: string;
}

interface Coin extends Point {
  id: number;
  price: number;
}

type Open = { kind: 'menu' | 'edit' | 'delete'; id: string; at?: Point } | null;

/** The second click of a double click on a menu must not reach the pad behind it. */
const doubleClickMilliseconds = 500;

const hueOf = (track: Track) => track.tags[0] ? tagHue(track.tags[0]) : null;

export function BoardPage() {
  const { me, place, guildId, refreshBalance, refreshMe, notify, report } = useSession();
  const { tracks, byId, litIds, hasFailed, load, changeTrack, dropTrack, toggleFavorite, recents, frequent } = useBoard();
  const { playing, play: playHere, stop } = useLocalPlayer(useCallback((id: string) => {
    // The browser does not say why. Asking once more tells a missing login from a file that it does not know.
    getSound(id).then(() => notify("This sound can't be played on this device.", 'error')).catch(report);
  }, [notify, report]));
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [coins, setCoins] = useState<Coin[]>([]);
  const closedAt = useRef(0);

  const entries = useMemo(() => tracks?.map(toSearchEntry) ?? [], [tracks]);
  const shownQuery = useDeferredValue(query);
  const results = useMemo(() => shownQuery.trim() ? search(entries, shownQuery) : null, [entries, shownQuery]);

  const play = useCallback(async (track: Track, where: PlayPlace = place, effect?: Effect, at?: Point) => {
    if (where === 'here') {
      playHere(track.id);
      return;
    }
    if (!guildId) {
      // With no common server, the place is this device. So MedicBot has not answered yet.
      notify(me ? 'You share no server with MedicBot.' : "MedicBot hasn't said yet which servers you are in. Try again in a moment.", 'error');
      refreshMe();
      return;
    }
    try {
      const price = await playInDiscord(guildId, track.id, effect);
      // Asks the bot instead of subtracting: some people play for free, and time in voice earns points.
      refreshBalance();
      if (price) {
        const box = document.querySelector('.balance')?.getBoundingClientRect();
        const coin = { id: performance.now(), price, ...(at ?? { x: box ? box.left + box.width / 2 : 0, y: box?.bottom ?? 0 }) };
        setCoins(all => [...all, coin]);
        setTimeout(() => setCoins(all => all.filter(other => other !== coin)), 1100);
      }
    } catch (error) {
      report(error);
    }
  }, [me, place, guildId, playHere, refreshBalance, refreshMe, notify, report]);

  const onBoardClick = (event: React.MouseEvent) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-action]');
    const track = byId.get(button?.closest<HTMLElement>('.pad')?.dataset.id ?? '');
    if (!button || !track) return;
    if (event.detail > 1 && performance.now() - closedAt.current < doubleClickMilliseconds) return;
    // A key press has no position.
    const box = button.getBoundingClientRect();
    const at = event.detail === 0 ? { x: box.left + box.width / 2, y: box.top } : { x: event.clientX, y: event.clientY };
    if (button.dataset.action === 'menu') setOpen({ kind: 'menu', id: track.id, at });
    else void play(track, place, undefined, at);
  };

  const groups = useMemo(() => {
    const tagged = groupBy(tracks ?? [], track => track.tags[0] ?? '');
    const rest = tagged.get('') ?? [];
    tagged.delete('');
    const all: Group[] = [
      { id: 'favorites', title: 'Favorites', tracks: (tracks ?? []).filter(track => track.isFavorite), hue: null, hint: 'Choose "Add to favorites" in the menu of a sound to keep it here.' },
      { id: 'recent', title: 'Just played', tracks: recents, hue: null, limit: 16, isRow: true },
      { id: 'frequent', title: 'Your most played', tracks: frequent, hue: null, limit: 16 },
      ...[...tagged].sort(([a], [b]) => a.localeCompare(b, 'tr')).map(([tag, ofTag]) => ({ id: `tag-${tag}`, title: tag, tracks: ofTag, hue: tagHue(tag) })),
      { id: 'other', title: tagged.size > 0 ? 'Without a tag' : 'All sounds', tracks: rest, hue: null },
    ];
    return all.filter(group => group.tracks.length > 0 || group.hint);
  }, [tracks, recents, frequent]);
  const tags = useMemo(() => [...new Set(tracks?.flatMap(track => track.tags))].sort((a, b) => a.localeCompare(b, 'tr')), [tracks]);

  const pad = (track: Track, index: number) => {
    const play = playing.filter(other => other.id === track.id).at(-1);
    return <Pad key={track.id} track={track} hue={hueOf(track)} isLit={litIds.has(track.id)} isEntry={index === 0}
      playKey={play?.key ?? null} seconds={play?.seconds ?? null} />;
  };

  const openTrack = open && byId.get(open.id);
  // Only what was open when this was drawn: a slow save must not close what was opened after it.
  const close = () => {
    closedAt.current = performance.now();
    setOpen(now => now === open ? null : now);
  };
  const goTo = (id: string) => {
    const isCalm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const section = document.getElementById(id);
    section?.scrollIntoView({ behavior: isCalm ? 'auto' : 'smooth' });
    // The next Tab goes to the first sound of the group.
    section?.querySelector('h2')?.focus({ preventScroll: true });
  };
  const resultText = !results ? '' : results.length === 0 ? `No sound fits "${shownQuery.trim()}"` : `${results.length} ${results.length === 1 ? 'sound' : 'sounds'}`;
  return (
    <div className='page'>
      <Header
        query={query}
        onQuery={value => { setQuery(value); window.scrollTo({ top: 0 }); }}
        // Not the deferred results: Enter can come before they are on the screen.
        onPlayFirst={() => { const first = query.trim() && search(entries, query)[0]; if (first) void play(first); }}
        onRandom={() => {
          const track = tracks?.[Math.floor(Math.random() * tracks.length)];
          if (!track) return;
          // On this device, the name is next to the stop button.
          if (place === 'discord') notify(`Random: "${track.name}"`);
          void play(track);
        }}
        playingHere={playing.flatMap(({ id }) => byId.get(id)?.name ?? [])}
        onStop={stop} />
      <p className='hidden' role='status'>{resultText}</p>

      {!results && tracks && (
        <nav className='groups' aria-label='Groups'>
          {groups.map(group => (
            <a key={group.id} href={`#${encodeURIComponent(group.id)}`} className={group.hue === null ? '' : 'groups__tag'} style={{ '--hue': group.hue } as React.CSSProperties}
              // The address stays clean, so the back button leaves the page instead of scrolling.
              onClick={event => { event.preventDefault(); goTo(group.id); }}>
              <span>{group.title}</span> <span className='count'>{group.tracks.length}</span>
            </a>
          ))}
        </nav>
      )}

      <main className={`board${results || !tracks ? ' board--wide' : ''}`} onClick={onBoardClick} onKeyDown={movePadFocus} onFocus={onPadFocus}
        onContextMenu={event => {
          const id = (event.target as Element).closest<HTMLElement>('.pad')?.dataset.id;
          if (!id) return;
          event.preventDefault();
          setOpen({ kind: 'menu', id, at: { x: event.clientX, y: event.clientY } });
        }}>
        {!tracks && !hasFailed && <p className='board__state' role='status'>Loading the sounds…</p>}
        {!tracks && hasFailed && (
          <div className='board__state'>
            <p>The sounds could not be loaded.</p>
            <button type='button' className='button button--main' onClick={() => { void load(); refreshMe(); }}>Try again</button>
          </div>
        )}
        {results && (
          <section>
            <h2>{resultText}</h2>
            {results.length === 0
              ? <p className='board__hint'>Try fewer letters, or another word from the name.</p>
              : <div className='pads pads--results'>{results.map(pad)}</div>}
          </section>
        )}
        {!results && tracks && groups.map(group => <GroupSection key={group.id} group={group} pad={pad} />)}
      </main>

      {coins.map(coin => <span key={coin.id} className={`spent${coin.y < 170 ? ' spent--down' : ''}`} style={{ left: coin.x, top: coin.y }} aria-hidden='true'>−{coin.price}<span className='coin' /></span>)}

      {open?.kind === 'menu' && openTrack && (
        <TrackMenu track={openTrack} at={open.at} onClose={close} onPlay={(track, where, effect) => void play(track, where, effect)}
          onToggleFavorite={track => void toggleFavorite(track)}
          onEdit={track => setOpen({ kind: 'edit', id: track.id })} onDelete={track => setOpen({ kind: 'delete', id: track.id })} />
      )}
      {open?.kind === 'edit' && openTrack && (
        <DetailsDialog track={openTrack} tags={tags} onClose={close} onSaved={({ name, aliases, tags }) => changeTrack(openTrack.id, { name, aliases, tags })} />
      )}
      {open?.kind === 'delete' && openTrack && <DeleteDialog track={openTrack} onClose={close} onDeleted={track => dropTrack(track.id)} />}
    </div>
  );
}

/** Long lists get letters in between, to find a name by scrolling. */
const lettersFrom = 80;

function GroupSection({ group, pad }: { group: Group; pad: (track: Track, index: number) => React.ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [tracks, calm] = useCalmList(group.tracks);
  const isCut = !isOpen && group.limit !== undefined && (group.isRow || tracks.length > group.limit);
  const shown = isCut ? tracks.slice(0, group.limit) : tracks;
  const hasLetters = shown.length >= lettersFrom && group.id !== 'recent' && group.id !== 'frequent';
  const letterOf = (track: Track) => {
    const first = track.name.charAt(0).toLocaleUpperCase('tr');
    return /\p{L}/u.test(first) ? first : '#';
  };

  const shownLetter = shown[0] && letterOf(shown[0]);

  return (
    <section id={group.id} className={group.hue === null ? '' : 'group--tagged'} style={{ '--hue': group.hue } as React.CSSProperties}>
      <div className='group__head'>
        <h2 tabIndex={-1}>{group.title} <span className='count'>{group.tracks.length}</span></h2>
        {isCut && tracks.length > group.limit! && <button type='button' className='button button--quiet' onClick={() => setOpen(true)}>Show all<span className='hidden'> in {group.title}</span></button>}
      </div>
      {group.tracks.length === 0 && <p className='board__hint'>{group.hint}</p>}
      <div className={`pads${isCut && group.isRow ? ' pads--row' : ''}`} {...(group.isRow ? calm : {})}>
        {!hasLetters ? shown.map(pad) : [...groupBy(shown, letterOf)].map(([letter, tracks]) => (
          <div key={letter} className='pads__letter'>
            <h3 aria-label={letter === '#' ? 'Numbers' : letter}>{letter}</h3>
            {tracks.map((track, index) => pad(track, letter === shownLetter ? index : -1))}
          </div>
        ))}
      </div>
    </section>
  );
}
