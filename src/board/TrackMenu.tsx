import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSoundFile, share } from '../api';
import { useSession } from '../session';
import { Dialog, type Point } from '../ui/Dialog';
import { Icon, type IconName } from '../ui/Icon';
import type { Effect, Track } from '../types';

const effects: [Effect, string][] = [
  ['nightcore', 'Nightcore'], ['slow', 'Slow'], ['fast', 'Fast'], ['deep', 'Deep'], ['bass', 'Bass'], ['loud', 'Loud'],
];

const canSendFiles = () => {
  try { return navigator.canShare?.({ files: [new File(['x'], 'sound.m4a', { type: 'audio/mp4' })] }) ?? false; } catch { return false; }
};

/**
 * Safari only allows copying during a tap, and the link comes a moment later. So it gets a promise of the text.
 * Older browsers do not know that.
 */
async function copyLink(link: Promise<string>) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': link.then(text => new Blob([text], { type: 'text/plain' })) })]);
  } catch {
    await navigator.clipboard.writeText(await link);
  }
}

interface Props {
  track: Track;
  /** Where it was opened. */
  at?: Point;
  onClose: () => void;
  onPlay: (track: Track, where: 'discord' | 'here', effect?: Effect) => void;
  onToggleFavorite: (track: Track) => void;
  onEdit: (track: Track) => void;
  onDelete: (track: Track) => void;
}

export function TrackMenu({ track, at, onClose, onPlay, onToggleFavorite, onEdit, onDelete }: Props) {
  const { me, guildId, place, notify, report } = useSession();
  const [file, setFile] = useState<File | null>(null);
  const [canSend] = useState(canSendFiles);

  // Loaded now, because the browser only shows its share window right after a tap.
  useEffect(() => {
    if (!canSend) return;
    let isOver = false;
    getSoundFile(track).then(loaded => { if (!isOver) setFile(loaded); }).catch(() => undefined);
    return () => { isOver = true; };
  }, [canSend, track]);

  const item = (icon: IconName, text: string, run: () => void, extra = {}) => (
    <button type='button' className='menu__item' onClick={() => { onClose(); run(); }} {...extra}><Icon name={icon} />{text}</button>
  );

  const copy = async () => {
    const link = share(track.id).then(result => result.url);
    try {
      await copyLink(link);
      notify('Link copied. Anyone who has it can play this sound.');
    } catch {
      // The link was made, but the browser does not allow copying.
      link.then(url => notify(`Your link: ${url}`)).catch(report);
    }
  };

  // Not a plain link: from another address the browser would open an error as a page, in place of the soundboard.
  const download = async () => {
    try {
      const sound = file ?? await getSoundFile(track);
      const url = URL.createObjectURL(sound);
      Object.assign(document.createElement('a'), { href: url, download: sound.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      report(error);
    }
  };

  const send = () => navigator.share({ files: [file!] }).catch((error: DOMException) => {
    if (error.name !== 'AbortError') notify("This device can't send the file. Download it instead.", 'error');
  });

  return (
    <Dialog label={`More for ${track.name}`} className='menu' at={at} onClose={onClose}>
      <div>
        <h2>{track.name}</h2>
        <div className='menu__items'>
          {item('star', track.isFavorite ? 'Remove from favorites' : 'Add to favorites', () => onToggleFavorite(track))}
          {place === 'discord'
            ? item('play', 'Play on this device', () => onPlay(track, 'here'))
            : guildId && item('play', 'Play in Discord', () => onPlay(track, 'discord'))}
          {item('link', 'Copy a share link', copy)}
          {canSend && item('send', file ? 'Send the sound' : 'Send the sound (loading)', send, { disabled: !file })}
          {item('download', 'Download', download)}
          {me?.canAdd && <Link className='menu__item' to={`/add?from=${track.id}`}><Icon name='add' />Make a new version</Link>}
          {track.canEdit && item('edit', 'Change name and tags', () => onEdit(track))}
          {track.canDelete && item('remove', 'Delete', () => onDelete(track))}
        </div>
        {guildId && (
          <div className='field'>
            <span className='label' id='effects'>Play in Discord with an effect</span>
            <div className='menu__effects' role='group' aria-labelledby='effects'>
              {effects.map(([effect, name]) => (
                <button key={effect} type='button' className='button' onClick={() => { onClose(); onPlay(track, 'discord', effect); }}>{name}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
