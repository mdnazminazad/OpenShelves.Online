import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, Check, Package, Sparkles, Truck } from 'lucide-react';
import { InteractiveBookCarousel } from './InteractiveBookCarousel';
import { AppRuler } from '../ui/AppRuler';
import { Button } from '../ui/Button';
import type { Book } from '../../api/books';
import { fanHandoff, inspectHandoff } from '../sections/coverHandoffs';

// size of a cover in the fan of picks (the formation stage's covers are 118px wide)
const FAN_W = 72;

interface OpenBookScrollSectionProps {
  onOpenQuiz: () => void;
  onSelectBook?: (book: Book) => void;
  selectedBookIds?: string[];
}

const BOX_SWATCHES = [
  {
    id: 'obsidian',
    label: 'Obsidian',
    bgClass: 'bg-[#1d1d1f]',
    swatchStyle: { background: '#1d1d1f' },
    textClass: 'text-white',
  },
  {
    id: 'cream',
    label: 'Warm Linen',
    bgClass: 'bg-[#ebe6dc]',
    swatchStyle: { background: '#ebe6dc' },
    textClass: 'text-[#1d1d1f]',
  },
  {
    id: 'violet',
    label: 'Twilight',
    bgClass: 'bg-gradient-to-br from-[#2d1e4f] via-[#4a327c] to-[#1d1d1f]',
    swatchStyle: { background: 'linear-gradient(135deg, #6d28d9, #1d1d1f)' },
    textClass: 'text-white',
  },
  {
    id: 'crimson',
    label: 'Editorial Red',
    bgClass: 'bg-gradient-to-br from-[#991b1b] to-[#450a0a]',
    swatchStyle: { background: 'linear-gradient(135deg, #dc2626, #7f1d1d)' },
    textClass: 'text-white',
  },
];

const STEPS = [
  {
    num: '01',
    title: 'Take the taste quiz',
    description:
      'Pick your favorite literary moods, pacing, and genres in 60 seconds so our editorial curation matches your bookshelf.',
  },
  {
    num: '02',
    title: 'Swap & pick titles',
    description:
      'Drag through our monthly spotlight editions and lock up to 3 hardcover reads for your box — or choose surprise staff picks.',
  },
  {
    num: '03',
    title: 'Choose box finish',
    description:
      'Select your collector edition sleeve finish and optional gift note directly before dispatch.',
  },
  {
    num: '04',
    title: 'Ships every 5th',
    description:
      'Tracked express delivery worldwide on the 5th of every month, plus live author Q&As inside the reading lounge.',
  },
];

