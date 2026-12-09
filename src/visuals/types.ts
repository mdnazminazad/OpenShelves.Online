import type { CardShape } from '../data/heroCards';

/** Homepage visuals as stored by the API. Mirrors server/src/lib/visuals.ts, which validates every save. */
export type VisualKind = 'image' | 'icon' | 'emoji';
export type VisualStyle = 'burst' | 'drift';
export type Device = 'mobile' | 'tablet' | 'desktop';

export interface DeviceOverride {
  visible?: boolean;
  size?: number;
  speed?: number;
  x?: number;
  y?: number;
}

export interface VisualObject {
  id: string;
  name: string;
  enabled: boolean;
  kind: VisualKind;
  /** '/covers/x.svg' (built in) or 'media:<id>' (uploaded) */
  src: string | null;
  icon: string | null;
  emoji: string | null;
  color: string;
  shape: CardShape;
  size: number;
  x: number;
  y: number;
  angle: number | null;
  speed: number;
  spin: number;
  direction: 'cw' | 'ccw';
  opacity: number;
  blur: number;
  style: VisualStyle;
  zIndex: number;
  responsive: Record<Device, DeviceOverride>;
}

export interface VisualConfig {
  schemaVersion: 1;
  objects: VisualObject[];
}

export const LIMITS = {
  size: [0.3, 2.5],
  speed: [0.1, 3],
  spin: [0, 3],
  opacity: [0.05, 1],
  blur: [0, 1],
  offset: [-60, 60],
  zIndex: [-10, 50],
  maxObjects: 40,
} as const;

/** the images that ship with the site */
export const BUILT_IN_IMAGES = [
  ...Array.from({ length: 8 }, (_, i) => `/covers/book_${i + 1}.svg`),
  ...Array.from({ length: 12 }, (_, i) => `/covers/poster_${String(i + 1).padStart(2, '0')}.svg`),
];

export const newObject = (kind: VisualKind): VisualObject => ({
  id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
  name: kind === 'image' ? 'New image' : kind === 'icon' ? 'New icon' : 'New emoji',
  enabled: true,
  kind,
  src: kind === 'image' ? BUILT_IN_IMAGES[0]! : null,
  icon: kind === 'icon' ? 'star' : null,
  emoji: kind === 'emoji' ? '📚' : null,
  color: kind === 'emoji' ? '#fff3d6' : '#ff6b5d',
  shape: kind === 'image' ? 'portrait' : 'square',
  size: 1,
  x: 0,
  y: 0,
  angle: null,
  speed: 1,
  spin: 1,
  direction: 'cw',
  opacity: 1,
  blur: 0,
  style: 'burst',
  zIndex: 0,
  responsive: { mobile: {}, tablet: {}, desktop: {} },
});
