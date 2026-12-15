import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { easeInOut, fitContain, leafLayout, stepLeaf, swipeAction, turnPose, type Leaf, type PageInfo } from './readerState';

/**
 * The 3D book: a closed cover that opens, and pages that turn as sheets that bend (CSS 3D transforms, no WebGL).
 * Everything is laid out left-to-right; a right-to-left comic is the same book mirrored, with each page mirrored back so the
 * lettering reads correctly. A page turn is animated by changing three CSS variables on the book, not by re-rendering.
 */

export interface BookHandle {
  /** turn one leaf forward (1) or back (-1) */
  turn: (dir: 1 | -1) => void;
  /** open the closed book */
  open: () => void;
  busy: () => boolean;
}

interface Props {
  pages: PageInfo[];
  leaves: Leaf[];
  twoPage: boolean;
  rtl: boolean;
  /** -1 is the closed cover */
  leafIndex: number;
  /** the size of one page */
  box: { w: number; h: number };
  /** where a page image is fetched from */
  src: (page: number) => string;
  cover: string | null;
  title: string;
  /** no animation: pages change at once */
  instant: boolean;
  onLeafChange: (index: number, via: 'turn' | 'open') => void;
  /** a tap: on the left edge, the right edge, or the middle (as the reader sees it) */
  onTap: (side: 'left' | 'center' | 'right') => void;
  /** a double-click or double-tap on a page */
  onZoom: (page: number) => void;
  onImageError: (page: number) => void;
  /** called once a page turn begins, for the sound */
  onTurnStart?: () => void;
}

type Face = { kind: 'page'; n: number; half: 'full' | 'left' | 'right' } | { kind: 'cover' } | null;
interface Rect {
  url: string | null;
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Drag {
  x: number;
  y: number;
  active: boolean;
  dir: 0 | 1 | -1;
  startX: number;
  last: number;
}

const STRIPS = 6;
const PAPER = '#f4efe4';
const TURN_MS = 720;

/** the two halves of a leaf, as faces (a double-page spread is split across them) */
function halves(leaves: Leaf[], index: number, pages: PageInfo[], twoPage: boolean): { left: Face; right: Face } {
  if (index < 0) return { left: null, right: { kind: 'cover' } };
  const l = leafLayout(leaves[index], index, pages, twoPage);
  if (l.wide !== null) return { left: { kind: 'page', n: l.wide, half: 'left' }, right: { kind: 'page', n: l.wide, half: 'right' } };
  return { left: l.left !== null ? { kind: 'page', n: l.left, half: 'full' } : null, right: l.right !== null ? { kind: 'page', n: l.right, half: 'full' } : null };
}

function useImageSize(url: string | null) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    setSize(null);
    if (!url) return;
    const img = new Image();
    let live = true;
    img.onload = () => live && setSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return size;
}

