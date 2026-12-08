import React from 'react';
import { MOCK_BOOKS } from '../../api/books';

export const MarqueeInterstitial: React.FC = () => {
  const fannedBooks = MOCK_BOOKS.slice(0, 5);

  return (
    <section className="relative py-28 sm:py-36 w-full bg-[#f5f5f7] overflow-hidden border-t border-[#1d1d1f]/10">
      {/* Centered Fanned Book Stack Behind Marquee */}
      <div className="relative max-w-4xl mx-auto h-[290px] sm:h-[340px] flex items-center justify-center">
        {fannedBooks.map((book, idx) => {
          const offset = idx - 2;
          return (
            <div
              key={book.id}
              className="absolute w-[150px] sm:w-[190px] aspect-[3/4] rounded-[12px] overflow-hidden border border-[#1d1d1f]/15 shadow-[0_24px_48px_rgba(29,29,31,0.18)] bg-white transition-transform duration-500 hover:scale-105 hover:z-30"
              style={{
                transform: `translateX(${offset * 68}px) translateY(${Math.abs(offset) * 14}px) rotate(${offset * 8}deg)`,
                zIndex: 10 - Math.abs(offset),
              }}
            >
              <img
                src={book.coverImage}
                alt={book.title}
                className="w-full h-full object-cover"
              />
            </div>
          );
        })}

        {/* Full-Bleed Horizontal Marquee with mix-blend-difference */}
        <div
          className="absolute inset-x-0 top-1/2 -translate-y-1/2 z-20 pointer-events-none mix-blend-difference text-[#f5f5f7]"
          style={{
            maskImage: 'linear-gradient(to right, transparent, black 12%, black 88%, transparent)',
            WebkitMaskImage:
              'linear-gradient(to right, transparent, black 12%, black 88%, transparent)',
          }}
        >
          <div className="animate-premotio-marquee premotio-h1 whitespace-nowrap">
            <span className="pr-14">Skip the algorithm. Kill the (generic) shelf ·</span>
            <span className="pr-14">Skip the algorithm. Kill the (generic) shelf ·</span>
          </div>
        </div>
      </div>
    </section>
  );
};

