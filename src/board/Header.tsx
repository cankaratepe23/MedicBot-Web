import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useSession, type PlayPlace } from '../session';
import { Icon } from '../ui/Icon';

interface Props {
  query: string;
  onQuery: (query: string) => void;
  onPlayFirst: () => void;
  onRandom: () => void;
}

export function Header({ query, onQuery, onPlayFirst, onRandom }: Props) {
  const { me, balance } = useSession();
  const input = useRef<HTMLInputElement>(null);

  // Typing anywhere starts a search, so nobody has to aim for the field first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable], dialog');
      if (isTyping || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      if (event.key === '/' || (event.key.length === 1 && event.key !== ' ')) {
        if (event.key === '/') event.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <header className='header'>
      <h1 className='header__name'>MedicBot</h1>
      <form className='search' role='search' onSubmit={event => { event.preventDefault(); onPlayFirst(); }}>
        <Icon name='search' />
        <input
          ref={input}
          className='input'
          type='search'
          value={query}
          enterKeyHint='go'
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          aria-label='Search sounds'
          placeholder='Search sounds'
          onChange={event => onQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Escape') onQuery('');
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              document.querySelector<HTMLElement>('.board .pad__play')?.focus();
            }
          }} />
        {query && <button type='button' className='search__clear' aria-label='Clear the search' onClick={() => { onQuery(''); input.current?.focus(); }}><Icon name='close' /></button>}
      </form>
      <button type='button' className='button button--icon' aria-label='Play a random sound' title='Play a random sound' onClick={onRandom}><Icon name='dice' /></button>
      <PlaceSwitch />
      <div className='header__end'>
        {balance !== null && <span className='balance' title='Your points'><span className='hidden'>Your points: </span>{balance.toLocaleString('en')}<span className='coin' aria-hidden='true' /></span>}
        <Link className='button button--icon button--quiet' to='/links' aria-label='Your share links' title='Your share links'><Icon name='link' /></Link>
        {me?.canAdd && <Link className='button button--main header__add' to='/add'><Icon name='add' /><span>Add sounds</span></Link>}
      </div>
    </header>
  );
}

/** Where a tap plays the sound. On phones, this is a bar at the bottom. */
function PlaceSwitch() {
  const { me, place, setPlace, guildId, setGuildId } = useSession();
  const guilds = me?.guilds ?? [];
  const option = (value: PlayPlace, text: string) => (
    <label className='place__option'>
      <input type='radio' name='place' className='hidden' checked={place === value} onChange={() => setPlace(value)} />
      <span>{text}</span>
    </label>
  );

  if (me && guilds.length === 0) return <p className='place place--only'>Sounds play on this device</p>;
  return (
    <div className='place'>
      <fieldset>
        <legend className='hidden'>Play sounds in</legend>
        {option('discord', 'Discord')}
        {option('here', 'This device')}
      </fieldset>
      {place === 'discord' && guilds.length > 0 && (
        <select className='input place__guild' aria-label='Server' value={guildId ?? ''} onChange={event => setGuildId(event.target.value)}>
          {guilds.map(guild => <option key={guild.id} value={guild.id}>{guild.name}</option>)}
        </select>
      )}
    </div>
  );
}