export const Book3D = forwardRef<BookHandle, Props>(function Book3D(props, ref) {
  const { pages, leaves, twoPage, rtl, leafIndex, box, src, cover, title, instant, onLeafChange, onTap, onZoom, onImageError, onTurnStart } = props;
  const stageW = twoPage ? box.w * 2 : box.w;
  const byN = useMemo(() => new Map(pages.map((p) => [p.n, p])), [pages]);
  const coverSize = useImageSize(cover);

  /** a turn in progress: from one leaf to another (the cover counts as leaf -1) */
  const [turn, setTurn] = useState<{ from: number; to: number; dir: 1 | -1 } | null>(null);
  const [tilted, setTilted] = useState(true); // the closed book is tilted until it is opened
  const [shift, setShift] = useState(0); // sideways offset while a closed cover is being opened
  const bookRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const lastTap = useRef({ t: 0, x: 0, y: 0 });
  const raf = useRef(0);
  const busy = useRef(false);
  const twoPageRef = useRef(twoPage);
  twoPageRef.current = twoPage;

  const setPose = useCallback((p: number, dir: 1 | -1) => {
    const el = bookRef.current;
    if (!el) return;
    const pose = turnPose(p, dir);
    el.style.setProperty('--a', pose.a.toFixed(2));
    el.style.setProperty('--bend', pose.bend.toFixed(2));
    el.style.setProperty('--sh', pose.shade.toFixed(3));
    // with one page on view the sheet turns away to nowhere, so its back fades out after the half-way point
    el.style.setProperty('--fade', (twoPageRef.current ? 1 : 1 - Math.min(1, Math.max(0, (-pose.a - 90) / 90))).toFixed(3));
  }, []);

  // a sheet starts flat on its page, before the first frame is painted
  useLayoutEffect(() => {
    if (turn) setPose(0, turn.dir);
  }, [turn, setPose]);

  const animate = useCallback(
    (from: number, to: number, dir: 1 | -1, done: () => void, ms = TURN_MS) => {
      cancelAnimationFrame(raf.current);
      const t0 = performance.now();
      const span = Math.max(120, ms * Math.abs(to - from));
      const frame = (now: number) => {
        const t = Math.min(1, (now - t0) / span);
        setPose(from + (to - from) * easeInOut(t), dir);
        if (t < 1) raf.current = requestAnimationFrame(frame);
        else done();
      };
      raf.current = requestAnimationFrame(frame);
    },
    [setPose],
  );
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const finish = useCallback(
    (to: number, via: 'turn' | 'open') => {
      busy.current = false;
      setTurn(null);
      setShift(0);
      onLeafChange(to, via);
    },
    [onLeafChange],
  );

  /** begins a turn; with `autoplay` false the caller drives the animation (dragging a page along) */
  const startTurn = useCallback(
    (dir: 1 | -1, via: 'turn' | 'open', autoplay = true) => {
      if (busy.current) return false;
      const to = stepLeaf(leafIndex, dir, leaves.length);
      if (to === null) return false;
      onTurnStart?.();
      if (instant) {
        finish(to, via);
        return true;
      }
      busy.current = true;
      setTurn({ from: leafIndex, to, dir });
      if (autoplay) requestAnimationFrame(() => animate(0, 1, dir, () => finish(to, via)));
      return true;
    },
    [animate, finish, instant, leafIndex, leaves.length, onTurnStart],
  );

  /** the closed book levels out and slides into place, then its cover swings open */
  const openBook = useCallback(() => {
    if (busy.current || leafIndex !== -1) return;
    if (instant) {
      onTurnStart?.();
      return finish(0, 'open');
    }
    setTilted(false);
    setShift(twoPage ? -box.w / 2 : 0);
    window.setTimeout(() => {
      if (!startTurn(1, 'open')) setTilted(true);
    }, 380);
  }, [box.w, finish, instant, leafIndex, onTurnStart, startTurn, twoPage]);

  useImperativeHandle(ref, () => ({ turn: (dir) => void startTurn(dir, 'turn'), open: openBook, busy: () => busy.current }), [openBook, startTurn]);

  useEffect(() => {
    if (leafIndex === -1 && !turn) setTilted(true);
  }, [leafIndex, turn]);

  // ───────────── dragging a page along ─────────────
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, active: false, dir: 0, startX: 0, last: 0 };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || leafIndex < 0 || instant) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2 && !busy.current) {
        // dragging a page leftwards, in the book's own (un-mirrored) space, goes forward
        const dir: 1 | -1 = (rtl ? -dx : dx) < 0 ? 1 : -1;
        if (stepLeaf(leafIndex, dir, leaves.length) === null) return;
        d.active = true;
        d.dir = dir;
        d.startX = e.clientX;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startTurn(dir, 'turn', false);
      }
      return;
    }
    if (d.dir === 0) return;
    const ldx = rtl ? -(e.clientX - d.startX) : e.clientX - d.startX;
    d.last = Math.min(1, Math.max(0, (d.dir === 1 ? -ldx : ldx) / Math.max(120, box.w * 0.9)));
    setPose(d.last, d.dir);
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.active && d.dir) {
      const dir = d.dir;
      const to = stepLeaf(leafIndex, dir, leaves.length);
      if (d.last > 0.3 && to !== null) animate(d.last, 1, dir, () => finish(to, 'turn'), TURN_MS * 0.8);
      else
        animate(d.last, 0, dir, () => {
          busy.current = false;
          setTurn(null);
        }, TURN_MS * 0.6);
      return;
    }
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (instant) {
      const a = swipeAction(dx, dy, rtl);
      if (a) {
        startTurn(a === 'next' ? 1 : -1, 'turn');
        return;
      }
    }
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
      // a second tap close to the first is a double-tap: zoom the page under it (touch screens send no double-click)
      const now = Date.now();
      const prev = lastTap.current;
      lastTap.current = { t: now, x: e.clientX, y: e.clientY };
      if (e.pointerType !== 'mouse' && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40) {
        const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-page]');
        const n = Number(el?.getAttribute('data-page'));
        if (n) return onZoom(n);
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      onTap(x < 0.28 ? 'left' : x > 0.72 ? 'right' : 'center');
    }
  };

  // ───────────── drawing ─────────────
  const rectOf = (face: Face): Rect | null => {
    if (!face) return null;
    if (face.kind === 'cover') {
      const r = coverSize ? fitContain(box.w, box.h, coverSize.w, coverSize.h) : { w: box.w, h: box.h, x: 0, y: 0 };
      return { url: cover, ...r };
    }
    const p = byN.get(face.n);
    if (!p) return null;
    if (face.half === 'full') return { url: src(face.n), ...fitContain(box.w, box.h, p.w, p.h) };
    const r = fitContain(box.w * 2, box.h, p.w, p.h);
    return { url: src(face.n), ...r, x: face.half === 'right' ? r.x - box.w : r.x };
  };

  const faceEl = (face: Face, key: string, left: number) => {
    const r = rectOf(face);
    return (
      <div key={key} data-page={face && face.kind === 'page' ? face.n : undefined} className="absolute top-0 overflow-hidden" style={{ left, width: box.w, height: box.h, background: PAPER }}>
        {r?.url && (
          <img
            src={r.url}
            alt={face && face.kind === 'page' && face.half !== 'right' ? `Page ${face.n}` : face?.kind === 'cover' ? `Cover of ${title}` : ''}
            aria-hidden={face && face.kind === 'page' && face.half === 'right' ? true : undefined}
            draggable={false}
            decoding="async"
            onError={() => face && face.kind === 'page' && onImageError(face.n)}
            className="absolute max-w-none select-none"
            style={{ left: r.x, top: r.y, width: r.w, height: r.h, transform: rtl ? 'scaleX(-1)' : undefined }}
          />
        )}
      </div>
    );
  };

  // a forward turn goes from leaf A to leaf B; turning back plays the same turn in reverse
  const a = turn ? (turn.dir === 1 ? turn.from : turn.to) : null;
  const b = turn ? (turn.dir === 1 ? turn.to : turn.from) : null;
  const flipA = a !== null ? halves(leaves, a, pages, twoPage) : null;
  const flipB = b !== null ? halves(leaves, b, pages, twoPage) : null;
  const cur = halves(leaves, leafIndex, pages, twoPage);
  const underLeft = flipA ? flipA.left : cur.left;
  const underRight = flipB ? flipB.right : cur.right;
  const closedView = leafIndex === -1 && !turn && tilted;
  const thickness = Math.max(18, Math.round(box.w * 0.09));

  const bookStyle: CSSProperties = {
    width: stageW,
    height: box.h,
    transformStyle: 'preserve-3d',
    transform: `${rtl ? 'scaleX(-1) ' : ''}translateX(${shift}px)`,
    transition: instant || turn ? 'none' : 'transform 380ms ease',
  };

  return (
    <div
      ref={undefined}
      className="relative touch-pan-y select-none"
      style={{ width: stageW, height: box.h, perspective: 2600, perspectiveOrigin: '50% 40%' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => void (drag.current = null)}
      onDoubleClick={(e) => {
        const n = Number((e.target as HTMLElement).closest('[data-page]')?.getAttribute('data-page'));
        if (n) onZoom(n);
      }}
    >
      {closedView ? (
        <ClosedBook box={box} thickness={thickness} cover={cover} title={title} rtl={rtl} />
      ) : (
        <div ref={bookRef} className="absolute inset-0" style={bookStyle}>
          {twoPage && underLeft && faceEl(underLeft, 'under-left', 0)}
          {underRight && faceEl(underRight, 'under-right', twoPage ? box.w : 0)}
          {twoPage && <div className="pointer-events-none absolute inset-y-0" style={{ left: box.w - 16, width: 32, background: 'linear-gradient(90deg, transparent, rgba(0,0,0,.18) 50%, transparent)' }} />}
          {turn && flipA && flipB && (
            <>
              {/* the shadow the turning sheet throws on the page it uncovers */}
              <div className="pointer-events-none absolute top-0" style={{ left: twoPage ? box.w : 0, width: box.w, height: box.h, background: 'linear-gradient(90deg, rgba(0,0,0,.34), transparent 55%)', opacity: 'calc(var(--sh, 0) * 0.9)' }} />
              <Sheet left={twoPage ? box.w : 0} box={box} front={rectOf(flipA.right)} back={rectOf(flipB.left)} />
            </>
          )}
        </div>
      )}
      {closedView && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openBook();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          className="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          aria-label={`Open ${title}`}
        />
      )}
    </div>
  );
});

