import React, { useEffect, useRef } from 'react';
import { useSectionText } from '../../homepage/HomepageProvider';

/**
 * Splits text into letters that drop in one after another once the loader is done
 * (the `.hero-ready` class on an ancestor starts them; see index.css).
 */
const RevealText: React.FC<{ text: string; start?: number }> = ({ text, start = 0 }) => {
  let i = start;
  return (
    <>
      {text.split(' ').map((word, w, arr) => (
        <span key={w} className="inline-block whitespace-nowrap">
          {Array.from(word).map((ch, c) => (
            <span key={c} className="reveal-char" style={{ '--i': i++ } as React.CSSProperties}>
              {ch}
            </span>
          ))}
          {w < arr.length - 1 && <span className="inline-block">&nbsp;</span>}
        </span>
      ))}
    </>
  );
};

/**
 * "( yours )": every few seconds the letters swap places with each other, then slide back.
 */
const ShuffleWord: React.FC<{ word: string; start: number }> = ({ word, start }) => {
  const letters = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const els = letters.current.filter(Boolean) as HTMLSpanElement[];
    const timers: number[] = [];

    const shuffle = () => {
      const lefts = els.map((el) => el.offsetLeft);
      // a random order where every letter moves
      const order = els.map((_, i) => i);
      for (let k = order.length - 1; k > 0; k--) {
        const j = Math.floor(Math.random() * k);
        [order[k], order[j]] = [order[j], order[k]];
      }
      els.forEach((el, i) => {
        const dx = lefts[order[i]] - lefts[i];
        el.style.transitionDelay = `${i * 40}ms`;
        el.style.transform = `translate3d(${dx}px, ${(Math.random() - 0.5) * 0.18}em, 0) rotate(${(Math.random() - 0.5) * 24}deg)`;
      });
      timers.push(
        window.setTimeout(() => {
          els.forEach((el, i) => {
            el.style.transitionDelay = `${i * 40}ms`;
            el.style.transform = '';
          });
        }, 1500),
      );
    };

    const first = window.setTimeout(function loop() {
      shuffle();
      timers.push(window.setTimeout(loop, 4200));
    }, 3800);
    timers.push(first);
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  let i = start;
  return (
    <span className="inline-block whitespace-nowrap">
      <span className="reveal-char" style={{ '--i': i++ } as React.CSSProperties}>(</span>
      <span className="relative inline-block">
        {Array.from(word).map((ch, c) => (
          <span key={c} className="reveal-char" style={{ '--i': i++ } as React.CSSProperties}>
            <span
              ref={(el) => {
                letters.current[c] = el;
              }}
              className="shuffle-letter inline-block"
            >
              {ch}
            </span>
          </span>
        ))}
      </span>
      <span className="reveal-char" style={{ '--i': i++ } as React.CSSProperties}>)</span>
    </span>
  );
};

/**
 * HeroTypography: the split headline (left and right) and the stepped supporting lines.
 * Text is white on purpose: the hero overlay uses a difference blend, so it reads near-black on the
 * page and inverts wherever a floating card passes behind it.
 */
export const HeroTypography: React.FC<{ cta?: React.ReactNode }> = ({ cta }) => {
  const t = useSectionText('hero');
  return (
  <>
    <h1 className="sr-only">{`${t('heading1')}. ${t('heading2a')} ${t('heading2b')}.`}</h1>
    {/* difference-blended over the page (CoverSwirl): this rose comes out as the logo green */}
    <div aria-hidden="true" className="w-full flex flex-col md:flex-row md:items-start justify-between gap-6 text-[#d9b3bf]">
      <p className="premotio-h1 max-w-[7ch]">
        <RevealText text={t('heading1')} />
      </p>
      <p className="premotio-h1 md:text-right flex flex-col md:items-end">
        <span>
          <RevealText text={t('heading2a')} start={15} />
        </span>
        <ShuffleWord word={t('heading2b')} start={24} />
      </p>
    </div>

    <div className="w-full flex flex-col lg:flex-row lg:items-end justify-between gap-6">
      <div className="hero-fade space-y-1.5 text-[15px] sm:text-base font-semibold tracking-tight leading-[1.2] text-[#d9b3bf] max-w-xl lg:ml-[22vw]">
        <p className="max-w-xs sm:max-w-sm">
          {t('line1')}
        </p>
        <p className="lg:ml-16 max-w-xs sm:max-w-sm">
          {t('line2')}
        </p>
        <p className="lg:ml-32 opacity-60">{t('line3')}</p>
      </div>
      {cta}
    </div>
  </>
  );
};
