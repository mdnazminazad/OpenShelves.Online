import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HOME_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { ChevronLeft, ChevronRight, Star, Plus, Check } from 'lucide-react';

interface InteractiveBookCarouselProps {
  onSelectBook?: (book: Book) => void;
  selectedBookIds?: string[];
  darkStage?: boolean;
}

export const InteractiveBookCarousel: React.FC<InteractiveBookCarouselProps> = ({
  onSelectBook,
  selectedBookIds = [],
  darkStage = false,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % HOME_BOOKS.length);
  };

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + HOME_BOOKS.length) % HOME_BOOKS.length);
  };

  return (
    <div className="relative w-full max-w-4xl mx-auto py-4 px-2 select-none">
      <div className="relative h-[360px] flex items-center justify-center perspective-1000 overflow-hidden">
        <button
          onClick={handlePrev}
          className={`absolute left-2 sm:left-4 z-30 w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            darkStage
              ? 'bg-white/12 text-white hover:bg-white hover:text-[#1d1d1f] backdrop-blur-md'
              : 'glass-capsule text-[#1d1d1f] hover:bg-white'
          }`}
          aria-label="Previous book"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <button
          onClick={handleNext}
          className={`absolute right-2 sm:right-4 z-30 w-10 h-10 rounded-full flex items-center justify-center transition-all cursor-pointer ${
            darkStage
              ? 'bg-white/12 text-white hover:bg-white hover:text-[#1d1d1f] backdrop-blur-md'
              : 'glass-capsule text-[#1d1d1f] hover:bg-white'
          }`}
          aria-label="Next book"
        >
          <ChevronRight className="w-5 h-5" />
        </button>

        <div className="relative w-full h-full flex items-center justify-center">
          {HOME_BOOKS.map((book, index) => {
            const offset = index - activeIndex;
            const absOffset = Math.abs(offset);
            const isSelected = selectedBookIds.includes(book.id);

            if (absOffset > 3) return null;

            return (
              <motion.div
                key={book.id}
                initial={false}
                animate={{
                  x: offset * 155,
                  scale: 1 - absOffset * 0.14,
                  rotateY: offset * -22,
                  z: -absOffset * 130,
                  opacity: 1 - absOffset * 0.25,
                }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                onClick={() => setActiveIndex(index)}
                className={`absolute cursor-pointer w-[205px] sm:w-[230px] h-[310px] rounded-[14px] overflow-hidden border shadow-[0_18px_40px_rgba(0,0,0,0.22)] flex flex-col justify-between p-3 group bg-white ${
                  index === activeIndex
                    ? 'border-[#1d1d1f] ring-1 ring-[#1d1d1f] z-20'
                    : 'border-[#1d1d1f]/12 z-10'
                }`}
              >
                <div className="relative w-full h-[76%] rounded-[10px] overflow-hidden bg-[#f0f0f2]">
                  <img
                    src={book.coverImage}
                    alt={book.title}
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  {book.badge && (
                    <span className="absolute top-2.5 left-2.5 bg-white/95 text-[#1d1d1f] font-heading font-medium text-[10px] px-2.5 py-0.5 rounded-full">
                      {book.badge}
                    </span>
                  )}
                  {book.rating !== null && (
                    <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1 bg-[#1d1d1f]/80 backdrop-blur-sm px-2 py-0.5 rounded-full text-[11px] text-white">
                      <Star className="w-3 h-3 fill-white" />
                      <span>{book.rating}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <div className="overflow-hidden pr-2">
                    <h4 className="font-heading font-semibold text-[#1d1d1f] text-sm truncate">
                      {book.title}
                    </h4>
                    <p className="text-[11px] text-[#6e6e73] truncate">{book.author}</p>
                  </div>

                  {onSelectBook && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBook(book);
                      }}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all shrink-0 cursor-pointer ${
                        isSelected
                          ? 'bg-[#1d1d1f] text-white'
                          : 'bg-[#f0f0f2] text-[#1d1d1f] hover:bg-[#1d1d1f] hover:text-white'
                      }`}
                      title={isSelected ? 'Selected for box' : 'Add to monthly box'}
                    >
                      {isSelected ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={activeIndex}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          className="text-center mt-2 max-w-sm mx-auto"
        >
          <span
            className={`text-[11px] font-heading font-medium tracking-tight ${
              darkStage ? 'text-[#98989d]' : 'text-[#6e6e73]'
            }`}
          >
            {HOME_BOOKS[activeIndex].genre}{HOME_BOOKS[activeIndex].pages ? ` · ${HOME_BOOKS[activeIndex].pages} pages` : ''}
          </span>
          <p
            className={`text-xs mt-1 line-clamp-2 ${
              darkStage ? 'text-[#f5f5f7]/80' : 'text-[#1d1d1f]/80'
            }`}
          >
            "{HOME_BOOKS[activeIndex].blurb}"
          </p>
        </motion.div>
      </AnimatePresence>

      <div className="flex items-center justify-center gap-1.5 mt-4">
        {HOME_BOOKS.map((_, idx) => (
          <button
            key={idx}
            onClick={() => setActiveIndex(idx)}
            className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
              idx === activeIndex
                ? darkStage
                  ? 'w-6 bg-white'
                  : 'w-6 bg-[#1d1d1f]'
                : darkStage
                ? 'w-1.5 bg-white/25 hover:bg-white/45'
                : 'w-1.5 bg-[#1d1d1f]/20 hover:bg-[#1d1d1f]/40'
            }`}
            aria-label={`Go to book ${idx + 1}`}
          />
        ))}
      </div>
    </div>
  );
};
