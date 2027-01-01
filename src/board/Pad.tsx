import { memo } from 'react';
import { Icon } from '../ui/Icon';
import type { Track } from '../types';

interface Props {
  track: Track;
  /** The color of the tag. Without a tag, the pad is neutral. */
  hue: number | null;
  isLit: boolean;
  isPlaying: boolean;
  seconds: number | null;
}

/** The clicks are handled by the board: 1,500 pads with their own handlers would be slow. */
export const Pad = memo(function Pad({ track, hue, isLit, isPlaying, seconds }: Props) {
  const style = { '--hue': hue ?? undefined, '--seconds': seconds ? `${seconds}s` : undefined } as React.CSSProperties;
  return (
    <div data-id={track.id} style={style}
      className={`pad${hue === null ? '' : ' pad--tagged'}${isLit ? ' pad--lit' : ''}${isPlaying ? ' pad--playing' : ''}${seconds ? ' pad--timed' : ''}`}>
      <button type='button' className='pad__play' data-action='play' aria-pressed={isPlaying || undefined}>
        {track.isFavorite && <><Icon name='star' filled size={13} /><span className='hidden'>Favorite: </span></>}
        <span className='pad__name'>{track.name}</span>
      </button>
      <button type='button' className='pad__more' data-action='menu' aria-haspopup='dialog' aria-label={`More for ${track.name}`}>
        <Icon name='more' size={16} />
      </button>
    </div>
  );
});
