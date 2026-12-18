import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { heroCardsFor, SHAPE_ASPECT } from '../../data/heroCards';
import { drawGlyph } from '../../visuals/glyph';
import type { HeroCardConfig } from '../../data/heroCards';
import { floatingCardPose } from './floatingCardMotion';
import type { FloatPose } from './floatingCardMotion';

/**
 * Opening scene: a loader counts up while the covers load, then the covers burst out of the
 * centre in a spiral, drift and tumble around the headline in 3D, and settle into a tilted
 * wall of covers beside a closing line as you scroll. Rendered with Three.js; each cover runs a small shader that adds motion
 * blur, depth-of-field blur and an RGB split that grows with how fast the cover is moving.
 *
 * Mouse: the camera leans toward the cursor, covers near the cursor are pushed aside, and the
 * cover under the cursor comes into focus and turns toward you.
 */

interface CardSeed {
  src: string;
  cfg: HeroCardConfig;
  /** width and height relative to a standard 3:4 cover, from the card's shape and size */
  fw: number;
  fh: number;
  orbitR: number; // share of viewport width
  theta: number;
  speed: number;
  y: number; // share of viewport height
  zOff: number;
  rot: [number, number, number];
  spin: [number, number, number];
  bob: number;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const makeSeeds = (cfgs: HeroCardConfig[]): CardSeed[] => {
  const count = cfgs.length;
  // deterministic pseudo-random, so the layout is the same on every visit
  let s = 11;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return Array.from({ length: count }, (_, i) => ({
    src: cfgs[i].image,
    cfg: cfgs[i],
    fw: cfgs[i].size * Math.sqrt(SHAPE_ASPECT[cfgs[i].shape] / 0.75),
    fh: (cfgs[i].size * Math.sqrt(SHAPE_ASPECT[cfgs[i].shape] / 0.75) * 0.75) / SHAPE_ASPECT[cfgs[i].shape],
    orbitR: 0.14 + rnd() * 0.46,
    theta: (() => {
      const auto = (i / count) * Math.PI * 2 + rnd() * 0.6; // always draw the number, so one card's heading never shifts the others
      const set = cfgs[i].angle;
      return set != null ? (set * Math.PI) / 180 : auto;
    })(),
    speed: 0.07 + rnd() * 0.05,
    y: (rnd() - 0.5) * 0.95,
    zOff: (rnd() - 0.5) * 260,
    rot: [(rnd() - 0.5) * 1.2, (rnd() - 0.5) * 1.6, (rnd() - 0.5) * 0.9],
    spin: [(rnd() - 0.5) * 0.45, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.2],
    bob: rnd() * Math.PI * 2,
  }));
};

/* ------------------------------------------------------------------ */
/*  Shader                                                             */
/* ------------------------------------------------------------------ */

// The plane is drawn larger than the cover (uPad) so blur can spill past its edges.
const PAD = 1.7;

// Depth of field while the covers float: sharp from SWIRL_FOCUS (a little in front of the headline)
// toward you, softening the further back a cover is, softest SWIRL_DEPTH behind that (world units)
const SWIRL_FOCUS = 150;
const SWIRL_DEPTH = 1650;

// names shown beside each formation, in order: carousel, ring, shelf, drum, field, stack
const FORM_LABELS = ['Thrillers', 'Romance', 'Classics', 'Sci-fi', 'Fantasy', 'Poetry'];

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uAlpha;
  uniform float uBlur;    // depth-of-field radius, in cover UV units
  uniform vec2  uShift;   // motion vector, in cover UV units
  uniform vec2  uSize;    // cover size in px, for the rounded corners
  uniform float uPad;
  uniform vec3  uBack;
  uniform vec2  uCrop;   // share of the artwork shown across / down, to fill the card's shape
  varying vec2 vUv;

  vec4 art(vec2 p) {
    return texture2D(uMap, (p - 0.5) * uCrop + 0.5);
  }

  float coverMask(vec2 p) {
    vec2 q = abs(p - 0.5) * uSize;
    vec2 h = uSize * 0.5 - 5.0;
    float d = length(max(q - h, 0.0)) - 5.0;
    return 1.0 - smoothstep(-0.75, 0.75, d);
  }

  void main() {
    vec2 uv = (vUv - 0.5) * uPad + 0.5;
    bool front = gl_FrontFacing;
    if (!front) uv.x = 1.0 - uv.x;

    vec3 rgb = vec3(0.0);
    float a = 0.0;
    const int N = 16;
    vec2 split = uShift * 0.3 + vec2(uBlur * 0.35, 0.0);
    // how hard the cover is streaking: drives the warm/cool light fringes
    float streak = clamp(length(uShift) * 10.0, 0.0, 1.0);

    for (int i = 0; i < N; i++) {
      float fi = float(i);
      float t = (fi + 0.5) / float(N) - 0.5;
      float ang = fi * 2.39996;
      vec2 disc = vec2(cos(ang), sin(ang)) * sqrt((fi + 0.5) / float(N)) * uBlur;
      vec2 base = uv + uShift * t * 2.0 + disc;

      vec2 uvR = base + split;
      vec2 uvB = base - split;
      float mR = coverMask(uvR);
      float mG = coverMask(base);
      float mB = coverMask(uvB);

      // both sides show the artwork (the back is mirrored back to readable above), slightly dimmed behind
      vec3 c = vec3(art(uvR).r * mR, art(base).g * mG, art(uvB).b * mB);
      if (!front) c = mix(c, uBack * vec3(mR, mG, mB), 0.18);

      // light-leak fringes: the trail glows orange fading to pale yellow, the leading edge goes blue
      float m = (mR + mG + mB) / 3.0;
      vec3 warm = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.88, 0.5), smoothstep(0.15, 0.5, t));
      vec3 cool = mix(vec3(0.22, 0.42, 1.0), vec3(0.78, 0.55, 1.0), smoothstep(-0.15, -0.5, t));
      vec3 tint = t > 0.0 ? warm : cool;
      float k = streak * smoothstep(0.04, 0.38, abs(t)) * (t > 0.0 ? 1.0 : 0.7);
      c = mix(c, tint * m, k);
      rgb += c;
      a += (mR + mG + mB) / 3.0;
    }

    rgb /= float(N);
    a /= float(N);
    gl_FragColor = vec4(rgb, a) * uAlpha;
  }
