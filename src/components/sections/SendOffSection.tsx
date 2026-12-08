import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { MOCK_BOOKS } from '../../api/books';
import { Button } from '../ui/Button';

/*
 * Closing scroll sequence (pinned):
 *   1. "Pick it once. → Get it monthly" with plan chips; on the right a black box holds a spinning band of covers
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
const COVERS = Array.from({ length: COUNT }, (_, i) => MOCK_BOOKS[i % MOCK_BOOKS.length]);

const CHIPS: string[][] = [
  ['1 book', '2 books', '3 books'],
  ['Monthly', 'Every 2 months', 'Quarterly'],
];

interface SendOffSectionProps {
  onStartSubscription: () => void;
}

export const SendOffSection: React.FC<SendOffSectionProps> = ({ onStartSubscription }) => {
  const trackRef = useRef<HTMLElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [picked, setPicked] = useState([2, 0]);

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    let sv = NaN;
    let last = performance.now();
    let clock = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const track = trackRef.current;
      if (!track) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rect = track.getBoundingClientRect();
      if (rect.top > vh * 1.5 || rect.bottom < -vh * 0.5) return;
      if (!reduce) clock += dt;

      const target = -rect.top / vh;
      sv = Number.isNaN(sv) || reduce ? target : sv + (target - sv) * (1 - Math.exp(-6 * dt));
      const s = sv;
      const small = vw < 1024;

      const burst = ease(clamp((s - 0.55) / 1.0)); // band → orbit around the box
      const open = ease(clamp((s - 1.55) / 1.0)); // orbit → screen-wide swirl, headline in

      // box rectangle (16:9)
      const bw = small ? vw * 0.9 : vw * 0.37;
      const bh = bw * 0.5625;
      const bx = small ? vw * 0.05 : vw * 0.58;
      const by = small ? vh * 0.5 : vh * 0.5 - bh / 2;
      const bcx = bx + bw / 2;
      const bcy = by + bh / 2;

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
        fr.style.top = `${by - bh * 0.24}px`;
        fr.style.width = `${bw * 0.82}px`;
        fr.style.height = `${bh * 1.48}px`;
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
      const cw = small ? Math.max(40, bw * 0.1) : bw * 0.115;
      const ch = cw * 1.33;
      COVERS.forEach((_, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        const r1 = rnd(i);
        const r2 = rnd(i + 40);
        const r3 = rnd(i + 80);

        // 1. band: covers standing in a ring, facing out, seen from above at an angle, spinning
        const a = (i / COUNT) * Math.PI * 2 + clock * 0.35;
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

        // 2. orbit: loose swirl around the (now empty) box
        const a2 = a * 0.6 + r1 * 2 + clock * 0.12;
        const R2 = bw * (0.62 + r2 * 0.32);
        const orbit = {
          x: bcx + Math.cos(a2) * R2,
          y: bcy + Math.sin(a2) * R2 * 0.72 + (r3 - 0.5) * 60,
          z: (r3 - 0.5) * 320,
          rx: (r2 - 0.5) * 50,
          ry: (r1 - 0.5) * 70,
          rz: (a2 * 180) / Math.PI * 0.25 + (r3 - 0.5) * 40,
          s: 1.15,
        };

        // 3. wide swirl around the headline
        const a3 = (i / COUNT) * Math.PI * 2 + r1 * 0.5 + clock * 0.07;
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

        const bi = ease(clamp(burst * 1.3 - r1 * 0.3)); // staggered departures
        const oi = ease(clamp(open * 1.3 - r2 * 0.3));
        const mixP = (p: typeof band, q: typeof band, t: number) => ({
          x: lerp(p.x, q.x, t),
          y: lerp(p.y, q.y, t),
          z: lerp(p.z, q.z, t),
          rx: lerp(p.rx, q.rx, t),
          ry: lerp(p.ry, q.ry, t),
          rz: lerp(p.rz, q.rz, t),
          s: lerp(p.s, q.s, t),
        });
        const p = mixP(mixP(band, orbit, bi), wide, oi);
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
      });
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <section ref={trackRef} id="contact" className="relative h-[420vh] w-full bg-[#f5f5f7] border-t border-[#1d1d1f]/10">
      <div className="sticky top-0 h-screen w-full overflow-hidden bg-[#f5f5f7] isolate">
        {/* left copy with plan chips */}
        <div
          ref={leftRef}
          className="absolute left-[6vw] right-[6vw] lg:right-auto top-[14vh] lg:top-1/2 lg:-translate-y-1/2 z-[1200] max-w-[44rem]"
        >
          <h2 className="premotio-h1 text-[#1d1d1f]">
            Pick it once.
            <br />→ Get it monthly
          </h2>
          <div className="mt-8 lg:mt-12 flex flex-col gap-4">
            {CHIPS.map((row, r) => (
              <div key={r} className="inline-flex w-fit items-center gap-1 rounded-full bg-white p-1.5 shadow-[0_10px_30px_rgba(29,29,31,0.08)]">
                {row.map((label, c) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setPicked((p) => (r === 0 ? [c, p[1]] : [p[0], c]))}
                    className={`px-4 py-2 rounded-full text-[15px] font-medium transition-colors cursor-pointer ${
                      picked[r] === c ? 'bg-[#1d1d1f] text-white' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="mt-10 lg:mt-14 grid grid-cols-1 sm:grid-cols-2 gap-6 text-[15px] sm:text-base font-semibold leading-[1.2] text-[#1d1d1f] max-w-xl">
            <p>Built for real shelves — nightstands, commutes, long weekends.</p>
            <p>Hardcover or paperback, wrapped and shipped in one box.</p>
          </div>
        </div>

        {/* dashed frame and the black box */}
        <div ref={frameRef} className="absolute rounded-[24px] border border-dashed border-[#1d1d1f]/20 pointer-events-none" />
        <div ref={boxRef} className="absolute rounded-[26px] bg-black shadow-[0_40px_90px_rgba(0,0,0,0.25)] pointer-events-none" />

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
        </div>

        {/* closing headline: its own layer so the difference blend reaches the covers behind it */}
        <h2
          ref={titleRef}
          className="absolute left-1/2 top-[42%] z-[3000] w-[min(92vw,62rem)] text-center premotio-h1 text-white mix-blend-difference pointer-events-none"
          style={{ opacity: 0, transform: 'translate3d(-50%,-50%,0)' }}
        >
          Put your taste in.
          <br />
          See what arrives (next)
        </h2>
        <div
          ref={headRef}
          className="absolute left-1/2 top-[60%] z-[3000] w-[min(92vw,40rem)] text-center"
          style={{ opacity: 0, transform: 'translate3d(-50%,0,0)' }}
        >
          <p className=" text-base sm:text-lg text-[#1d1d1f] font-semibold max-w-md mx-auto">
            No signup upfront. Choose your genres and first titles in 60 seconds.
          </p>
          <div className="pt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Button variant="primary" size="lg" onClick={onStartSubscription} icon={<ArrowRight className="w-4 h-4" />}>
              Start your box
            </Button>
            <a href="#catalog">
              <Button variant="secondary" size="lg" icon={<ArrowRight className="w-4 h-4" />}>
                Explore catalog
              </Button>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};
