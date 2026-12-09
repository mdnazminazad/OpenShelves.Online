import React, { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { ScrollWords } from '../ui/ScrollWords';
import { Button } from '../ui/Button';
import { shelfHandoff, formationsHandoff } from './coverHandoffs';
import { useSectionText } from '../../homepage/HomepageProvider';
import { safeHref } from '../../homepage/resolve';

interface LibraryShowcaseSectionProps {
  onInspectBook: (book: Book) => void;
  onStartSubscription: () => void;
}

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Library wall. As the section scrolls in, each cover flies up out of depth and the whole wall
 * settles from a steep angle into its tilted resting pose, column by column. Moving the cursor
 * quickly across the wall smears nearby covers along the direction of travel.
 */
export const LibraryShowcaseSection: React.FC<LibraryShowcaseSectionProps> = ({
  onInspectBook,
  onStartSubscription,
}) => {
  const t = useSectionText('library');
  const sectionRef = useRef<HTMLElement>(null);
  const wallRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let shown = -1;
    let last = performance.now();
    const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, px: -9999, py: -9999 };
    const smear = MOCK_BOOKS.map(() => 0);

    const onMove = (e: PointerEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const sec = sectionRef.current;
      if (!sec) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;
      const r = sec.getBoundingClientRect();
      if (r.top > vh * 1.5 || r.bottom < -vh * 0.5) return;

      // 0 when the section top enters the bottom of the screen, 1 when it is 15% from the top
      const target = clamp((vh - r.top) / (vh * 0.85));
      shown = shown < 0 || reduce ? target : shown + (target - shown) * (1 - Math.exp(-6 * dt));
      const p = shown;

      // cursor speed (px per frame, smoothed)
      if (mouse.px > -9000) {
        mouse.vx += (mouse.x - mouse.px - mouse.vx) * 0.35;
        mouse.vy += (mouse.y - mouse.py - mouse.vy) * 0.35;
      }
      mouse.px = mouse.x;
      mouse.py = mouse.y;
      const speed = Math.hypot(mouse.vx, mouse.vy);

      const wall = wallRef.current;
      if (wall) {
        const w = ease(p);
        wall.style.transform = `rotateY(${28 - 18 * w}deg) rotateX(${16 - 12 * w}deg) translateZ(${(1 - w) * -120}px)`;
        // covers leaving for the formations start out tilted exactly like the wall
        formationsHandoff.wallRx = 16 - 12 * w;
        formationsHandoff.wallRy = 28 - 18 * w;
      }

      cardRefs.current.forEach((el, i) => {
        if (!el) return;
        const col = i % 4;
        const row = Math.floor(i / 4);
        // covers that fly down from the story above sit still in their slot and appear the moment
        // they land; the rest fly up into the wall as before
        const arriving = i < shelfHandoff.count;
        const local = arriving ? 1 : ease(clamp(p * 1.7 - col * 0.13 - row * 0.2));
        const lift = col % 2 === 1 ? 24 : 0; // offset columns, as before
        const inner = el.firstElementChild as HTMLElement | null;
        el.style.transform = `translate3d(0, ${(1 - local) * 220 + lift}px, ${(1 - local) * -320}px) rotateX(${(1 - local) * 40}deg) scale(${0.8 + 0.2 * local})`;
        // covers that have flown on to the formations below are drawn there, not here
        const leaving = formationsHandoff.t > 0 && formationsHandoff.leaving.includes(i);
        el.style.opacity = leaving
          ? '0'
          : arriving
            ? shelfHandoff.t >= 0.995
              ? '1'
              : '0'
            : String(clamp(local * 1.4));

        if (inner && !reduce) {
          const b = el.getBoundingClientRect();
          const cx = b.left + b.width / 2;
          const cy = b.top + b.height / 2;
          const d = Math.hypot(mouse.x - cx, mouse.y - cy);
          const near = Math.exp(-(d * d) / (2 * 220 * 220));
          const targetSmear = Math.min(1, speed / 40) * near;
          smear[i] += (targetSmear - smear[i]) * (targetSmear > smear[i] ? 0.5 : 0.08);
          const s = smear[i];
          if (s > 0.01) {
            const ang = Math.atan2(mouse.vy, mouse.vx);
            const dx = Math.cos(ang) * s * 14;
            const dy = Math.sin(ang) * s * 14;
            inner.style.filter = `blur(${s * 5}px) drop-shadow(${dx}px ${dy}px 0 rgba(229,72,63,${s * 0.35})) drop-shadow(${-dx}px ${-dy}px 0 rgba(60,140,255,${s * 0.3}))`;
            inner.style.transform = `translate(${dx * 0.4}px, ${dy * 0.4}px) scale(${1 + s * 0.04})`;
          } else if (inner.style.filter) {
            inner.style.filter = '';
            inner.style.transform = '';
          }
        }
      });

      const copy = copyRef.current;
      if (copy) {
        Array.from(copy.children).forEach((el, i) => {
          const local = ease(clamp(p * 1.6 - 0.35 - i * 0.12));
          (el as HTMLElement).style.transform = `translate3d(${(1 - local) * 60}px, 0, 0)`;
          (el as HTMLElement).style.opacity = String(local);
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
    };
  }, []);

  return (
    <section
      id="library"
      ref={sectionRef}
      className="relative min-h-[100svh] w-full bg-[#f5f5f7] py-20 lg:py-28 px-4 sm:px-8 lg:px-16 overflow-hidden border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
        {/* Left: angled book wall that assembles on scroll */}
        <div className="lg:col-span-7" style={{ perspective: '1200px' }}>
          <div
            ref={wallRef}
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 will-change-transform"
            style={{ transformStyle: 'preserve-3d', transform: 'rotateY(28deg) rotateX(16deg)' }}
          >
            {MOCK_BOOKS.map((book, idx) => (
              <button
                key={book.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                type="button"
                data-lib-card={idx}
                onClick={() => onInspectBook(book)}
                className="group relative aspect-[3/4] text-left cursor-pointer will-change-transform"
                style={{ opacity: 0 }}
              >
                <div className="absolute inset-0 rounded-[10px] overflow-hidden bg-white border border-[#1d1d1f]/10 shadow-[0_12px_30px_rgba(29,29,31,0.08)] transition-shadow duration-300 group-hover:shadow-[0_24px_50px_rgba(29,29,31,0.2)]">
                  <img
                    src={book.coverImage}
                    alt={book.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                    draggable={false}
                  />
                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/75 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                    <p className="text-[11px] font-medium text-white truncate">{book.title}</p>
                    <p className="text-[10px] text-white/75 truncate">{book.genre}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right: statement and actions, sliding in after the wall */}
        <div className="lg:col-span-5 flex flex-col justify-between space-y-10 lg:pl-6">
          <h2 className="premotio-h1 text-[#1d1d1f]"><ScrollWords text={t('title')} /></h2>

          <div ref={copyRef} className="space-y-4 text-[15px] sm:text-base font-semibold leading-[1.2] text-[#1d1d1f]">
            <p className="max-w-xs">
              {t('body1')}
            </p>
            <p className="sm:ml-16 max-w-xs text-[#6e6e73] font-medium">
              {t('body2')}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-6">
              <a href={safeHref(t('primaryUrl'), '#catalog')}>
                <Button variant="primary" size="lg" icon={<ArrowRight className="w-4 h-4" />}>
                  {t('primaryLabel')}
                </Button>
              </a>
              <Button variant="outline" size="lg" onClick={onStartSubscription}>
                {t('secondaryLabel')}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
