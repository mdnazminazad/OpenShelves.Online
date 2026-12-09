import { DEFAULT_ANNOUNCEMENT, DEFAULT_FAQ, DEFAULT_FEATURED, DEFAULT_ORDER, DEFAULT_TESTIMONIALS, SECTIONS } from './registry';
import type { HomepageContent, SectionState, StoredHomepage } from './types';

/**
 * The complete page content: what an admin saved, on top of the text the site shipped with. Anything
 * missing falls back to the shipped value, so an empty or older document still renders the whole page.
 */
export function resolveContent(stored: StoredHomepage | null | undefined): HomepageContent {
  const s = stored ?? ({ schemaVersion: 1 } as StoredHomepage);

  const sections: Record<string, SectionState> = {};
  for (const def of SECTIONS) {
    const saved = s.sections?.[def.id];
    const fields: Record<string, string> = {};
    for (const f of def.fields) fields[f.key] = saved?.fields?.[f.key] ?? f.default;
    sections[def.id] = { visible: saved?.visible ?? true, fields };
  }

  const banners = s.banners ?? [];
  const known = new Set<string>([...DEFAULT_ORDER, ...banners.map((b) => `banner:${b.id}`)]);
  const order: string[] = [];
  for (const id of s.order ?? []) if (known.has(id) && !order.includes(id)) order.push(id);
  // anything not mentioned goes where it ships: after the section that precedes it by default
  DEFAULT_ORDER.forEach((id, i) => {
    if (order.includes(id)) return;
    let at = 0;
    for (let k = i - 1; k >= 0; k--) {
      const prev = order.indexOf(DEFAULT_ORDER[k]!);
      if (prev >= 0) {
        at = prev + 1;
        break;
      }
    }
    order.splice(at, 0, id);
  });
  for (const b of banners) {
    const id = `banner:${b.id}`;
    if (order.includes(id)) continue;
    const before = order.indexOf('sendoff');
    order.splice(before >= 0 ? before : order.length, 0, id); // a new banner sits above the closing finale
  }

  return {
    announcement: s.announcement ?? DEFAULT_ANNOUNCEMENT,
    sections,
    order,
    featured: s.featured ?? DEFAULT_FEATURED,
    testimonials: s.testimonials ?? DEFAULT_TESTIMONIALS,
    faq: s.faq ?? DEFAULT_FAQ,
    banners,
    promos: s.promos ?? [],
  };
}

/** only http(s), site paths, #anchors and mailto: links are ever rendered as a link */
export const SAFE_LINK = /^(https?:\/\/[^\s]+|\/(?!\/)[^\s]*|#[A-Za-z0-9_-]+|mailto:[^\s]+)$/;
export const safeHref = (url: string | null | undefined, fallback = '') => (url && SAFE_LINK.test(url.trim()) ? url.trim() : fallback);
