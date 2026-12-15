import { useCallback, useEffect, useRef, useState } from 'react';
import { clamp } from './readerState';

/** One page, full screen, at its highest resolution: scroll or pinch to zoom, drag to move around, double-click to toggle, Esc to close */
export function ZoomView({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [loaded, setLoaded] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => closeBtn.current?.focus(), []);

  /** keep the page from being dragged out of reach */
  const bound = useCallback((x: number, y: number, s: number) => {
    const w = wrap.current?.clientWidth ?? 0;
    const h = wrap.current?.clientHeight ?? 0;
    const mx = (w * (s - 1)) / 2;
    const my = (h * (s - 1)) / 2;
    return { x: clamp(x, -mx, mx), y: clamp(y, -my, my) };
  }, []);

  const zoomTo = useCallback(
    (next: number) => {
      const s = clamp(next, 1, 5);
      setScale(s);
      setPos((p) => bound(p.x, p.y, s));
    },
    [bound],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === '+' || e.key === '=') zoomTo(scale + 0.5);
      else if (e.key === '-') zoomTo(scale - 0.5);
      else if (e.key === '0') zoomTo(1);
      else if (scale > 1 && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const d = 60;
        setPos((p) => bound(p.x + (e.key === 'ArrowLeft' ? d : e.key === 'ArrowRight' ? -d : 0), p.y + (e.key === 'ArrowUp' ? d : e.key === 'ArrowDown' ? -d : 0), scale));
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [bound, onClose, scale, zoomTo]);

  return (
    <div role="dialog" aria-modal="true" aria-label={`Zoomed: ${alt}`} className="fixed inset-0 z-[80] flex flex-col bg-black/92">
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <p className="text-sm text-white/80">{Math.round(scale * 100)}%: scroll or pinch to zoom, drag to move</p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => zoomTo(scale - 0.5)} disabled={scale <= 1} aria-label="Zoom out" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20 disabled:opacity-40">
            −
          </button>
          <button type="button" onClick={() => zoomTo(scale + 0.5)} disabled={scale >= 5} aria-label="Zoom in" className="grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20 disabled:opacity-40">
            +
          </button>
          <button ref={closeBtn} type="button" onClick={onClose} className="cursor-pointer rounded-full bg-white px-4 py-2 text-sm font-medium text-black hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Close
          </button>
        </div>
      </div>
      <div
        ref={wrap}
        className="relative min-h-0 flex-1 touch-none overflow-hidden"
        style={{ cursor: scale > 1 ? 'grab' : 'zoom-in' }}
        onWheel={(e) => zoomTo(scale + (e.deltaY < 0 ? 0.25 : -0.25))}
        onDoubleClick={() => (scale > 1 ? (setScale(1), setPos({ x: 0, y: 0 })) : zoomTo(2.5))}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            pinch.current = { dist: Math.hypot(a!.x - b!.x, a!.y - b!.y), scale };
          }
        }}
        onPointerMove={(e) => {
          const prev = pointers.current.get(e.pointerId);
          if (!prev) return;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pointers.current.size === 2 && pinch.current) {
            const [a, b] = [...pointers.current.values()];
            zoomTo((pinch.current.scale * Math.hypot(a!.x - b!.x, a!.y - b!.y)) / Math.max(1, pinch.current.dist));
          } else if (pointers.current.size === 1 && scale > 1) {
            setPos((p) => bound(p.x + e.clientX - prev.x, p.y + e.clientY - prev.y, scale));
          }
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          pinch.current = null;
        }}
      >
        {!loaded && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-white/70">Loading the sharp version…</p>}
        <img
          src={src}
          alt={alt}
          draggable={false}
          onLoad={() => setLoaded(true)}
          className="absolute inset-0 m-auto max-h-full max-w-full select-none object-contain"
          style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`, transition: pointers.current.size ? 'none' : 'transform 120ms ease-out', opacity: loaded ? 1 : 0 }}
        />
      </div>
    </div>
  );
}
