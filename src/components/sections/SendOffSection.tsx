import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight } from 'lucide-react';
import { HOME_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { Button } from '../ui/Button';
import { coverAway, curatorHandoff, sendOffHandoff, sendOffPicks } from './coverHandoffs';
import { sendOffBox, sendOffPick } from './coverFlight';
import { useSectionText } from '../../homepage/HomepageProvider';
import { safeHref } from '../../homepage/resolve';

/*
 * Closing scroll sequence (pinned):
 *   1. "Pick it once. → Get it monthly" with plan chips; on the right (under them on narrower screens) a black box holds a spinning band of covers
 *      around the Curator's matches, which stand in its middle (flown in from the FAQ section by the Catalog)
 *   2. scrolling on, the covers break out of the band and swirl outward around the box, which empties
 *   3. the box and text clear; the covers widen into a slow swirl around the whole screen and the closing
 *      headline settles in the middle (difference blend, so it inverts where covers pass behind it)
 * All of it follows scroll position, so scrolling back rebuilds the band.
 */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rnd = (i: number) => {
  const x = Math.sin(i * 78.233 + 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const COUNT = 20;
const COVERS = Array.from({ length: COUNT }, (_, i) => HOME_BOOKS[i % HOME_BOOKS.length]);

const CHIPS: string[][] = [
  ['1 book', '2 books', '3 books'],
  ['Monthly', 'Every 2 months', 'Quarterly'],
];

/** a cover's pose on the stage: centre, depth, turns (degrees) and scale */
type Pose3 = { x: number; y: number; z: number; rx: number; ry: number; rz: number; s: number };

// how fast (share of the way per second) a match that has just landed in the box catches up with the
// rest of the send-off, if it has already moved on
const CATCH_UP = 2;

interface SendOffSectionProps {
  onStartSubscription: () => void;
}

export const SendOffSection: React.FC<SendOffSectionProps> = ({ onStartSubscription }) => {
  const t = useSectionText('sendoff');
  const trackRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [picked, setPicked] = useState([2, 0]);

  // The Curator's matches stand in the middle of the box while the band spins around them, and go out
  // with the other covers into the swirl. The Catalog flies them in from the FAQ section; until they
  // land, their places stay empty
  const curator = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const picks = curator.ids
    .map((id) => HOME_BOOKS.find((b) => b.id === id))
    .filter((b): b is Book => b !== undefined);
  const pickIds = useRef<string[]>([]);
  useEffect(() => {
    pickIds.current = picks.map((b) => b.id);
  });
  const pickRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let sv = NaN;
    let last = performance.now();
    let clock = 0;
    // each match's own share of the burst and of the opening (see below), and how many frames it has
    // been here
    const phases = new Map<string, { b: number; o: number; here: number }>();
    const toward = (cur: number, target: number, dt: number) =>
      cur < target ? Math.min(target, cur + CATCH_UP * dt) : Math.max(target, cur - CATCH_UP * dt);

    // where the copy ends on the stage: on narrower screens the box goes under it. Measured again
    // whenever the copy or the screen changes size
    let below = 0;
    const measure = () => {
      const el = leftRef.current;
      below = el ? el.offsetTop + el.offsetHeight : 0;
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (leftRef.current) ro.observe(leftRef.current);
    window.addEventListener('resize', measure);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const track = trackRef.current;
      if (!track) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rect = track.getBoundingClientRect();
      if (rect.top > vh * 1.5 || rect.bottom < -vh * 0.5) {
        // out of sight: pick up from the scroll position when it comes back. The matches are in the
        // box until it has played, and out in the swirl after
        sv = NaN;
        const played = rect.top < 0;
        phases.forEach((ph) => {
          ph.b = played ? 1 : 0;
          ph.o = played ? 1 : 0;
          ph.here = 4;
        });
        sendOffPicks.settled = !played;
        return;
      }
      if (!reduce) clock += dt;

      const target = -rect.top / vh;
      sv = Number.isNaN(sv) || reduce ? target : sv + (target - sv) * (1 - Math.exp(-6 * dt));
      const s = sv;

      const burst = ease(clamp((s - 0.55) / 1.0)); // band → orbit around the box
      const open = ease(clamp((s - 1.55) / 1.0)); // orbit → screen-wide swirl, headline in

      // box rectangle (16:9)
      const geo = sendOffBox(vw, vh, below);
      const { small } = geo;
      const bw = geo.w;
      const bh = geo.h;
      const bx = geo.x;
      const by = geo.y;
      const bcx = geo.cx;
      const bcy = geo.cy;

      const box = boxRef.current;
      if (box) {
        box.style.left = `${bx}px`;
        box.style.top = `${by}px`;
        box.style.width = `${bw}px`;
        box.style.height = `${bh}px`;
        box.style.opacity = String(1 - open);
        box.style.transform = `scale(${lerp(1, 0.86, open)})`;
      }
      const fr = frameRef.current;
      if (fr) {
        fr.style.left = `${bx + bw * 0.09}px`;
        fr.style.top = `${by - bh * geo.frame}px`;
        fr.style.width = `${bw * 0.82}px`;
        fr.style.height = `${bh * (1 + 2 * geo.frame)}px`;
        fr.style.opacity = String((1 - open) * 0.9);
      }
      const left = leftRef.current;
      if (left) {
        left.style.opacity = String(1 - clamp(open * 1.6));
        left.style.transform = `translate3d(${-open * 80}px, 0, 0)`;
        left.style.pointerEvents = open > 0.4 ? 'none' : 'auto';
      }
      const h = clamp((open - 0.35) / 0.65);
      const title = titleRef.current;
      if (title) {
        title.style.opacity = String(h);
        title.style.transform = `translate3d(-50%, calc(-50% + ${(1 - h) * 40}px), 0) scale(${lerp(0.94, 1, h)})`;
      }
      const head = headRef.current;
      if (head) {
        const hb = clamp((open - 0.55) / 0.45);
        head.style.opacity = String(hb);
        head.style.transform = `translate3d(-50%, ${(1 - hb) * 30}px, 0)`;
        head.style.pointerEvents = hb > 0.6 ? 'auto' : 'none';
      }

      // covers
      const cw = geo.cw;
      const ch = geo.ch;
      // where they swirl around once the band bursts: the box, or on narrower screens, where the box
      // goes under the copy, no lower than its usual place half-way down, so the swirl stays on screen
      const ocy = small ? Math.min(bcy, vh * 0.5 + bh / 2) : bcy;
      // a cover's angle around the band, from its place (a share of a turn)
      const ring = (slot: number) => slot * Math.PI * 2 + clock * 0.35;
      // a cover's way from where it rests (1), out into the orbit around the box as the band bursts
      // (b, 0 → 1), and on into the wide swirl as the send-off opens (o, 0 → 1); i picks its own
      // random numbers, slot its place around the swirls
      const place = (el: HTMLDivElement, i: number, slot: number, rest: Pose3, b: number, o: number) => {
        const r1 = rnd(i);
        const r2 = rnd(i + 40);
        const r3 = rnd(i + 80);
        const a = ring(slot);

        // 2. orbit: loose swirl around the (now empty) box
        const a2 = a * 0.6 + r1 * 2 + clock * 0.12;
        const R2 = bw * (0.62 + r2 * 0.32);
        const orbit = {
          x: bcx + Math.cos(a2) * R2,
          y: ocy + Math.sin(a2) * R2 * 0.72 + (r3 - 0.5) * 60,
          z: (r3 - 0.5) * 320,
          rx: (r2 - 0.5) * 50,
          ry: (r1 - 0.5) * 70,
          rz: (a2 * 180) / Math.PI * 0.25 + (r3 - 0.5) * 40,
          s: 1.15,
        };

        // 3. wide swirl around the headline
        const a3 = slot * Math.PI * 2 + r1 * 0.5 + clock * 0.07;
        const R3 = 0.62 + r2 * 0.5;
        const wide = {
          x: vw / 2 + Math.cos(a3) * vw * 0.42 * R3,
          y: vh / 2 + Math.sin(a3) * vh * 0.46 * R3,
          z: (r3 - 0.5) * 700 + 80,
          rx: (r2 - 0.5) * 40 + Math.sin(clock * 0.5 + i) * 6,
          ry: (r1 - 0.5) * 60,
          rz: (r3 - 0.5) * 70,
          s: small ? 1.6 : 2.1,
        };

        const bi = ease(clamp(b * 1.3 - r1 * 0.3)); // staggered departures
        const oi = ease(clamp(o * 1.3 - r2 * 0.3));
        const mixP = (p: Pose3, q: Pose3, t: number) => ({
          x: lerp(p.x, q.x, t),
          y: lerp(p.y, q.y, t),
          z: lerp(p.z, q.z, t),
          rx: lerp(p.rx, q.rx, t),
          ry: lerp(p.ry, q.ry, t),
          rz: lerp(p.rz, q.rz, t),
          s: lerp(p.s, q.s, t),
        });
        const p = mixP(mixP(rest, orbit, bi), wide, oi);
        // arc toward the viewer while travelling
        p.z += Math.sin(bi * Math.PI) * 220 + Math.sin(oi * Math.PI) * 260;

        el.style.width = `${cw}px`;
        el.style.height = `${ch}px`;
        el.style.transform = `translate3d(${p.x - cw / 2}px, ${p.y - ch / 2}px, ${p.z}px) rotateX(${p.rx}deg) rotateY(${p.ry}deg) rotateZ(${p.rz}deg) scale(${p.s})`;
        // soft focus away from the middle depth, plus a smear while in flight
        const travel = Math.sin(bi * Math.PI) + Math.sin(oi * Math.PI);
        const depthBlur = clamp(Math.abs(p.z) / 500) * 2.2;
        el.style.filter = reduce ? '' : `blur(${(depthBlur + travel * 1.6).toFixed(2)}px)`;
        // inside the box the band is hidden where it would poke out of the box
        el.style.zIndex = String(Math.round(p.z + 1000));
      };

      COVERS.forEach((_, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        // 1. band: covers standing in a ring, facing out, seen from above at an angle, spinning
        const a = ring(i / COUNT);
        const R = bw * 0.36;
        const lx = Math.cos(a) * R;
        const lz = Math.sin(a) * R;
        const band = {
          x: bcx + lx,
          y: bcy + lz * 0.42, // nearer covers sit lower: we look down on the band
          z: lz * 0.6,
          rx: -28,
          ry: 90 - (a * 180) / Math.PI,
          rz: -6,
          s: 1,
        };
        place(el, i, i / COUNT, band, burst, open);
      });

      // the Curator's matches: 1. standing in the middle of the band, facing you, then out with the
      // others, from their own places between the band's
      const flight = sendOffHandoff.get();
      const ids = pickIds.current;
      let settled = true;
      ids.forEach((id, k) => {
        const el = pickRefs.current[k];
        if (!el) return;
        const away = coverAway(flight, null, id); // still on its way here
        let ph = phases.get(id);
        if (!ph) {
          ph = { b: 0, o: 0, here: 0 };
          phases.set(id, ph);
        }
        ph.here = away ? 0 : ph.here + 1;
        // its own share of the burst and of the opening: the send-off's, but one that lands after the
        // send-off has moved on catches up with it rather than jumping (and none while away). It
        // waits where it landed for the few frames the Catalog still draws it there
        const moving = !away && ph.here > 3;
        ph.b = away ? 0 : reduce ? burst : moving ? toward(ph.b, burst, dt) : ph.b;
        ph.o = away ? 0 : reduce ? open : moving ? toward(ph.o, open, dt) : ph.o;
        if (ph.b > 0 || ph.o > 0) settled = false;
        const { dx, dy, tilt } = sendOffPick(k, ids.length, geo);
        const stand = { x: bcx + dx, y: bcy + dy, z: 0, rx: 0, ry: 0, rz: tilt, s: 1 };
        place(el, COUNT + k, (k + 0.5) / ids.length + 0.5 / COUNT, stand, ph.b, ph.o);
        el.style.opacity = away ? '0' : '1';
      });
      // the Catalog flies them back out of the box only once they are back in it
      sendOffPicks.settled = settled;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', measure);
      sendOffPicks.settled = true;
    };
  }, []);

  return (
    <section ref={trackRef} id="contact" className="relative h-[420vh] w-full bg-[#f5f5f7] border-t border-[#1c4238]/10">
      <div data-sendoff-stage className="sticky top-0 h-screen w-full overflow-hidden bg-[#f5f5f7] isolate">
        {/* left copy with plan chips */}
        <div
          ref={leftRef}
          className="absolute left-[6vw] right-[6vw] lg:right-auto top-[14vh] lg:top-1/2 lg:-translate-y-1/2 z-[1200] max-w-[44rem]"
        >
          <h2 className="premotio-h1 text-[#1c4238]">
            {t('leftTitle1')}
            <br />
            {t('leftTitle2')}
          </h2>
          <div className="mt-8 lg:mt-12 flex flex-col gap-4">
            {CHIPS.map((row, r) => (
              <div key={r} className="inline-flex w-fit items-center gap-1 rounded-full bg-white p-1.5 shadow-[0_10px_30px_rgba(28,66,56,0.08)]">
                {row.map((label, c) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setPicked((p) => (r === 0 ? [c, p[1]] : [p[0], c]))}
                    className={`px-4 py-2 rounded-full text-[15px] font-medium transition-colors cursor-pointer ${
                      picked[r] === c ? 'bg-[#1c4238] text-white' : 'text-[#6e6e73] hover:text-[#1c4238]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-10 lg:mt-14 grid grid-cols-1 sm:grid-cols-2 gap-6 text-[15px] sm:text-base font-semibold leading-[1.2] text-[#1c4238] max-w-xl">
            <p>{t('note1')}</p>
            <p>{t('note2')}</p>
          </div>
        </div>

        {/* dashed frame and the black box */}
        <div ref={frameRef} className="absolute rounded-[24px] border border-dashed border-[#1c4238]/20 pointer-events-none" />
        <div ref={boxRef} className="absolute rounded-[26px] bg-[#12302a] shadow-[0_40px_90px_rgba(0,0,0,0.25)] pointer-events-none" />

        {/* covers */}
        <div className="absolute inset-0 pointer-events-none" style={{ perspective: '1600px' }} aria-hidden="true">
          {COVERS.map((book, i) => (
            <div
              key={i}
              ref={(el) => {
                cardRefs.current[i] = el;
              }}
              className="absolute left-0 top-0 rounded-[6px] overflow-hidden bg-white shadow-[0_14px_30px_rgba(0,0,0,0.22)] will-change-transform"
              style={{ width: 60, height: 80 }}
            >
              <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
            </div>
          ))}
          {/* the Curator's matches, standing in the middle of the box */}
          {picks.map((book, k) => (
            <div
              key={book.id}
              ref={(el) => {
                pickRefs.current[k] = el;
              }}
              data-sendoff-cover={book.id}
              className="absolute left-0 top-0 rounded-[6px] overflow-hidden bg-white shadow-[0_14px_30px_rgba(0,0,0,0.22)] will-change-transform"
              style={{ width: 60, height: 80, opacity: 0 }}
            >
              <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
            </div>
          ))}
        </div>

        {/* closing headline: its own layer so the difference blend reaches the covers behind it */}
        <h2
          ref={titleRef}
          className="absolute left-1/2 top-[42%] z-[3000] w-[min(92vw,62rem)] text-center premotio-h1 text-white mix-blend-difference pointer-events-none"
          style={{ opacity: 0, transform: 'translate3d(-50%,-50%,0)' }}
        >
          {t('closeTitle1')}
          <br />
          {t('closeTitle2')}
        </h2>
        <div
          ref={headRef}
          className="absolute left-1/2 top-[60%] z-[3000] w-[min(92vw,40rem)] text-center"
          style={{ opacity: 0, transform: 'translate3d(-50%,0,0)' }}
        >
          <p className=" text-base sm:text-lg text-[#1c4238] font-semibold max-w-md mx-auto">
            {t('closeText')}
          </p>
          <div className="pt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button variant="primary" size="lg" onClick={onStartSubscription} icon={<ArrowRight className="w-4 h-4" />}>
              {t('primaryLabel')}
            </Button>
            <a href={safeHref(t('secondaryUrl'), '#catalog')}>
              <Button variant="secondary" size="lg" icon={<ArrowRight className="w-4 h-4" />}>
                {t('secondaryLabel')}
              </Button>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
