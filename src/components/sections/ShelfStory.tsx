import React, { useEffect, useRef, useState } from 'react';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { shelfHandoff } from './coverHandoffs';

/*
 * Pinned scroll story that follows the hero:
 *   1. a big line of text slides across a fanned pile of covers (difference blend, so it inverts over them)
 *   2. a dark panel rises from below and the pile drops into it
 *   3. the panel docks on the left while numbered steps scroll past on the right; the covers re-arrange per step
 *   4. the steps clear and a closing line assembles from scattered letters
 * Everything is driven by scroll position, so scrolling back plays it in reverse.
 */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const LINE = 'Skip the feed. Find the (right) book.';
const CLOSE_A = 'Start from a finished shelf';
const CLOSE_B = 'then make it yours';

const WRAPS = [
  { name: 'Ink', color: '#2a2a2e' },
  { name: 'Paper', color: '#e9e6dd' },
  { name: 'Lilac', color: '#8b7cf6' },
  { name: 'Coral', color: '#e5483f' },
];

const STEPS = [
  { title: 'Tell us your taste', body: 'Pick genres, moods and a few favourites. Two minutes, no account needed.' },
  { title: 'Inspect every edition', body: 'Turn each hardcover over before it ships. Spine, paper, print — all of it.' },
  { title: 'Choose the wrap', body: 'Ink, paper, lilac or coral around the box. Tap a swatch to try one.' },
  { title: 'Stack your box', body: 'Three books a month, packed in one tidy stack and sent to your door.' },
];

const BOOKS = MOCK_BOOKS.slice(0, 7);

const PANEL_LABELS = ['Taste · 7 picks', 'Inspect · 1 of 3', 'Wrap', 'Box · ready to ship'];

type Pose = { x: number; y: number; r: number; ry: number; s: number; o: number };
const mix = (a: Pose, b: Pose, t: number): Pose => ({
  x: lerp(a.x, b.x, t),
  y: lerp(a.y, b.y, t),
  r: lerp(a.r, b.r, t),
  ry: lerp(a.ry, b.ry, t),
  s: lerp(a.s, b.s, t),
  o: lerp(a.o, b.o, t),
});

// deterministic scatter for the closing letters
const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Letters that can drift independently, grouped per word so lines only break between words. */
const scatterWords = (text: string, className: string) =>
  text.split(' ').map((word, wi, all) => (
    <React.Fragment key={wi}>
      <span className="inline-block whitespace-nowrap" aria-hidden="true">
        {word.split('').map((ch, i) => (
          <span key={i} data-l className={`inline-block ${className}`}>
            {ch}
          </span>
        ))}
      </span>
      {wi < all.length - 1 ? ' ' : null}
    </React.Fragment>
  ));

interface ShelfStoryProps {
  onInspectBook: (book: Book) => void;
}

