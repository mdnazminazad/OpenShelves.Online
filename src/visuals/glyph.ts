import { SHAPE_ASPECT } from '../data/heroCards';
import { iconById } from './icons';
import type { VisualObject } from './types';

/** relative luminance of #rrggbb, to pick a readable glyph colour */
const luminance = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

export type GlyphSpec = Pick<VisualObject, 'kind' | 'icon' | 'emoji' | 'color' | 'shape'>;

/**
 * Draws an icon or emoji on a coloured rounded card, to be used as a texture. Done once per object,
 * on a small canvas: no extra DOM and no per-frame cost.
 */
export function drawGlyph(spec: GlyphSpec): HTMLCanvasElement {
  const aspect = SHAPE_ASPECT[spec.shape];
  const w = 384;
  const h = Math.round(w / aspect);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const r = Math.min(w, h) * 0.08;
  ctx.fillStyle = spec.color;
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, r);
  ctx.fill();
  // a soft highlight so flat colours still look like a card
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.6, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = g;
  ctx.fill();

  const unit = Math.min(w, h) * 0.58;
  if (spec.kind === 'emoji') {
    ctx.font = `${unit}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.emoji ?? '📚', w / 2, h / 2 + unit * 0.04);
  } else {
    const ink = luminance(spec.color) > 0.45 ? '#1d1d1f' : '#ffffff';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.7 * (unit / 24);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.translate((w - unit) / 2, (h - unit) / 2);
    ctx.scale(unit / 24, unit / 24);
    ctx.lineWidth = 1.7;
    for (const d of iconById(spec.icon).paths) ctx.stroke(new Path2D(d));
  }
  return canvas;
}
