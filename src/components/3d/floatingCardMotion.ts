/**
 * FloatingCardAnimation: where one hero card is at a moment in time, before the page is scrolled.
 * Pure maths, no rendering, so it can be tuned (or reused) on its own.
 *
 * Two kinds of path (set per card in src/data/heroCards.ts):
 *  - burst: the card starts small and far away in the middle of the screen and is flung outward
 *    toward the viewer, curving as it goes and weaving a little side to side, then leaves past an
 *    edge and comes round again on a new heading. Every card has its own pace, curve and weave, so
 *    paths cross and nothing repeats in lockstep.
 *  - drift: the card floats slowly right across the screen at mid depth — in past one edge, through
 *    the headline, out past the opposite edge — on a gently bowed path, turning as it goes.
 *
 * Coordinates: world units = CSS px on the z = 0 plane, x right, y up, z toward the viewer.
 */

export interface FloatInput {
  path: 'burst' | 'drift';
  speed: number;
  /** six per-card random numbers in 0..1 */
  rr: number[];
  /** base heading (radians) */
  theta: number;
  rot: [number, number, number];
  spin: [number, number, number];
  /** rotation speed multiplier (default 1) */
  spinSpeed?: number;
  /** -1 mirrors the path left to right (default 1) */
  dir?: 1 | -1;
  /** shift of the path in px */
  offX?: number;
  offY?: number;
}

export interface FloatPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  alpha: number;
  /** 0..1 how soft the card should be while it is still emerging */
  emerge: number;
  /** motion streak on screen, px, y down */
  streakX: number;
  streakY: number;
  /** changes whenever the card starts a new lap (used to avoid smearing the jump back) */
  lap: number;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

type P3 = { x: number; y: number; z: number };

function burstAt(c: FloatInput, lap: number, u: number, vw: number, vh: number, camDist: number): P3 {
  const heading = c.theta + lap * 2.39996; // golden-angle step: a fresh heading every lap
  const curl = (((c.rr[3] + lap * 0.37) % 1) - 0.5) * 1.3; // how much this lap's path bends
  const lane = 0.35 + 0.65 * Math.sqrt((c.rr[5] + lap * 0.618) % 1);
  const out = 1 - Math.pow(1 - u, 1.8); // leaves the middle quickly, so the centre stays open
  const ang = heading + curl * out;
  const rad = lerp(0.04, lane, out);
  // weave: a small sideways sway across the direction of travel
  const sway = Math.sin(u * Math.PI * (1.5 + c.rr[2]) + c.rr[4] * 6.28) * 0.05 * out;
  const px = -Math.sin(ang);
  const py = Math.cos(ang);
  return {
    x: (Math.cos(ang) * rad + px * sway) * vw * 0.62,
    y: (Math.sin(ang) * rad + py * sway) * vh * 0.66,
    z: lerp(-1500, camDist * 0.35, Math.pow(u, 1.6)), // speeds up as it comes closer
  };
}

function driftAt(c: FloatInput, lap: number, u: number, vw: number, vh: number): P3 {
  // enter on one side, leave on the far side, bowing through the middle
  const a0 = c.theta + lap * 2.2;
  const a1 = a0 + Math.PI + (((c.rr[3] + lap * 0.41) % 1) - 0.5) * 1.1;
  const R = 0.62;
  const sx = Math.cos(a0) * vw * R;
  const sy = Math.sin(a0) * vh * R;
  const ex = Math.cos(a1) * vw * R;
  const ey = Math.sin(a1) * vh * R;
  // control point: off to one side of the straight line, so the path bows
  const bow = (((c.rr[4] + lap * 0.29) % 1) - 0.5) * 0.7;
  const cx = (sx + ex) / 2 - (ey - sy) * bow;
  const cy = (sy + ey) / 2 + (ex - sx) * bow;
  const k = 1 - u;
  return {
    x: k * k * sx + 2 * k * u * cx + u * u * ex,
    y: k * k * sy + 2 * k * u * cy + u * u * ey,
    z: lerp(-380, 260, (c.rr[5] + lap * 0.53) % 1) + Math.sin(u * Math.PI * 2 + c.rr[1] * 6) * 60,
  };
}

/** Pose of one card at stream time `t` (seconds). */
export function floatingCardPose(
  c: FloatInput,
  t: number,
  vw: number,
  vh: number,
  camDist: number,
  reduce: boolean,
  out: FloatPose,
): FloatPose {
  const rate = (c.path === 'burst' ? 0.085 : 0.032) * c.speed * (0.85 + c.rr[2] * 0.3);
  const cyc = c.rr[1] + (reduce ? 0.55 : t * rate);
  const lap = Math.floor(cyc);
  const u = cyc - lap;

  const at = (uu: number) => (c.path === 'burst' ? burstAt(c, lap, uu, vw, vh, camDist) : driftAt(c, lap, uu, vw, vh));
  const p = at(u);

  // direction of travel on screen, from a point a moment later (perspective included)
  const q = at(Math.min(1, u + 0.01));
  const persp = (z: number) => camDist / Math.max(60, camDist - z);
  let dx = q.x * persp(q.z) - p.x * persp(p.z);
  let dy = -(q.y * persp(q.z) - p.y * persp(p.z)); // screen y is down
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;

  const scale = vw / 1440;
  const dir = c.dir ?? 1;
  const tr = t * (c.spinSpeed ?? 1); // time for the turning terms
  if (c.path === 'burst') {
    out.alpha = smoothstep(0.05, 0.32, u) * (1 - smoothstep(0.86, 1, u));
    out.emerge = 1 - smoothstep(0.08, 0.45, u);
    const streak = reduce ? 0 : lerp(12, 1.5, smoothstep(0.18, 0.7, u)) * scale;
    out.streakX = dx * streak * dir;
    out.streakY = dy * streak;
    // mostly facing the screen, leaning and turning a little
    out.rx = Math.sin(tr * c.spin[0] * 0.6 + c.rot[0]) * 0.55;
    out.ry = Math.sin(tr * c.spin[1] * 0.6 + c.rot[1]) * 0.65 * dir;
    out.rz = (c.rot[2] + c.theta * 0.25 + tr * c.spin[2] * 0.5) * dir;
  } else {
    out.alpha = smoothstep(0.0, 0.08, u) * (1 - smoothstep(0.92, 1, u));
    out.emerge = 0;
    const streak = reduce ? 0 : 5 * c.speed * scale; // a light blur in the direction of travel
    out.streakX = dx * streak * dir;
    out.streakY = dy * streak;
    out.rx = Math.sin(tr * 0.21 + c.rot[0] * 3) * 0.35;
    out.ry = Math.sin(tr * 0.17 + c.rot[1] * 3) * 0.45 * dir;
    out.rz = (c.rot[2] + Math.sin(tr * 0.09 + c.rr[0] * 6) * 0.6 + tr * c.spin[2] * 0.25) * dir;
  }
  out.x = p.x * dir + (c.offX ?? 0);
  out.y = p.y + (c.offY ?? 0);
  out.z = p.z;
  out.lap = lap;
  return out;
}
