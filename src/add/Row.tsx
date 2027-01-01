import { memo, useId, useState } from 'react';
import { toStoredName } from '../text';
import { Icon } from '../ui/Icon';
import { TagInput } from '../ui/TagInput';
import { untouched } from './edit';
import { toChecked, type Item } from './items';
import { refused, type Problem } from './names';
import { formatTime } from './time';

interface Props {
  item: Item;
  problems: Problem[] | undefined;
  isPlaying: boolean;
  /** Nothing can be changed while the sounds are sent. */
  isLocked: boolean;
  knownTags: string[];
  onPatch: (id: number, change: Partial<Item>) => void;
  onPlay: (id: number) => void;
  onEdit: (id: number) => void;
  onRemove: (id: number) => void;
}

const sameProblems = (a: Problem[] = [], b: Problem[] = []) => a.length === b.length && a.every((problem, i) => problem.text === b[i].text);

/** Draws again only when something in it changed: a list can have hundreds of rows. */
export const Row = memo(function Row({ item, problems = [], isPlaying, isLocked, knownTags, onPatch, onPlay, onEdit, onRemove }: Props) {
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const { name, reading, info, edit, sending, error } = item;
  const label = name.trim() || item.file.name;
  const { seconds, isEdited } = toChecked(item);
  const nameProblem = problems.find(problem => problem.field === 'name');
  const canPlay = reading === 'ready';
  const state = sending === 'now' ? 'Sending' : sending === 'waiting' ? 'Waiting' : sending === 'added' ? 'Added'
    : error ? 'Not added' : reading === 'waiting' ? 'Reading' : isEdited ? 'Edited' : reading === 'ready' ? 'As it is' : '';
  const extras = item.aliases.length + item.tags.length;

  return (
    <li className={`row${sending === 'added' ? ' is-added' : ''}`} aria-label={label}>
      <button type='button' className='button button--icon' disabled={!canPlay} aria-label={`${isPlaying ? 'Stop' : 'Play'} ${label}`} onClick={() => onPlay(item.id)}>
        <Icon name={isPlaying ? 'stop' : 'play'} filled />
      </button>
      <Preview info={info} edit={edit} />
      <input
        className='input row__name' value={name} aria-label={`Name of ${item.file.name}`} autoComplete='off' readOnly={isLocked}
        aria-invalid={nameProblem ? true : undefined} aria-describedby={problems.length > 0 || error ? `${id}-problems` : undefined}
        onChange={event => onPatch(item.id, { name: event.target.value, error: null })}
        onBlur={() => onPatch(item.id, { name: toStoredName(name) })} />
      <span className='row__length'>{seconds !== null ? formatTime(seconds, seconds < 60 ? 1 : 0) : ''}</span>
      <span className={`row__state row__state--${sending}`}>{state}</span>
      <span className='row__buttons'>
        <button type='button' className='button button--quiet' aria-expanded={isOpen} aria-controls={`${id}-extras`} onClick={() => setOpen(!isOpen)}>
          {extras > 0 ? `Tags (${extras})` : 'Tags'}<span className='hidden'> and other names of {label}</span>
        </button>
        <button type='button' className='button' disabled={!canPlay || isLocked} onClick={() => onEdit(item.id)}>Edit<span className='hidden'> {label}</span></button>
        <button type='button' className='button button--quiet button--icon row__remove' disabled={isLocked} aria-label={`Remove ${label}`} title='Remove' onClick={() => onRemove(item.id)}>
          <Icon name='remove' />
        </button>
      </span>
      {(problems.length > 0 || error) && (
        <p id={`${id}-problems`} className='row__problems'>
          {error && <span className='is-blocking'>{error}</span>}
          {problems.map(problem => <span key={problem.text} className={problem.isBlocking ? 'is-blocking' : ''}>{problem.text}</span>)}
        </p>
      )}
      {isOpen && (
        <fieldset id={`${id}-extras`} className='row__extras' disabled={isLocked}>
          <Extras item={item} knownTags={knownTags} onPatch={onPatch} />
        </fieldset>
      )}
    </li>
  );
}, (a, b) => a.item === b.item && a.isPlaying === b.isPlaying && a.isLocked === b.isLocked && a.knownTags === b.knownTags
  && a.onPlay === b.onPlay && a.onEdit === b.onEdit && a.onRemove === b.onRemove && sameProblems(a.problems, b.problems));

function Preview({ info, edit }: Pick<Item, 'info' | 'edit'>) {
  if (!info || info.preview.length === 0) return <span className='row__preview' />;
  const { preview, length } = info;
  const { start, end } = edit ?? untouched(info);
  const toBars = (samples: number) => samples / length * preview.length;
  return (
    <svg className='row__preview' viewBox={`0 0 ${preview.length} 20`} preserveAspectRatio='none' aria-hidden='true'>
      <path d={preview.map((value, i) => `M${i + 0.5} ${10 - Math.max(0.5, value * 9.5)}V${10 + Math.max(0.5, value * 9.5)}`).join('')} />
      {/* What the editor cuts away is darker. */}
      <rect width={toBars(start)} height='20' />
      <rect x={toBars(end)} width={toBars(length - end)} height='20' />
    </svg>
  );
}

export function Extras({ item, knownTags, onPatch }: Pick<Props, 'item' | 'knownTags' | 'onPatch'>) {
  return (
    <>
      <TagInput label='Other names' hint='The sound can also be found and played with these.' values={item.aliases} forbidden={refused}
        onChange={aliases => onPatch(item.id, { aliases, error: null })} />
      <TagInput label='Tags' hint='The first tag decides the group on the board.' values={item.tags} suggestions={knownTags} forbidden={/:/g}
        onChange={tags => onPatch(item.id, { tags })} />
    </>
  );
}
