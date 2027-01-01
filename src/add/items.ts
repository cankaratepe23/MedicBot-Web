import { changesNothing, type Edit } from './edit';
import { maxUploadBytes, type Checked } from './names';
import { loadSound } from './sounds';
import { renderWav, wavSize } from './wav';
import { toStoredName } from '../text';

/** What stays known about a sound after its decoded audio is forgotten. */
export interface SoundInfo {
  seconds: number;
  length: number;
  rate: number;
  channels: number;
  preview: number[];
}

/** One sound that is not added yet. */
export interface Item {
  id: number;
  file: File;
  name: string;
  aliases: string[];
  tags: string[];
  reading: 'waiting' | 'ready' | 'unreadable' | 'tooLong';
  info: SoundInfo | null;
  /** Null until the sound was opened in the editor. */
  edit: Edit | null;
  sending: 'no' | 'waiting' | 'now' | 'added';
  error: string | null;
}

/** The file goes to the server as it is when the editor didn't change anything. */
const isUnchanged = ({ edit, info }: Item) => !edit || !info || changesNothing(edit, info);

export function toChecked(item: Item): Checked {
  const { id, name, aliases, info, edit, file, reading } = item;
  const isEdited = !isUnchanged(item);
  return {
    id, name, aliases, isEdited,
    onlyFades: isEdited && changesNothing({ ...edit!, fadeIn: 0, fadeOut: 0 }, info!) && file.size <= maxUploadBytes,
    isUnreadable: reading === 'unreadable',
    seconds: info && (isEdited ? (edit!.end - edit!.start) / info.rate : info.seconds),
    bytes: isEdited ? wavSize(edit!.end - edit!.start, info!.channels) : file.size,
  };
}

/** Makes the new file only now, so that a long list does not fill the memory. */
export async function fileToSend(item: Item): Promise<{ file: Blob; name: string }> {
  if (isUnchanged(item)) return { file: item.file, name: item.file.name };
  const { channels, rate } = await loadSound(item.file, false);
  return { file: new Blob([renderWav(channels, rate, item.edit!)], { type: 'audio/wav' }), name: `${toStoredName(item.name)}.wav` };
}
