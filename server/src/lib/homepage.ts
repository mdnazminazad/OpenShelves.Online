import { z } from 'zod';

/**
 * Homepage content: what the admin edits and the public home page renders. The shipped text lives in
 * the front end (src/homepage/registry.ts); this stores what an admin changed. Every part is
 * optional, so an empty document means "use the shipped design".
 */

/** where a button may point: this site (/path, #section), a web page or an email link. Never javascript: or data: */
export const SAFE_LINK = /^(https?:\/\/[^\s]{1,480}|\/(?!\/)[^\s]{0,480}|#[A-Za-z0-9_-]{1,80}|mailto:[^\s]{3,200})$/;
const link = z.string().trim().max(500).refine((v) => v === '' || SAFE_LINK.test(v), 'Use a full http(s) link, a path like /library, a #section or a mailto: link.');
const text = (max: number) => z.string().max(max);
const id = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const media = z.string().regex(/^media:[0-9a-f-]{36}$/, 'Choose an uploaded image.').nullable();
const tone = z.enum(['dark', 'light', 'accent']);

const section = z
  .object({
    visible: z.boolean(),
    // texts by key; keys ending in "Url" are links
    fields: z.record(z.string().regex(/^[A-Za-z0-9]{1,40}$/), z.string().max(1200)),
  })
  .strict()
  .superRefine((s, ctx) => {
    for (const [k, v] of Object.entries(s.fields)) {
      if (/Url$/.test(k) && v.trim() !== '' && !SAFE_LINK.test(v.trim())) ctx.addIssue({ code: 'custom', path: ['fields', k], message: 'Use a full http(s) link, a path like /library, a #section or a mailto: link.' });
    }
    if (Object.keys(s.fields).length > 80) ctx.addIssue({ code: 'custom', path: ['fields'], message: 'Too many fields.' });
  });

export const FEATURED_MODES = ['featured', 'manual', 'newest', 'most_viewed', 'top_rated', 'category'] as const;

export const homepageSchema = z
  .object({
    schemaVersion: z.literal(1),
    announcement: z.object({ enabled: z.boolean(), text: text(200), linkLabel: text(60), linkUrl: link, tone, dismissible: z.boolean() }).strict().optional(),
    sections: z.record(z.string().regex(/^[a-z]{2,20}$/), section).optional(),
    order: z.array(z.string().regex(/^(?:[a-z]{2,20}|banner:[A-Za-z0-9_-]{1,40})$/)).max(60).optional(),
    featured: z
      .object({
        mode: z.enum(FEATURED_MODES),
        ids: z.array(z.string().uuid()).max(24),
        categorySlug: z.string().regex(/^[a-z0-9-]{1,120}$/).nullable(),
        limit: z.number().int().min(1).max(12),
      })
      .strict()
      .optional(),
    testimonials: z.array(z.object({ id, enabled: z.boolean(), quote: text(500), name: text(80), role: text(120), rating: z.number().int().min(1).max(5), plan: text(80) }).strict()).max(12).optional(),
    faq: z.array(z.object({ id, enabled: z.boolean(), question: text(200), answer: text(1500) }).strict()).max(40).optional(),
    banners: z.array(z.object({ id, enabled: z.boolean(), title: text(120), text: text(400), buttonLabel: text(60), buttonUrl: link, tone, imageSrc: media }).strict()).max(10).optional(),
    promos: z.array(z.object({ id, enabled: z.boolean(), title: text(80), text: text(300), emoji: text(16).nullable(), imageSrc: media, buttonLabel: text(60), buttonUrl: link, tone }).strict()).max(8).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    const dup = (list: Array<{ id: string }> | undefined, name: string) => {
      const seen = new Set<string>();
      list?.forEach((x, i) => {
        if (seen.has(x.id)) ctx.addIssue({ code: 'custom', path: [name, i, 'id'], message: 'Duplicate id.' });
        seen.add(x.id);
      });
    };
    dup(c.testimonials, 'testimonials');
    dup(c.faq, 'faq');
    dup(c.banners, 'banners');
    dup(c.promos, 'promos');
    if (c.order && new Set(c.order).size !== c.order.length) ctx.addIssue({ code: 'custom', path: ['order'], message: 'Duplicate section in the order.' });
  });

export type HomepageContent = z.infer<typeof homepageSchema>;

export const EMPTY_HOMEPAGE: HomepageContent = { schemaVersion: 1 };

/** Stored JSON that no longer validates (hand-edited, older format) falls back to the shipped design */
export function parseStoredHomepage(value: unknown): HomepageContent {
  const parsed = homepageSchema.safeParse(value);
  return parsed.success ? parsed.data : EMPTY_HOMEPAGE;
}
