/**
 * Sample chapters and audio samples. The type is decided from the file's first bytes, never from
 * its name or the Content-Type the browser claims.
 */
export type SniffedFile = { kind: 'pdf' | 'audio'; mime: string; ext: string };

export function sniffFile(buf: Buffer): SniffedFile | null {
  if (buf.length < 12) return null;
  const head = buf.subarray(0, 12);
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'pdf', mime: 'application/pdf', ext: 'pdf' };
  if (head.subarray(0, 3).toString('latin1') === 'ID3') return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
  if (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' }; // bare MPEG frame
  if (head.subarray(4, 8).toString('latin1') === 'ftyp') return { kind: 'audio', mime: 'audio/mp4', ext: 'm4a' };
  if (head.subarray(0, 4).toString('latin1') === 'OggS') return { kind: 'audio', mime: 'audio/ogg', ext: 'ogg' };
  if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WAVE') return { kind: 'audio', mime: 'audio/wav', ext: 'wav' };
  return null;
}

/** http(s) links only: a `javascript:` or `data:` URL in a button would run on the public site */
export function isSafeUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