export const OpenBookScrollSection: React.FC<OpenBookScrollSectionProps> = ({
  onOpenQuiz,
  onSelectBook,
  selectedBookIds = [],
}) => {
  const [activeStep, setActiveStep] = useState(0);
  const stepRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // like premotio's editor walkthrough: the step crossing the middle of the screen becomes the live preview
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActiveStep(Number((e.target as HTMLElement).dataset.step));
        });
      },
      { rootMargin: '-45% 0px -45% 0px' }
    );
    stepRefs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  const [selectedQuizGenres, setSelectedQuizGenres] = useState<string[]>(['Fiction', 'Fantasy']);
  const [activeSwatch, setActiveSwatch] = useState(BOX_SWATCHES[0]);

  // the fan of picks in the panel's footer: the covers from the Curated Formations stage fly down into
  // it, and the Inspect section's books fly on out of it
  const fan = useSyncExternalStore(fanHandoff.subscribe, fanHandoff.get);
  const inspect = useSyncExternalStore(inspectHandoff.subscribe, inspectHandoff.get);

  const sampleGenres = ['Fiction', 'Fantasy', 'Sci-Fi', 'Thriller', 'Romance', 'Non-fiction'];

  const toggleQuizGenre = (genre: string) => {
    setSelectedQuizGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  return (
    <section
      id="how-it-works"
      className="relative w-full bg-[#f5f5f7] py-24 lg:py-32 px-4 sm:px-8 lg:px-16 border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-6 items-start">
          {/* Left Sticky Interactive Preview Frame (#1d1d1f) */}
          <div className="lg:col-span-6 lg:sticky lg:top-24">
            <div
              data-fan-panel
              className="rounded-[20px] bg-[#1d1d1f] text-[#f5f5f7] p-6 sm:p-8 min-h-[470px] flex flex-col justify-between shadow-[0_24px_60px_rgba(29,29,31,0.18)] border border-white/10 overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <span className="text-xs font-medium text-[#98989d] uppercase tracking-wider">
                  Step {STEPS[activeStep].num} · Live Preview
                </span>
                <span className="text-xs font-medium px-3 py-1 rounded-full bg-white/10 text-white">
                  {STEPS[activeStep].title}
                </span>
              </div>

              <div className="my-auto py-4">
                <AnimatePresence mode="wait">
                  {activeStep === 0 && (
                    <motion.div
                      key="step-0"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      className="space-y-6"
                    >
                      <h3 className="text-2xl sm:text-3xl font-medium tracking-tight text-white">
                        What genres turn your pages?
                      </h3>
                      <div className="flex flex-wrap gap-2.5">
                        {sampleGenres.map((genre) => {
                          const active = selectedQuizGenres.includes(genre);
                          return (
                            <button
                              key={genre}
                              type="button"
                              onClick={() => toggleQuizGenre(genre)}
                              className={`h-10 px-4 rounded-full text-sm font-medium transition-all flex items-center gap-2 cursor-pointer ${
                                active
                                  ? 'bg-white text-[#1d1d1f]'
                                  : 'bg-white/8 text-white/75 border border-white/15 hover:bg-white/15'
                              }`}
                            >
                              {active && <Check className="w-3.5 h-3.5" />}
                              <span>{genre}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="rounded-[12px] bg-white/6 border border-white/10 p-4 flex items-center justify-between text-xs">
                        <span className="text-[#98989d]">
                          Matched against 50+ fresh monthly hardcover releases
                        </span>
                        <span className="text-white font-semibold tabular-nums">
                          {selectedQuizGenres.length} selected
                        </span>
                      </div>
                    </motion.div>
                  )}

                  {activeStep === 1 && (
                    <motion.div
                      key="step-1"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                    >
                      <InteractiveBookCarousel
                        darkStage
                        onSelectBook={onSelectBook}
                        selectedBookIds={selectedBookIds}
                      />
                    </motion.div>
                  )}

                  {activeStep === 2 && (
                    <motion.div
                      key="step-2"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      className="space-y-6"
                    >
                      <div
                        className={`rounded-[16px] p-8 min-h-[240px] flex flex-col justify-between transition-all duration-500 border border-white/15 ${activeSwatch.bgClass} ${activeSwatch.textClass}`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-medium uppercase tracking-wider opacity-70">
                            Collector Sleeve
                          </span>
                          <Sparkles className="w-4 h-4 opacity-80" />
                        </div>
                        <div>
                          <p className="text-3xl font-medium tracking-tight">booknest.</p>
                          <p className="text-xs opacity-75 mt-1">
                            Finish: {activeSwatch.label} · Foil embossed hardcover box
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between bg-white/8 rounded-full px-4 py-2.5 border border-white/10">
                        <span className="text-xs font-medium text-[#f5f5f7]">
                          Box finish: {activeSwatch.label}
                        </span>
                        <div className="flex items-center gap-2.5">
                          {BOX_SWATCHES.map((swatch) => {
                            const selected = swatch.id === activeSwatch.id;
                            return (
                              <button
                                key={swatch.id}
                                type="button"
                                onClick={() => setActiveSwatch(swatch)}
                                style={swatch.swatchStyle}
                                title={swatch.label}
                                className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                                  selected
                                    ? 'ring-2 ring-white ring-offset-2 ring-offset-[#1d1d1f] scale-110'
                                    : 'opacity-80 hover:opacity-100'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {activeStep === 3 && (
                    <motion.div
                      key="step-3"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      className="space-y-5"
                    >
                      <div className="rounded-[16px] bg-white/8 border border-white/12 p-5 space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-[10px] bg-white text-[#1d1d1f] flex items-center justify-center">
                              <Package className="w-5 h-5" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-white">Order #BN-2026-0801</p>
                              <p className="text-xs text-[#98989d]">DHL Express · TRK-984029104</p>
                            </div>
                          </div>
                          <span className="text-xs px-3 py-1 rounded-full bg-white text-[#1d1d1f] font-medium">
                            In transit
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
                          <div className="h-full w-3/4 bg-white rounded-full" />
                        </div>
                        <div className="flex items-center justify-between text-xs text-[#98989d]">
                          <span className="inline-flex items-center gap-1.5">
                            <Truck className="w-3.5 h-3.5 text-white" /> Dispatched 5th of Month
                          </span>
                          <span>Estimated: 3–5 business days</span>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-4 pt-4 border-t border-white/10">
                {/* your picks, fanned like a hand of cards and showing through every step: the covers
                    from Curated Formations land here and later fly on to the Inspect stage. A click
                    adds one to (or takes it out of) your box */}
                <div className="relative h-[122px] w-[272px] max-w-full">
                  {fan.books.map((book, i) => {
                    const n = fan.books.length;
                    const k = i - (n - 1) / 2;
                    const rot = k * 5;
                    const picked = selectedBookIds.includes(book.id);
                    const away = inspect.away && inspect.ids.includes(book.id);
                    return (
                      <button
                        key={book.id}
                        type="button"
                        data-fan-card={i}
                        data-fan-rot={rot}
                        onClick={() => onSelectBook?.(book)}
                        aria-pressed={picked}
                        aria-label={`${picked ? 'Remove' : 'Add'} ${book.title} ${picked ? 'from' : 'to'} your box`}
                        className="absolute top-1 aspect-[3/4] rounded-[5px] overflow-hidden border border-black/10 bg-white shadow-[0_10px_22px_rgba(0,0,0,0.38)] cursor-pointer transition-[translate] duration-300 hover:-translate-y-1.5"
                        style={{
                          width: FAN_W,
                          left: `calc((100% - ${FAN_W}px) * ${n > 1 ? i / (n - 1) : 0.5})`,
                          transform: `translateY(${k * k * 2.2}px) rotate(${rot}deg)`,
                          opacity: fan.landed && !away ? 1 : 0,
                          zIndex: i,
                        }}
                      >
                        <img src={book.coverImage} alt="" className="w-full h-full object-cover" draggable={false} />
                        {picked && (
                          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div className="ml-auto flex flex-col items-end gap-2.5">
                  <span className="text-xs text-[#98989d]">
                    Selected for box: {selectedBookIds.length} / 3
                  </span>
                  <Button
                    variant="inverse"
                    size="sm"
                    onClick={onOpenQuiz}
                    icon={<ArrowRight className="w-3.5 h-3.5" />}
                  >
                    Configure box
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Center Vertical Precision Ruler */}
          <div className="flex max-lg:hidden lg:col-span-1 justify-center lg:sticky lg:top-44">
            <AppRuler progress={activeStep / (STEPS.length - 1)} align="center" />
          </div>

          {/* Right Clickable Steps Column */}
          <div className="lg:col-span-5 space-y-5">
            <div className="mb-8">
              <span className="text-xs font-medium text-[#6e6e73] uppercase tracking-wider">
                How BookNest works
              </span>
              <h2 className="premotio-h2 text-[#1d1d1f] mt-2">
                From taste profile to doorstep unboxing.
              </h2>
            </div>

            {STEPS.map((step, idx) => {
              const isActive = activeStep === idx;
              return (
                <button
                  key={step.num}
                  ref={(el) => {
                    stepRefs.current[idx] = el;
                  }}
                  data-step={idx}
                  type="button"
                  onClick={() => setActiveStep(idx)}
                  className={`w-full text-left rounded-[16px] p-5 sm:p-6 border transition-all duration-300 cursor-pointer ${idx < STEPS.length - 1 ? 'lg:mb-[16vh]' : 'lg:mb-[30vh]'} ${
                    isActive
                      ? 'bg-white border-[#1d1d1f] shadow-[0_8px_24px_rgba(29,29,31,0.06)]'
                      : 'bg-transparent border-[#1d1d1f]/10 hover:bg-white/70 hover:border-[#1d1d1f]/25'
                  }`}
                >
                  <div className="flex items-start gap-4">
                    <span
                      className={`inline-flex items-center justify-center px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums border transition-colors ${
                        isActive
                          ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                          : 'bg-white text-[#6e6e73] border-[#1d1d1f]/15'
                      }`}
                    >
                      {step.num}
                    </span>
                    <div className="space-y-1.5 flex-1">
                      <h3 className="premotio-h3 text-[#1d1d1f]">{step.title}</h3>
                      <p className="text-sm text-[#6e6e73] leading-relaxed">{step.description}</p>
                      {step.num === '03' && isActive && (
                        <div className="flex items-center gap-2 pt-2">
                          {BOX_SWATCHES.map((swatch) => (
                            <span
                              key={swatch.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveSwatch(swatch);
                              }}
                              style={swatch.swatchStyle}
                              className={`w-5 h-5 rounded-full inline-block cursor-pointer border border-black/15 ${
                                activeSwatch.id === swatch.id ? 'ring-2 ring-[#1d1d1f] ring-offset-2' : ''
                              }`}
                              title={swatch.label}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Editorial Split Statement Row (Premotio Section 7) */}
        <div className="mt-24 pt-12 border-t border-[#1d1d1f]/10 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <h2 className="premotio-h2 text-[#1d1d1f] max-w-lg flex items-start gap-3">
            <ArrowRight className="w-7 h-7 sm:w-9 sm:h-9 shrink-0 mt-1" />
            <span>Start from curated picks</span>
          </h2>
          <p className="premotio-h2 text-[#6e6e73] md:text-right max-w-lg">
            then make the shelf unmistakably <span className="text-[#1d1d1f]">(yours)</span>
          </p>
        </div>
      </div>
    </section>
  );
};
