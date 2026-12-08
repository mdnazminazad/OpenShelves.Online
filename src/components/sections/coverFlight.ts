/**
 * Flat (perspective-free) cover flights from one section to the next: the path a cover takes, and
 * where its two ends are on the page. Shared by the Inspect section (fan → stage → Curator) and the
 * Catalog (Curator → grid → the Pricing section's plan for two → a reader's card in the Community).
 */

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => t * t * (3 - 2 * t);
const rnd = (i: number) => {
  const x = Math.sin(i * 91.7 + 13.3) * 43758.5453;
  return x - Math.floor(x);
};

/** a cover on screen: its centre, its width and height against the element drawing it, and its turn */
export type Pose = { x: number; y: number; sx: number; sy: number; ry: number; rz: number };

/**
 * A cover part-way (t, 0 to 1) from a to b: it swings out to its own side, rises toward you a little
 * and spins on the way, and is exactly on a at 0 and on b at 1. There is no perspective, so rising
 * shows as growing a little past its size. Its size can change on its own schedule (grow, 0 to 1).
 */
export const flight = (a: Pose, b: Pose, t: number, seed: number, grow = t): Pose & { arc: number } => {
  const arc = Math.sin(t * Math.PI);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bend = (rnd(seed) - 0.5) * 0.3 * dist * arc;
  const rise = 1 + arc * 0.16;
  return {
    x: lerp(a.x, b.x, t) - (dy / dist) * bend,
    y: lerp(a.y, b.y, t) + (dx / dist) * bend,
    sx: lerp(a.sx, b.sx, grow) * rise,
    sy: lerp(a.sy, b.sy, grow) * rise,
    ry: lerp(a.ry, b.ry, t),
    rz: lerp(a.rz, b.rz, t) + arc * (rnd(seed + 12) - 0.5) * 40,
    arc,
  };
};

/** an element's centre on screen (a turn or scale about the centre leaves it where it was) */
export const centreOf = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** the Curator's thumbnail of a book */
export const curatorThumb = (id: string) =>
  document.querySelector<HTMLElement>(`#curator [data-curator-cover="${id}"]`);

/** the cover slot of a book's card in the Catalog grid */
export const catalogBox = (id: string) =>
  document.querySelector<HTMLElement>(`#catalog [data-catalog-cover="${id}"]`);

/** a book's cover among the Pricing section's plan for two */
export const pricingCover = (id: string) =>
  document.querySelector<HTMLElement>(`#pricing [data-pricing-cover="${id}"]`);

/** a book's cover on the card of a reader on that plan, in the Community section */
export const communityCover = (id: string) =>
  document.querySelector<HTMLElement>(`#community [data-community-cover="${id}"]`);
