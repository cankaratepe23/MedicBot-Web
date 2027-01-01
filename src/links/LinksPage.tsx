import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getShares, removeShare } from '../api';
import { useSession } from '../session';
import type { Share } from '../types';
import { Icon } from '../ui/Icon';
import './Links.css';

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

export function LinksPage() {
  const { report, notify } = useSession();
  const [shares, setShares] = useState<Share[] | null>(null);
  const [hasFailed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<string[]>([]);

  const load = useCallback(() => {
    setFailed(false);
    getShares().then(setShares).catch(error => { setFailed(true); report(error); });
  }, [report]);
  useEffect(load, [load]);

  const copy = (url: string) => navigator.clipboard.writeText(url).then(() => notify('Link copied.'), () => notify(`Your link: ${url}`));
  const remove = async (share: Share) => {
    setRemoving(codes => [...codes, share.code]);
    try {
      await removeShare(share.code);
      setShares(all => all?.filter(other => other.code !== share.code) ?? null);
      notify(`The link to "${share.trackName}" is switched off.`);
    } catch (error) {
      report(error);
    }
    setRemoving(codes => codes.filter(code => code !== share.code));
  };

  return (
    <main className='links'>
      <Link className='button button--quiet links__back' to='/'><Icon name='back' />Soundboard</Link>
      <h1>Your share links</h1>
      <p>Anyone who has one of these links can play and download that sound, without an account. You can switch off a link at any time.</p>
      {!shares && !hasFailed && <p role='status'>Loading your links…</p>}
      {!shares && hasFailed && (
        <div className='links__failed'>
          <p>Your links could not be loaded.</p>
          <button type='button' className='button button--main' onClick={load}>Try again</button>
        </div>
      )}
      {shares?.length === 0 && <p>You have no links yet. Choose "Copy a share link" in the menu of a sound.</p>}
      <ul>
        {shares?.map(share => (
          <li key={share.code}>
            <div>
              <a href={share.url} target='_blank' rel='noreferrer'>{share.trackName}</a>
              <span className='links__date'>Since {date.format(new Date(share.createdAt))}</span>
            </div>
            <button type='button' className='button' onClick={() => void copy(share.url)}>Copy<span className='hidden'> the link to {share.trackName}</span></button>
            <button type='button' className='button' disabled={removing.includes(share.code)} onClick={() => void remove(share)}>Switch off<span className='hidden'> the link to {share.trackName}</span></button>
          </li>
        ))}
      </ul>
    </main>
  );
}
