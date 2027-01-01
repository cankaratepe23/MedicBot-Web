import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { playInDiscord } from '../api';
import { useSession, type PlayPlace } from '../session';
import { fold, groupBy, search, tagHue, toSearchEntry } from '../text';
import type { Effect, Track } from '../types';
import { Icon } from '../ui/Icon';
import type { Point } from '../ui/Dialog';
import { Header } from './Header';
import { Pad } from './Pad';
import { DeleteDialog, DetailsDialog } from './TrackDialogs';
import { TrackMenu } from './TrackMenu';
import { useBoard } from './useBoard';
import { useLocalPlayer } from './useLocalPlayer';
import './Board.css';

interface Group {
  id: string;
  title: string;
  tracks: Track[];
  hue: number | null;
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

const hueOf = (track: Track) => track.tags[0] ? tagHue(track.tags[0]) : null;

export function BoardPage() {
  const { place, guildId, refreshBalance, notify, report } = useSession();
  const { tracks, byId, litIds, hasFailed, load, changeTrack, dropTrack, toggleFavorite, recents, frequent } = useBoard();
  const { playing, play: playHere } = useLocalPlayer(useCallback((text: string) => notify(text, 'error'), [notify]));
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Open>(null);
  const [coins, setCoins] = useState<Coin[]>([]);

  const entries = useMemo(() => tracks?.map(toSearchEntry) ?? [], [tracks]);
  const shownQuery = useDeferredValue(query);
  const results = useMemo(() => fold(shownQuery) ? search(entries, shownQuery) : null, [entries, shownQuery]);

  const play = useCallback(async (track: Track, where: PlayPlace = place, effect?: Effect, at?: Point) => {
    if (where === 'here') {
      playHere(track.id);
      return;
    }
    if (!guildId) {
      notify('You share no server with MedicBot. Switch to "This device" to hear sounds.', 'error');
      return;
    }
    try {
      const price = await playInDiscord(guildId, track.id, effect);
      // Asks the bot instead of subtracting: some people play for free, and time in voice earns points.
      refreshBalance();
      if (price && at) {
        const coin = { id: performance.now(), ...at, price };
        setCoins(all => [...all, coin]);
        setTimeout(() => setCoins(all => all.filter(other => other !== coin)), 1100);
      }
    } catch (error) {
      report(error);
    }
  }, [place, guildId, playHere, refreshBalance, notify, report]);

  const onBoardClick = (event: React.MouseEvent) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-action]');
    const track = byId.get(button?.closest<HTMLElement>('.pad')?.dataset.id ?? '');
    if (!button || !track) return;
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
      { id: 'recent', title: 'Just played', tracks: recents, hue: null, limit: 16 },
      { id: 'frequent', title: 'Your most played', tracks: frequent, hue: null, limit: 16 },
      ...[...tagged].sort(([a], [b]) => a.localeCompare(b, 'tr')).map(([tag, ofTag]) => ({ id: `tag-${tag}`, title: tag, tracks: ofTag, hue: tagHue(tag) })),
      { id: 'other', title: tagged.size > 0 ? 'Without a tag' : 'All sounds', tracks: rest, hue: null },
    ];
    return all.filter(group => group.tracks.length > 0 || group.hint);
  }, [tracks, recents, frequent]);
  const tags = useMemo(() => [...new Set(tracks?.flatMap(track => track.tags))].sort((a, b) => a.localeCompare(b, 'tr')), [tracks]);

  const pad = (track: Track) => (
    <Pad key={track.id} track={track} hue={hueOf(track)} isLit={litIds.has(track.id)}
      isPlaying={playing?.id === track.id} seconds={playing?.id === track.id ? playing.seconds : null} />
  );

  const openTrack = open && byId.get(open.id);
  const close = () => setOpen(null);
  return (
    <div className='page'>
      <Header
        query={query}
        onQuery={value => { setQuery(value); window.scrollTo({ top: 0 }); }}
        // Not the deferred results: Enter can come before they are on the screen.
        onPlayFirst={() => { const first = fold(query) && search(entries, query)[0]; if (first) void play(first); }}
        onRandom={() => { if (tracks?.length) void play(tracks[Math.floor(Math.random() * tracks.length)]); }} />

      {!results && tracks && (
        <nav className='groups' aria-label='Groups'>
          {groups.map(group => (
            <a key={group.id} href={`#${encodeURIComponent(group.id)}`} className={group.hue === null ? '' : 'groups__tag'} style={{ '--hue': group.hue } as React.CSSProperties}
              // The address stays clean, so the back button leaves the page instead of scrolling.
              onClick={event => { event.preventDefault(); document.getElementById(group.id)?.scrollIntoView({ behavior: 'smooth' }); }}>
              <span>{group.title}</span> <span className='count'>{group.tracks.length}</span>
            </a>
          ))}
        </nav>
      )}

      <main className={`board${results || !tracks ? ' board--wide' : ''}`} onClick={onBoardClick}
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
            <button type='button' className='button button--main' onClick={() => void load()}>Try again</button>
          </div>
        )}
        {results && (
          <section>
            <h2 role='status'>{results.length === 0 ? `No sound fits "${shownQuery.trim()}"` : `${results.length} ${results.length === 1 ? 'sound' : 'sounds'}`}</h2>
            {results.length === 0
              ? <p className='board__hint'>Try fewer letters, or another word from the name.</p>
              : <div className='pads pads--results'>{results.map(pad)}</div>}
          </section>
        )}
        {!results && tracks && groups.map(group => <GroupSection key={group.id} group={group} pad={pad} />)}
      </main>

      {coins.map(coin => <span key={coin.id} className='spent' style={{ left: coin.x, top: coin.y }} aria-hidden='true'>−{coin.price}<span className='coin' /></span>)}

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

function GroupSection({ group, pad }: { group: Group; pad: (track: Track) => React.ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const isCut = !isOpen && group.limit !== undefined && group.tracks.length > group.limit;
  const shown = isCut ? group.tracks.slice(0, group.limit) : group.tracks;
  const hasLetters = shown.length >= lettersFrom && group.id !== 'recent' && group.id !== 'frequent';
  const letterOf = (track: Track) => {
    const first = track.name.charAt(0).toLocaleUpperCase('tr');
    return /\p{L}/u.test(first) ? first : '#';
  };

  return (
    <section id={group.id} className={group.hue === null ? '' : 'group--tagged'} style={{ '--hue': group.hue } as React.CSSProperties}>
      <h2>{group.title} <span className='count'>{group.tracks.length}</span></h2>
      {group.tracks.length === 0 && <p className='board__hint'>{group.hint}</p>}
      <div className='pads'>
        {!hasLetters ? shown.map(pad) : [...groupBy(shown, letterOf)].map(([letter, tracks]) => (
          <div key={letter} className='pads__letter'>
            <h3 aria-label={letter === '#' ? 'Numbers' : letter}>{letter}</h3>
            {tracks.map(pad)}
          </div>
        ))}
        {isCut && <button type='button' className='pads__all' onClick={() => setOpen(true)}>Show all {group.tracks.length}<Icon name='add' size={14} /></button>}
      </div>
    </section>
  );
}
