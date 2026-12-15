import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import sharp from 'sharp';

/**
 * Original book covers drawn from a title, an author and a category, in the OpenShelves look: flat
 * editorial colour, one bold geometric motif and large clean type. Nothing is copied from any
 * existing cover: the artwork is generated from a hash of the title, so each book gets its own.
 */

const FONT = 'OpenShelvesTight';
let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  for (const [file, weight] of [['inter-tight-latin-700-normal.woff', 'bold'], ['inter-tight-latin-500-normal.woff', 'medium']] as const) {
    const p = fileURLToPath(import.meta.resolve(`@fontsource/inter-tight/files/${file}`));
    GlobalFonts.registerFromPath(p, `${FONT}-${weight}`);
  }
  fontsReady = true;
}

interface Palette {
  bg: string;
  ink: string;
  a: string;
  b: string;
}
// the site's own colours: ink, paper, coral, blue, red, lilac
const PALETTES: Palette[] = [
  { bg: '#f1ede4', ink: '#1d1d1f', a: '#e5483f', b: '#1d1d1f' },
  { bg: '#2f7de1', ink: '#ffffff', a: '#f1ede4', b: '#1d1d1f' },
  { bg: '#1d1d1f', ink: '#f5f5f7', a: '#ff6b5d', b: '#8b7cf6' },
  { bg: '#e5483f', ink: '#ffffff', a: '#1d1d1f', b: '#f1ede4' },
  { bg: '#d9d6cf', ink: '#1d1d1f', a: '#2f7de1', b: '#e5483f' },
  { bg: '#8b7cf6', ink: '#ffffff', a: '#1d1d1f', b: '#f1ede4' },
];
/** a palette leaning toward the genre, so shelves feel coherent */
const GENRE_PALETTE: Record<string, number[]> = { fantasy: [2, 5], 'sci-fi': [1, 2], romance: [3, 0], thriller: [2, 3], 'self-help': [4, 0], 'non-fiction': [4, 0], fiction: [1, 0] };

const hash = (s: string) => createHash('sha256').update(s).digest();

function wrap(ctx: SKRSContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth || !line) line = test;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** font size that fits the title in at most `maxLines` lines */
function fitTitle(ctx: SKRSContext2D, title: string, maxWidth: number, maxLines: number, start: number) {
  for (let size = start; size >= 56; size -= 4) {
    ctx.font = `700 ${size}px ${FONT}-bold`;
    const lines = wrap(ctx, title, maxWidth);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines };
  }
  ctx.font = `700 56px ${FONT}-bold`;
  return { size: 56, lines: wrap(ctx, title, maxWidth).slice(0, maxLines) };
}

export interface CoverInput {
  title: string;
  authors: string[];
  category?: string | null;
  themes?: string[];
}

/** true when every character of the title can be drawn by the cover font (Latin script) */
export const coverFontSupports = (s: string) => /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s]*$/u.test(s);

