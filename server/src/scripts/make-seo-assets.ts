import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';

/**
 * Makes the images search engines and social networks ask for, from what the site already has (the favicon and the cover
 * art in public/covers): the 1200×630 link-preview card, and the app icons. Re-run after changing the brand:  npm run seo:assets
 */
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public');
for (const [file, weight] of [['inter-tight-latin-700-normal.woff', 'bold'], ['inter-tight-latin-400-normal.woff', 'regular']] as const) {
  GlobalFonts.registerFromPath(fileURLToPath(import.meta.resolve(`@fontsource/inter-tight/files/${file}`)), `OSBrand-${weight}`);
}

const favicon = await readFile(path.join(pub, 'favicon.svg'));
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]] as const) {
  // the touch icon gets a solid background (iOS fills transparency with black)
  const png = await sharp(favicon, { density: 384 }).resize(size, size, { fit: 'contain', background: { r: 245, g: 245, b: 247, alpha: name.startsWith('apple') ? 1 : 0 } }).flatten(name.startsWith('apple') ? { background: '#f5f5f7' } : {}).png().toBuffer();
  await writeFile(path.join(pub, name), png);
}

// ── the link-preview card ──
const W = 1200;
const H = 630;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
const bg = ctx.createLinearGradient(0, 0, W, H);
bg.addColorStop(0, '#f5f5f7');
bg.addColorStop(1, '#e6e8ee');
ctx.fillStyle = bg;
ctx.fillRect(0, 0, W, H);

// a fan of covers on the right
const covers = (await readdir(path.join(pub, 'covers'))).filter((f) => /^book_\d+\.svg$/.test(f)).sort().slice(0, 5);
const placements = [
  { x: 790, y: 120, w: 150, a: -8 },
  { x: 910, y: 70, w: 165, a: -2 },
  { x: 1030, y: 110, w: 130, a: 6 },
  { x: 810, y: 330, w: 160, a: 4 },
  { x: 960, y: 320, w: 160, a: -5 },
];
for (const [i, f] of covers.entries()) {
  const p = placements[i]!;
  const png = await sharp(await readFile(path.join(pub, 'covers', f)), { density: 160 }).resize({ width: p.w * 2 }).png().toBuffer();
  const img = await loadImage(png);
  const h = (img.height / img.width) * p.w;
  ctx.save();
  ctx.translate(p.x + p.w / 2, p.y + h / 2);
  ctx.rotate((p.a * Math.PI) / 180);
  ctx.shadowColor = 'rgba(29,29,31,0.35)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 18;
  ctx.drawImage(img, -p.w / 2, -h / 2, p.w, h);
  ctx.restore();
}

// the mark and the words
const mark = await loadImage(path.join(pub, 'brand', 'logo-mark.png'));
ctx.drawImage(mark, 72, 58, (mark.width / mark.height) * 112, 112);
const word = await loadImage(path.join(pub, 'brand', 'wordmark.png'));
ctx.drawImage(word, 180, 94, (word.width / word.height) * 46, 46);

const lines = ['Stories curated,', 'delivered in motion.'];
ctx.fillStyle = '#1c4238';
ctx.font = '700 66px OSBrand-bold';
lines.forEach((l, i) => ctx.fillText(l, 72, 300 + i * 82));
ctx.fillStyle = '#5b5b61';
ctx.font = '400 30px OSBrand-regular';
ctx.fillText('Monthly book boxes, a free library', 72, 430);
ctx.fillText('and comics you can read online.', 72, 472);
await writeFile(path.join(pub, 'og-image.png'), await canvas.encode('png'));

console.log('Wrote og-image.png, icon-192.png, icon-512.png and apple-touch-icon.png in public/');
