import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { ScrollWords } from '../ui/ScrollWords';
import { Star, Eye, Plus, Check } from 'lucide-react';
import { catalogHandoff, communityHandoff, curatorHandoff, curatorLanding, pricingHandoff } from './coverHandoffs';
import {
  catalogBox,
  centreOf,
  clamp,
  communityCover,
  curatorThumb,
  flight,
  lerp,
  pricingCover,
  smooth,
} from './coverFlight';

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

export const CatalogSection: React.FC<CatalogSectionProps> = ({
  onInspectBook,
  onSelectBook,
  selectedBookIds = [],
}) => {
  const [selectedGenre, setSelectedGenre] = useState<string>('All');

  const genres = ['All', 'Fiction', 'Non-fiction', 'Romance', 'Thriller', 'Sci-Fi', 'Fantasy', 'Self-Help'];

  const filteredBooks =
    selectedGenre === 'All'
      ? MOCK_BOOKS
      : MOCK_BOOKS.filter((b) => b.genre.toLowerCase() === selectedGenre.toLowerCase());

  /* ---- the Curator's matches flying on into the grid, into the plan for two, and to a reader ----
   * Once the covers have settled in the Curator's result cards, scrolling on lifts them out again one
   * after the other and floats them down into their own cards here, growing from thumbnails to full
   * covers while the page moves up under them. A little further on they lift off once more, shrink to
   * small covers and float down with the reader into the tray of the Pricing section's plan for two,
   * and after a moment there, on again to the card of a reader on that plan in the Community section.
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
    let qs = -1; // and of the flight on to the plan
    let ds = -1; // and of the flight on from there to a reader's card
    const holds = MOCK_BOOKS.map(() => 0); // frames each cover stays up after it stops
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
        pricingHandoff.setFlight(false, false, true, []);
        communityHandoff.setFlight(false, false, true, []);
        showFlyers(false);
        cs = -1;
        qs = -1;
        ds = -1;
        return;
      }

      // the Curator's matches that have a card here, left to right. One still on its way to the
      // Curator (only on a quick jump down the page) waits until it has landed there
      const cur = curatorHandoff.get();
      const present = presentRef.current;
      const flying = cur.ids.filter((id) => present.includes(id));
      const movers = flying.filter((id) => !(cur.on && !cur.landed && cur.pool.includes(id)));
      // and those of them that go on into the Pricing section's plan for two
      const planBound = flying.filter((id) => pricingCover(id) !== null);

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

      // on into the plan: once they have rested in the grid for a moment (until its covers are a
      // little above the middle of the screen), until the plan's tray is about the middle of it. The
      // two are far apart, so the covers float along with the reader most of the way
      const tray = planBound.length > 0 ? pricingCover(planBound[0]) : null;
      const trayY = tray ? scrollY + centreOf(tray).y : 0; // its centre on the page
      const onStart = lead ? Math.max(end + vh * 0.15, leadY - vh * 0.45) : end + vh * 0.15;
      const onEnd = tray ? Math.max(onStart + vh * 0.5, trayY - vh * 0.5) : onStart + vh;
      qs = follow(qs, clamp((scrollY - onStart) / (onEnd - onStart)), dt);
      const arrived = qs >= 0.995;
      pricingHandoff.setFlight(true, qs > 0, arrived, planBound);

      // and on again to the card of a reader on that plan in the Community section: once they have
      // sat in the tray for a moment (until it is a little above the middle of the screen), until the
      // card's covers are about the middle of it
      const readerBound = planBound.filter((id) => communityCover(id) !== null);
      const card = readerBound.length > 0 ? communityCover(readerBound[0]) : null;
      const downStart = tray ? Math.max(onEnd + vh * 0.15, trayY - vh * 0.3) : onEnd + vh * 0.15;
      const downEnd = card
        ? Math.max(downStart + vh * 0.5, scrollY + centreOf(card).y - vh * 0.5)
        : downStart + vh;
      ds = follow(ds, clamp((scrollY - downStart) / (downEnd - downStart)), dt);
      const delivered = ds >= 0.995;
      communityHandoff.setFlight(true, ds > 0, delivered, readerBound);

      // each cover is drawn here while it travels (into the grid, on into the plan, or on to the
      // reader), and for a couple of frames after it reaches either end, so the section there (which
      // shows its own copy from its next frame) never blinks
      const shown = MOCK_BOOKS.map((book, bi) => {
        if (!movers.includes(book.id)) {
          holds[bi] = 0;
          return false;
        }
        const toReader = readerBound.includes(book.id) && ds > 0;
        const toPlanNow = planBound.includes(book.id) && qs > 0;
        const moving = toReader ? !delivered : toPlanNow ? !arrived : cs > 0 && !landed;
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
        const cover = planBound.includes(id) ? pricingCover(id) : null;
        const reader = readerBound.includes(id) ? communityCover(id) : null;
        return {
          // the Curator's thumbnail, upright, at its own width and height
          from: { ...centreOf(thumb), sx: thumb.offsetWidth / W, sy: thumb.offsetHeight / H, ry: 0, rz: 0 },
          // the cover slot of its card here, at full size
          to: { ...centreOf(box), sx: 1, sy: 1, ry: 0, rz: 0 },
          // its place in the plan's tray: a small cover, turned a little
          on: cover
            ? {
                ...centreOf(cover),
                sx: cover.offsetWidth / W,
                sy: cover.offsetHeight / H,
                ry: 0,
                rz: Number(cover.dataset.tilt) || 0,
              }
            : null,
          // its place on the reader's card: smaller still, turned a little
          down: reader
            ? {
                ...centreOf(reader),
                sx: reader.offsetWidth / W,
                sy: reader.offsetHeight / H,
                ry: 0,
                rz: Number(reader.dataset.tilt) || 0,
              }
            : null,
        };
      });

      const n = movers.length;
      MOCK_BOOKS.forEach((book, bi) => {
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
        if (r.on && qs > 0) {
          // on into the plan, from wherever it is (a quick jump may catch it on its way in): they
          // leave the grid together, shrink to the tray's covers straight away (so they hide little
          // of the page passing under them), and settle into it one after the other
          const t = clamp(qs / (n > 1 ? 1 - (0.12 * (n - 1 - k)) / (n - 1) : 1));
          const ho = smooth(t);
          const grow = smooth(clamp(t / 0.18));
          const p = flight(pose, r.on, ho, k + 403, grow);
          // early on, while it is still large, it stays clear of the navbar even if the page is
          // scrolled up quickly under it; later it may pass under it to a tray already high up
          const minY = CEILING + (H * p.sy) / 2;
          if (p.y < minY) p.y = lerp(minY, p.y, smooth(clamp((ho - 0.4) / 0.3)));
          round = lerp(round, 6, grow);
          sh = [8 * ho + 8 * p.arc, 18 * ho + 12 * p.arc, 0.12 * ho + 0.16 * p.arc];
          blur = (0.6 * p.arc) / p.sy;
          badge *= 1 - clamp(grow * 2); // and the badge goes as it shrinks
          pose = p;
        }
        if (r.down && ds > 0) {
          // on again to the reader's card, from wherever it is: they leave the tray together, part
          // a little on the way and settle onto the card one after the other
          const t = clamp(ds / (n > 1 ? 1 - (0.12 * (n - 1 - k)) / (n - 1) : 1));
          const ho = smooth(t);
          const p = flight(pose, r.down, ho, k + 744);
          const minY = CEILING + (H * p.sy) / 2;
          if (p.y < minY) p.y = lerp(minY, p.y, smooth(clamp((ho - 0.4) / 0.3)));
          round = lerp(round, 4, ho);
          const was = sh ?? [0, 0, 0];
          sh = [
            lerp(was[0], 6, ho) + 6 * p.arc,
            lerp(was[1], 14, ho) + 10 * p.arc,
            lerp(was[2], 0.14, ho) + 0.14 * p.arc,
          ];
          blur = (0.6 * p.arc) / p.sy;
          badge *= 1 - clamp(ho * 2);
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
      pricingHandoff.setFlight(false, false, true, []);
      communityHandoff.setFlight(false, false, true, []);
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
              Monthly Spotlight
            </span>
            <h2 className="premotio-h2 text-[#1d1d1f] mt-2"><ScrollWords text="Explore curated editions" /></h2>
          </div>
          <p className="text-sm text-[#6e6e73] max-w-sm">
            Handpicked hardcover titles by our editorial board. Click any cover for full details or add directly to your box.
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
                      <span className="inline-flex items-center gap-1 font-semibold text-[#1d1d1f] tabular-nums">
                        <Star className="w-3.5 h-3.5 fill-[#1d1d1f]" />
                        {book.rating}
                      </span>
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
                    <span>{book.pages} pages</span>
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
            {MOCK_BOOKS.map((book, i) => (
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
