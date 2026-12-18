/** Finding the books inside a folder the librarian picks or drops (nothing is sent anywhere by this). */

export interface PickedFile {
  /** path inside the chosen folder, with forward slashes */
  path: string;
  file: File;
}

export interface FoundBook {
  key: string;
  file: File;
  name: string;
  folder: string;
  problem: 'too_large' | 'empty' | null;
  duplicate: 'uploaded' | 'copy' | null;
}

export interface DroppedEntry {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  file?: (ok: (f: File) => void, fail?: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (entries: DroppedEntry[]) => void, fail?: (e: unknown) => void) => void };
}

/** the server cleans a file name before storing it (routes/documents.ts), so compare names the same way */
export function uploadedKey(name: string, bytes: number): string {
  const stored = name.replace(/[^\w.\- ()]+/g, '_').slice(0, 200);
  return `${stored.toLowerCase()}|${bytes}`;
}

/** every PDF among the files, in folder order, with what stands in the way of uploading it */
export function scanFolder(files: PickedFile[], { maxBytes, uploaded }: { maxBytes: number; uploaded: Set<string> }): { books: FoundBook[]; ignored: number } {
  const pdfs = files.filter((f) => /\.pdf$/i.test(f.file.name)).sort((a, b) => a.path.localeCompare(b.path));
  const seen = new Set<string>();
  const books = pdfs.map(({ file, path }): FoundBook => {
    const id = uploadedKey(file.name, file.size);
    const copy = seen.has(id);
    seen.add(id);
    return {
      key: path,
      file,
      name: file.name,
      folder: path.split('/').slice(0, -1).join('/'),
      problem: file.size === 0 ? 'empty' : file.size > maxBytes ? 'too_large' : null,
      duplicate: uploaded.has(id) ? 'uploaded' : copy ? 'copy' : null,
    };
  });
  return { books, ignored: files.length - pdfs.length };
}

/** ticked books are uploaded (up to the limit, the rest stay for later); everything unticked goes to the trash */
export function splitSelection(books: FoundBook[], ticked: Set<string>, limit: number): { upload: FoundBook[]; later: FoundBook[]; trash: FoundBook[] } {
  const chosen = books.filter((b) => ticked.has(b.key) && !b.problem);
  return { upload: chosen.slice(0, limit), later: chosen.slice(limit), trash: books.filter((b) => !chosen.includes(b)) };
}

/** walks dropped folders; a folder reader returns its entries in batches until it returns none */
export async function readDropped(entries: DroppedEntry[], parent = ''): Promise<PickedFile[]> {
  const found: PickedFile[] = [];
  for (const entry of entries) {
    const path = parent + entry.name;
    if (entry.isFile) {
      const file = await new Promise<File>((ok, fail) => entry.file!(ok, fail));
      found.push({ path, file });
    } else if (entry.isDirectory) {
      const reader = entry.createReader!();
      for (;;) {
        const batch = await new Promise<DroppedEntry[]>((ok, fail) => reader.readEntries(ok, fail));
        if (batch.length === 0) break;
        found.push(...(await readDropped(batch, `${path}/`)));
      }
    }
  }
  return found;
}
