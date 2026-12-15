import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Check, Plus } from 'lucide-react';
import { HOME_BOOKS, homeGenres, homeState } from '../../api/books';
import type { Book } from '../../api/books';
import { AppRuler } from '../ui/AppRuler';
import { fanHandoff, formationsHandoff } from './coverHandoffs';
import { useSectionText } from '../../homepage/HomepageProvider';
import { safeHref } from '../../homepage/resolve';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** gentle at both ends, but leaves sooner than a cubic, so a cover doesn't ride up with the wall first */
const smooth = (t: number) => t * t * (3 - 2 * t);
/** the Library wall slot (data-lib-card) that shows this book */
const wallSlotOf = (book: Book) => HOME_BOOKS.findIndex((b) => b.id === book.id);

// one class list for the stage covers and their in-flight copies, so the two look identical
const STAGE_COVER =
  'absolute left-1/2 top-1/2 w-[96px] sm:w-[118px] aspect-[3/4] -ml-[48px] sm:-ml-[59px] -mt-[64px] sm:-mt-[79px] rounded-[8px] overflow-hidden border border-black/10 bg-white shadow-[0_14px_30px_rgba(29,29,31,0.18)]';

interface GenreFormationsSectionProps {
  onInspectBook: (book: Book) => void;
  onSelectBook: (book: Book) => void;
  selectedBookIds: string[];
}

const DEMO_FORMATIONS: Array<{
  genre: Book['genre'];
  formation: string;
  tagline: string;
}> = [
  { genre: 'Fantasy', formation: 'Ring', tagline: 'World-building sagas & celestial epics' },
  { genre: 'Fiction', formation: 'Carousel', tagline: 'Atmospheric literary storytelling' },
  { genre: 'Sci-Fi', formation: 'Field', tagline: 'Near-future & cosmic speculation' },
  { genre: 'Thriller', formation: 'Trail', tagline: 'Razor-sharp psychological tension' },
  { genre: 'Romance', formation: 'Roll', tagline: 'Modern devotion & timeless encounters' },
  { genre: 'Non-fiction', formation: 'Grid', tagline: 'Narrative history & deep reportage' },
  { genre: 'Self-Help', formation: 'Reveal', tagline: 'Clarity, craft & deliberate living' },
];

const FORMATION_NAMES = ['Ring', 'Carousel', 'Field', 'Trail', 'Roll', 'Grid', 'Reveal'];

/** the demo shelf's seven genres, or the uploaded books' own categories (the biggest first), each with one of the formations */
const FORMATION_GENRES: typeof DEMO_FORMATIONS = homeState.demo
  ? DEMO_FORMATIONS
  : homeGenres(7).map((genre, i) => {
      const n = HOME_BOOKS.filter((b) => b.genre === genre).length;
      return { genre, formation: FORMATION_NAMES[i % FORMATION_NAMES.length]!, tagline: `${n} ${n === 1 ? 'title' : 'titles'} on the shelf` };
    });

type StagePose = { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number };

// deterministic scatter for the field formation
const rnd = (i: number) => {
  const x = Math.sin(i * 91.7 + 13.3) * 43758.5453;
  return x - Math.floor(x);
};

/** Where cover i of n sits in each formation. Every pose uses the same transform list so CSS can blend them. */
function formationPose(formation: string, i: number, n: number): StagePose {
  const k = i - (n - 1) / 2;
  const base: StagePose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, s: 1 };
  switch (formation) {
    case 'Ring': {
      let a = (i / n) * 360 + 180 / n; // half-slot offset so back covers don't hide behind side ones
      if (a > 180) a -= 360;
      const rad = (a * Math.PI) / 180;
      // seen slightly from above: back covers sit higher and smaller than front ones
      return { ...base, x: Math.sin(rad) * 190, y: Math.cos(rad) * 48 - 6, z: Math.cos(rad) * 150 - 90, ry: a * 0.55, rx: -8, s: 0.86 };
    }
    case 'Carousel':
      return { ...base, x: k * 118, z: -Math.abs(k) * 80, ry: -k * 16 };
    case 'Field':
      return {
        ...base,
        x: (rnd(i) - 0.5) * 440,
        y: (rnd(i + 7) - 0.5) * 190,
        z: (rnd(i + 3) - 0.5) * 320,
        rz: (rnd(i + 5) - 0.5) * 24,
        s: 0.78,
      };
    case 'Trail':
      return { ...base, x: k * 78, y: -k * 30, z: -k * 95 - 40, ry: -22, s: 0.95 };
    case 'Roll': {
      let a = (i / n) * 360;
      if (a > 180) a -= 360;
      const rad = (a * Math.PI) / 180;
      return { ...base, y: Math.sin(rad) * 150, z: Math.cos(rad) * 150 - 90, rx: -a, ry: 12, s: 0.82 };
    }
    case 'Grid': {
      const col = i % 3;
      const row = Math.floor(i / 3);
      return { ...base, x: (col - 1) * 124, y: (row - 0.5) * 164, s: 0.8 };
    }
    case 'Reveal':
    default:
      return { ...base, x: k * 16, y: Math.abs(k) * 6, z: -Math.abs(k) * 12, rz: k * 7 };
  }
}

