import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeFileHandle } from '../test-utils/fake-file-handle';
import {
  canSaveInPlace,
  droppedFile,
  hasReadAccess,
  pickMapFile,
  pickSaveTarget,
  readMapFile,
  requestAccess,
  toOpenedFile,
  writeMapFile,
} from './map-files';

const cancelled = () => Promise.reject(new DOMException('cancelled', 'AbortError'));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('choosing files', () => {
  it('opens through the file system picker', async () => {
    const { handle } = fakeFileHandle('a.hexmap.yaml', 'a: 1\n');
    vi.stubGlobal('showOpenFilePicker', async () => [handle]);
    expect(await pickMapFile()).toEqual({ name: 'a.hexmap.yaml', text: 'a: 1\n', handle });
  });

  it('returns nothing when a picker is cancelled', async () => {
    vi.stubGlobal('showOpenFilePicker', cancelled);
    vi.stubGlobal('showSaveFilePicker', cancelled);
    expect(await pickMapFile()).toBeUndefined();
    expect(await pickSaveTarget('a.yaml')).toBeUndefined();
  });

  it('passes on other picker errors', async () => {
    vi.stubGlobal('showOpenFilePicker', () => Promise.reject(new Error('broken')));
    await expect(pickMapFile()).rejects.toThrow('broken');
  });

  it('suggests a name to save under', async () => {
    const { handle } = fakeFileHandle('b.yaml', '');
    const picker = vi.fn(async (_options: { suggestedName: string }) => handle);
    vi.stubGlobal('showSaveFilePicker', picker);
    expect(canSaveInPlace()).toBe(true);
    expect(await pickSaveTarget('b.yaml')).toBe(handle);
    expect(picker.mock.calls[0][0].suggestedName).toBe('b.yaml');
  });

  describe('without the File System Access API', () => {
    /** Answers the file input the fallback clicks. */
    function answerInput(answer: (input: HTMLInputElement) => void) {
      vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
        this: HTMLInputElement
      ) {
        answer(this);
      });
    }

    it('opens through a file input, without a handle', async () => {
      answerInput((input) => {
        Object.defineProperty(input, 'files', { value: [new File(['a: 1'], 'a.yaml')] });
        input.dispatchEvent(new Event('change'));
      });
      expect(canSaveInPlace()).toBe(false);
      expect(await pickMapFile()).toEqual({ name: 'a.yaml', text: 'a: 1', handle: undefined });
    });

    it('returns nothing when the input is cancelled', async () => {
      answerInput((input) => input.dispatchEvent(new Event('cancel')));
      expect(await pickMapFile()).toBeUndefined();
    });
  });
});

describe('reading and writing', () => {
  it('reads CRLF and CR line endings as LF', async () => {
    const { handle } = fakeFileHandle('a.yaml', 'a: 1\r\nb: 2\r');
    expect(await readMapFile(handle)).toBe('a: 1\nb: 2\n');
    expect((await toOpenedFile(new File(['x\r\ny'], 'a.yaml'))).text).toBe('x\ny');
  });

  it('writes the whole text and closes the file', async () => {
    const { handle, file } = fakeFileHandle('a.yaml', 'a much longer old text');
    await writeMapFile(handle, 'new');
    expect(file).toMatchObject({ text: 'new', writes: ['new'] });
  });
});

describe('access', () => {
  it('asks to write only when access is not yet granted', async () => {
    const { handle, file } = fakeFileHandle('a.yaml', '');
    expect(await requestAccess(handle, 'readwrite')).toBe(true);
    expect(file.prompts).toBe(0);
    file.permission = 'prompt';
    expect(await requestAccess(handle, 'readwrite')).toBe(true);
    expect(file.prompts).toBe(1);
    Object.assign(file, { permission: 'prompt', answer: 'denied' });
    expect(await requestAccess(handle, 'readwrite')).toBe(false);
  });

  it('checks read access without asking', async () => {
    const { handle, file } = fakeFileHandle('a.yaml', '');
    expect(await hasReadAccess(handle)).toBe(true);
    file.permission = 'prompt';
    expect(await hasReadAccess(handle)).toBe(false);
    expect(file.prompts).toBe(0);
  });
});

describe('dropped files', () => {
  const dropped = new File(['a: 1'], 'a.yaml');
  const transfer = (item: object) =>
    ({ items: [{ kind: 'file', getAsFile: () => dropped, ...item }] }) as unknown as DataTransfer;

  it('keep their handle where the browser gives one', async () => {
    const { handle } = fakeFileHandle('a.yaml', 'a: 1');
    expect(await droppedFile(transfer({ getAsFileSystemHandle: async () => handle }))).toEqual({
      file: dropped,
      handle,
    });
  });

  it('do without a handle otherwise', async () => {
    expect(await droppedFile(transfer({}))).toEqual({ file: dropped, handle: undefined });
    const refused = { getAsFileSystemHandle: () => Promise.reject(new Error('no')) };
    expect(await droppedFile(transfer(refused))).toEqual({ file: dropped, handle: undefined });
  });

  it('are undefined when something else was dropped', () => {
    expect(droppedFile(transfer({ kind: 'string' }))).toBeUndefined();
  });
});
