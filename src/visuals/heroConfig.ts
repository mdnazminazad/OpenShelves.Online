import { API_ORIGIN } from '../lib/apiOrigin';
import type { HeroCardConfig } from '../data/heroCards';
import type { Device, VisualConfig, VisualObject } from './types';

export const deviceFor = (width: number): Device => (width < 768 ? 'mobile' : width < 1100 ? 'tablet' : 'desktop');

/** an object's picture URL: built-in files live on the site, uploads are served by the API */
export const imageUrl = (src: string | null) => {
  if (!src) return '';
  if (src.startsWith('media:')) return `${API_ORIGIN}/api/v1/media/${src.slice(6)}/full`;
  return src;
};

/**
 * Turns the saved settings into the hero's cards for this screen: drops disabled objects and ones
 * hidden on this device, and applies that device's size, speed and position overrides.
 */
export function toHeroCards(config: VisualConfig, width: number): HeroCardConfig[] {
  const device = deviceFor(width);
  return config.objects
    .filter((o) => o.enabled && o.responsive[device]?.visible !== false)
    .map((o: VisualObject): HeroCardConfig => {
      const ov = o.responsive[device] ?? {};
      return {
        image: o.kind === 'image' ? imageUrl(o.src) : `glyph:${o.id}`,
        glyph: o.kind === 'image' ? undefined : { kind: o.kind, icon: o.icon, emoji: o.emoji, color: o.color, shape: o.shape },
        shape: o.shape,
        size: ov.size ?? o.size,
        path: o.style,
        speed: ov.speed ?? o.speed,
        screens: 'all',
        opacity: o.opacity,
        blur: o.blur,
        spin: o.spin,
        dir: o.direction === 'ccw' ? -1 : 1,
        offX: ov.x ?? o.x,
        offY: ov.y ?? o.y,
        angle: o.angle,
        zIndex: o.zIndex,
      };
    });
}