type FlightPose = StagePose & { arc: number };

/**
 * A point on a cover's flight from pose a to pose b (hi from 0 to 1): it swings out to its own side,
 * rises toward you and turns a little on the way. arc is 0 at both ends and 1 midway.
 */
function flightPose(a: StagePose, b: StagePose, hi: number, seed: number): FlightPose {
  const arc = Math.sin(hi * Math.PI);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bend = (rnd(seed + 31) - 0.5) * 0.3 * dist * arc;
  return {
    x: lerp(a.x, b.x, hi) - (dy / dist) * bend,
    y: lerp(a.y, b.y, hi) + (dx / dist) * bend,
    z: lerp(a.z, b.z, hi) + arc * 170,
    rx: lerp(a.rx, b.rx, hi),
    ry: lerp(a.ry, b.ry, hi),
    rz: lerp(a.rz, b.rz, hi) + arc * (rnd(seed + 47) - 0.5) * 44,
    s: lerp(a.s, b.s, hi),
    arc,
  };
}

export const GenreFormationsSection: React.FC<GenreFormationsSectionProps> = ({
  onInspectBook,
  onSelectBook,
  selectedBookIds,
}) => {
  const t = useSectionText('formations');
  const sectionRef = useRef<HTMLElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [manualOverride, setManualOverride] = useState(false);

  // Sync active genre index with scroll unless recently clicked
  useEffect(() => {
    const handleScroll = () => {
      if (manualOverride || !sectionRef.current) return;
      const rect = sectionRef.current.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      if (total <= 0) return;

      const fraction = Math.min(Math.max(-rect.top / total, 0), 1);
      const nextIdx = Math.min(
        Math.floor(fraction * FORMATION_GENRES.length),
        FORMATION_GENRES.length - 1
      );
      setActiveIdx(nextIdx);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [manualOverride]);

  const activeConfig = FORMATION_GENRES[activeIdx];
  const genreBooks = HOME_BOOKS.filter(
    (b) => b.genre.toLowerCase() === activeConfig.genre.toLowerCase()
  );
  const showcaseBooks =
    genreBooks.length >= 2
      ? genreBooks
      : [...genreBooks, ...HOME_BOOKS.filter((b) => b.genre !== activeConfig.genre)].slice(0, 3);

  // all covers, this genre first, so the same six slots morph from one formation to the next
  const stageBooks = [...genreBooks, ...HOME_BOOKS.filter((b) => !genreBooks.includes(b))].slice(0, 6);

  const progress = activeIdx / Math.max(1, FORMATION_GENRES.length - 1);

  /* ---- covers flying in from the Library wall, and on into the How-it-works panel ----
   * As this section scrolls up toward its pinned position, the stage's covers leave the Library wall
   * one after another and swing down into the formation. As it scrolls away again, they leave the
   * stage, front cover first, and drop into the fan of picks in the next section's panel. While they
   * travel they are drawn in a fixed layer above the sections (under the navbar) that copies the
   * stage's position and perspective, so they leave and land exactly on the real covers, which stay
   * hidden meanwhile. Scrolling back flies them home again. */
  const stageRef = useRef<HTMLDivElement>(null);
  const stageCardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const overlayRef = useRef<HTMLDivElement>(null);
  const flyStageRef = useRef<HTMLDivElement>(null);
  const flyerViewRefs = useRef<Array<HTMLDivElement | null>>([]);
  const flyerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const liveRef = useRef({ formation: activeConfig.formation, books: stageBooks });
  useEffect(() => {
    liveRef.current = { formation: activeConfig.formation, books: stageBooks };
    // the next section's fan shows the covers that will fly to it
    fanHandoff.setBooks(stageBooks);
  });

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let last = performance.now();
    let hs = -1; // eased progress of the flight in from the wall
    let os = -1; // eased progress of the flight out to the fan
    let stageShown: boolean | null = null;
    let flyShown = false;
    let hold = 0;
    let ranksFor: Book[] | null = null;
    const inRanks: number[] = []; // order in which the covers leave the wall
    const outRanks: number[] = []; // order in which they leave the stage

    // follow the scroll with a little lag, and settle exactly on it
    const follow = (cur: number, target: number, dt: number) => {
      if (cur < 0) return target;
      const next = cur + (target - cur) * (1 - Math.exp(-5 * dt));
      return Math.abs(next - target) < 0.002 ? target : next;
    };
    const showStageCovers = (on: boolean) => {
      if (stageShown === on) return;
      stageShown = on;
      stageCardRefs.current.forEach((el) => el && (el.style.opacity = on ? '1' : '0'));
    };
    const showFlyers = (on: boolean) => {
      if (flyShown === on || !overlayRef.current) return;
      flyShown = on;
      overlayRef.current.style.visibility = on ? 'visible' : 'hidden';
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sec = sectionRef.current;
      const stage = stageRef.current;
      const fly = flyStageRef.current;
      if (!sec || !stage || !fly) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;

      // wide screens only: there both ends of each flight are on screen while it happens.
      // Stacked layouts (and reduced motion) simply show every set of covers in place.
      if (reduce || window.innerWidth < 1024) {
        formationsHandoff.t = 0;
        fanHandoff.setLanded(true);
        showStageCovers(true);
        showFlyers(false);
        hs = -1;
        os = -1;
        return;
      }

      const { formation, books } = liveRef.current;
      const n = books.length;
      const stagePoses = books.map((_, i) => formationPose(formation, i, n));
      if (ranksFor !== books) {
        ranksFor = books;
        const slots = books.map(wallSlotOf);
        formationsHandoff.leaving = slots;
        const rank = (key: (i: number) => number, out: number[]) =>
          books
            .map((_, i) => i)
            .sort((a, b) => key(a) - key(b) || a - b)
            .forEach((i, r) => (out[i] = r));
        // off the wall from the top row down, left to right: the top row scrolls away first
        rank((i) => slots[i], inRanks);
        // off the stage front cover first
        rank((i) => -stagePoses[i].z, outRanks);
      }

      const rect = sec.getBoundingClientRect();
      // in: 0 while this section's top is a little over a screen below (the wall is fully in view),
      // 1 as it pins
      hs = follow(hs, clamp((vh * 1.05 - rect.top) / (vh * 1.05)), dt);
      // out: 0 while the stage is pinned, 1 once the next section's top reaches the top of the screen
      os = follow(os, clamp((vh - rect.bottom) / vh), dt);

      const arrived = hs >= 0.995;
      const departed = os >= 0.995;
      formationsHandoff.t = arrived ? 1 : hs;
      fanHandoff.setLanded(departed);
      showStageCovers(arrived && os === 0);

      // flying; kept up for a couple of frames after either end is reached, so the section there
      // (which shows its own covers from its next frame) never blinks
      const inFlight = (hs > 0 && !arrived) || (os > 0 && !departed);
      if (inFlight) hold = 2;
      else if (hold > 0) hold--;
      const flying = inFlight || hold > 0;
      showFlyers(flying);
      if (!flying) return;

      // read every position first, then write, so the page is laid out once per frame
      const sr = stage.getBoundingClientRect();
      const scx = sr.left + sr.width / 2;
      const scy = sr.top + sr.height / 2;
      const probe = flyerRefs.current[0];
      const flyerW = Math.max(1, probe?.offsetWidth ?? 1);
      const flyerH = Math.max(1, probe?.offsetHeight ?? 1);
      // where each cover leaves the wall: its slot, tilted like the wall, at its on-screen size
      const wallStarts = books.map((book): StagePose | null => {
        if (arrived) return null;
        const slot = document.querySelector<HTMLElement>(`#library [data-lib-card="${wallSlotOf(book)}"]`);
        if (!slot) return null;
        const r = slot.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - scx,
          y: r.top + r.height / 2 - scy,
          z: 0,
          rx: formationsHandoff.wallRx,
          ry: formationsHandoff.wallRy,
          rz: 0,
          s: r.height / flyerH,
        };
      });
      // where each cover lands in the fan: flat, turned like its fan slot, at the fan's size
      const panel = os > 0 ? document.querySelector<HTMLElement>('#how-it-works [data-fan-panel]') : null;
      const pr = panel ? panel.getBoundingClientRect() : null;
      const fanEnds = books.map((_, i): StagePose | null => {
        if (!pr) return null;
        const card = document.querySelector<HTMLElement>(`#how-it-works [data-fan-card="${i}"]`);
        if (!card) {
          // the fan isn't up (another step is showing): head into the middle of the panel
          return { x: pr.left + pr.width / 2 - scx, y: pr.top + pr.height / 2 - scy, z: 0, rx: 0, ry: 0, rz: 0, s: 0.5 };
        }
        const r = card.getBoundingClientRect();
        return {
          x: r.left + r.width / 2 - scx,
          y: r.top + r.height / 2 - scy,
          z: 0,
          rx: 0,
          ry: 0,
          rz: Number(card.dataset.fanRot) || 0,
          s: card.offsetWidth / flyerW,
        };
      });

      // the in-flight layer copies the stage's box
      fly.style.left = `${sr.left}px`;
      fly.style.top = `${sr.top}px`;
      fly.style.width = `${sr.width}px`;
      fly.style.height = `${sr.height}px`;

      books.forEach((_, i) => {
        const el = flyerRefs.current[i];
        const view = flyerViewRefs.current[i];
        if (!el || !view) return;
        let pose: FlightPose = { ...stagePoses[i], arc: 0 };
        let arc = 0;
        // where it is seen from, as an offset from the cover: the stage centre while on the stage
        let offX = pose.x;
        let offY = pose.y;
        const wall = wallStarts[i];
        if (wall) {
          // wall → stage, peeling off one after another. At take-off it is seen from straight in
          // front of its slot, so it leaves looking just like the wall's cover
          const k = n > 1 ? inRanks[i] / (n - 1) : 0;
          const hi = smooth(clamp(hs * 1.45 - k * 0.45));
          pose = flightPose(wall, stagePoses[i], hi, i);
          arc = pose.arc;
          offX = stagePoses[i].x * hi;
          offY = stagePoses[i].y * hi;
        }
        const fan = fanEnds[i];
        if (fan) {
          // stage → fan, front cover first. By landing it is seen from straight in front, so it
          // lands flat, looking just like the fan's cover
          const k = n > 1 ? outRanks[i] / (n - 1) : 0;
          const ho = smooth(clamp(os * 1.45 - k * 0.45));
          pose = flightPose(pose, fan, ho, i + 60);
          arc = Math.max(arc, pose.arc);
          offX *= 1 - ho;
          offY *= 1 - ho;
        }
        view.style.perspectiveOrigin = `${sr.width / 2 + pose.x - offX}px ${sr.height / 2 + pose.y - offY}px`;
        view.style.zIndex = String(Math.round(pose.z + 1000));
        el.style.transform = `translate3d(${pose.x}px, ${pose.y}px, ${pose.z}px) rotateX(${pose.rx}deg) rotateY(${pose.ry}deg) rotateZ(${pose.rz}deg) scale(${pose.s})`;
        el.style.filter = arc > 0.03 ? `blur(${(arc * 1.1).toFixed(2)}px)` : '';
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      // never leave covers hidden at either end that nobody is drawing
      formationsHandoff.t = 0;
      fanHandoff.setLanded(true);
    };
  }, []);

  return (
    <section
      id="formations"
      ref={sectionRef}
      className="relative lg:h-[340vh] w-full bg-[#f5f5f7] border-t border-[#1d1d1f]/10"
    >
      <div className="lg:sticky lg:top-0 lg:h-screen w-full flex items-center py-20 lg:py-0 px-4 sm:px-8 lg:px-16 overflow-hidden">
        <div className="max-w-[90rem] mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          {/* Left: Precision Ruler + Giant Interactive Formation Labels */}
          <div className="lg:col-span-6 flex items-center gap-5 sm:gap-8">
            <AppRuler progress={progress} align="left" className="block max-sm:hidden shrink-0" />

            <div className="flex flex-col space-y-1">
              <span className="text-[12px] font-medium uppercase tracking-wider text-[#6e6e73] mb-2">
                {t('eyebrow')}
              </span>
              {FORMATION_GENRES.map((item, idx) => {
                const isActive = idx === activeIdx;
                return (
                  <button
                    key={item.genre}
                    type="button"
                    onClick={() => {
                      setManualOverride(true);
                      setActiveIdx(idx);
                      window.setTimeout(() => setManualOverride(false), 1800);
                    }}
                    className={`text-left font-heading font-medium tracking-[-0.03em] leading-[0.95] transition-all duration-300 flex items-center gap-3 cursor-pointer text-[clamp(2.25rem,4.7vw,5rem)] ${
                      isActive ? 'text-[#1d1d1f]' : 'text-[#1d1d1f]/20 hover:text-[#1d1d1f]/50'
                    }`}
                  >
                    {isActive && <ArrowRight className="w-7 h-7 sm:w-10 sm:h-10 shrink-0" />}
                    <span>{item.genre}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Live 3D Morphing Book Formation Stage */}
          <div className="lg:col-span-6">
            <div className="relative rounded-[20px] bg-white border border-[#1d1d1f]/10 p-6 sm:p-8 min-h-[430px] flex flex-col justify-between shadow-[0_16px_40px_rgba(29,29,31,0.06)] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#1d1d1f]/10 pb-4">
                <div>
                  <span className="text-[12px] font-medium text-[#6e6e73] block">
                    Formation · {activeConfig.formation}
                  </span>
                  <h3 className="text-lg font-medium text-[#1d1d1f] tracking-tight">
                    {activeConfig.tagline}
                  </h3>
                </div>
                <span className="text-xs font-medium px-3 py-1 rounded-full bg-[#f0f0f2] text-[#1d1d1f]">
                  {activeIdx + 1} / {FORMATION_GENRES.length}
                </span>
              </div>

              {/* Six covers morph between formations as the genre changes */}
              <div ref={stageRef} className="relative h-[300px] sm:h-[340px] my-4" style={{ perspective: '1100px' }}>
                <div className="absolute inset-0" style={{ transformStyle: 'preserve-3d' }}>
                  {stageBooks.map((book, i) => {
                    const p = formationPose(activeConfig.formation, i, stageBooks.length);
                    return (
                      <button
                        key={i}
                        ref={(el) => {
                          stageCardRefs.current[i] = el;
                        }}
                        type="button"
                        onClick={() => onInspectBook(book)}
                        aria-label={`Inspect ${book.title}`}
                        className={`${STAGE_COVER} cursor-pointer`}
                        style={{
                          transform: `translate3d(${p.x}px, ${p.y}px, ${p.z}px) rotateX(${p.rx}deg) rotateY(${p.ry}deg) rotateZ(${p.rz}deg) scale(${p.s})`,
                          zIndex: Math.round(p.z + 1000), // nearer covers paint on top
                          transition: `transform 1.15s cubic-bezier(0.7, 0, 0.2, 1) ${i * 55}ms`,
                        }}
                      >
                        <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4">
                {showcaseBooks.slice(0, 3).map((book) => {
                  const isSelected = selectedBookIds.includes(book.id);
                  return (
                    <div
                      key={book.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] bg-[#f5f5f7] border border-[#1d1d1f]/10 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1d1d1f] truncate">{book.title}</p>
                        <p className="text-[11px] text-[#6e6e73] truncate">{book.author}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectBook(book)}
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#1d1d1f] text-white'
                            : 'bg-white text-[#1d1d1f] border border-[#1d1d1f]/15 hover:bg-[#1d1d1f] hover:text-white'
                        }`}
                        title={isSelected ? 'Selected for box' : 'Add to monthly box'}
                      >
                        {isSelected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-xs text-[#6e6e73] pt-3 border-t border-[#1d1d1f]/10">
                <span>{t('hint')}</span>
                <a href={safeHref(t('linkUrl'), '#catalog')} className="font-medium text-[#1d1d1f] hover:underline">
                  {t('linkLabel')}
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* covers in flight from the Library wall: above both sections, under the navbar */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={overlayRef}
            aria-hidden="true"
            className="fixed inset-0 z-[30] pointer-events-none"
            style={{ visibility: 'hidden' }}
          >
            <div ref={flyStageRef} className="absolute">
              {stageBooks.map((book, i) => (
                // one view per cover: same depth as the stage, viewpoint moved along with the cover
                <div
                  key={i}
                  ref={(el) => {
                    flyerViewRefs.current[i] = el;
                  }}
                  className="absolute inset-0"
                  style={{ perspective: '1100px' }}
                >
                  <div
                    ref={(el) => {
                      flyerRefs.current[i] = el;
                    }}
                    className={`${STAGE_COVER} will-change-transform`}
                  >
                    <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
                  </div>
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </section>
  );
};

