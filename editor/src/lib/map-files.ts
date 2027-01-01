/**
 * Map files on the user's disk. Chrome and Edge give a handle that can be written back to;
 * elsewhere a file is only read, and saving downloads a copy.
 */

const EXTENSIONS = ['.yaml', '.yml'];
const YAML_FILES: FilePickerOptions = {
  types: [{ description: 'HexMap YAML', accept: { 'text/yaml': EXTENSIONS } }],
};

export interface OpenedFile {
  name: string;
  text: string;
  /** Absent where the browser cannot write files back. */
  handle?: FileSystemFileHandle;
}

/** The text as the YAML editor holds it; other line endings would look like unsaved changes. */
async function textOf(file: File): Promise<string> {
  return (await file.text()).replace(/\r\n?/g, '\n');
}

export async function toOpenedFile(file: File, handle?: FileSystemFileHandle): Promise<OpenedFile> {
  return { name: file.name, text: await textOf(file), handle };
}

export function canSaveInPlace(): boolean {
  return typeof window.showSaveFilePicker === 'function';
}

/** The picker's choice, or undefined when the user cancels. */
async function unlessCancelled<T>(choice: Promise<T>): Promise<T | undefined> {
  try {
    return await choice;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined;
    throw error;
  }
}

function pickWithInput(): Promise<File | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = EXTENSIONS.join(',');
    input.addEventListener('change', () => resolve(input.files?.[0]));
    input.addEventListener('cancel', () => resolve(undefined));
    input.click();
  });
}

export async function pickMapFile(): Promise<OpenedFile | undefined> {
  if (!window.showOpenFilePicker) {
    const file = await pickWithInput();
    return file && toOpenedFile(file);
  }
  const handles = await unlessCancelled(window.showOpenFilePicker(YAML_FILES));
  return handles && toOpenedFile(await handles[0].getFile(), handles[0]);
}

export async function pickSaveTarget(
  suggestedName: string
): Promise<FileSystemFileHandle | undefined> {
  return (
    window.showSaveFilePicker &&
    unlessCancelled(window.showSaveFilePicker({ ...YAML_FILES, suggestedName }))
  );
}

export async function readMapFile(handle: FileSystemFileHandle): Promise<string> {
  return textOf(await handle.getFile());
}

export async function writeMapFile(handle: FileSystemFileHandle, text: string): Promise<void> {
  const stream = await handle.createWritable();
  await stream.write(text);
  await stream.close();
}

/** Whether the file can be read without asking the user. */
export async function hasReadAccess(handle: FileSystemFileHandle): Promise<boolean> {
  return (await handle.queryPermission({ mode: 'read' })) === 'granted';
}

/** Asks the user for write access unless it is already granted. */
export async function requestWriteAccess(handle: FileSystemFileHandle): Promise<boolean> {
  const mode = 'readwrite';
  return (
    (await handle.queryPermission({ mode })) === 'granted' ||
    (await handle.requestPermission({ mode })) === 'granted'
  );
}

/**
 * The first dropped file, with its handle where there is one. Call it while handling the drop
 * event: the transfer is emptied once the handler returns.
 */
export function droppedFile(
  transfer: DataTransfer
): Promise<{ file: File; handle?: FileSystemFileHandle }> | undefined {
  const item = [...transfer.items].find(({ kind }) => kind === 'file');
  const file = item?.getAsFile();
  if (!file) return undefined;
  const handle = item?.getAsFileSystemHandle?.().catch(() => null) ?? Promise.resolve(null);
  return handle.then((entry) => ({
    file,
    handle: entry?.kind === 'file' ? (entry as FileSystemFileHandle) : undefined,
  }));
}
