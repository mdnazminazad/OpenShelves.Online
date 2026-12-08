import React, { useEffect, useRef } from 'react';

/**
 * Heading text whose words fill in from pale grey to full colour, one after another, as the
 * heading scrolls up through the screen. Scrolling back reverses it.
 * With reduced motion the words are simply shown at full strength.
 */
export const ScrollWords: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const words = Array.from(root.querySelectorAll<HTMLElement>('[data-word]'));
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      words.forEach((w) => (w.style.opacity = '1'));
      return;
    }

    let raf = 0;
    const update = () => {
      raf = 0;
      const r = root.getBoundingClientRect();
      const vh = window.innerHeight;
      // 0 when the heading's top reaches 90% down the screen, 1 when it reaches 45%
      const p = Math.min(1, Math.max(0, (vh * 0.9 - r.top) / (vh * 0.45)));
      const n = words.length;
      words.forEach((w, i) => {
        const local = Math.min(1, Math.max(0, p * (n + 2) - i)); // each word takes a short stretch
        w.style.opacity = (0.16 + local * 0.84).toFixed(3);
      });
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [text]);

  const words = text.split(' ');
  return (
    <span ref={ref} className={className}>
      {words.map((word, i) => (
        <React.Fragment key={i}>
          <span data-word style={{ opacity: 0.16, transition: 'opacity 0.25s linear' }}>
            {word}
          </span>
          {i < words.length - 1 ? ' ' : null}
        </React.Fragment>
      ))}
    </span>
  );
};