/** one sheet of paper that turns: a row of narrow strips, each hinged on the one before, so the sheet bends as it falls */
function Sheet({ left, box, front, back }: { left: number; box: { w: number; h: number }; front: Rect | null; back: Rect | null }) {
  const sw = box.w / STRIPS;
  const strip = (i: number): ReactNode => {
    const face = (img: Rect | null, slice: number, flip: boolean): CSSProperties => ({
      position: 'absolute',
      inset: 0,
      backfaceVisibility: 'hidden',
      WebkitBackfaceVisibility: 'hidden',
      background: img?.url ? `${PAPER} url("${img.url}") no-repeat` : PAPER,
      backgroundSize: img ? `${img.w}px ${img.h}px` : undefined,
      backgroundPosition: img ? `${img.x - slice * sw}px ${img.y}px` : undefined,
      transform: flip ? 'rotateY(180deg)' : undefined,
      opacity: flip ? 'var(--fade, 1)' : undefined,
    });
    return (
      <div
        key={i}
        style={{
          position: 'absolute',
          top: 0,
          left: i === 0 ? 0 : sw,
          width: sw + 0.6,
          height: box.h,
          transformStyle: 'preserve-3d',
          transformOrigin: '0 50%',
          transform: i === 0 ? 'rotateY(calc(var(--a, 0) * 1deg))' : 'rotateY(calc(var(--bend, 0) * 1deg))',
        }}
      >
        <div style={face(front, i, false)}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(0,0,0,.28), rgba(0,0,0,0))', opacity: 'calc(var(--sh, 0) * 0.55)' }} />
        </div>
        {/* the back of the sheet is seen mirrored while it turns, so it shows the opposite strip of its page */}
        <div style={face(back, STRIPS - 1 - i, true)}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(270deg, rgba(0,0,0,.3), rgba(0,0,0,0))', opacity: 'calc(var(--sh, 0) * 0.6)' }} />
        </div>
        {i < STRIPS - 1 && strip(i + 1)}
      </div>
    );
  };
  return (
    <div className="pointer-events-none absolute top-0" style={{ left, width: box.w, height: box.h, transformStyle: 'preserve-3d' }} aria-hidden="true">
      {strip(0)}
    </div>
  );
}

