import { memo } from 'react';
import { Icon } from '../ui/Icon';
import type { Track } from '../types';

interface Props {
  track: Track;
  /** The color of the tag. Without a tag, the pad is neutral. */
  hue: number | null;
  isLit: boolean;
  /** The newest play of this sound on this device, if it is playing. */
  playKey: number | null;
  seconds: number | null;
  /** Where the Tab key enters a group. Inside, the arrow keys move on. */
  isEntry: boolean;
}

/** The clicks are handled by the board: 1,500 pads with their own handlers would be slow. */
export const Pad = memo(function Pad({ track, hue, isLit, playKey, seconds, isEntry }: Props) {
  const style = { '--hue': hue ?? undefined } as React.CSSProperties;
  return (
    <div data-id={track.id} style={style}
      className={`pad${hue === null ? '' : ' pad--tagged'}${isLit ? ' pad--lit' : ''}${playKey === null ? '' : ' pad--playing'}`}>
      {seconds !== null && <span key={playKey} className='pad__progress keeps-moving' style={{ animationDuration: `${seconds}s` }} />}
      <button type='button' className='pad__play' data-action='play' tabIndex={isEntry ? 0 : -1}>
        {track.isFavorite && <><Icon name='star' filled size={13} /><span className='hidden'>Favorite: </span></>}
        <span className='pad__name'>{track.name}</span>
      </button>
      <button type='button' className='pad__more' data-action='menu' tabIndex={-1} aria-haspopup='dialog' aria-label={`More for ${track.name}`}>
        <Icon name='more' size={16} />
      </button>
    </div>
  );
});
