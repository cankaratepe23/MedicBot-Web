import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { getSound, suggestedFileName } from '../api';
import { useSession } from '../session';
import { toStoredName } from '../text';
import { Dialog } from '../ui/Dialog';
import { Icon } from '../ui/Icon';
import { TagInput } from '../ui/TagInput';
import { untouched, type Edit } from './edit';
import { Editor } from './Editor';
import { accept, droppedFiles, hasFiles } from './files';
import type { Item } from './items';
import { freeName, nameFromFile, type Problem } from './names';
import { Player } from './player';
import { Extras, Row } from './Row';
import { forgetSounds, loadSound, type Sound } from './sounds';
import { useItems, type Summary } from './useItems';
import './AddPage.css';

const count = (number: number) => `${number} ${number === 1 ? 'sound' : 'sounds'}`;

export default function AddPage() {
  const { me, report, notify } = useSession();
  const list = useItems();
  const { items, isList, problems, ready, patch, append, addFiles, progress, summary, removed, hasTracks, tracks, taken } = list;
  const [player] = useState(() => new Player());
  const [playing, setPlaying] = useState<number | null>(null);
  const [isDropping, setDropping] = useState(false);
  const isAllowed = me?.canAdd !== false;
  const isBusy = progress !== null;

  useEffect(() => () => { player.close(); forgetSounds(); }, [player]);

  // The editor of one row is a step in the history, so the back button of a phone goes back to the list.
  const navigate = useNavigate();
  const { state } = useLocation() as { state: { edit?: number } | null };
  const opened = isList ? items.find(item => item.id === state?.edit) : items[0];
  const heading = useRef<HTMLHeadingElement>(null);
  const openedId = isList ? opened?.id : undefined;
  const wasOpened = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (wasOpened.current !== openedId) heading.current?.focus();
    wasOpened.current = openedId;
  }, [openedId]);
  // The result is at the top, and a long list was perhaps scrolled far down.
  useEffect(() => { if (summary) heading.current?.focus(); }, [summary]);

  const take = useCallback((files: File[]) => {
    if (files.length === 0 || !isAllowed) return;
    if (isBusy) notify('These files are not in the list. Wait until the sounds are sent, then add the files again.', 'error');
    else void addFiles(files);
  }, [addFiles, isAllowed, isBusy, notify]);

  // Dropping works everywhere on the page. Without this, the browser would leave the page and open the file.
  useEffect(() => {
    const stop = new AbortController();
    const listen = <K extends keyof WindowEventMap>(name: K, handler: (event: WindowEventMap[K]) => void) =>
      window.addEventListener(name, handler, { signal: stop.signal });
    listen('dragover', event => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      setDropping(true);
    });
    listen('dragleave', event => { if (!event.relatedTarget) setDropping(false); });
    listen('drop', event => {
      if (!hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      setDropping(false);
      droppedFiles(event.dataTransfer!).then(take).catch(report);
    });
    listen('paste', event => {
      const files = [...event.clipboardData?.files ?? []];
      if (files.length === 0) return;
      event.preventDefault();
      take(files);
    });
    return () => stop.abort();
  }, [take, report]);

  const [query] = useSearchParams();
  const from = query.get('from');
  const loadedFrom = useRef<string | null>(null);
  const [isLoadingFrom, setLoadingFrom] = useState(false);
  useEffect(() => {
    if (!from || !hasTracks || !isAllowed || loadedFrom.current === from) return;
    loadedFrom.current = from;
    const original = tracks?.find(track => track.id === from);
    setLoadingFrom(true);
    getSound(from).then(async response => {
      const name = original?.name ?? nameFromFile(suggestedFileName(response, 'sound'));
      const blob = await response.blob();
      append([new File([blob], suggestedFileName(response, name), { type: blob.type })], { name: freeName(name, taken), tags: original?.tags ?? [] });
    }).catch(report).finally(() => setLoadingFrom(false));
  }, [from, hasTracks, isAllowed, tracks, taken, append, report]);

  const unsaved = items.filter(item => item.sending !== 'added').length;
  const isUnsaved = unsaved > 0;
  useEffect(() => {
    if (!isUnsaved) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [isUnsaved]);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isUnsaved && currentLocation.pathname !== nextLocation.pathname);
  // The last sound can arrive while the question is still open.
  useEffect(() => { if (blocker.state === 'blocked' && !isUnsaved) blocker.proceed(); }, [blocker, isUnsaved]);

  const latest = useRef({ items, playing });
  latest.current = { items, playing };
  /** Counts the presses. A sound that is ready too late, after another press, doesn't play any more. */
  const turn = useRef(0);
  const stop = useCallback(() => {
    turn.current++;
    player.stop();
    setPlaying(null);
  }, [player]);
  const playRow = useCallback((id: number) => {
    const item = latest.current.items.find(other => other.id === id);
    const wasPlaying = latest.current.playing === id;
    stop();
    if (!item || wasPlaying) return;
    const own = turn.current;
    setPlaying(id);
    const end = () => { if (turn.current === own) setPlaying(null); };
    // Phones only allow sound when this is called before anything is awaited.
    player.wake()
      .then(() => loadSound(item.file, true))
      .then(sound => {
        if (turn.current !== own) return;
        const edit = item.edit ?? untouched(sound);
        return player.play(sound, edit, { from: edit.start, onEnd: end });
      })
      .catch(error => { end(); report(error); });
  }, [player, report, stop]);
  const openRow = useCallback((id: number) => {
    stop();
    void navigate('/add' + window.location.search, { state: { edit: id } });
  }, [navigate, stop]);

  // The focus must not get lost with the button of a row that goes. The next row gets it, and a row that comes back.
  const rows = useRef<HTMLUListElement>(null);
  const focusNext = useRef<{ index: number; isBack: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const { index, isBack } = focusNext.current;
    focusNext.current = null;
    const list = rows.current?.children;
    const row = list?.[Math.min(index, list.length - 1)];
    // Removing must not scroll: somebody who sorts out a long list would lose the place.
    (row?.querySelector<HTMLElement>('.row__remove') ?? heading.current)?.focus({ preventScroll: !isBack });
  });
  const { remove } = list;
  const removeItem = useCallback((id: number) => {
    if (latest.current.playing === id) stop();
    focusNext.current = { index: latest.current.items.findIndex(item => item.id === id), isBack: false };
    remove(id);
  }, [remove, stop]);
  const lastRemoved = openedId === undefined && !isBusy ? removed.at(-1) : undefined;
  const removedText = lastRemoved && `Removed ${lastRemoved.item.name || lastRemoved.item.file.name}.`;
  const putBack = () => {
    focusNext.current = { index: lastRemoved!.index, isBack: true };
    list.putBack();
  };

  const problemOf = (item: Item) => problems.get(item.id)?.find(problem => problem.isBlocking)?.text;
  const blocked = items.length - ready.length;
  const title = openedId !== undefined ? 'Edit a sound' : isList ? 'Add sounds' : 'Add a sound';
  const start = () => {
    stop();
    void list.addAll();
  };
  const closeRow = () => void navigate(-1);

  // The buttons of the bar take each other's place. The second press of a double click must not hit what just appeared.
  const barStage = openedId !== undefined ? 'row' : isBusy ? 'sending' : items.length > 0 ? 'list' : 'empty';
  const lastPress = useRef({ time: -Infinity, stage: '' });
  const press = (action: () => void) => () => {
    const time = performance.now();
    if (time - lastPress.current.time < 500 && lastPress.current.stage !== barStage) return;
    lastPress.current = { time, stage: barStage };
    action();
  };

  return (
    <div className={`add${isDropping && isAllowed ? ' is-dropping' : ''}`}>
      <header className='add__head'>
        {openedId !== undefined
          ? <button type='button' className='button button--quiet' onClick={closeRow}><Icon name='back' />List</button>
          : <Link className='button button--quiet' to='/'><Icon name='back' />Board</Link>}
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {isAllowed && items.length > 0 && openedId === undefined && <FileButton onFiles={take} isDisabled={isBusy}>More files</FileButton>}
      </header>

      <main className='add__main'>
        {!isAllowed && (
          <div className='add__note'>
            <h2>You can't add sounds</h2>
            <p>Only members of the main server can add sounds. You can still play everything on the board.</p>
          </div>
        )}
        {summary && openedId === undefined && <Result summary={summary} isOver={items.length === 0} />}
        {openedId === undefined && (list.notes.length > 0 || list.unpacking || isLoadingFrom) && (
          <div className='add__note' role='status'>
            {list.notes.map(note => <p key={note}>{note}</p>)}
            {list.unpacking && <p>Unpacking {list.unpacking}</p>}
            {isLoadingFrom && <p>Loading the sound</p>}
            {list.notes.length > 0 && !list.unpacking && <button type='button' className='button' onClick={list.clearNotes}>Close</button>}
          </div>
        )}

        {isAllowed && items.length === 0 && !isLoadingFrom && <DropArea onFiles={take} isAgain={summary !== null} />}

        {opened && (
          <One key={opened.id} item={opened} problems={problems.get(opened.id)} knownTags={list.knownTags} isLocked={isBusy} player={player} onPatch={patch} />
        )}

        {isList && openedId === undefined && items.length > 0 && (
          <>
            <div className='add__common'>
              <TagInput label='Tags for all sounds' values={list.commonTags} suggestions={list.knownTags} forbidden={/:/g} onChange={list.setCommonTags} />
            </div>
            <ul ref={rows} className='rows' aria-label='Sounds to add'>
              {items.map(item => (
                <Row key={item.id} item={item} problems={problems.get(item.id)} isPlaying={playing === item.id} isLocked={isBusy}
                  knownTags={list.knownTags} onPatch={patch} onPlay={playRow} onEdit={openRow} onRemove={removeItem} />
              ))}
            </ul>
          </>
        )}
      </main>

      {/* Screen readers only notice a change in a place that was there before. */}
      <p className='hidden' role='status'>{removedText}</p>
      {(items.length > 0 || lastRemoved) && (
        <footer className='add__bar'>
          {/* Not in the list, where it would move the rows under the mouse. */}
          {lastRemoved && (
            <p className='add__removed'>
              <span aria-hidden='true'>{removedText}</span>
              <button type='button' className='button button--quiet' onClick={press(putBack)}>Put it back</button>
            </p>
          )}
          {/* Here it can always be seen. On a phone, the field with the problem can be far up or down. */}
          {opened && problemOf(opened) && <span className='is-blocking'>{problemOf(opened)}</span>}
          {openedId !== undefined ? (
            <button type='button' className='button button--main' onClick={press(closeRow)}>Done</button>
          ) : progress ? (
            <>
              <progress max={progress.total} value={progress.done} aria-label='Sounds sent' />
              <span role='status'>{list.isStopping ? 'Stopping after the sounds that are being sent' : isList ? `${progress.done} of ${progress.total} sent` : 'Sending the sound'}</span>
              {isList && <button type='button' className='button' disabled={list.isStopping} onClick={press(list.cancel)}>Cancel</button>}
            </>
          ) : items.length > 0 && (
            <>
              {blocked > 0 && isList && <span>{blocked === 1 ? '1 sound needs' : `${blocked} sounds need`} a correction first.</span>}
              {!isList && <button type='button' className='button button--quiet' onClick={press(() => removeItem(items[0].id))}>Remove</button>}
              <button type='button' className='button button--main' disabled={ready.length === 0} onClick={press(start)}>
                {isList ? `Add ${count(ready.length)}` : 'Add sound'}
              </button>
            </>
          )}
        </footer>
      )}

      {isDropping && isAllowed && <div className='add__veil' aria-hidden='true'><p>{isBusy ? 'Wait until the sounds are sent' : 'Drop them anywhere'}</p></div>}
      {blocker.state === 'blocked' && (
        <Dialog label='Leave this page' onClose={blocker.reset}>
          <div>
            <h2>Leave without adding?</h2>
            <p>{unsaved === 1 ? '1 sound is' : `${unsaved} sounds are`} not added yet and will be lost.{isBusy && ' Leaving stops the upload.'}</p>
            <div className='dialog__actions'>
              <button type='button' className='button button--danger' onClick={blocker.proceed}>Leave</button>
              <button type='button' className='button' autoFocus onClick={blocker.reset}>Stay here</button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function FileButton({ onFiles, isDisabled, isMain, children }: { onFiles: (files: File[]) => void; isDisabled?: boolean; isMain?: boolean; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type='button' className={`button${isMain ? ' button--main' : ''}`} disabled={isDisabled} onClick={() => input.current!.click()}>{children}</button>
      <input ref={input} type='file' multiple hidden accept={accept} onChange={event => {
        onFiles([...event.target.files ?? []]);
        // The same file can be chosen again after it was removed.
        event.target.value = '';
      }} />
    </>
  );
}

function DropArea({ onFiles, isAgain }: { onFiles: (files: File[]) => void; isAgain: boolean }) {
  return (
    <div className='drop'>
      <h2><span className='for-mouse'>Drop {isAgain ? 'more sounds' : 'sounds'} here</span><span className='for-touch'>Choose {isAgain ? 'more sounds' : 'sounds'} to add</span></h2>
      <p>One file opens in the editor, where you can cut it. Videos work too: their sound is used. Many sounds can come in one zip file<span className='for-mouse'> or a folder</span>.</p>
      <FileButton onFiles={onFiles} isMain>Choose files</FileButton>
      <p className='for-mouse drop__hint'>Or copy a file and paste it here with Ctrl+V.</p>
    </div>
  );
}

function Result({ summary: { added, failed, isCancelled }, isOver }: { summary: Summary; isOver: boolean }) {
  return (
    <div className='add__note' role='status'>
      <h2>{added.length === 1 ? `Added ${added[0]}` : `${count(added.length)} added`}</h2>
      {isCancelled && <p>You stopped before the rest was sent. Those sounds are still in the list.</p>}
      {failed.length > 0 && (
        <>
          <p>{failed.length === 1 ? '1 sound was' : `${failed.length} sounds were`} not added. Correct {failed.length === 1 ? 'it' : 'them'} below and try again.</p>
          <ul>{failed.map(({ name, why }) => <li key={name}><strong>{name}</strong>: {why}</li>)}</ul>
        </>
      )}
      {isOver && <Link className='button' to='/'>Go to the board</Link>}
    </div>
  );
}

interface OneProps {
  item: Item;
  problems: Problem[] | undefined;
  knownTags: string[];
  isLocked: boolean;
  player: Player;
  onPatch: (id: number, change: Partial<Item>) => void;
}

/** One sound: the editor and its name, aliases and tags. */
function One({ item, problems = [], knownTags, isLocked, player, onPatch }: OneProps) {
  const { id, file, name, edit, error } = item;
  const [sound, setSound] = useState<Sound | null>(null);
  useEffect(() => {
    let isCurrent = true;
    // When this fails, the item itself says so.
    loadSound(file, true).then(loaded => { if (isCurrent) setSound(loaded); }).catch(() => undefined);
    return () => { isCurrent = false; };
  }, [file]);
  const onEdit = useCallback((next: Edit) => onPatch(id, { edit: next, error: null }), [id, onPatch]);
  const nameProblem = problems.find(problem => problem.field === 'name');
  const hints = problems.filter(problem => !problem.isBlocking);

  return (
    <div className='one' inert={isLocked}>
      {sound && item.reading === 'ready' ? <Editor sound={sound} initial={edit} onEdit={onEdit} player={player} />
        : item.reading === 'unreadable' || item.reading === 'tooLong' ? null
        : <p className='one__wait' role='status'>Reading {file.name}</p>}
      {(error || hints.length > 0) && (
        <div className='one__problems' role='alert'>
          {error && <p className='is-blocking'>{error}</p>}
          {hints.map(problem => <p key={problem.text}>{problem.text}</p>)}
        </div>
      )}
      <div className='one__details'>
        <div className='field'>
          <label htmlFor='name'>Name</label>
          <input id='name' className='input' value={name} autoComplete='off' aria-invalid={nameProblem ? true : undefined}
            aria-describedby='name-hint' onChange={event => onPatch(id, { name: event.target.value, error: null })}
            onBlur={() => onPatch(id, { name: toStoredName(name) })} />
          <span id='name-hint' className={nameProblem ? 'problem' : 'hint'}>{nameProblem?.text ?? 'What people type to play it.'}</span>
        </div>
        <Extras item={item} knownTags={knownTags} onPatch={onPatch} />
      </div>
    </div>
  );
}
