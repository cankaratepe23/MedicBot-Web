import { toStoredName } from '../text';

/** The same characters that MedicBot refuses, because its sounds are files. */
export const refused = /["<>|:*?\\/\u0000-\u001f]/g;
export const maxNameLength = 100;
/** A little under the server's own limit, because the form around the file counts too. */
export const maxUploadBytes = 50_000_000;
export const maxSeconds = 600;
/** A decoded sound needs 23 MB of memory per minute, which is too much for a phone at some point. */
export const maxEditSeconds = 1200;

const soundExtensions = new Set(('mp3 m4a m4b aac wav wave ogg oga opus flac wma amr awb aif aiff aifc caf weba webm mp4 m4v mov mkv avi '
  + '3gp 3g2 3gpp mp2 mpga mka ac3 au wmv mpg mpeg ts').split(' '));
const extensionOf = (fileName: string) => /\.([a-z0-9]+)$/i.exec(fileName)?.[1].toLowerCase() ?? '';

export const isSoundName = (fileName: string) => soundExtensions.has(extensionOf(fileName));

export type FileKind = 'sound' | 'zip' | 'archive' | 'other';

export function kindOf({ name, type }: { name: string; type: string }): FileKind {
  const extension = extensionOf(name);
  if (extension === 'zip' || type === 'application/zip' || type === 'application/x-zip-compressed') return 'zip';
  if (['7z', 'rar', 'tar', 'gz', 'tgz', 'xz', 'bz2'].includes(extension)) return 'archive';
  if (isSoundName(name) || /^(audio|video)\//.test(type)) return 'sound';
  // Phones sometimes know neither the type nor the extension. Then the browser or the server has to find out.
  return type === '' || type === 'application/octet-stream' ? 'sound' : 'other';
}

export function nameFromFile(fileName: string): string {
  return toStoredName(fileName
    // Macs write "ş" as "s" with a separate cedilla. MedicBot would see another name.
    .normalize('NFC')
    // "v1.2" has no extension, so an extension needs a letter.
    .replace(/\.(?=[a-z0-9]*[a-z])[a-z0-9]{1,5}$/i, '')
    .replace(/_/g, ' ')
    .replace(refused, ' '));
}

/** "abi" becomes "abi 2", or "abi 3" when that exists too. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let number = 2;
  while (taken.has(`${name} ${number}`)) number++;
  return `${name} ${number}`;
}

export interface Checked {
  id: number;
  name: string;
  aliases: string[];
  /** What would be sent: the file itself or the cut part. */
  bytes: number;
  seconds: number | null;
  isEdited: boolean;
  /** Only the fades differ from the file, and the file itself is small enough. */
  onlyFades: boolean;
  /** The file is sent as it is, although the editor shows the fades that every sound starts with. */
  isWithoutFades: boolean;
  isUnreadable: boolean;
}

export interface Problem {
  text: string;
  field: 'name' | 'aliases' | 'sound';
  /** The sound can't be added like this. */
  isBlocking: boolean;
}

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1_000_000)} MB`;

/** What is wrong with each row, by its id. Rows without problems are left out. */
export function findProblems(rows: Checked[], taken: ReadonlySet<string>): Map<number, Problem[]> {
  const uses = new Map<string, number>();
  for (const row of rows) {
    const name = toStoredName(row.name);
    uses.set(name, (uses.get(name) ?? 0) + 1);
  }

  const problems = new Map<number, Problem[]>();
  for (const row of rows) {
    const found: Problem[] = [];
    const block = (field: Problem['field'], text: string) => found.push({ field, text, isBlocking: true });
    const name = toStoredName(row.name);
    const bad = [...new Set(name.match(refused))].join(' ');
    const usedAlias = row.aliases.find(alias => taken.has(alias));

    if (!name) block('name', 'Give this sound a name.');
    else if (bad) block('name', `A name can't contain ${bad}`);
    else if (name.length > maxNameLength) block('name', `This name has ${name.length} characters. The limit is ${maxNameLength}.`);
    else if (taken.has(name)) block('name', 'A sound with this name already exists. Choose another name.');
    else if (uses.get(name)! > 1) block('name', 'Another sound in this list has the same name. Change one of them.');

    if (usedAlias) block('aliases', `"${usedAlias}" is already the name of a sound. Remove it from the other names.`);

    if (row.seconds !== null && row.seconds > maxEditSeconds) {
      block('sound', 'Longer than 20 minutes. That is too much to edit here, so cut it in another program first.');
    } else if (row.seconds !== null && row.seconds > maxSeconds) {
      block('sound', 'Longer than 10 minutes. Edit it and keep a shorter part.');
    } else if (row.bytes > maxUploadBytes) {
      block('sound', row.isEdited
        ? `The part you keep would be ${megabytes(row.bytes)}. The limit is 50 MB, so ${row.onlyFades ? 'set both fades to 0 to send the file as it is, or ' : ''}keep a shorter part.`
        : `This file has ${megabytes(row.bytes)}. The limit is 50 MB. ${row.isUnreadable ? 'Use a smaller file.' : 'Edit it and keep a shorter part.'}`);
    } else if (row.isWithoutFades) {
      found.push({ field: 'sound', isBlocking: false, text: 'This sound is too long for fades: the new file would be larger than 50 MB. As long as you change nothing, the file is sent as it is, without fades.' });
    } else if (row.isUnreadable) {
      found.push({ field: 'sound', isBlocking: false, text: "This browser can't read the file, so you can't hear or edit it here. You can still add it: MedicBot checks whether it is a sound." });
    }
    if (found.length > 0) problems.set(row.id, found);
  }
  return problems;
}
