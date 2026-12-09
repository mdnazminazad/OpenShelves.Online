import { z } from 'zod';

/**
 * Homepage visuals: the floating objects around the hero headline. This file defines the shape and
 * limits of the settings (validated on every save), shared by the admin API and the public endpoint.
 */

export const SHAPES = ['portrait', 'tall', 'square', 'landscape', 'wide'] as const;
export const STYLES = ['burst', 'drift'] as const;
export const KINDS = ['image', 'icon', 'emoji'] as const;
export const MAX_OBJECTS = 40; // each object is a textured plane in one WebGL canvas: cheap, but not free

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #ff6b5d.');
const num = (min: number, max: number) => z.number().finite().min(min).max(max);

const device = z
  .object({
    visible: z.boolean().optional(),
    size: num(0.2, 3).optional(),
    speed: num(0.1, 3).optional(),
    x: num(-60, 60).optional(),
    y: num(-60, 60).optional(),
  })
  .strict();

const imageSrc = z.string().regex(/^(\/covers\/[A-Za-z0-9_.-]{1,80}\.(svg|webp|png|jpg)|media:[0-9a-f-]{36})$/, 'Choose an image from the library or upload one.');

export const visualObjectSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    name: z.string().trim().max(60),
    enabled: z.boolean(),
    kind: z.enum(KINDS),
    src: imageSrc.nullable(),
    icon: z.string().regex(/^[a-z0-9-]{1,40}$/).nullable(),
    emoji: z.string().trim().min(1).max(16).nullable(),
    color: hex,
    shape: z.enum(SHAPES),
    size: num(0.3, 2.5), // relative size, 1 = a standard cover
    x: num(-60, 60), // shifts the object's path sideways, in % of the screen width
    y: num(-60, 60), // and up/down, in % of the screen height
    angle: num(0, 360).nullable(), // heading it sets off at; null = automatic
    speed: num(0.1, 3),
    spin: num(0, 3), // rotation speed: 0 = no extra turning, 1 = normal
    direction: z.enum(['cw', 'ccw']),
    opacity: num(0.05, 1),
    blur: num(0, 1),
    style: z.enum(STYLES),
    zIndex: z.number().int().min(-10).max(50),
    responsive: z.object({ mobile: device, tablet: device, desktop: device }).strict(),
  })
  .strict()
  .superRefine((o, ctx) => {
    if (o.kind === 'image' && !o.src) ctx.addIssue({ code: 'custom', path: ['src'], message: 'Choose an image.' });
    if (o.kind === 'icon' && !o.icon) ctx.addIssue({ code: 'custom', path: ['icon'], message: 'Choose an icon.' });
    if (o.kind === 'emoji' && !o.emoji) ctx.addIssue({ code: 'custom', path: ['emoji'], message: 'Enter an emoji.' });
  });

export const visualConfigSchema = z
  .object({
    schemaVersion: z.literal(1),
    objects: z.array(visualObjectSchema).max(MAX_OBJECTS),
  })
  .strict()
  .superRefine((c, ctx) => {
    const seen = new Set<string>();
    c.objects.forEach((o, i) => {
      if (seen.has(o.id)) ctx.addIssue({ code: 'custom', path: ['objects', i, 'id'], message: 'Duplicate id.' });
      seen.add(o.id);
    });
  });

export type VisualObject = z.infer<typeof visualObjectSchema>;
export type VisualConfig = z.infer<typeof visualConfigSchema>;

export async function defaultConfig(): Promise<VisualConfig> {
  const { DEFAULT_OBJECTS } = await import('./visualDefaults.js');
  return { schemaVersion: 1, objects: structuredClone(DEFAULT_OBJECTS) };
}

/** Parses stored JSON; anything invalid (hand-edited rows, older formats) falls back to the default design */
export async function parseStoredConfig(value: unknown): Promise<VisualConfig> {
  const parsed = visualConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : defaultConfig();
}
