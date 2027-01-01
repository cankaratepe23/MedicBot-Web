/** What the file button offers. Phones hide everything that doesn't fit, and know few sound formats by name. */
export const accept = 'audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.wma,.amr,.aif,.aiff,.caf,.weba,.webm,.mp4,.m4v,.mov,.mkv,.3gp,'
  + '.zip,.7z,.rar,application/zip,application/x-zip-compressed,application/octet-stream';

/** All files of a drop, also those in folders. Must be called before anything is awaited in the handler. */
export function droppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = [...data.items].map(item => item.webkitGetAsEntry?.() ?? null);
  const files = [...data.files];
  if (!entries.some(entry => entry?.isDirectory)) return Promise.resolve(files);
  return Promise.all(entries.map(entry => entry ? filesIn(entry) : [])).then(all => all.flat());
}

async function filesIn(entry: FileSystemEntry): Promise<File[]> {
  if (entry.name.startsWith('.')) return [];
  if (entry.isFile) {
    return new Promise(resolve => (entry as FileSystemFileEntry).file(file => resolve([file]), () => resolve([])));
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const found: File[] = [];
  for (;;) {
    // A browser gives at most 100 entries at a time.
    const part = await new Promise<FileSystemEntry[]>(resolve => reader.readEntries(resolve, () => resolve([])));
    if (part.length === 0) return found;
    for (const child of part) found.push(...await filesIn(child));
  }
}

export const hasFiles = (data: DataTransfer | null) => data !== null && [...data.types].includes('Files');