`;

// The aura the covers pour out of: a soft, pale glow with slowly turning colour lobes and faint
// rays. Kept light so the headline (difference blend) stays dark and readable on top of it.
// Output is premultiplied.
const auraFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpen;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    // soft radial falloff, breathing gently
    float breathe = 1.0 + 0.04 * sin(uTime * 0.9);
    float glow = exp(-pow(r * 1.55 / breathe, 2.0));
    float core = exp(-pow(r * 4.2, 2.0));

    // faint rays turning slowly
    float rays = 0.5 + 0.5 * sin(a * 7.0 + uTime * 0.35) * sin(a * 3.0 - uTime * 0.22);
    rays = mix(1.0, 0.75 + 0.5 * rays, smoothstep(0.05, 0.6, r));

    // three pastel lobes drifting around the centre
    vec3 coral = vec3(1.0, 0.62, 0.50);
    vec3 amber = vec3(1.0, 0.84, 0.58);
    vec3 lilac = vec3(0.78, 0.72, 1.0);
    float w1 = 0.5 + 0.5 * cos(a - uTime * 0.25);
    float w2 = 0.5 + 0.5 * cos(a - uTime * 0.25 + 2.094);
    float w3 = 0.5 + 0.5 * cos(a - uTime * 0.25 + 4.189);
    vec3 tint = (coral * w1 + amber * w2 + lilac * w3) / (w1 + w2 + w3);
    vec3 col = mix(tint, vec3(1.0, 0.98, 0.95), core); // near-white heart

    float alpha = clamp(glow * rays * 0.78 + core * 0.4, 0.0, 0.82) * uOpen;
    gl_FragColor = vec4(col * alpha, alpha);
  }
`;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export const CoverSwirl: React.FC<{
  children?: React.ReactNode;
  /** the floating cards; the built-in list when omitted (see useHeroVisuals) */
  cards?: HeroCardConfig[];
  /** names listed beside the formations (the library's categories); the built-in names when omitted */
  labels?: string[];
  /** each name's own covers: they take over the formation while that name is up ([] = no books yet, null = unknown) */
  shelves?: Array<Array<{ src: string; href: string }> | null>;
  /** the page each name opens, in the same order as `labels` */
  labelLinks?: string[];
  /** the page each library cover opens (cover address → page); demo pictures open nothing */
  coverLinks?: Record<string, string>;
  /** skip the loader and play a short intro: used by the admin's live preview */
  quick?: boolean;
}> = ({ children, cards: cardList, labels, shelves, labelLinks, coverLinks, quick = false }) => {
  const names = labels && labels.length ? labels : FORM_LABELS;
  // one stop per name; a long list gets shorter stops so the scene doesn't go on for ever
  const steps = Math.max(2, names.length);
  const fstep = steps <= 6 ? 1.4 : Math.max(0.9, 7 / (steps - 1)); // screens of scrolling per stop
  const stopsRef = useRef({ steps, fstep, shelves, coverLinks });
  stopsRef.current = { steps, fstep, shelves, coverLinks };
  const emptyRef = useRef<HTMLParagraphElement>(null);
  const wordsRef = useRef<HTMLUListElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stackTextRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);

  const [loaded, setLoaded] = useState(quick); // loader finished
  const [loaderGone, setLoaderGone] = useState(quick);
  const [revealed, setRevealed] = useState(quick); // headline letters start dropping in
  const startRef = useRef<number | null>(null); // time the intro started

  const isSmall = typeof window !== 'undefined' && window.innerWidth < 768;
  const seeds = useMemo(
    () => makeSeeds(cardList ?? heroCardsFor(typeof window !== 'undefined' ? window.innerWidth : 1440)),
    [cardList],
  );

  // Lock scrolling while the loader is up
  useEffect(() => {
    if (loaderGone) return;
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, [loaderGone]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true });
    } catch {
      // No WebGL: skip the scene, still show the headline
      setLoaded(true);
      setRevealed(true);
      setLoaderGone(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, isSmall ? 1.5 : 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    stage.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group);
    const camera = new THREE.PerspectiveCamera(30, 1, 10, 10000);

    /* ---------- aura in the middle: glows up after the loader, the covers pour out of it ---------- */
    const holeGeo = new THREE.PlaneGeometry(1, 1);
    const holeMat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: auraFragment,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      premultipliedAlpha: true,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 } },
    });
    const hole = new THREE.Mesh(holeGeo, holeMat);
    hole.renderOrder = -1; // always drawn first, behind the covers
    hole.position.set(0, 0, -60);
    scene.add(hole);

    /* ---------- loading with a real progress counter ---------- */
    let shownProgress = 0;
    let realProgress = 0;
    const loadStart = performance.now();
    const manager = new THREE.LoadingManager();
    manager.onProgress = (_url, done, total) => {
      realProgress = done / total;
    };
    const loader = new THREE.TextureLoader(manager);
    const textures = new Map<string, THREE.Texture>();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    for (const seed of seeds) {
      if (textures.has(seed.src)) continue;
      // an icon or emoji is drawn on a small canvas once; pictures are loaded
      const tex = seed.cfg.glyph ? new THREE.CanvasTexture(drawGlyph(seed.cfg.glyph)) : loader.load(seed.src);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, maxAniso);
      textures.set(seed.src, tex);
    }
    if (![...seeds].some((s) => !s.cfg.glyph)) realProgress = 1; // nothing to download

    /* ---------- cards ---------- */
    // per-cover random numbers for the formations (deterministic)
    let rs = 7;
    const rand = () => {
      rs = (rs * 16807) % 2147483647;
      return (rs - 1) / 2147483646;
    };
    const geometry = new THREE.PlaneGeometry(1, 1);
    const cards = seeds.map((seed) => {
      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        premultipliedAlpha: true,
        uniforms: {
          uMap: { value: textures.get(seed.src) },
          uAlpha: { value: 0 },
          uBlur: { value: 0 },
          uShift: { value: new THREE.Vector2() },
          uSize: { value: new THREE.Vector2(100, 133) },
          uPad: { value: PAD },
          uBack: { value: new THREE.Color('#e9e6df') },
          uCrop: { value: new THREE.Vector2(1, 1) },
        },
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = seed.cfg.zIndex ?? 0; // higher draws in front
      group.add(mesh);
      return {
        mesh,
        material,
        prev: new THREE.Vector2(NaN, NaN),
        push: new THREE.Vector2(),
        hover: 0,
        shift: new THREE.Vector2(),
        wake: 0, // blur left behind by the cursor
        own: textures.get(seed.src)!, // the picture it floats in with
        vis: 1, // fades to 0 while a category with no books is up
        href: undefined as string | undefined, // the page a click on it opens
        rr: [rand(), rand(), rand(), rand(), rand(), rand()],
      };
    });

    /* ---------- each category's covers, loaded once their addresses arrive ---------- */
    const shelfLoader = new THREE.TextureLoader(); // not the intro's: these must not hold up the loading counter
    let asked: typeof shelves;
    const preload = (list: NonNullable<typeof shelves>) => {
      for (const { src } of list.flatMap((s) => s ?? [])) {
        if (textures.has(src)) continue;
        const tex = shelfLoader.load(src);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(8, maxAniso);
        textures.set(src, tex);
      }
    };

    /* ---------- sizing ---------- */
    let vw = 0;
    let vh = 0;
    let camDist = 0;
    let cardW = 0;
    let cardH = 0;
    const resize = () => {
      vw = stage.clientWidth;
      vh = stage.clientHeight;
      renderer.setSize(vw, vh, false);
      renderer.domElement.style.width = `${vw}px`;
      renderer.domElement.style.height = `${vh}px`;
      camera.aspect = vw / vh;
      // one world unit = one CSS pixel on the z=0 plane
      camDist = vh / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.near = 10;
      camera.far = camDist * 4;
      camera.updateProjectionMatrix();
      cardW = clamp(vw * 0.086, 78, 155);
      cardH = cardW * (4 / 3);
      for (const c of cards) {
        c.mesh.scale.set(cardW * PAD, cardH * PAD, 1);
        (c.material.uniforms.uSize.value as THREE.Vector2).set(cardW, cardH);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stage);

    /* ---------- pointer ---------- */
    const pointer = { x: 0, y: 0, px: -1e5, py: -1e5, lpx: NaN, lpy: NaN, vx: 0, vy: 0, active: false };
    const cam = { x: 0, y: 0 };
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const onPointerMove = (e: PointerEvent) => {
      const r = stage.getBoundingClientRect();
      pointer.px = e.clientX - r.left - r.width / 2;
      pointer.py = e.clientY - r.top - r.height / 2;
      pointer.x = (pointer.px / r.width) * 2;
      pointer.y = (pointer.py / r.height) * 2;
      pointer.active = e.pointerType === 'mouse';
    };
    const onPointerLeave = () => {
      pointer.active = false;
      pointer.px = pointer.py = -1e5;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);

    /* ---------- clicking a cover opens its book or comic ---------- */
    // the drawn plane is bigger than the cover (room for blur), so only the cover itself counts; faded-out covers don't
    const cardAt = (px: number, py: number) => {
      ndc.set((px / vw) * 2, -(py / vh) * 2);
      raycaster.setFromCamera(ndc, camera);
      for (const hit of raycaster.intersectObjects(cards.map((c) => c.mesh), false)) {
        const uv = hit.uv;
        if (!uv || Math.abs(uv.x - 0.5) > 0.5 / PAD || Math.abs(uv.y - 0.5) > 0.5 / PAD) continue;
        const i = cards.findIndex((c) => c.mesh === hit.object);
        if ((cards[i].material.uniforms.uAlpha.value as number) > 0.35) return i;
      }
      return -1;
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as Element;
      // only clicks on the scene itself: not the navbar, a button, a link or a dialog
      if (!trackRef.current?.contains(target) || target.closest('a, button, input, label')) return;
      const r = stage.getBoundingClientRect();
      const i = cardAt(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
      const href = i >= 0 ? cards[i].href : undefined;
      if (href) window.location.assign(href);
    };
    window.addEventListener('click', onClick);

    /* ---------- loop ---------- */
    let raf = 0;
    let last = performance.now();
    let clock = 0;
    let smooth = 0;
    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    if (trackRef.current) io.observe(trackRef.current);

    const tmp = new THREE.Vector3();
    const euler = new THREE.Euler();
    const swirlQ = new THREE.Quaternion();
    const wallQ = new THREE.Quaternion();
    const wallEuler = new THREE.Euler();
    const wallCentre = new THREE.Vector3();
    const axX = new THREE.Vector3();
    const axY = new THREE.Vector3();

    /* ---------- formations the covers fly between as you keep scrolling ---------- */
    type Pose = { p: THREE.Vector3; q: THREE.Quaternion; s: number; a: number };
    const mkPose = (): Pose => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1, a: 1 });
    const poseA = mkPose();
    const poseB = mkPose();
    const poseW = mkPose();
    const poseR = mkPose();
    const tiltQ = new THREE.Quaternion();
    const ea = new THREE.Euler();
    const qa = new THREE.Quaternion();
    const wrap = (v: number, span: number) => ((((v + span / 2) % span) + span) % span) - span / 2;
    const lerpPose = (from: Pose, to: Pose, t: number) => {
      from.p.lerp(to.p, t);
      from.q.slerp(to.q, t);
      from.s = lerp(from.s, to.s, t);
      from.a = lerp(from.a, to.a, t);
    };
    const n = cards.length;

    // the rolodex: covers stand edge-on around a vertical axis, fanned out like index cards
    const ringPose = (i: number, out: Pose) => {
      const small = vw < 768;
      const R = small ? vw * 0.3 : Math.min(vw * 0.17, 300);
      const a = (i / n) * Math.PI * 2 + clock * 0.25 + cam.x * 0.4;
      tiltQ.setFromEuler(ea.set(0.16, 0, 0));
      out.p.set(Math.sin(a) * R, 0, Math.cos(a) * R).applyQuaternion(tiltQ);
      out.q.copy(tiltQ).multiply(qa.setFromEuler(ea.set(0, a + Math.PI / 2, 0)));
      out.s = small ? 1 : 1.3;
      out.a = 1;
    };

    // the tilted wall at the end of the hero
    const wallPose = (i: number, out: Pose) => {
      const small = vw < 768;
      const cols = small ? 4 : 6;
      const rows = Math.ceil(n / cols);
      const sl = easeInOut(wallSlide);
      const WS = small ? lerp(1.5, 1.25, sl) : lerp(2.1, 1.7, sl);
      const gapX = cardW * WS * 1.13;
      const gapY = cardH * WS * 1.1;
      const col = i % cols;
      const row = Math.floor(i / cols);
      wallCentre.set(small ? 0 : lerp(0, -vw * 0.25, sl), small ? lerp(0, vh * 0.2, sl) : 0, -170);
      wallQ.setFromEuler(wallEuler.set(-0.82, 0.26, 0.5, 'XYZ'));
      out.p
        .set(
          (col - (cols - 1) / 2) * gapX,
          ((rows - 1) / 2 - row) * gapY + (col % 2) * gapY * 0.5 + Math.sin(clock * 0.3 + col) * 10,
          0,
        )
        .applyQuaternion(wallQ)
        .add(wallCentre);
      out.q.copy(wallQ);
      out.s = WS;
      out.a = 1;
    };

    // 0 carousel · 1 ring · 2 shelf grid · 3 drum · 4 field · 5 stack
    const FORMS = 6;
    const formation = (k: number, i: number, out: Pose) => {
      const small = vw < 768;
      const m = small ? 0.72 : 1; // smaller covers on phones
      const r = cards[i].rr;
      out.a = 1;
      out.q.identity();
      if (k === 0) {
        // carousel: an open curved strip; covers travel along the front of a cylinder and slip
        // out of sight at its edges, where they wrap round
        const R = small ? vw * 0.5 : Math.min(vw * 0.24, 440);
        const step = 0.46; // about a cover width apart, with a small gap
        const a = wrap(i * step - clock * 0.12, n * step);
        tiltQ.setFromEuler(ea.set(0.12, 0, 0));
        out.p.set(Math.sin(a) * R, 0, Math.cos(a) * R - R).applyQuaternion(tiltQ);
        out.q.copy(tiltQ).multiply(qa.setFromEuler(ea.set(0, a, 0)));
        out.s = 1.25 * m;
        out.a = 1 - smoothstep(1.2, 1.5, Math.abs(a));
      } else if (k === 1) {
        // ring: two flat circles of covers pointing outward, slowly turning
        const outer = i % 2 === 0;
        const R1 = small ? vw * 0.36 : Math.min(vw * 0.17, 300);
        const rad = outer ? R1 : R1 * 0.56;
        const a = (i / n) * Math.PI * 2 + clock * (outer ? 0.1 : -0.08);
        tiltQ.setFromEuler(ea.set(0.1, -0.25, 0));
        out.p.set(Math.cos(a) * rad, Math.sin(a) * rad, outer ? 0 : -30).applyQuaternion(tiltQ);
        out.q.copy(tiltQ).multiply(qa.setFromEuler(ea.set(0, 0, a - Math.PI / 2)));
        out.s = (outer ? 1 : 0.8) * m;
      } else if (k === 2) {
        // shelf: a straight grid of large covers, columns sliding in opposite directions
        const S = 1.85 * m;
        const gx = cardW * S * 1.07;
        const gy = cardH * S * 1.07;
        const rows = Math.ceil(n / 3);
        const col = i % 3;
        const row = Math.floor(i / 3);
        const dir = col === 1 ? -1 : 1;
        const y = wrap(((rows - 1) / 2 - row) * gy + clock * 30 * dir + (col === 1 ? gy * 0.5 : 0), rows * gy);
        out.p.set((col - 1) * gx, y, 0);
        out.s = S;
      } else if (k === 3) {
        // drum: covers wrapped round a horizontal cylinder that keeps rolling
        const S = 1.5 * m;
        const rows = Math.ceil(n / 3);
        const col = i % 3;
        const row = Math.floor(i / 3);
        const R = (rows * cardH * S * 1.04) / (Math.PI * 2);
        const a = (row / rows) * Math.PI * 2 + clock * 0.18;
        tiltQ.setFromEuler(ea.set(0, -0.35, 0));
        out.p.set((col - 1) * cardW * S * 1.06, Math.sin(a) * R, Math.cos(a) * R - R).applyQuaternion(tiltQ);
        out.q.copy(tiltQ).multiply(qa.setFromEuler(ea.set(-a, 0, 0)));
        out.s = S;
      } else if (k === 4) {
        // field: a cluster in the middle, the rest scattered deep and drifting toward you
        if (i < 9) {
          out.p.set((r[0] - 0.5) * cardW * 3.2 * m, (r[1] - 0.5) * cardH * 2.4 * m, -60 + r[2] * 120);
          out.q.setFromEuler(ea.set(0, 0, (r[3] - 0.5) * 0.1));
          out.s = 1.3 * m;
        } else {
          const z = wrap(r[2] * 2200 + clock * 110, 2200) - 900;
          out.p.set((r[0] - 0.5) * (small ? vw * 1.2 : vw * 0.55), (r[1] - 0.5) * vh * 1.1, z);
          out.s = 0.5 * m;
          out.a = clamp((200 - z) / 200) * clamp((z + 2000) / 400);
        }
      } else {
        // stack: a loose pile of big covers
        out.p.set((r[0] - 0.5) * cardW * 3 * m, (r[1] - 0.5) * cardH * 1.6 * m, i * 2);
        out.q.setFromEuler(ea.set(0, 0, (r[2] - 0.5) * 0.4));
        out.s = 2.3 * m;
      }
      out.p.x += small ? 0 : vw * 0.2;
      out.p.y += small ? -vh * 0.17 : 0;
    };
    let sv = 0; // scroll, in viewport heights
    let wallSlide = 0; // 0: wall fills the screen, 1: wall on the left beside the text
    let lastActive = '';
    const tickEls = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-tick]') ?? []);

    const fp: FloatPose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, alpha: 0, emerge: 0, streakX: 0, streakY: 0, lap: 0 };
    const laps: number[] = new Array(n).fill(-1); // which fly-through lap each cover is on
    let streamClock = 0; // runs only while the page sits at the top; slows to a stop as scrolling takes over
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dtReal = Math.min(0.25, (now - last) / 1000);
      const dt = Math.min(0.05, dtReal);
      last = now;
      // frame-rate independent easing: same feel at 30, 60 or 120 fps
      const ease = (rate: number) => 1 - Math.exp(-rate * dtReal);

      // loader counter: follows real progress, paced by time (not frames) over at least ~1.1s
      if (startRef.current === null) {
        const paced = quick ? 1 : easeOut(clamp((now - loadStart) / 1100));
        shownProgress = Math.max(shownProgress, Math.min(realProgress, paced));
        if (counterRef.current) counterRef.current.textContent = String(Math.round(shownProgress * 100));
        if (shownProgress >= 1 || now - loadStart > 6000) {
          startRef.current = now + 250;
          setLoaded(true);
          window.setTimeout(() => setLoaderGone(true), 700);
          window.setTimeout(() => setRevealed(true), reduce ? 0 : 1600); // after the first covers are out
        }
      }

      if (!visible) return;
      if (!reduce) clock += dt;

      const track = trackRef.current;
      if (track) {
        const rect = track.getBoundingClientRect();
        const target = Math.max(0, -rect.top / Math.max(1, window.innerHeight));
        sv += (target - sv) * (reduce ? 1 : ease(2.4)); // soft follow: the scene glides after the scrollbar
        smooth = clamp(sv / 1.6); // hero part: the first 1.6 screens of scrolling
      }

      // intro: the covers leave the aura one after another over ~5s after the loader
      const tH = startRef.current === null ? -1 : ((now - startRef.current) / 1000) * (quick ? 3 : 1);
      const introT = startRef.current === null ? 0 : clamp(tH / 5.2);
      const intro = reduce ? (startRef.current === null ? 0 : 1) : easeOut(introT);

      // camera leans toward the cursor
      if (!reduce) {
        const tx = pointer.active ? pointer.x : 0;
        const ty = pointer.active ? pointer.y : 0;
        const k = ease(2.8);
        cam.x += (tx - cam.x) * k;
        cam.y += (ty - cam.y) * k;
      }
      camera.position.set(cam.x * 90, -cam.y * 60, camDist);
      camera.lookAt(0, 0, 0);

      // pointer speed (px/s, y down), smoothed; drops back to zero when the mouse stops
      if (pointer.active && Number.isFinite(pointer.lpx)) {
        const k = ease(12);
        pointer.vx += ((pointer.px - pointer.lpx) / Math.max(dtReal, 1 / 240) - pointer.vx) * k;
        pointer.vy += ((pointer.py - pointer.lpy) / Math.max(dtReal, 1 / 240) - pointer.vy) * k;
      } else {
        pointer.vx = pointer.vy = 0;
      }
      pointer.lpx = pointer.active ? pointer.px : NaN;
      pointer.lpy = pointer.active ? pointer.py : NaN;
      const pointerSpeed = reduce ? 0 : clamp(Math.hypot(pointer.vx, pointer.vy) / 1600);

      // scroll: the swirl settles into a tilted wall of covers on one side
      // hero stages: swirl → rolodex ring → tilted wall
      const mix = easeInOut(clamp((sv - 0.1) / 0.9));
      if (!reduce) streamClock += dt * Math.pow(1 - clamp(sv / 0.35), 2);
      const wm = clamp((sv - 1.4) / 1.1);
      wallSlide = clamp((sv - 2.6) / 0.6);
      const small = vw < 768;

      // keep scrolling: the wall breaks up and the covers fly through the formations, one per name
      const leave = clamp((sv - 3.6) / 1.0);
      const stops = stopsRef.current;
      const f = clamp((sv - 4.6) / stops.fstep, 0, stops.steps - 1);
      const fa = Math.min(stops.steps - 2, Math.floor(f));
      // the shapes take turns, and the last stop is always the stack that "Turn the page" sits on
      const shape = (step: number) => (step === stops.steps - 1 ? FORMS - 1 : step % (FORMS - 1));
      if (stops.shelves && stops.shelves !== asked) {
        asked = stops.shelves;
        preload(asked);
      }
      const fe = clamp((f - fa - 0.2) / 0.7); // hold, move, hold
      const activeForm = fe > 0.5 ? fa + 1 : fa;

      // the wall only fills its half; the other half is for the closing text
      const clip = easeInOut(wallSlide) * (1 - easeInOut(leave));
      renderer.domElement.style.clipPath =
        clip > 0.001 ? (small ? `inset(0 0 ${(clip * 45).toFixed(2)}% 0)` : `inset(0 ${(clip * 50).toFixed(2)}% 0 0)`) : '';

      // aura: glows up as the loader fades and stays until you scroll, then fades out gently
      const auraIn = reduce ? 1 : easeInOut(clamp((tH + 0.3) / 1.6));
      const auraOut = 1 - easeInOut(clamp(sv / 0.8));
      // (the reference has no glow behind the stream, so the aura stays off; kept for easy return)
      const holeOpen = 0 * (startRef.current === null ? 0 : auraIn * auraOut);
      holeMat.uniforms.uOpen.value = holeOpen;
      if (!reduce) holeMat.uniforms.uTime.value += dt;
      const holeSize = Math.min(vw, vh) * 1.35 * (0.8 + 0.2 * auraIn);
      hole.scale.set(holeSize, holeSize, 1);
      hole.visible = holeOpen > 0.002;

      // hover: the cover under the cursor
      let hovered = -1;
      if (pointer.active && intro > 0.9 && !(clip > 0.5 && !small && pointer.px > 0)) {
        hovered = cardAt(pointer.px, pointer.py);
      }
      if (stage.parentElement) stage.parentElement.style.cursor = hovered >= 0 && cards[hovered].href ? 'pointer' : '';

      for (let i = 0; i < n; i++) {
        const c = cards[i];
        const s = seeds[i];

        c.hover += ((i === hovered ? 1 : 0) - c.hover) * ease(7.5);

        // covers join the stream one after another once the loader is done
        const ci = reduce
          ? startRef.current === null ? 0 : 1
          : easeOut(clamp((tH - c.rr[0] * 1.4) / 0.9));

        // --- idle motion (before any scrolling): see floatingCardMotion.ts ---
        floatingCardPose(
          {
            path: s.cfg.path,
            speed: s.cfg.speed,
            rr: c.rr,
            theta: s.theta,
            rot: s.rot,
            spin: s.spin,
            spinSpeed: s.cfg.spin,
            dir: s.cfg.dir,
            offX: ((s.cfg.offX ?? 0) / 100) * vw,
            offY: -((s.cfg.offY ?? 0) / 100) * vh, // positive moves down, like CSS
          },
          streamClock,
          vw,
          vh,
          camDist,
          reduce,
          fp,
        );
        if (laps[i] !== fp.lap) {
          laps[i] = fp.lap;
          c.prev.set(NaN, NaN); // a new lap starts somewhere else: don't smear the jump
        }
        let x = fp.x;
        let y = fp.y;
        let z = fp.z;
        let rx = fp.rx;
        let ry = fp.ry;
        let rz = fp.rz;
        const streamA = fp.alpha;
        const emerge = fp.emerge;
        const idleSx = fp.streakX;
        const idleSy = fp.streakY;
        void smooth;
        // card shape: its own while floating, a standard cover once laid out
        const fw = lerp(s.fw, 1, mix);
        const fh = lerp(s.fh, 1, mix);

        // --- cursor pushes covers aside ---
        const persp = camDist / Math.max(100, camDist - z);
        const sx = x * persp;
        const sy = -y * persp;
        let pushX = 0;
        let pushY = 0;
        if (pointer.active && !reduce && mix < 1) {
          const dx = sx - pointer.px;
          const dy = sy - pointer.py;
          const d = Math.hypot(dx, dy);
          const R = 260;
          if (d < R && d > 0.001 && i !== hovered) {
            const f = Math.pow(1 - d / R, 2) * 110 * (1 - mix);
            pushX = (dx / d) * f;
            pushY = (dy / d) * f;
          }
        }
        const kp = ease(5);
        c.push.x += (pushX - c.push.x) * kp;
        c.push.y += (pushY - c.push.y) * kp;
        x += c.push.x / persp;
        y -= c.push.y / persp;

        // --- hovered cover turns to face you and comes forward ---
        const h = c.hover;
        const face = h * 0.85 * (1 - mix);
        rx = lerp(rx, Math.round(rx / (Math.PI * 2)) * Math.PI * 2, face);
        ry = lerp(ry, Math.round(ry / (Math.PI * 2)) * Math.PI * 2, face);
        rz = lerp(rz, 0, face);
        z += h * 90 * (1 - mix);
        // how far back the cover is: 0 at the focus or nearer, 1 far behind it. Its blur and its
        // motion streak both grow with that, so the near covers stay crisp and the distant ones soften
        const far = clamp((SWIRL_FOCUS - z) / SWIRL_DEPTH);
        const swirlBlur = far * far * 0.03 + (1 - ci) * 0.05 + emerge * 0.012;
        const streakK = lerp(0.25, 1, far);

        // --- layouts: wall → formations; each cover sets off a little after the others and
        //     arcs toward the camera on the way, so the flights read as a swarm ---
        wallPose(i, poseW);
        let stop = -1; // which name's books this cover shows: none until it has left the wall
        if (leave > 0) {
          formation(shape(fa), i, poseA);
          formation(shape(fa + 1), i, poseB);
          const ei = easeInOut(clamp(fe * 1.3 - c.rr[4] * 0.3));
          lerpPose(poseA, poseB, ei);
          poseA.p.z += Math.sin(ei * Math.PI) * 110;
          const li = easeInOut(clamp(leave * 1.3 - c.rr[5] * 0.3));
          lerpPose(poseW, poseA, li);
          poseW.p.z += Math.sin(li * Math.PI) * 150;
          if (li > 0.5) stop = ei > 0.5 ? fa + 1 : fa; // changes picture mid-flight
        }
        const shelf = stop >= 0 ? stops.shelves?.[stop] : null;
        const src = shelf?.length ? shelf[i % shelf.length] : undefined;
        if (!shelf) c.material.uniforms.uMap.value = c.own;
        else if (src && textures.get(src.src)?.image) c.material.uniforms.uMap.value = textures.get(src.src); // only once it has arrived
        c.href = shelf ? src?.href : stops.coverLinks?.[s.src];
        c.vis += ((shelf && !shelf.length ? 0 : 1) - c.vis) * ease(6);

        // ring → wall, staggered, arcing toward the camera on the way
        ringPose(i, poseR);
        const wi = easeInOut(clamp(wm * 1.3 - c.rr[3] * 0.3));
        lerpPose(poseR, poseW, wi);
        poseR.p.z += Math.sin(wi * Math.PI) * 140;
        poseR.p.z += h * 36; // hovered cover lifts toward you
        x = lerp(x, poseR.p.x, mix);
        y = lerp(y, poseR.p.y, mix);
        z = lerp(z, poseR.p.z, mix);
        // depth of field: sharp at the layout's focus plane, soft in front of and behind it
        const focus = lerp(lerp(-40, -170, easeInOut(wm)), 0, easeInOut(leave));
        const layoutBlur = Math.pow(clamp(Math.abs(poseR.p.z - focus) / 600), 1.4) * 0.065;

        c.mesh.position.set(x, y, z);
        swirlQ.setFromEuler(euler.set(rx, ry, rz));
        c.mesh.quaternion.copy(swirlQ).slerp(poseR.q, mix);
        const scale = lerp(0.95, poseR.s, mix) * (1 + h * 0.06);
        c.mesh.scale.set(cardW * fw * PAD * scale, cardH * fh * PAD * scale, 1);
        (c.material.uniforms.uSize.value as THREE.Vector2).set(cardW * fw, cardH * fh);
        const asp = (fw * 0.75) / fh;
        (c.material.uniforms.uCrop.value as THREE.Vector2).set(asp > 0.75 ? 1 : asp / 0.75, asp > 0.75 ? 0.75 / asp : 1);

        // --- screen position and the cover's own axes on screen (px per full cover width/height) ---
        tmp.set(x, y, z).project(camera);
        const px = tmp.x * vw * 0.5;
        const py = tmp.y * vh * 0.5; // y up
        axX.set(cardW * fw * scale, 0, 0).applyQuaternion(c.mesh.quaternion).add(c.mesh.position).project(camera);
        axY.set(0, cardH * fh * scale, 0).applyQuaternion(c.mesh.quaternion).add(c.mesh.position).project(camera);
        const ax = axX.x * vw * 0.5 - px;
        const ay = axX.y * vh * 0.5 - py;
        const bx = axY.x * vw * 0.5 - px;
        const by = axY.y * vh * 0.5 - py;

        // --- smear vector (screen px): the cover's own motion, plus the cursor sweeping across it ---
        if (Number.isNaN(c.prev.x)) c.prev.set(px, py);
        const vx = (px - c.prev.x) / Math.max(dtReal, 1 / 240);
        const vy = (py - c.prev.y) / Math.max(dtReal, 1 / 240);
        c.prev.set(px, py);
        let near = 0;
        if (pointer.active && !reduce) {
          const R = small ? 200 : 340;
          const d = Math.hypot(px - pointer.px, -py - pointer.py);
          near = Math.pow(clamp(1 - d / R), 2);
        }
        // longer smears while the covers are bursting out of the centre, normal once laid out
        // idle: a fixed outward streak (frame-rate independent); laid out: the measured motion
        const mx = lerp(idleSx * streakK, vx * 0.02, mix) + pointer.vx * 0.06 * near;
        const my = lerp(-idleSy * streakK, vy * 0.02, mix) - pointer.vy * 0.06 * near;

        // screen smear → cover-UV smear (solve against the cover's on-screen axes), capped and smoothed
        const det = ax * by - ay * bx;
        let ux = 0;
        let uy = 0;
        if (Math.abs(det) > 1) {
          ux = (mx * by - my * bx) / det;
          uy = (ax * my - ay * mx) / det;
        }
        const len = Math.hypot(ux, uy);
        const cap = lerp(0.12, 0.14, mix);
        if (len > cap) {
          ux = (ux / len) * cap;
          uy = (uy / len) * cap;
        }
        const ks = ease(14);
        c.shift.x += (ux - c.shift.x) * ks;
        c.shift.y += (uy - c.shift.y) * ks;
        const u = c.material.uniforms;
        (u.uShift.value as THREE.Vector2).copy(c.shift).multiplyScalar(reduce ? 0 : 1 - h * 0.7);

        // blur: depth of field, plus a burst wherever the cursor passes quickly
        c.wake += (near * pointerSpeed - c.wake) * ease(c.wake < near * pointerSpeed ? 18 : 3.5);
        const blur = lerp(swirlBlur, layoutBlur, mix) * (1 - h) + c.wake * 0.035 + (s.cfg.blur ?? 0) * 0.06;
        u.uBlur.value = reduce ? 0 : blur;
        u.uAlpha.value = ci * lerp(streamA, 1, mix) * lerp(1, poseR.a, mix) * (z < -camDist * 3 ? 0 : 1) * (s.cfg.opacity ?? 1) * c.vis;
      }

      // formations word list, ruler and the stack's line
      if (listRef.current) {
        const show = easeOut(clamp((sv - 4.2) / 0.6));
        listRef.current.style.opacity = show.toFixed(3);
        listRef.current.style.transform = `translate3d(0, ${((1 - show) * 45).toFixed(2)}vh, 0)`;
        listRef.current.style.visibility = show < 0.01 ? 'hidden' : 'visible';
        const items = listRef.current.querySelectorAll<HTMLElement>('[data-form]');
        const shown = Math.min(items.length - 1, activeForm);
        const key = `${shown}/${items.length}/${vw}`;
        if (lastActive !== key) {
          lastActive = key;
          items.forEach((el, k) => el.setAttribute('data-active', String(k === shown)));
          // more names than fit on screen: the list itself scrolls, keeping the current one in the middle
          const long = items.length > 6 && vw >= 768;
          if (wordsRef.current) wordsRef.current.style.transform = long ? `translate3d(0, ${((items.length - 1) / 2 - shown) * (items[0]?.offsetHeight ?? 0)}px, 0)` : '';
          listRef.current.style.maskImage = long ? 'linear-gradient(transparent 6%, #000 22%, #000 78%, transparent 94%)' : '';
        }
        const pos = f / (stops.steps - 1);
        tickEls.forEach((el, k) => {
          const d = Math.abs(k / (tickEls.length - 1) - pos);
          el.style.transform = `scaleX(${(1 + Math.max(0, 1 - d * 7) * 1.6).toFixed(3)})`;
          el.style.opacity = (0.25 + Math.max(0, 1 - d * 7) * 0.75).toFixed(3);
        });
      }
      if (stackTextRef.current) {
        const show = clamp((f - (stops.steps - 1.5)) / 0.35);
        stackTextRef.current.style.opacity = show.toFixed(3);
        stackTextRef.current.style.transform = `translate3d(${((1 - show) * 60).toFixed(1)}px, 0, 0)`;
      }

      if (emptyRef.current) {
        const none = leave > 0.6 && stops.shelves?.[activeForm]?.length === 0;
        emptyRef.current.style.opacity = none ? '1' : '0';
      }

      if (overlayRef.current) {
        const fade = clamp(1 - sv / 0.6);
        overlayRef.current.style.opacity = fade.toFixed(3);
        overlayRef.current.style.transform = `translate3d(0, ${(-sv * 160).toFixed(1)}px, 0)`;
        overlayRef.current.style.visibility = fade < 0.01 ? 'hidden' : 'visible';
      }
      if (endRef.current) {
        const show =
          (reduce ? (wm > 0.5 ? 1 : 0) : easeOut(clamp((sv - 2.8) / 0.4))) * (1 - clamp((sv - 3.5) / 0.4));
        endRef.current.style.opacity = show.toFixed(3);
        endRef.current.style.transform = `translate3d(0, ${((1 - show) * 40).toFixed(1)}px, 0)`;
        endRef.current.style.visibility = show < 0.01 ? 'hidden' : 'visible';
      }

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener('click', onClick);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
      for (const c of cards) c.material.dispose();
      geometry.dispose();
      holeGeo.dispose();
      holeMat.dispose();
      textures.forEach((t) => t.dispose());
      renderer.dispose();
      renderer.forceContextLoss(); // the admin's live preview rebuilds the scene often: release the GL context
      renderer.domElement.remove();
      startRef.current = null;
    };
  }, [seeds, isSmall, quick]);

  return (
    <div ref={trackRef} className="relative w-full" style={{ height: `${Math.round((4.6 + fstep * (steps - 1) + 1.8) * 100)}vh` }} data-testid="cover-swirl">
      {/* Solid background here so the headline's difference blend has something to invert against */}
      <div className="sticky top-0 h-screen w-full overflow-hidden bg-[#f5f5f7]">
        <div ref={stageRef} className="absolute inset-0" aria-hidden="true" />

        {/* headline overlay */}
        <div
          ref={overlayRef}
          className={`absolute inset-0 mix-blend-difference ${revealed ? 'hero-ready' : ''}`}
        >
          {children}
        </div>

        {/* closing panel, beside the wall of covers */}
        <div
          ref={endRef}
          className="absolute inset-x-0 bottom-0 flex h-[45%] flex-col justify-center px-6 md:inset-y-0 md:left-1/2 md:right-0 md:h-auto md:px-[6vw]"
          style={{ opacity: 0, visibility: 'hidden' }}
        >
          <h2 className="max-w-[9ch] text-[clamp(2.6rem,7.4vw,7.5rem)] font-semibold leading-[0.9] tracking-[-0.045em] text-[#1c4238]">
            Skip to the good books
          </h2>
          <p className="mt-6 max-w-[19rem] text-[15px] font-semibold leading-[1.2] tracking-tight text-[#1c4238] md:mt-12 md:text-[17px]">
            Hundreds of hand-picked hardcovers, chosen by readers who read a lot.
          </p>
          <p className="mt-3 max-w-[19rem] text-[15px] font-semibold leading-[1.2] tracking-tight text-[#1c4238] md:mt-6 md:ml-[30%] md:text-[17px]">
            Pick your genres. Choose up to three. We pack the box.
          </p>
          <a
            href="#library"
            className="group mt-6 inline-flex w-fit items-center gap-2 rounded-full bg-[#1c4238] px-6 py-3 text-[15px] font-semibold text-white transition-transform duration-300 hover:scale-[1.03] md:mt-14 md:text-[17px]"
          >
            Browse the shelf
            <span aria-hidden="true" className="transition-transform duration-300 group-hover:translate-x-1">→</span>
          </a>
        </div>

        {/* formations: the word list on the left names what the covers are doing on the right */}
        <div
          ref={listRef}
          className="pointer-events-none absolute inset-x-0 top-24 flex gap-4 px-6 md:inset-y-0 md:top-0 md:items-center md:gap-8 md:px-[4vw]"
          style={{ opacity: 0, visibility: 'hidden' }}
        >
          <div className="hidden flex-col justify-center gap-[7px] md:flex" aria-hidden="true">
            {Array.from({ length: 44 }, (_, k) => (
              <span key={k} data-tick className="block h-px w-3 origin-left bg-[#1c4238]" style={{ opacity: 0.25 }} />
            ))}
          </div>
          <ul ref={wordsRef} className="flex flex-col transition-transform duration-700 ease-out">
            {names.map((label, k) => (
              <li
                key={label}
                data-form
                data-active="false"
                className="group flex items-center text-[clamp(1.7rem,7vw,7.2rem)] font-semibold leading-[0.98] tracking-[-0.045em] text-[#1c4238]/30 transition-colors duration-500 data-[active=true]:text-[#1c4238]"
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-0 overflow-hidden opacity-0 transition-all duration-500 group-data-[active=true]:mr-[0.15em] group-data-[active=true]:w-[0.85em] group-data-[active=true]:opacity-100"
                >
                  →
                </span>
                <a href={labelLinks?.[k] ?? '/library'} className="pointer-events-auto transition-colors hover:text-[#1c4238]">
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* a category with no books yet says so where its covers would be */}
        <p
          ref={emptyRef}
          className="pointer-events-none absolute inset-x-0 bottom-[22%] text-center text-[15px] font-semibold text-[#6e6e73] transition-opacity duration-500 md:bottom-auto md:left-1/2 md:top-1/2"
          style={{ opacity: 0 }}
        >
          New books coming soon
        </p>

        {/* the last formation gets a line of its own, inverted over the pile of covers */}
        <div
          ref={stackTextRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-[22%] flex justify-center mix-blend-difference md:bottom-auto md:left-[38%] md:top-1/2 md:-translate-y-1/2 md:justify-start"
          style={{ opacity: 0 }}
        >
          <p className="whitespace-nowrap text-[clamp(2.4rem,7vw,7rem)] font-semibold tracking-[-0.045em] text-[#d9b3bf]">
            Turn the page
          </p>
        </div>
      </div>

      {/* Loader: mark + live percentage */}
      {!loaderGone && (
        <div
          className={`fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#f5f5f7] transition-opacity duration-500 ${
            loaded ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
          role="status"
          aria-label="Loading"
        >
          <img src="/brand/logo-mark.png" alt="" width={66} height={80} className="loader-mark h-20 w-auto" />
          <span ref={counterRef} className="mt-3 text-[12px] font-medium tabular-nums text-[#6e6e73]">
            0
          </span>
        </div>
      )}
    </div>
  );
};

export default CoverSwirl;
