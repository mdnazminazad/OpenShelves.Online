import { describe, expect, it } from 'vitest';
import { readDropped, scanFolder, splitSelection, uploadedKey, type DroppedEntry } from './folderScan';

const pdf = (path: string, size = 10) => ({ path, file: new File(['x'.repeat(size)], path.split('/').pop()!, { lastModified: 1_700_000_000_000 }) });
const none = new Set<string>();

describe('scanFolder', () => {
  it('finds the PDFs in every sub-folder and counts the other files', () => {
    const found = scanFolder([pdf('Books/a.pdf'), pdf('Books/Sci-Fi/Old/b.PDF'), pdf('Books/notes.txt'), pdf('Books/Sci-Fi/cover.jpg')], { maxBytes: 100, uploaded: none });
    expect(found.books.map((b) => [b.name, b.folder])).toEqual([
      ['a.pdf', 'Books'],
      ['b.PDF', 'Books/Sci-Fi/Old'],
    ]);
    expect(found.ignored).toBe(2);
  });

  it('marks files that cannot be uploaded', () => {
    const found = scanFolder([pdf('B/big.pdf', 101), pdf('B/empty.pdf', 0), pdf('B/ok.pdf', 100)], { maxBytes: 100, uploaded: none });
    expect(Object.fromEntries(found.books.map((b) => [b.name, b.problem]))).toEqual({ 'big.pdf': 'too_large', 'empty.pdf': 'empty', 'ok.pdf': null });
  });

  it('marks books already on the site, matching the name the way the server stores it', () => {
    const uploaded = new Set([uploadedKey('My_book (1).pdf', 10)]);
    const found = scanFolder([pdf('B/My&book (1).pdf'), pdf('B/other.pdf')], { maxBytes: 100, uploaded });
    expect(found.books.map((b) => [b.name, b.duplicate])).toEqual([
      ['My&book (1).pdf', 'uploaded'],
      ['other.pdf', null],
    ]);
  });

  it('marks the second copy of a file found in two folders', () => {
    const found = scanFolder([pdf('B/two/same.pdf'), pdf('B/one/same.pdf')], { maxBytes: 100, uploaded: none });
    expect(found.books.map((b) => [b.folder, b.duplicate])).toEqual([
      ['B/one', null],
      ['B/two', 'copy'],
    ]);
  });
});

describe('splitSelection', () => {
  const books = scanFolder([pdf('B/a.pdf'), pdf('B/b.pdf'), pdf('B/c.pdf'), pdf('B/d.pdf', 101)], { maxBytes: 100, uploaded: none }).books;
  const key = (name: string) => books.find((b) => b.name === name)!.key;
  const names = (list: typeof books) => list.map((b) => b.name);

  it('uploads the ticked books and sends the unticked ones to the trash', () => {
    const split = splitSelection(books, new Set([key('b.pdf')]), 200);
    expect(names(split.upload)).toEqual(['b.pdf']);
    expect(names(split.trash)).toEqual(['a.pdf', 'c.pdf', 'd.pdf']);
    expect(split.later).toEqual([]);
  });

  it('keeps ticked books beyond the limit for later instead of trashing them', () => {
    const split = splitSelection(books, new Set([key('a.pdf'), key('b.pdf'), key('c.pdf')]), 2);
    expect(names(split.upload)).toEqual(['a.pdf', 'b.pdf']);
    expect(names(split.later)).toEqual(['c.pdf']);
    expect(names(split.trash)).toEqual(['d.pdf']);
  });

  it('never uploads a book that has a problem', () => {
    expect(splitSelection(books, new Set([key('d.pdf')]), 200).upload).toEqual([]);
  });
});

describe('readDropped', () => {
  const fileEntry = (name: string): DroppedEntry => ({ name, isFile: true, isDirectory: false, file: (ok) => ok(new File(['x'], name)) });
  /** like the browser: a folder hands its entries over in batches, then an empty one */
  const dirEntry = (name: string, children: DroppedEntry[], batch = 2): DroppedEntry => ({
    name,
    isFile: false,
    isDirectory: true,
    createReader: () => {
      let at = 0;
      return { readEntries: (ok) => ok(children.slice(at, (at += batch))) };
    },
  });

  it('walks every folder and reads every batch', async () => {
    const tree = dirEntry('Books', [fileEntry('1.pdf'), fileEntry('2.pdf'), fileEntry('3.pdf'), dirEntry('More', [fileEntry('4.pdf')])]);
    const found = await readDropped([tree, fileEntry('loose.pdf')]);
    expect(found.map((f) => f.path).sort()).toEqual(['Books/1.pdf', 'Books/2.pdf', 'Books/3.pdf', 'Books/More/4.pdf', 'loose.pdf']);
  });
});
