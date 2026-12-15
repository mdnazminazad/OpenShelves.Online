import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import sharp from 'sharp';

let fontReady = false;
function ensureFont() {
  if (fontReady) return;
  try {
    GlobalFonts.registerFromPath(fileURLToPath(import.meta.resolve('@fontsource/inter-tight/files/inter-tight-latin-500-normal.woff')), 'OpenShelvesMark');
  } catch {
    /* falls back to the default sans-serif */
  }
  fontReady = true;
}

/**
 * Stamps a page with a faint, repeated line of text (the reader's email or a guest id) at an angle, dark and light together so it
 * shows on any artwork without hiding the lettering. Done on the server, so it cannot be switched off in the browser.
 */
export async function applyWatermark(webp: Buffer, label: string): Promise<Buffer> {
  ensureFont();
  const meta = await sharp(webp).metadata();
  const w = meta.width ?? 800;
  const h = meta.height ?? 1200;
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  const size = Math.max(13, Math.round(w / 48));
  ctx.font = `${size}px OpenShelvesMark, sans-serif`;
  const text = label.slice(0, 60);
  const stepX = Math.ceil(ctx.measureText(text).width + size * 5);
  const stepY = size * 8;
  ctx.rotate(-Math.PI / 9);
  let row = 0;
  for (let y = -h * 0.2; y < h * 1.4; y += stepY, row++) {
    for (let x = -w * 0.4 - (row % 2 ? stepX / 2 : 0); x < w * 1.4; x += stepX) {
      ctx.fillStyle = 'rgba(255,255,255,0.20)';
      ctx.fillText(text, x + 1, y + 1);
      ctx.fillStyle = 'rgba(0,0,0,0.17)';
      ctx.fillText(text, x, y);
    }
  }
  return sharp(webp).composite([{ input: await canvas.encode('png') }]).webp({ quality: 82 }).toBuffer();
}
