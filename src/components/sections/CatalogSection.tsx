import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { HOME_BOOKS, homeGenres } from '../../api/books';
import type { Book } from '../../api/books';
import { ScrollWords } from '../ui/ScrollWords';
import { Star, Eye, Plus, Check } from 'lucide-react';
import {
  catalogHandoff,
  communityHandoff,
  curatorHandoff,
  curatorLanding,
  faqHandoff,
  pricingHandoff,
  sendOffHandoff,
  sendOffPicks,
} from './coverHandoffs';
import {
  catalogBox,
  centreOf,
  clamp,
  communityCover,
  curatorThumb,
  faqCover,
  flight,
  lerp,
  pricingCover,
  sendOffSpot,
  smooth,
  spotOf,
} from './coverFlight';
import type { Spot } from './coverFlight';
import { useSectionText } from '../../homepage/HomepageProvider';

interface CatalogSectionProps {
  onInspectBook: (book: Book) => void;
  onSelectBook?: (book: Book) => void;
  selectedBookIds?: string[];
}

// one badge for a card's cover and its copy in flight, so the two match exactly on landing
const BADGE =
  'absolute top-3 left-3 bg-white/95 text-[#1d1d1f] text-[11px] font-medium px-2.5 py-0.5 rounded-full shadow-sm';

// the navbar's lower edge on screen, and a little air: a cover lifting off the grid stays below it
const CEILING = 76 + 12;

/** a leg of the Curator's matches' trip on down the page from the grid */
type Leg = {
  /** the leg's store, which tells the sections at either end where the covers are */
  handoff: typeof pricingHandoff;
  /** a cover's place at the leg's end, if it has one there */
  spot: (id: string) => Spot | null;
  /** where on the screen (a share of its height) the place they leave is as they lift off */
  liftAt: number;
  /** and where this leg's place is as they land */
  landAt: number;
  /** how far into the leg they reach their new size */
  growBy: number;
  /** their paths' sway and spin */
  seed: number;
  /** corners and shadow on screen (offset, blur, darkness), at rest at the leg's end */
  look: { round: number; oy: number; blur: number; alpha: number };
  /** whether the leg's end is keeping the covers for now, once they have landed there */
  hold?: () => boolean;
  /** the right-hand cover leads (on a leg that travels right); otherwise the left-hand one does */
  rightLeads?: boolean;
};

/**
 * The legs, in order. Each takes those of the covers that have a place at its end, from a moment
 * after they have settled where the previous leg left them, until they land in that place.
 */
const LEGS: Leg[] = [
  {
    // into the tray of the Pricing section's plan for two. The two are far apart, so the covers float
    // along with the reader most of the way; they shrink to the tray's covers straight away, so they
    // hide little of the page passing under them, and cross on the way, one swooping under the other
    handoff: pricingHandoff,
    spot: (id) => spotOf(pricingCover(id)),
    liftAt: 0.45,
    landAt: 0.5,
    growBy: 0.18,
    seed: 403,
    look: { round: 6, oy: 8, blur: 18, alpha: 0.12 },
  },
  {
    // on to the card of a reader on that plan in the Community section; they part a little on the way
    handoff: communityHandoff,
    spot: (id) => spotOf(communityCover(id)),
    liftAt: 0.3,
    landAt: 0.5,
    growBy: 1,
    seed: 744,
    look: { round: 4, oy: 6, blur: 14, alpha: 0.14 },
  },
  {
    // on to rest under the FAQ section's introduction, gliding down side by side
    handoff: faqHandoff,
    spot: (id) => spotOf(faqCover(id)),
    liftAt: 0.3,
    landAt: 0.6,
    growBy: 1,
    seed: 1922,
    look: { round: 6, oy: 8, blur: 18, alpha: 0.14 },
  },
  {
    // and last, tossed across the screen in an arc into the send-off's black box as it rises into view,
    // landing as it pins. They stand there while the band of covers spins around them, then go out
    // with the others into its swirl; the send-off draws them from the moment they land, and keeps
    // them until they are back in the box
    handoff: sendOffHandoff,
    spot: sendOffSpot,
    liftAt: 0.3,
    landAt: 0.5,
    growBy: 1,
    seed: 2559,
    look: { round: 6, oy: 14, blur: 30, alpha: 0.22 },
    hold: () => !sendOffPicks.settled,
    rightLeads: true,
  },
];

