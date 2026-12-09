import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { catalogHandoff, curatorHandoff, curatorLanding, fanHandoff, inspectHandoff } from './coverHandoffs';
import { centreOf, clamp, curatorThumb, flight, lerp, smooth } from './coverFlight';
import type { Pose } from './coverFlight';
import { useSectionText } from '../../homepage/HomepageProvider';

interface DistortInspectSectionProps {
  onInspectBook: (book: Book) => void;
}

type InspectMode = 'off' | 'flare' | 'prism' | 'fan';

const MODES: Array<{ id: InspectMode; label: string; defaultAmount: number }> = [
  { id: 'off', label: 'Flat', defaultAmount: 40 },
  { id: 'flare', label: 'Flare', defaultAmount: 95 },
  { id: 'prism', label: 'Prism', defaultAmount: 145 },
  { id: 'fan', label: 'Fan', defaultAmount: 175 },
];

const STAGE_BOOKS = MOCK_BOOKS.slice(0, 4);
const STAGE_IDS = STAGE_BOOKS.map((b) => b.id);

// one look for the stage's cards and their in-flight copies, so the two match exactly on landing
const INSPECT_CARD =
  'w-[135px] sm:w-[190px] aspect-[3/4] rounded-[12px] overflow-hidden border border-white/15 bg-[#1d1d1f] shadow-[0_24px_48px_rgba(0,0,0,0.5)]';
const SHEEN = 'linear-gradient(125deg, rgba(255,255,255,0.25) 0%, transparent 50%, rgba(255,255,255,0.12) 100%)';

/** the scale and turn framer-motion has given a card right now, read off its inline transform */
const readPose = (el: HTMLElement) => {
  const t = el.style.transform || '';
  const num = (re: RegExp, fallback: number) => {
    const m = t.match(re);
    return m ? parseFloat(m[1]) : fallback;
  };
  return {
    s: num(/scale\(([-\d.e]+)\)/, 1),
    ry: num(/rotateY\(([-\d.e]+)deg\)/, 0),
    rz: num(/rotateZ\(([-\d.e]+)deg\)/, 0),
  };
};

