import React, { useEffect, useRef } from 'react';

/**
 * Replaces the browser scrollbar with a thin column of tick marks on the right edge.
 * Ticks swell and darken around the current scroll position; click or drag the column to scroll.
 * Drawn in white with a difference blend so it reads on both light and dark sections.
 */
export const ScrollRuler: React.FC = () => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('has-ruler');
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let shown = -1; // eased marker position (0..1)
    let hover = 0;
    let hoverTarget = 0;
    let dragging = false;

    const progress = () => {
      const max = root.scrollHeight - window.innerHeight;
      return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    };

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const target = progress();
      shown = shown < 0 ? target : shown + (target - shown) * 0.18;
      hover += (hoverTarget - hover) * 0.15;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const pad = 10;
      const markY = pad + shown * (h - pad * 2);
      const gap = 6;
      const sigma = 46;
      for (let y = pad; y <= h - pad; y += gap) {
        const d = (y - markY) / sigma;
        const k = Math.exp(-d * d); // 1 at the marker, fading away from it
        const len = 3 + k * 8 + hover * 2;
        ctx.globalAlpha = 0.22 + k * 0.78;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(w - 3 - len, y, len, k > 0.92 ? 1.6 : 1);
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(draw);

    const scrollFromPointer = (clientY: number) => {
      const r = wrap.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, (clientY - r.top - 10) / (r.height - 20)));
      const max = root.scrollHeight - window.innerHeight;
      window.scrollTo({ top: t * max, behavior: dragging ? 'auto' : 'smooth' });
    };
    const onDown = (e: PointerEvent) => {
      wrap.setPointerCapture(e.pointerId);
      scrollFromPointer(e.clientY);
      dragging = true;
    };
    const onMove = (e: PointerEvent) => {
      if (dragging) scrollFromPointer(e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
    };
    const onEnter = () => (hoverTarget = 1);
    const onLeave = () => (hoverTarget = 0);
    wrap.addEventListener('pointerdown', onDown);
    wrap.addEventListener('pointermove', onMove);
    wrap.addEventListener('pointerup', onUp);
    wrap.addEventListener('pointercancel', onUp);
    wrap.addEventListener('pointerenter', onEnter);
    wrap.addEventListener('pointerleave', onLeave);

    return () => {
      cancelAnimationFrame(raf);
      root.classList.remove('has-ruler');
      wrap.removeEventListener('pointerdown', onDown);
      wrap.removeEventListener('pointermove', onMove);
      wrap.removeEventListener('pointerup', onUp);
      wrap.removeEventListener('pointercancel', onUp);
      wrap.removeEventListener('pointerenter', onEnter);
      wrap.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="fixed top-0 bottom-0 right-0 w-[14px] z-[90] cursor-pointer select-none touch-none mix-blend-difference"
    >
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />
    </div>
  );
};
