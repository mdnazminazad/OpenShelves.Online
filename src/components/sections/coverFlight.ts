/**
 * Flat (perspective-free) cover flights from one section to the next: the path a cover takes, and
 * where its two ends are on the page. Shared by the Inspect section (fan → stage → Curator) and the
 * Catalog (Curator → grid → the Pricing section's plan for two → a reader's card in the Community →
 * the FAQ → the send-off's black box).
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

/** a book's cover under the FAQ section's introduction */
export const faqCover = (id: string) =>
  document.querySelector<HTMLElement>(`#faq [data-faq-cover="${id}"]`);

/**
 * Where a cover is to land: its centre on screen, its width and height, and its turn (degrees); and
 * where on the page that place is, which times the landing.
 */
export type Spot = { x: number; y: number; w: number; h: number; tilt: number; pageY: number };

/** a cover's place given by an element, turned by its data-tilt */
export const spotOf = (el: HTMLElement | null): Spot | null => {
  if (!el) return null;
  const { x, y } = centreOf(el);
  return {
    x,
    y,
    w: el.offsetWidth,
    h: el.offsetHeight,
    tilt: Number(el.dataset.tilt) || 0,
    pageY: y + window.scrollY,
  };
};

/** how far the dashed frame behind the send-off's black box reaches above and below it, as a share of its height */
export const SEND_OFF_FRAME = 0.24;

/**
 * The send-off's black box on its pinned stage (vw × vh), the size of the covers around it, and how far
 * its dashed frame reaches (`frame`, as SEND_OFF_FRAME). On wide screens it sits on the right, level with
 * the copy. On narrower ones it spans the screen under the copy, which ends `below` px down the stage:
 * from half-way down, or lower if the copy reaches further; and where the screen is too short for it
 * there, its frame draws in and then the box itself gets smaller (to no less than half its size)
 */
export const sendOffBox = (vw: number, vh: number, below = 0) => {
  const small = vw < 1024;
  const full = small ? vw * 0.9 : vw * 0.37; // its usual width
  let w = full;
  let h = w * 0.5625; // 16:9
  let y = small ? vh * 0.5 : vh * 0.5 - h / 2;
  let frame = SEND_OFF_FRAME;
  if (small) {
    const gap = 16;
    const top = below + gap; // a little air under the copy
    const room = vh - gap - top; // from there to just above the bottom of the screen
    if (room >= h * 0.5) {
      h = Math.min(h, room);
      w = h / 0.5625;
      frame = clamp((room / h - 1) / 2, 0, SEND_OFF_FRAME);
      y = Math.min(Math.max(y, top + h * frame), vh - gap - h * (1 + frame));
    }
  }
  const x = small ? (vw - w) / 2 : vw * 0.58;
  // the covers keep a readable size on narrow screens, and shrink with the box where it had to shrink
  const cw = small ? Math.max((40 * w) / full, w * 0.1) : w * 0.115;
  return { small, x, y, w, h, cx: x + w / 2, cy: y + h / 2, cw, ch: cw * 1.33, frame };
};

/**
 * Where the Curator's match k of n stands in that box, from its middle: fanned out a little, facing
 * you, clear of the band of covers spinning around it
 */
export const sendOffPick = (k: number, n: number, box: ReturnType<typeof sendOffBox>) => {
  const c = k - (n - 1) / 2;
  return { dx: c * box.cw * 0.8, dy: c * box.ch * 0.06 - box.ch * 0.08, tilt: c * 10 };
};

/**
 * A book's place standing in the send-off's black box, if it is one of the Curator's matches there.
 * The stage it stands on is pinned while the send-off plays, so its landing is timed from where it
 * would be on the page if the stage scrolled on: with the box in the middle of the screen, that is as
 * the stage pins. (Covers only fly on wide screens, where the copy doesn't move the box.)
 */
export const sendOffSpot = (id: string): Spot | null => {
  const picks = [...document.querySelectorAll<HTMLElement>('#contact [data-sendoff-cover]')];
  const k = picks.findIndex((el) => el.dataset.sendoffCover === id);
  const stage = document.querySelector<HTMLElement>('#contact [data-sendoff-stage]');
  const track = document.getElementById('contact');
  if (k < 0 || !stage || !track) return null;
  const box = sendOffBox(window.innerWidth, window.innerHeight);
  const { dx, dy, tilt } = sendOffPick(k, picks.length, box);
  const on = stage.getBoundingClientRect();
  return {
    x: on.left + box.cx + dx,
    y: on.top + box.cy + dy,
    w: box.cw,
    h: box.ch,
    tilt,
    pageY: track.getBoundingClientRect().top + window.scrollY + box.cy + dy,
  };
};