export const ShelfStory: React.FC<ShelfStoryProps> = ({ onInspectBook }) => {
  const books = BOOKS;
  const trackRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const panelHeadRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const stepsWrapRef = useRef<HTMLDivElement>(null);
  const stepsListRef = useRef<HTMLOListElement>(null);
  const closeRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wrapPick = useRef<number | null>(null);
  const [wrapIdx, setWrapIdx] = useState(0);
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let sv = -1; // eased scroll position, in screen heights past the pin
    let last = performance.now();
    let lastWrap = -1;
    let lastStep = -1;
    let parked = false;
    let hs = 0; // eased hand-off progress

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const track = trackRef.current;
      if (!track) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rect = track.getBoundingClientRect();
      if (rect.top > vh * 2) return; // not reached yet: skip work
      if (rect.bottom < -vh * 1.5) {
        // well past: the covers live on the Library wall now
        if (!parked) {
          parked = true;
          shelfHandoff.t = 1;
          cardRefs.current.forEach((el) => el && (el.style.opacity = '0'));
        }
        return;
      }
      parked = false;

      const target = -rect.top / vh;
      sv = sv === -1 ? target : sv + (target - sv) * (reduce ? 1 : 1 - Math.exp(-7 * dt));
      const s = sv;
      const t = now / 1000;
      const small = vw < 1024;

      // ---- phase timings (in screen heights)
      const slide = clamp((s + 0.6) / 2.4); // text crosses the screen
      const drop = ease(clamp((s - 1.5) / 1.0)); // panel rises, pile lands in it
      const sf = clamp((s - 2.6) / 1.0, 0, 3); // step float 0..3
      const closing = ease(clamp((s - 5.8) / 0.8));

      // ---- hand-off: as the Library comes up from below, the stack flies down onto its wall
      const lib = document.getElementById('library');
      const libTop = lib ? lib.getBoundingClientRect().top : vh * 3;
      const hRaw = clamp((vh * 1.3 - libTop) / (vh * 1.0));
      hs = reduce ? hRaw : hs + (hRaw - hs) * (1 - Math.exp(-6 * dt));
      if (Math.abs(hs - hRaw) < 0.002) hs = hRaw;
      shelfHandoff.t = hs;
      const stage = stageRef.current;
      const sr = stage ? stage.getBoundingClientRect() : { left: 0, top: 0 };

      // ---- panel rectangle
      const P = small
        ? { left: vw * 0.05, top: vh * 0.1, w: vw * 0.9, h: vh * 0.46 }
        : { left: vw * 0.06, top: vh * 0.12, w: vw * 0.46, h: vh * 0.76 };
      const pcx = P.left + P.w / 2;
      const pcy = P.top + P.h / 2;
      const panel = panelRef.current;
      if (panel) {
        panel.style.left = `${P.left}px`;
        panel.style.top = `${P.top}px`;
        panel.style.width = `${P.w}px`;
        panel.style.height = `${P.h}px`;
        panel.style.transform = `translate3d(0, ${(1 - drop) * (vh - P.top + 40)}px, 0) scale(${lerp(0.92, 1, drop)})`;
        panel.style.borderRadius = `${lerp(40, 28, drop)}px`;
        panel.style.opacity = String(1 - ease(clamp(hs * 1.6)));
      }

      // ---- sliding line
      const line = lineRef.current;
      if (line) {
        const lw = line.scrollWidth;
        const x = lerp(vw * 0.85, -lw - vw * 0.05, slide);
        line.style.transform = `translate3d(${x}px, -50%, 0)`;
        line.style.opacity = String(1 - clamp((s - 1.6) / 0.4));
      }

      // ---- steps column
      const wrapEl = stepsWrapRef.current;
      const list = stepsListRef.current;
      if (wrapEl && list) {
        const show = clamp((s - 2.0) / 0.6) * (1 - clamp((s - 5.6) / 0.5));
        wrapEl.style.opacity = String(show);
        const items = Array.from(list.children) as HTMLElement[];
        let offset = 0;
        const centres: number[] = [];
        items.forEach((el) => {
          centres.push(offset + el.offsetHeight / 2);
          offset += el.offsetHeight;
        });
        const j = Math.min(2, Math.floor(sf));
        const centre = lerp(centres[j] ?? 0, centres[j + 1] ?? 0, ease(clamp(sf - j)));
        const anchor = wrapEl.clientHeight / 2;
        list.style.transform = `translate3d(0, ${anchor - centre + (1 - show) * 40}px, 0)`;
        items.forEach((el, i) => {
          const d = Math.abs(sf - i);
          el.style.opacity = String(lerp(1, 0.18, clamp(d)));
        });
      }
      const stepNow = Math.round(sf);
      if (stepNow !== lastStep) {
        lastStep = stepNow;
        setActiveStep(stepNow);
      }

      // ---- wrap colour: scroll through the swatches during step 3 unless the reader picked one
      const wrapAuto = Math.min(3, Math.max(0, Math.floor((sf - 1.6) * 3.2)));
      const wrapNow = wrapPick.current ?? wrapAuto;
      if (wrapNow !== lastWrap) {
        lastWrap = wrapNow;
        setWrapIdx(wrapNow);
      }
      const wrapWeight = clamp(1 - Math.abs(sf - 2) * 1.4);
      if (backdropRef.current) backdropRef.current.style.opacity = String(wrapWeight);

      if (panelHeadRef.current) panelHeadRef.current.style.opacity = String(clamp((s - 2.2) / 0.5));
      if (barRef.current) barRef.current.style.transform = `scaleX(${clamp(sf / 3)})`;

      // ---- cover poses
      const W = small ? Math.min(vw * 0.3, 170) : Math.min(vw * 0.15, 230);
      const spread = lerp(0.9, 1.15, clamp((s + 0.5) / 2));
      const n = books.length;
      books.forEach((_, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        const k = i - (n - 1) / 2;
        const breathe = reduce ? 0 : Math.sin(t * 0.8 + i) * 1.2;

        const fan: Pose = {
          x: vw / 2 + k * W * 0.36 * spread,
          y: vh / 2 + k * k * 7 + (small ? -vh * 0.05 : 0),
          r: k * 8 * spread + breathe,
          ry: 0,
          s: 1,
          o: 1,
        };
        const pile: Pose = { x: pcx + k * W * 0.13, y: pcy + Math.abs(k) * 5, r: k * 4, ry: 0, s: small ? 0.62 : 0.78, o: 1 };
        const isMain = i === Math.floor(n / 2);
        const inspect: Pose = isMain
          ? { x: pcx, y: pcy, r: 0, ry: reduce ? 0 : Math.sin(t * 0.9) * 22, s: small ? 0.85 : 1.25, o: 1 }
          : { x: pcx + k * W * 0.06, y: pcy + 10, r: k * 2, ry: 0, s: 0.8, o: 0 };
        const row = Math.abs(k) <= 1;
        const wrap: Pose = row
          ? { x: pcx + k * W * 0.72, y: pcy + 6, r: k * -3, ry: 0, s: small ? 0.5 : 0.62, o: 1 }
          : { x: pcx + k * W * 0.3, y: pcy + 20, r: 0, ry: 0, s: 0.5, o: 0 };
        const stack: Pose = {
          x: pcx + k * W * 0.11,
          y: pcy - k * W * 0.08,
          r: -5,
          ry: 16,
          s: small ? 0.55 : 0.7,
          o: 1,
        };
        const stepPoses = [pile, inspect, wrap, stack];

        let p = mix(fan, pile, drop);
        if (sf > 0) {
          const j = Math.min(2, Math.floor(sf));
          const f = ease(clamp((sf - j - 0.35) / 0.65));
          p = mix(stepPoses[j], stepPoses[j + 1], f);
        }
        // a little arc while flying from the fan into the panel
        let arc = Math.sin(drop * Math.PI) * (40 + Math.abs(k) * 14);

        // hand-off: each cover peels off the stack in turn, lifts, turns, and settles onto its spot
        // on the Library wall (measured live, so it lands exactly where the wall draws it)
        const target = document.querySelector<HTMLElement>(`#library [data-lib-card="${i}"]`);
        if (hs > 0 && target) {
          const r = target.getBoundingClientRect();
          const land: Pose = {
            x: r.left + r.width / 2 - sr.left,
            y: r.top + r.height / 2 - sr.top,
            r: 0,
            ry: 10,
            s: r.width / W,
            o: 1,
          };
          const hi = ease(clamp(hs * 1.6 - (i / (n - 1)) * 0.6));
          p = mix(p, land, hi);
          p.r += Math.sin(hi * Math.PI) * (k * 9 - 6);
          arc += Math.sin(hi * Math.PI) * (70 + i * 10);
        }
        el.style.transform = `translate3d(${p.x - W / 2}px, ${p.y - (W * 4) / 6 - arc}px, 0) rotateY(${p.ry}deg) rotate(${p.r}deg) scale(${p.s})`;
        el.style.width = `${W}px`;
        el.style.opacity = String(hs >= 0.995 ? 0 : p.o);
        el.style.zIndex = String(isMain && sf > 0.5 && sf < 1.5 ? 50 : 20 + i);
        el.style.pointerEvents = p.o > 0.5 ? 'auto' : 'none';
      });

      // ---- closing line: letters drift in from a scatter
      const close = closeRef.current;
      if (close) {
        close.style.opacity = String(clamp(closing * 1.4) * (1 - clamp(hs * 2.2)));
        close.querySelectorAll<HTMLElement>('[data-l]').forEach((el, i) => {
          const local = ease(clamp(closing * 1.6 - rnd(i) * 0.6));
          const dx = (rnd(i + 11) - 0.5) * 180;
          const dy = (rnd(i + 23) - 0.5) * 140;
          el.style.transform = `translate3d(${dx * (1 - local)}px, ${dy * (1 - local)}px, 0) rotate(${(rnd(i + 5) - 0.5) * 50 * (1 - local)}deg)`;
          el.style.opacity = String(local);
          el.style.filter = local < 0.98 ? `blur(${(1 - local) * 6}px)` : 'none';
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [books]);

  const wrap = WRAPS[wrapIdx];

  return (
    <section ref={trackRef} id="box-builder" className="relative z-20 h-[780vh] w-full bg-[#f5f5f7]">
      {/* clipped sideways only, so covers can travel down past the stage into the Library below */}
      <div ref={stageRef} className="sticky top-0 h-screen w-full overflow-x-clip overflow-y-visible bg-[#f5f5f7] isolate">
        {/* dark panel */}
        <div
          ref={panelRef}
          className="absolute bg-[#151517] shadow-[0_40px_90px_rgba(0,0,0,0.25)] overflow-hidden will-change-transform"
          style={{ transform: 'translate3d(0,110vh,0)' }}
        >
          <div
            ref={backdropRef}
            className="absolute inset-[7%] rounded-[18px] transition-colors duration-700"
            style={{ background: wrap.color, opacity: 0 }}
          />
          <div ref={panelHeadRef} className="absolute inset-x-0 top-0 flex items-center justify-between px-5 py-4 text-[11px] text-white/60" style={{ opacity: 0 }}>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white/25" />
              <span className="w-2 h-2 rounded-full bg-white/25" />
              <span className="w-2 h-2 rounded-full bg-white/25" />
              <span className="ml-3 text-white/80 font-medium">booknest · box builder</span>
            </span>
            <span>{activeStep === 2 ? `Wrap · ${wrap.name}` : PANEL_LABELS[activeStep]}</span>
          </div>
          <div className="absolute left-5 right-5 bottom-5 h-[3px] rounded-full bg-white/10 overflow-hidden">
            <div ref={barRef} className="h-full w-full bg-white/70 origin-left" style={{ transform: 'scaleX(0)' }} />
          </div>
        </div>

        {/* covers */}
        <div className="absolute inset-0" style={{ perspective: '1400px' }}>
          {books.map((book, i) => (
            <button
              key={book.id}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              type="button"
              onClick={() => onInspectBook(book)}
              aria-label={`Inspect ${book.title}`}
              className="absolute left-0 top-0 aspect-[3/4] rounded-[12px] overflow-hidden bg-white border border-black/10 shadow-[0_24px_50px_rgba(29,29,31,0.22)] cursor-pointer will-change-transform origin-center"
              style={{ opacity: 0, width: 200 }}
            >
              <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
            </button>
          ))}
        </div>

        {/* sliding line */}
        <div
          ref={lineRef}
          className="absolute left-0 top-1/2 z-[60] whitespace-nowrap pointer-events-none mix-blend-difference text-white premotio-h1 will-change-transform"
          style={{ fontSize: 'clamp(3.5rem, 9vw, 9.5rem)', lineHeight: 1 }}
        >
          {LINE}
        </div>

        {/* numbered steps */}
        <div
          ref={stepsWrapRef}
          className="absolute overflow-hidden left-[8vw] right-[6vw] top-[58vh] bottom-[4vh] lg:left-[58vw] lg:right-[5vw] lg:top-0 lg:bottom-0"
          style={{ opacity: 0, maskImage: 'linear-gradient(transparent, black 22%, black 78%, transparent)', WebkitMaskImage: 'linear-gradient(transparent, black 22%, black 78%, transparent)' }}
        >
          <ol ref={stepsListRef} className="will-change-transform">
            {STEPS.map((step, i) => (
              <li key={step.title} className="py-6 lg:py-9 max-w-md">
                <span className="inline-flex items-center justify-center text-[11px] font-medium text-[#1d1d1f] border border-[#1d1d1f]/25 rounded-full px-2 py-0.5 mb-3">
                  0{i + 1}
                </span>
                <h3 className="font-heading font-medium tracking-[-0.03em] text-[#1d1d1f] text-[clamp(1.8rem,3vw,2.8rem)] leading-[1]">
                  {step.title}
                </h3>
                <p className="mt-3 text-[15px] leading-snug text-[#6e6e73] max-w-xs">{step.body}</p>
                {i === 2 && (
                  <div className="mt-4 flex items-center gap-2.5">
                    {WRAPS.map((w, wi) => (
                      <button
                        key={w.name}
                        type="button"
                        aria-label={`${w.name} wrap`}
                        onClick={() => {
                          wrapPick.current = wi;
                          setWrapIdx(wi);
                        }}
                        className={`w-7 h-7 rounded-full border transition-transform cursor-pointer ${
                          wi === wrapIdx ? 'ring-2 ring-offset-2 ring-[#1d1d1f] scale-110' : 'border-black/15 hover:scale-110'
                        }`}
                        style={{ background: w.color }}
                      />
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </div>

        {/* closing line */}
        <div
          ref={closeRef}
          className="absolute right-[6vw] left-[8vw] lg:left-[58vw] top-[60vh] lg:top-1/2 lg:-translate-y-1/2 text-[#1d1d1f] font-heading font-medium tracking-[-0.03em] leading-[1.02] text-[clamp(2rem,3.6vw,3.6rem)] pointer-events-none"
          style={{ opacity: 0 }}
        >
          <p className="flex items-baseline gap-3">
            <span aria-hidden="true">→</span>
            <span aria-label={CLOSE_A}>{scatterWords(CLOSE_A, '')}</span>
          </p>
          <p className="text-right mt-2 lg:mt-4" aria-label={CLOSE_B}>
            {scatterWords(CLOSE_B, 'text-[#6e6e73]')}
          </p>
        </div>
      </div>
    </section>
  );
};
