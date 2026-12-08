import React, { useEffect, useRef } from 'react';

interface AppRulerProps {
  /** Normalized progress between 0 and 1 */
  progress: number;
  tickCount?: number;
  align?: 'left' | 'center' | 'right';
  dark?: boolean;
  className?: string;
}

/**
 * Precision tick-mark ruler inspired by Premotio's `.app-ruler` canvas indicator.
 * Ticks smoothly lengthen and darken near the active normalized progress position.
 */
export const AppRuler: React.FC<AppRulerProps> = ({
  progress,
  tickCount = 41,
  align = 'right',
  dark = false,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 32;
    const height = canvas.clientHeight || 220;

    if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
      canvas.width = width * dpr;
      canvas.height = height * dpr;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const clamped = Math.min(Math.max(progress, 0), 1);
    const padY = 6;
    const usableH = height - padY * 2;
    const activePos = clamped * (tickCount - 1);

    for (let i = 0; i < tickCount; i++) {
      const y = padY + (i / (tickCount - 1)) * usableH;
      const dist = Math.abs(i - activePos);
      const influence = Math.max(0, 1 - dist / 4.2);
      const eased = influence * influence * (3 - 2 * influence);

      const lineLen = 7 + eased * 15;
      const alpha = 0.22 + eased * 0.78;
      const strokeColor = dark
        ? `rgba(245, 245, 247, ${alpha})`
        : `rgba(29, 29, 31, ${alpha})`;

      ctx.fillStyle = strokeColor;

      let x = 0;
      if (align === 'right') {
        x = width - lineLen;
      } else if (align === 'center') {
        x = (width - lineLen) / 2;
      }

      const thickness = eased > 0.75 ? 1.5 : 1;
      ctx.fillRect(x, y - thickness / 2, lineLen, thickness);
    }
  }, [progress, tickCount, align, dark]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      style={{ width: 32, height: 220 }}
    />
  );
};