export const DistortInspectSection: React.FC<DistortInspectSectionProps> = ({
  onInspectBook,
}) => {
  const t = useSectionText('inspect');
  const [mode, setMode] = useState<InspectMode>('prism');
  const [amount, setAmount] = useState(145);

  const factor = amount / 100;

  /* ---- covers flying in from the How-it-works fan, and on into the Curator ----
   * As this section scrolls in, its books leave the fan of picks in the How-it-works panel one after
   * another, left to right, and fly up into the stage, growing to full size and turning into their
   * pose. As it scrolls away, the books the Curator below shows as its matches leave the stage again
   * and float down into its result cards, shrinking to thumbnails while the page moves up under
   * them. While they travel they are drawn in a fixed layer above the sections (under the navbar),
   * and the section at each end hides its own copy. Scrolling back flies them home again. */
  const sectionRef = useRef<HTMLElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const overlayRef = useRef<HTMLDivElement>(null);
  const flyerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let ps = -1; // eased progress of the flight in from the fan
    let os = -1; // eased progress of the flight out to the Curator
    let holdIn = 0;
    let holdOut = 0;
    let flyShown = false;
    const cardShown: Array<boolean | null> = STAGE_BOOKS.map(() => null);

    // follow the scroll with a little lag, and settle exactly on it
    const follow = (cur: number, target: number, dt: number) => {
      if (cur < 0) return target;
      const next = cur + (target - cur) * (1 - Math.exp(-5 * dt));
      return Math.abs(next - target) < 0.002 ? target : next;
    };
    const showCard = (i: number, on: boolean) => {
      const el = cardRefs.current[i];
      if (!el || cardShown[i] === on) return;
      cardShown[i] = on;
      el.style.opacity = on ? '1' : '0';
    };
    const showFlyers = (on: boolean) => {
      if (flyShown === on || !overlayRef.current) return;
      flyShown = on;
      overlayRef.current.style.visibility = on ? 'visible' : 'hidden';
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sec = sectionRef.current;
      if (!sec) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;

      // wide screens only, as for the other flights; elsewhere every cover simply stays in place
      if (reduce || window.innerWidth < 1024) {
        inspectHandoff.set(false, []);
        curatorHandoff.setFlight(STAGE_IDS, false, true);
        STAGE_BOOKS.forEach((_, i) => showCard(i, true));
        showFlyers(false);
        ps = -1;
        os = -1;
        return;
      }

      // in: which of the stage's books are in the fan, and in which slot (the others never fly in)
      const fanBooks = fanHandoff.get().books;
      const slots = STAGE_BOOKS.map((b) => fanBooks.findIndex((f) => f.id === b.id));
      const ids = STAGE_BOOKS.filter((_, i) => slots[i] >= 0).map((b) => b.id);
      // out: which of them the Curator shows as its matches (the others stay on the stage)
      const matches = curatorHandoff.get().ids;
      const outs = STAGE_BOOKS.map((b) => matches.includes(b.id));

      // in: 0 while this section's top is a little over a screen below (the panel is still pinned),
      // 1 as it reaches the top of the screen
      const top = sec.getBoundingClientRect().top;
      ps = follow(ps, clamp((vh * 1.2 - top) / (vh * 1.2)), dt);
      // out: from a moment after that, over as much scrolling as the drop from the stage down to the
      // Curator's covers, so the covers hang in view while the page moves up under them
      const j = outs.indexOf(true);
      const leadCard = j >= 0 ? cardRefs.current[j] : null;
      const leadThumb = j >= 0 ? curatorThumb(STAGE_IDS[j]) : null;
      const drop = leadCard && leadThumb ? centreOf(leadThumb).y - centreOf(leadCard).y : 0;
      const outSpan = drop > 0 ? drop : vh * 0.85;
      os = follow(os, clamp((-top - vh * 0.08) / outSpan), dt);
      // where on the page that flight is over: the one on from the Curator to the Catalog starts after
      curatorLanding.scrollY = window.scrollY + top + vh * 0.08 + outSpan;
      // covers that have gone on from the Curator into the Catalog are the Catalog's to draw
      const cat = catalogHandoff.get();
      const downstream = (id: string) => cat.on && cat.started && cat.present.includes(id);

      const arrived = ps >= 0.995;
      const landed = os >= 0.995;
      inspectHandoff.set(ps > 0, ids);
      curatorHandoff.setFlight(STAGE_IDS, true, landed);
      STAGE_BOOKS.forEach((_, i) => showCard(i, (slots[i] < 0 || arrived) && !(outs[i] && os > 0)));

      // flying; each flight is kept up for a couple of frames after either end is reached, so the
      // section there (which shows its own covers from its next frame) never blinks
      const inFlightIn = ps > 0 && !arrived;
      if (inFlightIn) holdIn = 2;
      else if (holdIn > 0) holdIn--;
      const inFlightOut = os > 0 && !landed && outs.includes(true);
      if (inFlightOut) holdOut = 2;
      else if (holdOut > 0) holdOut--;
      const flyingIn = inFlightIn || holdIn > 0;
      const flyingOut = inFlightOut || holdOut > 0;
      showFlyers(flyingIn || flyingOut);
      if (!flyingIn && !flyingOut) return;

      // read every position first, then write, so the page is laid out once per frame
      const reads = STAGE_BOOKS.map((book, i) => {
        const card = cardRefs.current[i];
        if (!card) return null;
        const W = Math.max(1, card.offsetWidth);
        const H = Math.max(1, card.offsetHeight);
        const p = readPose(card);
        // card centres: a turn or scale about the centre leaves it where it was
        const at: Pose = { ...centreOf(card), sx: p.s, sy: p.s, ry: p.ry, rz: p.rz };
        const fanCard =
          flyingIn && slots[i] >= 0
            ? document.querySelector<HTMLElement>(`#how-it-works [data-fan-card="${slots[i]}"]`)
            : null;
        const thumb = flyingOut && outs[i] && !downstream(book.id) ? curatorThumb(book.id) : null;
        // the fan's cover: flat, turned like its slot, at the fan's size
        const from: Pose | null = fanCard
          ? {
              ...centreOf(fanCard),
              sx: fanCard.offsetWidth / W,
              sy: fanCard.offsetWidth / W,
              ry: 0,
              rz: Number(fanCard.dataset.fanRot) || 0,
            }
          : null;
        // the Curator's thumbnail: flat and upright, at its own width and height
        const to: Pose | null = thumb
          ? { ...centreOf(thumb), sx: thumb.offsetWidth / W, sy: thumb.offsetHeight / H, ry: 0, rz: 0 }
          : null;
        return { W, H, at, from, to };
      });

      const sheen = modeRef.current === 'prism';
      // off the fan left to right, and off the stage left to right
      const inOrder = STAGE_BOOKS.map((_, i) => i)
        .filter((i) => reads[i]?.from)
        .sort((a, b) => slots[a] - slots[b]);
      const outOrder = STAGE_BOOKS.map((_, i) => i).filter((i) => reads[i]?.to);
      const stagger = (order: number[], i: number) =>
        order.length > 1 ? order.indexOf(i) / (order.length - 1) : 0;

      STAGE_BOOKS.forEach((_, i) => {
        const r = reads[i];
        const el = flyerRefs.current[i];
        if (!el) return;
        if (!r || (!r.from && !r.to)) {
          el.style.opacity = '0';
          return;
        }
        el.style.opacity = '1';
        let pose: Pose = r.at;
        let arc = 0;
        let label = 1; // how much of the stage card's caption and sheen shows
        if (r.from) {
          // fan → stage: the caption and sheen come up as it lands
          const hi = smooth(clamp(ps * 1.25 - stagger(inOrder, i) * 0.25));
          const f = flight(r.from, r.at, hi, i + 71);
          pose = f;
          arc = f.arc;
          label = clamp((hi - 0.6) / 0.4);
        }
        if (r.to) {
          // stage → Curator, from wherever the flight in has got to: the caption and sheen go as it
          // leaves, and its corners, border and shadow turn into the thumbnail's on the way
          const ho = smooth(clamp(os * 1.25 - stagger(outOrder, i) * 0.25));
          const start = pose;
          const f = flight(start, r.to, ho, i + 131);
          pose = f;
          arc = Math.max(arc, f.arc);
          label *= 1 - clamp(ho / 0.35);
          const round = lerp(12 * start.sx, 8, ho); // corner radius on screen
          el.style.borderRadius = `${round / pose.sx}px / ${round / pose.sy}px`;
          el.style.borderColor = `rgba(255, 255, 255, ${(0.15 * (1 - ho)).toFixed(3)})`;
          el.style.boxShadow = `0 24px 48px rgba(0, 0, 0, ${(0.5 * (1 - clamp((ho - 0.6) / 0.4))).toFixed(3)})`;
        } else {
          el.style.borderRadius = '';
          el.style.borderColor = '';
          el.style.boxShadow = '';
        }
        el.style.transform = `translate3d(${pose.x - r.W / 2}px, ${pose.y - r.H / 2}px, 0) scale(${pose.sx}, ${pose.sy}) rotateY(${pose.ry}deg) rotateZ(${pose.rz}deg)`;
        el.style.zIndex = String(1 + (r.to ? outOrder.indexOf(i) : inOrder.indexOf(i)));
        el.style.filter = arc > 0.03 ? `blur(${(arc * 1.1).toFixed(2)}px)` : '';
        const sheenEl = el.children[1] as HTMLElement | undefined;
        const captionEl = el.children[2] as HTMLElement | undefined;
        if (sheenEl) sheenEl.style.opacity = sheen ? String(0.35 * label) : '0';
        if (captionEl) captionEl.style.opacity = String(label);
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // never leave covers hidden at either end that nobody is drawing
      inspectHandoff.set(false, []);
      curatorHandoff.setFlight(STAGE_IDS, false, true);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      className="relative w-full bg-[#f5f5f7] py-16 sm:py-24 px-4 sm:px-8 lg:px-16 border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto">
        {/* Dark #000000 Stage mirroring Premotio's Distortion Showcase */}
        <div className="relative min-h-[540px] sm:min-h-[640px] rounded-[24px] bg-[#000000] text-[#f5f5f7] p-6 sm:p-12 flex flex-col justify-between overflow-hidden shadow-[0_28px_70px_rgba(0,0,0,0.22)]">
          {/* Top-Left Giant Display Heading */}
          <div className="relative z-20 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <h2 className="premotio-h2 text-white">
              {t('title1')} <span className="text-[#98989d]">{t('title2')}</span>
            </h2>
            <p className="text-xs sm:text-sm text-[#98989d] max-w-xs">
              {t('subtitle')}
            </p>
          </div>

          {/* Interactive Perspective Book Cards Stage */}
          <div className="relative flex-1 flex items-center justify-center py-10 perspective-1200">
            <div className="flex items-center justify-center gap-3 sm:gap-5 flex-wrap sm:flex-nowrap">
              {STAGE_BOOKS.map((book, idx) => {
                const centerIdx = 1.5;
                const offset = idx - centerIdx;

                let rotateY = 0;
                let rotateZ = 0;
                let translateY = 0;
                let scale = 1;

                if (mode === 'flare') {
                  rotateY = offset * 12 * factor;
                  translateY = Math.abs(offset) * -10 * factor;
                } else if (mode === 'prism') {
                  rotateY = offset * 18 * factor;
                  rotateZ = offset * 4 * factor;
                  scale = 1 + (idx === 1 || idx === 2 ? 0.04 * factor : -0.03 * factor);
                } else if (mode === 'fan') {
                  rotateZ = offset * 9 * factor;
                  translateY = Math.abs(offset) * 14 * factor;
                }

                return (
                  <motion.button
                    key={book.id}
                    ref={(el: HTMLButtonElement | null) => {
                      cardRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => onInspectBook(book)}
                    animate={{
                      rotateY,
                      rotateZ,
                      y: translateY,
                      scale,
                    }}
                    transition={{ type: 'spring', stiffness: 200, damping: 22 }}
                    className={`group relative ${INSPECT_CARD} cursor-pointer`}
                  >
                    <img
                      src={book.coverImage}
                      alt={book.title}
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    {mode === 'prism' && (
                      <div
                        className="absolute inset-0 pointer-events-none mix-blend-screen opacity-35"
                        style={{ background: SHEEN }}
                      />
                    )}
                    <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent text-left">
                      <p className="text-xs font-medium text-white truncate">{book.title}</p>
                      <p className="text-[10px] text-[#98989d] truncate">{book.author}</p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Bottom Frosted-Glass HUD Pills (Mode Switcher + Amount Slider) */}
          <div className="relative z-20 flex flex-col sm:flex-row items-center justify-between gap-4">
            {/* Mode Switcher Capsule */}
            <div className="inline-flex items-center p-1 rounded-full bg-white/14 backdrop-blur-xl border border-white/15">
              {MODES.map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setMode(m.id);
                      setAmount(m.defaultAmount);
                    }}
                    className={`h-9 px-4 rounded-full text-[13px] font-medium transition-all cursor-pointer ${
                      active
                        ? 'bg-[#1d1d1f] text-white shadow-sm'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* Intensity / Depth Capsule */}
            <div className="inline-flex items-center gap-4 h-11 px-4 rounded-full bg-white/14 backdrop-blur-xl border border-white/15 min-w-[230px]">
              <span className="text-[13px] font-medium text-white/80">Depth</span>
              <input
                type="range"
                min={0}
                max={175}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
                aria-label="Preview depth intensity"
                className="w-24 accent-white cursor-pointer"
              />
              <span className="text-[15px] font-semibold text-white tabular-nums w-11 text-right">
                {amount}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* covers in flight from the How-it-works fan and on to the Curator: above the sections, under
          the navbar. No perspective here, as on the stage, so they land looking exactly like its cards */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={overlayRef}
            aria-hidden="true"
            className="fixed inset-0 z-[30] pointer-events-none"
            style={{ visibility: 'hidden' }}
          >
            {STAGE_BOOKS.map((book, i) => (
              <div
                key={book.id}
                ref={(el) => {
                  flyerRefs.current[i] = el;
                }}
                className={`absolute left-0 top-0 ${INSPECT_CARD} will-change-transform`}
              >
                <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
                <div
                  className="absolute inset-0 pointer-events-none mix-blend-screen"
                  style={{ background: SHEEN, opacity: 0 }}
                />
                <div
                  className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent text-left"
                  style={{ opacity: 0 }}
                >
                  <p className="text-xs font-medium text-white truncate">{book.title}</p>
                  <p className="text-[10px] text-[#98989d] truncate">{book.author}</p>
                </div>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
};