/** the closed book: its cover, a spine on one side and the edge of the pages on the other, turned a little towards you */
function ClosedBook({ box, thickness: t, cover, title, rtl }: { box: { w: number; h: number }; thickness: number; cover: string | null; title: string; rtl: boolean }) {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <div style={{ width: box.w, height: box.h, position: 'relative', transformStyle: 'preserve-3d', transform: `rotateY(${rtl ? 24 : -24}deg) rotateX(7deg)` }}>
        <div role="img" aria-label={`Cover of ${title}`} style={{ position: 'absolute', inset: 0, transform: `translateZ(${t / 2}px)`, background: cover ? `#222 url("${cover}") center / cover` : '#222', borderRadius: '2px 6px 6px 2px', boxShadow: '0 30px 60px rgba(0,0,0,.45)' }}>
          <div style={{ position: 'absolute', inset: 0, borderRadius: 'inherit', background: 'linear-gradient(90deg, rgba(0,0,0,.35), rgba(255,255,255,.08) 4%, rgba(0,0,0,0) 12%, rgba(255,255,255,.07) 100%)' }} />
        </div>
        <div style={{ position: 'absolute', top: 0, left: 0, width: t, height: box.h, transformOrigin: '0 50%', transform: `translateZ(${t / 2}px) rotateY(-90deg)`, background: 'linear-gradient(90deg, #111, #2a2a2e)' }} />
        <div style={{ position: 'absolute', top: 2, right: 0, width: t, height: box.h - 4, transformOrigin: '100% 50%', transform: `translateZ(${t / 2}px) rotateY(90deg)`, background: 'repeating-linear-gradient(90deg, #f4efe4 0 2px, #d8d2c2 2px 3px)' }} />
        <div style={{ position: 'absolute', inset: 0, transform: `translateZ(${-t / 2}px)`, background: '#1a1a1d', borderRadius: 4 }} />
        <div style={{ position: 'absolute', left: 2, top: 0, width: box.w - 4, height: t, transformOrigin: '50% 0', transform: `translateZ(${t / 2}px) rotateX(90deg)`, background: 'repeating-linear-gradient(0deg, #f4efe4 0 2px, #d8d2c2 2px 3px)' }} />
      </div>
    </div>
  );
}
