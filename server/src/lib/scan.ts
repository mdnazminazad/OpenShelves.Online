import net from 'node:net';
import { config } from '../config.js';
import { HttpError } from './http.js';

/**
 * Virus scanning of uploads through a ClamAV daemon (clamd) over TCP, using its INSTREAM command.
 * Nothing is installed in this app: point CLAMAV_HOST at a clamd (the `clamav/clamav` Docker image
 * works). With no host set, scanning is skipped. With CLAMAV_REQUIRED=true an unreachable scanner
 * rejects the upload instead of letting it through.
 *
 * Uploads are also made safe without a scanner: images are re-encoded, SVGs are checked and drawn to
 * pixels, PDFs and audio are identified by content and only ever served as downloads or media with
 * `nosniff`, and nothing uploaded is ever executed.
 */
export interface ScanLog {
  warn: (obj: unknown, msg?: string) => void;
}

const CHUNK = 64 * 1024;

/** talks to clamd; resolves with its one-line verdict, e.g. "stream: OK" or "stream: Eicar-Test-Signature FOUND" */
function instream(data: Buffer, host: string, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port });
    let answer = '';
    const done = (fn: () => void) => {
      socket.destroy();
      fn();
    };
    socket.setTimeout(20_000, () => done(() => reject(new Error('scanner timed out'))));
    socket.on('error', (err) => done(() => reject(err)));
    socket.on('data', (d) => {
      answer += d.toString('utf8');
    });
    socket.on('end', () => resolve(answer.replace(/\0/g, '').trim()));
    socket.on('connect', () => {
      socket.write('zINSTREAM\0');
      for (let i = 0; i < data.length; i += CHUNK) {
        const part = data.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length);
        socket.write(len);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4)); // a zero-length chunk ends the stream
    });
  });
}

/** Throws a 422 if the file is infected, or 503 if scanning is required but unavailable */
export async function scanUpload(data: Buffer, log: ScanLog) {
  if (!config.CLAMAV_HOST) return;
  let verdict: string;
  try {
    verdict = await instream(data, config.CLAMAV_HOST, config.CLAMAV_PORT);
  } catch (err) {
    if (config.CLAMAV_REQUIRED) throw new HttpError(503, 'scan_unavailable', 'Uploads are paused: the virus scanner is not reachable. Try again shortly.');
    log.warn({ err }, 'virus scanner unreachable; the upload was accepted without a scan');
    return;
  }
  if (/\bOK$/.test(verdict)) return;
  if (/FOUND$/.test(verdict)) throw new HttpError(422, 'malware_detected', 'This file was blocked by the virus scanner.', { file: 'Blocked by the virus scanner.' });
  if (config.CLAMAV_REQUIRED) throw new HttpError(503, 'scan_unavailable', 'Uploads are paused: the virus scanner gave an unexpected answer.');
  log.warn({ verdict }, 'virus scanner gave an unexpected answer; the upload was accepted');
}
