/** A file on a pretend disk, as its handle sees it. */
export interface FakeFile {
  text: string;
  permission: PermissionState;
  /** What the user answers when asked for access. */
  answer: PermissionState;
  prompts: number;
  /** Moved or deleted: every access fails. */
  missing: boolean;
  /** Each text written, in order. */
  writes: string[];
  /** Writes wait for this. */
  hold?: Promise<void>;
}

export function fakeFileHandle(
  name: string,
  text: string
): { handle: FileSystemFileHandle; file: FakeFile } {
  const file: FakeFile = {
    text,
    permission: 'granted',
    answer: 'granted',
    prompts: 0,
    missing: false,
    writes: [],
  };
  const checkPresent = () => {
    if (file.missing) throw new DOMException('gone', 'NotFoundError');
  };
  const handle = {
    kind: 'file',
    name,
    isSameEntry: async (other: unknown) => other === handle,
    queryPermission: async () => file.permission,
    requestPermission: async () => {
      file.prompts++;
      file.permission = file.answer;
      return file.permission;
    },
    getFile: async () => {
      if (file.permission !== 'granted') throw new DOMException('not allowed', 'NotAllowedError');
      checkPresent();
      return new File([file.text], name);
    },
    createWritable: async () => {
      checkPresent();
      let pending = '';
      return {
        write: async (chunk: string) => {
          pending += chunk;
        },
        // As on a real disk, nothing changes until the stream closes.
        close: async () => {
          await file.hold;
          file.text = pending;
          file.writes.push(pending);
        },
      };
    },
  };
  return { handle: handle as unknown as FileSystemFileHandle, file };
}