export async function generateCover({ title, authors, category }: CoverInput): Promise<Buffer> {
  ensureFonts();
  const W = 900;
  const H = 1350;
  const margin = 70;
  const band = 170; // the foot of the cover, where the author and the brand line sit
  const h = hash(`${title}|${authors.join(',')}|${category ?? ''}`);
  const slug = (category ?? '').toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
  const choices = GENRE_PALETTE[slug] ?? [0, 1, 2, 3, 4, 5];
  const pal = PALETTES[choices[h[0]! % choices.length]!]!;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, W, H);

  // the title first, so the artwork can start below it however long it is
  const { size, lines } = fitTitle(ctx, title, W - margin * 2, 5, 128);
  const titleBottom = margin + size * 0.9 + (lines.length - 1) * size * 1.04 + size * 0.3;
  const top = Math.max(600, titleBottom + 50);

  // one bold motif, chosen from the title's hash
  const motif = h[1]! % 5;
  const cx = 250 + (h[2]! / 255) * 400;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top - 30, W, H - top - band + 30);
  ctx.clip();
  if (motif === 0) {
    ctx.fillStyle = pal.a; // sun and horizon
    ctx.beginPath();
    ctx.arc(cx, top + 330, 250, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.b;
    ctx.fillRect(0, top + 440, W, H);
  } else if (motif === 1) {
    ctx.fillStyle = pal.b; // tower and block
    ctx.fillRect(cx - 90, top + 60, 180, H);
    ctx.fillStyle = pal.a;
    ctx.fillRect(cx - 260, top + 360, 250, H);
    ctx.fillStyle = pal.bg;
    for (let i = 0; i < 6; i++) ctx.fillRect(cx - 60, top + 110 + i * 70, 120, 26);
  } else if (motif === 2) {
    ctx.fillStyle = pal.a; // arches
    ctx.beginPath();
    ctx.arc(cx, top + 480, 300, Math.PI, 0);
    ctx.lineTo(cx + 300, H);
    ctx.lineTo(cx - 300, H);
    ctx.fill();
    ctx.fillStyle = pal.b;
    ctx.beginPath();
    ctx.arc(cx, top + 520, 170, Math.PI, 0);
    ctx.lineTo(cx + 170, H);
    ctx.lineTo(cx - 170, H);
    ctx.fill();
  } else if (motif === 3) {
    ctx.strokeStyle = pal.a; // rays from one point
    ctx.lineWidth = 5;
    for (let i = 0; i < 26; i++) {
      const ang = Math.PI * (0.05 + (i / 26) * 0.9);
      ctx.beginPath();
      ctx.moveTo(cx, top + 20);
      ctx.lineTo(cx + Math.cos(ang) * 1400, top + 20 + Math.sin(ang) * 1400);
      ctx.stroke();
    }
    ctx.fillStyle = pal.b;
    ctx.beginPath();
    ctx.arc(cx, top + 80, 70, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = pal.a; // two overlapping discs
    ctx.beginPath();
    ctx.arc(cx - 90, top + 360, 230, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.b;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(cx + 110, top + 450, 190, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // title, top left, large
  ctx.fillStyle = pal.ink;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${size}px ${FONT}-bold`;
  let y = margin + size * 0.9;
  for (const l of lines) {
    ctx.fillText(l, margin, y);
    y += size * 1.04;
  }

  // a solid band at the foot keeps the author and brand legible whatever is above it: dark on light covers, light on dark ones
  const lum = ((n) => (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255)(parseInt(pal.bg.slice(1), 16));
  const darkBand = lum > 0.3;
  ctx.fillStyle = darkBand ? '#1d1d1f' : '#f5f5f7';
  ctx.fillRect(0, H - band, W, band);
  ctx.fillStyle = darkBand ? '#f5f5f7' : '#1d1d1f';
  ctx.textBaseline = 'middle';
  ctx.font = `500 26px ${FONT}-medium`;
  const brand = 'OPENSHELVES EDITION';
  const brandW = ctx.measureText(brand).width;
  ctx.globalAlpha = 0.8;
  ctx.fillText(brand, W - margin - brandW, H - band / 2);
  ctx.globalAlpha = 1;
  const by = authors.length ? authors.slice(0, 2).join(' · ').toUpperCase() : '';
  if (by) {
    ctx.font = `500 34px ${FONT}-medium`;
    const fitted = wrap(ctx, by, W - margin * 2 - brandW - 30).slice(0, 2);
    fitted.forEach((l, i) => ctx.fillText(l, margin, H - band / 2 + (i - (fitted.length - 1) / 2) * 42));
  }

  return canvas.encode('png');
}

/**
 * Is page one worth using as the cover? A cover has little text and real artwork. A page of plain
 * black text on white, or a landscape slide, is not one.
 */
export async function looksLikeCover(png: Buffer, width: number, height: number, firstPageWords: number): Promise<{ ok: boolean; reason: string }> {
  if (width > height * 0.95) return { ok: false, reason: 'the first page is landscape' };
  if (firstPageWords > 70) return { ok: false, reason: 'the first page is mostly text' };
  // how much of the page is "ink or colour": a page of text is mostly white, a cover is mostly not
  const { data, info } = await sharp(png).resize(60, 90, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let covered = 0;
  for (let i = 0; i < data.length; i += info.channels) if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 236) covered++;
  const share = covered / (data.length / info.channels);
  if (share < 0.05) return { ok: false, reason: 'the first page is almost blank' };
  if (share < 0.22) return { ok: false, reason: 'the first page is plain text on white' };
  return { ok: true, reason: 'the first page has cover-style artwork and little text' };
}