export const CatalogSection: React.FC<CatalogSectionProps> = ({
  onInspectBook,
  onSelectBook,
  selectedBookIds = [],
}) => {
  const t = useSectionText('catalog');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const genres = ['All', ...homeGenres()];

  const filteredBooks =
    selectedGenre === 'All'
      ? HOME_BOOKS
      : HOME_BOOKS.filter((b) => b.genre.toLowerCase() === selectedGenre.toLowerCase());

  /* ---- the Curator's matches flying on into the grid, and on down the page from there ----
   * Once the covers have settled in the Curator's result cards, scrolling on lifts them out again one
   * after the other and floats them down into their own cards here, growing from thumbnails to full
   * covers while the page moves up under them. A little further on they lift off once more, shrink to
   * small covers and float down with the reader into the tray of the Pricing section's plan for two;
   * after a moment there, on again to the card of a reader on that plan in the Community section; from
   * there down to rest under the FAQ section's introduction; and last into the send-off's black box
   * (the legs listed in LEGS above).
   * While they travel they are drawn in a fixed layer above the sections (under the navbar); the
   * section they left hides its copies, and the one they are heading for keeps an empty place until
   * they land. Scrolling back flies them home again. */
  const curator = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const onward = useSyncExternalStore(catalogHandoff.subscribe, catalogHandoff.get);
  const toPlan = useSyncExternalStore(pricingHandoff.subscribe, pricingHandoff.get);
  const presentRef = useRef<string[]>([]);
  useEffect(() => {
    presentRef.current = filteredBooks.map((b) => b.id);
    catalogHandoff.setPresent(presentRef.current);
  });
  // a match that is still in the Curator, or still on its way there, leaves its slot here empty, and
  // so does one that has set off again for the plan
  const coverHere = (id: string) =>
    !onward.on ||
    !curator.ids.includes(id) ||
    (onward.landed &&
      !(curator.on && !curator.landed && curator.pool.includes(id)) &&
      !(toPlan.on && toPlan.started && toPlan.ids.includes(id)));

  const overlayRef = useRef<HTMLDivElement>(null);
  const flyerRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let cs = -1; // eased progress of the flight in from the Curator
    const ls = LEGS.map(() => -1); // and of each leg on from the grid
    const holds = HOME_BOOKS.map(() => 0); // frames each cover stays up after it stops
    let flyShown = false;

    // follow the scroll with a little lag, and settle exactly on it
    const follow = (cur: number, target: number, dt: number) => {
      if (cur < 0) return target;
      const next = cur + (target - cur) * (1 - Math.exp(-5 * dt));
      return Math.abs(next - target) < 0.002 ? target : next;
    };
    const showFlyers = (on: boolean) => {
      if (flyShown === on || !overlayRef.current) return;
      flyShown = on;
      overlayRef.current.style.visibility = on ? 'visible' : 'hidden';
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;

      // wide screens only, as for the other flights; elsewhere every cover simply stays in place
      if (reduce || window.innerWidth < 1024) {
        catalogHandoff.setFlight(false, false, true);
        LEGS.forEach((leg, i) => {
          leg.handoff.setFlight(false, false, true, []);
          ls[i] = -1;
        });
        showFlyers(false);
        cs = -1;
        return;
      }

      // the Curator's matches that have a card here, left to right. One still on its way to the
      // Curator (only on a quick jump down the page) waits until it has landed there
      const cur = curatorHandoff.get();
      const present = presentRef.current;
      const flying = cur.ids.filter((id) => present.includes(id));
      const movers = flying.filter((id) => !(cur.on && !cur.landed && cur.pool.includes(id)));

      // from a moment after the covers have landed in the Curator, until the grid's covers are a
      // little below the middle of the screen
      const scrollY = window.scrollY;
      const start = curatorLanding.scrollY + vh * 0.12;
      const lead = flying.length > 0 ? catalogBox(flying[0]) : null;
      const leadY = lead ? scrollY + centreOf(lead).y : 0; // its centre on the page
      const end = lead ? Math.max(start + vh * 0.4, leadY - vh * 0.6) : start + vh * 0.85;
      cs = follow(cs, clamp((scrollY - start) / (end - start)), dt);
      const landed = cs >= 0.995;
      catalogHandoff.setFlight(true, cs > 0, landed);

      // then each leg on: once the covers have rested a moment where the last one left them (until
      // that place is a little above the middle of the screen), until its own place is about the
      // middle of it
      const legNow: Array<{ ids: string[]; p: number; done: boolean }> = [];
      let bound = flying;
      let fromY = lead ? leadY : NaN; // the centre on the page of the place they leave
      let fromEnd = end; // and where the leg that brought them there ended
      for (let i = 0; i < LEGS.length; i++) {
        const leg = LEGS[i];
        bound = bound.filter((id) => leg.spot(id) !== null);
        let spot = bound.length > 0 ? leg.spot(bound[0]) : null;
        // a section the admin has moved above the one before it can't be flown to: the covers skip it
        if (spot && !Number.isNaN(fromY) && spot.pageY <= fromY + 1) {
          bound = [];
          spot = null;
        }
        const spotY = spot ? spot.pageY : NaN;
        const s0 = Number.isNaN(fromY)
          ? fromEnd + vh * 0.15
          : Math.max(fromEnd + vh * 0.15, fromY - vh * leg.liftAt);
        const s1 = Number.isNaN(spotY) ? s0 + vh : Math.max(s0 + vh * 0.5, spotY - vh * leg.landAt);
        // (unless the leg's end is keeping them for now)
        if (!(ls[i] >= 0.995 && leg.hold?.())) ls[i] = follow(ls[i], clamp((scrollY - s0) / (s1 - s0)), dt);
        const done = ls[i] >= 0.995;
        leg.handoff.setFlight(true, ls[i] > 0, done, bound);
        legNow.push({ ids: bound, p: ls[i], done });
        fromY = spotY;
        fromEnd = s1;
      }

      // each cover is drawn here while it travels (into the grid, or on along a leg), and for a
      // couple of frames after it reaches either end, so the section there (which shows its own copy
      // from its next frame) never blinks
      const shown = HOME_BOOKS.map((book, bi) => {
        if (!movers.includes(book.id)) {
          holds[bi] = 0;
          return false;
        }
        // on the furthest leg it has set off on, or else into the grid
        let moving = cs > 0 && !landed;
        for (const leg of legNow) if (leg.p > 0 && leg.ids.includes(book.id)) moving = !leg.done;
        if (moving) holds[bi] = 2;
        else if (holds[bi] > 0) holds[bi]--;
        return moving || holds[bi] > 0;
      });
      const anyShown = shown.includes(true);
      showFlyers(anyShown);
      if (!anyShown) return;

      // read every position first, then write, so the page is laid out once per frame
      const slot = movers.length > 0 ? catalogBox(movers[0]) : null;
      const size = slot ? getComputedStyle(slot) : null;
      const W = (size && parseFloat(size.width)) || 1;
      const H = (size && parseFloat(size.height)) || 1;
      const reads = movers.map((id) => {
        const thumb = curatorThumb(id);
        const box = catalogBox(id);
        if (!thumb || !box) return null;
        return {
          // the Curator's thumbnail, upright, at its own width and height
          from: { ...centreOf(thumb), sx: thumb.offsetWidth / W, sy: thumb.offsetHeight / H, ry: 0, rz: 0 },
          // the cover slot of its card here, at full size
          to: { ...centreOf(box), sx: 1, sy: 1, ry: 0, rz: 0 },
          // its place at the end of each leg it goes on along: a smaller cover, turned a little
          spots: LEGS.map((leg, i) => {
            const at = legNow[i].ids.includes(id) ? leg.spot(id) : null;
            return at ? { x: at.x, y: at.y, sx: at.w / W, sy: at.h / H, ry: 0, rz: at.tilt } : null;
          }),
        };
      });

      const n = movers.length;
      HOME_BOOKS.forEach((book, bi) => {
        const el = flyerRefs.current[bi];
        if (!el) return;
        const k = movers.indexOf(book.id);
        const r = k >= 0 ? reads[k] : null;
        if (!r || !shown[bi]) {
          el.style.opacity = '0';
          return;
        }
        // they lift off together (the Curator is already high on the screen, so none waits to go up
        // with it) and land one after the other, left to right
        const hi = smooth(clamp(cs / (n > 1 ? 1 - (0.2 * (n - 1 - k)) / (n - 1) : 1)));
        let pose = flight(r.from, r.to, hi, bi + 211);
        let round = lerp(8, 10, hi); // corner radius on screen: the thumbnail's, then the slot's
        let shadow = `0 24px 48px rgba(0, 0, 0, ${(0.28 * pose.arc).toFixed(3)})`;
        let blur = pose.arc * 1.1;
        let badge = clamp((hi - 0.6) / 0.4); // the card's badge comes up as it lands
        // once it has left the grid, its shadow on screen: offset, blur, darkness
        let sh: [number, number, number] | null = null;
        for (let i = 0; i < LEGS.length; i++) {
          const spot = r.spots[i];
          if (!spot || legNow[i].p <= 0) continue;
          // on along this leg, from wherever it is (a quick jump may catch it on its way along the
          // one before): they set off together, and settle one after the other, the one in front
          // (in the direction they travel) first
          const { growBy, seed, look, rightLeads } = LEGS[i];
          const ahead = rightLeads ? k : n - 1 - k;
          const t = clamp(legNow[i].p / (n > 1 ? 1 - (0.12 * ahead) / (n - 1) : 1));
          const ho = smooth(t);
          const grow = smooth(clamp(t / growBy));
          const p = flight(pose, spot, ho, k + seed, grow);
          // it stays clear of the navbar even if the page is scrolled up quickly under it; only later,
          // and only as far as its place if that is already high up, may it pass under it
          const ceiling = CEILING + (H * p.sy) / 2;
          const minY = Math.min(ceiling, lerp(ceiling, spot.y, smooth(clamp((ho - 0.4) / 0.3))));
          if (p.y < minY) p.y = minY;
          round = lerp(round, look.round, grow);
          const was: [number, number, number] = sh ?? [0, 0, 0];
          sh = [
            lerp(was[0], look.oy, ho) + look.oy * p.arc,
            lerp(was[1], look.blur, ho) + 0.7 * look.blur * p.arc,
            lerp(was[2], look.alpha, ho) + 0.15 * p.arc,
          ];
          blur = (0.6 * p.arc) / p.sy;
          badge *= 1 - clamp(grow * 2); // the grid card's badge goes as it shrinks
          pose = p;
        }
        if (sh) {
          // sizes on screen → the flyer's own (it is drawn scaled down)
          const s = pose.sy;
          shadow = `0 ${(sh[0] / s).toFixed(2)}px ${(sh[1] / s).toFixed(2)}px rgba(0, 0, 0, ${sh[2].toFixed(3)})`;
        }
        el.style.opacity = '1';
        if (el.style.width !== `${W}px` || el.style.height !== `${H}px`) {
          el.style.width = `${W}px`;
          el.style.height = `${H}px`;
        }
        el.style.transform = `translate3d(${pose.x - W / 2}px, ${pose.y - H / 2}px, 0) scale(${pose.sx}, ${pose.sy}) rotateZ(${pose.rz}deg)`;
        el.style.borderRadius = `${round / pose.sx}px / ${round / pose.sy}px`;
        el.style.boxShadow = shadow;
        el.style.filter = blur > 0.03 ? `blur(${blur.toFixed(2)}px)` : '';
        el.style.zIndex = String(k + 1);
        const badgeEl = el.children[1] as HTMLElement | undefined;
        if (badgeEl) badgeEl.style.opacity = String(badge);
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // never leave covers hidden at either end that nobody is drawing
      catalogHandoff.setFlight(false, false, true);
      for (const leg of LEGS) leg.handoff.setFlight(false, false, true, []);
    };
  }, []);

  return (
    <section
      id="catalog"
      className="relative py-24 lg:py-32 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <span className="text-xs font-medium text-[#6e6e73] uppercase tracking-wider">
              {t('eyebrow')}
            </span>
            <h2 className="premotio-h2 text-[#1d1d1f] mt-2"><ScrollWords text={t('title')} /></h2>
          </div>
          <p className="text-sm text-[#6e6e73] max-w-sm">
            {t('subtitle')}
          </p>
        </div>

        {/* Genre Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 mb-12">
          {genres.map((genre) => {
            const active = selectedGenre === genre;
            return (
              <button
                key={genre}
                type="button"
                onClick={() => setSelectedGenre(genre)}
                className={`h-9 px-4 rounded-full text-[13px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-white text-[#6e6e73] border border-[#1d1d1f]/10 hover:text-[#1d1d1f] hover:border-[#1d1d1f]/30'
                }`}
              >
                {genre}
              </button>
            );
          })}
        </div>

        {/* Book Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <AnimatePresence mode="popLayout">
            {filteredBooks.map((book) => {
              const isSelected = selectedBookIds.includes(book.id);
              // its cover may still be up in the Curator, or on its way down here
              const hidden = coverHere(book.id) ? undefined : { opacity: 0 };

              return (
                <motion.div
                  key={book.id}
                  layout
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.3 }}
                  onClick={() => onInspectBook(book)}
                  className="group relative cursor-pointer bg-white rounded-[16px] p-4 border border-[#1d1d1f]/10 hover:border-[#1d1d1f]/35 transition-all duration-300 hover:-translate-y-1 shadow-[0_2px_12px_rgba(0,0,0,0.03)] flex flex-col justify-between"
                >
                  <div>
                    <div
                      data-catalog-cover={book.id}
                      className="relative aspect-[3/4] rounded-[10px] overflow-hidden mb-4 bg-[#f0f0f2]"
                    >
                      <img
                        src={book.coverImage}
                        alt={book.title}
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        style={hidden}
                      />
                      {book.badge && (
                        <span className={BADGE} style={hidden}>
                          {book.badge}
                        </span>
                      )}

                      <div className="absolute inset-0 flex items-center justify-center gap-2.5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 bg-black/25 backdrop-blur-[2px]">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectBook(book);
                          }}
                          className="w-10 h-10 rounded-full bg-white text-[#1d1d1f] flex items-center justify-center shadow-md hover:scale-105 transition-transform cursor-pointer"
                          title="Inspect book"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {onSelectBook && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectBook(book);
                            }}
                            className={`w-10 h-10 rounded-full flex items-center justify-center shadow-md hover:scale-105 transition-transform cursor-pointer ${
                              isSelected
                                ? 'bg-[#1d1d1f] text-white'
                                : 'bg-white text-[#1d1d1f]'
                            }`}
                            title={isSelected ? 'Selected' : 'Add to box'}
                          >
                            {isSelected ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-[#6e6e73]">{book.genre}</span>
                      {book.rating !== null && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#1d1d1f] tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-[#1d1d1f]" />
                          {book.rating}
                        </span>
                      )}
                    </div>

                    <h3 className="font-heading font-semibold text-base text-[#1d1d1f] line-clamp-1">
                      {book.title}
                    </h3>
                    <p className="text-xs text-[#6e6e73] mb-2">{book.author}</p>
                    <p className="text-xs text-[#1d1d1f]/75 line-clamp-2 leading-relaxed">
                      {book.blurb}
                    </p>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#1d1d1f]/10 flex items-center justify-between text-[11px] text-[#6e6e73] tabular-nums">
                    <span>{book.pages ? `${book.pages} pages` : ''}</span>
                    <span>{book.publishYear}</span>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      </div>

      {/* the Curator's matches in flight to their cards: above the sections, under the navbar */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={overlayRef}
            aria-hidden="true"
            className="fixed inset-0 z-[30] pointer-events-none"
            style={{ visibility: 'hidden' }}
          >
            {HOME_BOOKS.map((book, i) => (
              <div
                key={book.id}
                ref={(el) => {
                  flyerRefs.current[i] = el;
                }}
                className="absolute left-0 top-0 overflow-hidden bg-[#f0f0f2] will-change-transform"
                style={{ opacity: 0 }}
              >
                <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
                {book.badge && (
                  <span className={BADGE} style={{ opacity: 0 }}>
                    {book.badge}
                  </span>
                )}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </section>
  );
};
