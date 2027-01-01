import { useState } from 'react';
import { ApiError, deleteTrack, saveDetails } from '../api';
import { useSession } from '../session';
import { toStoredName } from '../text';
import { Dialog } from '../ui/Dialog';
import { TagInput } from '../ui/TagInput';
import { useIsHere } from '../ui/useIsHere';
import type { Track } from '../types';

interface DetailsProps {
  track: Track;
  tags: string[];
  onClose: () => void;
  onSaved: (track: Track) => void;
}

export function DetailsDialog({ track, tags: allTags, onClose, onSaved }: DetailsProps) {
  const { me, report, notify } = useSession();
  const isHere = useIsHere();
  const [name, setName] = useState(track.name);
  const [aliases, setAliases] = useState(track.aliases);
  const [tags, setTags] = useState(track.tags);
  const [isGlobal, setGlobal] = useState(track.isGlobal ?? false);
  const [problem, setProblem] = useState('');
  const [isSaving, setSaving] = useState(false);

  const isChanged = name !== track.name || aliases !== track.aliases || tags !== track.tags || isGlobal !== (track.isGlobal ?? false);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setProblem('');
    setSaving(true);
    try {
      onSaved(await saveDetails(track.id, { name: toStoredName(name), aliases, tags, ...(me?.isOwner && { isGlobal }) }));
      notify('Saved.');
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401 && isHere.current) setProblem(error.message);
      else report(error);
      setSaving(false);
    }
  };

  return (
    <Dialog label='Change name and tags' keepOpen={isChanged} onClose={onClose}>
      <form onSubmit={save}>
        <h2>Change name and tags</h2>
        <div className='field'>
          <label htmlFor='track-name'>Name</label>
          <input id='track-name' className='input' value={name} maxLength={100} required autoFocus autoComplete='off'
            aria-invalid={problem !== ''} aria-describedby='track-problem' onChange={event => setName(event.target.value)} />
          <span id='track-problem' className='problem' role='alert'>{problem}</span>
        </div>
        <TagInput label='Other names' hint='The sound can also be found and played with these.' values={aliases} onChange={setAliases} />
        <TagInput label='Tags' hint='The first tag decides the group on the board.' values={tags} onChange={setTags} suggestions={allTags} forbidden={/:/g} />
        {me?.isOwner && (
          <label className='check'>
            <input type='checkbox' checked={isGlobal} onChange={event => setGlobal(event.target.checked)} />
            <span>People in every server may use it<span className='hint'>Without this, only members of the home server see it.</span></span>
          </label>
        )}
        <div className='dialog__actions'>
          <button type='button' className='button button--quiet' onClick={onClose}>Cancel</button>
          <button className='button button--main' disabled={isSaving || !name.trim()}>Save</button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteDialog({ track, onClose, onDeleted }: { track: Track; onClose: () => void; onDeleted: (track: Track) => void }) {
  const { report, notify } = useSession();
  const isHere = useIsHere();
  const [isDeleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState('');

  const remove = async () => {
    setProblem('');
    setDeleting(true);
    try {
      await deleteTrack(track.id);
      onDeleted(track);
      notify(`Deleted "${track.name}".`);
      onClose();
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401 && isHere.current) setProblem(error.message);
      else report(error);
      setDeleting(false);
    }
  };

  return (
    <Dialog label='Delete this sound' onClose={onClose}>
      <div>
        <h2>Delete "{track.name}"?</h2>
        <p>It disappears for everyone, and links to it stop working. This can't be undone.</p>
        <p className='problem' role='alert'>{problem}</p>
        <div className='dialog__actions'>
          <button type='button' className='button button--quiet' autoFocus onClick={onClose}>Keep it</button>
          <button type='button' className='button button--danger' disabled={isDeleting} onClick={remove}>Delete</button>
        </div>
      </div>
    </Dialog>
  );
}
