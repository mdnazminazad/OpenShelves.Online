import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, MessageCircle, Package, Heart, CheckCircle2, ArrowRight } from 'lucide-react';
import { InteractiveBookCarousel } from '../3d/InteractiveBookCarousel';
import { Button } from '../ui/Button';
import { pickSampleGenres } from '../../api/books';
import type { Book } from '../../api/books';

interface HowItWorksSectionProps {
  onOpenQuiz: () => void;
  onSelectBook?: (book: Book) => void;
  selectedBookIds?: string[];
}

export const HowItWorksSection: React.FC<HowItWorksSectionProps> = ({
  onOpenQuiz,
  onSelectBook,
  selectedBookIds = [],
}) => {
  const [selectedQuizGenres, setSelectedQuizGenres] = useState<string[]>(['Fiction', 'Thriller']);

  const toggleQuizGenre = (genre: string) => {
    setSelectedQuizGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const sampleGenres = pickSampleGenres(['Fiction', 'Thriller', 'Sci-Fi', 'Romance', 'Fantasy', 'Non-fiction']);

  return (
    <section id="how-it-works" className="relative py-28 px-4 sm:px-6 lg:px-8 bg-[#0F1226] z-10">
      
      {/* Section Header */}
      <div className="max-w-4xl mx-auto text-center mb-20">
        <span className="text-xs font-heading tracking-widest text-[#FF6B5D] uppercase font-bold px-3.5 py-1.5 rounded-full glass-panel border border-[#FF6B5D]/20 inline-block mb-4">
          Simple 3-Step Journey
        </span>
        <h2 className="text-3xl sm:text-5xl font-heading font-extrabold text-[#F7F3E8] tracking-tight">
          How OpenShelves Works
        </h2>
        <p className="text-base sm:text-lg text-[#F7F3E8]/70 mt-4 max-w-xl mx-auto">
          From personalized taste profiling to your monthly doorstep delivery.
        </p>
      </div>

      <div className="max-w-6xl mx-auto space-y-28">
        
        {/* Step 1: Tell us what you love (Quiz Teaser) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="space-y-6"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FF6B5D]/15 text-[#FF6B5D] flex items-center justify-center font-heading font-bold text-xl border border-[#FF6B5D]/30">
              01
            </div>
            <h3 className="text-3xl sm:text-4xl font-heading font-bold text-[#F7F3E8]">
              Tell us what you love
            </h3>
            <p className="text-[#F7F3E8]/80 text-base leading-relaxed">
              Take our 60-second taste quiz. Select your favorite literary genres, reading moods, and tropes so our curation team can tailor recommendations specifically for you.
            </p>
            <Button
              variant="secondary"
              size="md"
              onClick={onOpenQuiz}
              icon={<Sparkles className="w-4 h-4" />}
            >
              Take the 60-Second Quiz
            </Button>
          </motion.div>

          {/* Interactive Mini Quiz Preview */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="glass-card rounded-3xl p-8 border border-[#F7F3E8]/15 shadow-2xl relative"
          >
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-[#F7F3E8]/10">
              <span className="text-xs font-heading font-bold uppercase tracking-wider text-[#A7C4B5]">
                Taste Profile Quiz Teaser
              </span>
              <span className="text-xs text-[#F7F3E8]/50">Step 1 of 3</span>
            </div>

            <h4 className="text-lg font-heading font-bold text-[#F7F3E8] mb-4">
              What stories turn your pages?
            </h4>

            <div className="flex flex-wrap gap-3 mb-6">
              {sampleGenres.map((genre) => {
                const active = selectedQuizGenres.includes(genre);
                return (
                  <button
                    key={genre}
                    onClick={() => toggleQuizGenre(genre)}
                    className={`px-4 py-2 rounded-full text-xs font-heading font-semibold transition-all duration-300 flex items-center gap-2 ${
                      active
                        ? 'bg-[#FF6B5D] text-[#0F1226] shadow-glow-coral scale-105'
                        : 'bg-[#161B38] text-[#F7F3E8]/80 hover:border-[#FF6B5D]/40 border border-[#F7F3E8]/10'
                    }`}
                  >
                    {active && <CheckCircle2 className="w-3.5 h-3.5 text-[#0F1226]" />}
                    {genre}
                  </button>
                );
              })}
            </div>

            <div className="p-4 rounded-xl bg-[#0F1226]/80 border border-[#F7F3E8]/10 flex items-center gap-3 text-xs text-[#F7F3E8]/80">
              <Heart className="w-4 h-4 text-[#FF6B5D] shrink-0" />
              <span>We match your choices against 50+ fresh monthly publishing releases.</span>
            </div>
          </motion.div>
        </div>

        {/* Step 2: Pick up to 3 books each month (3D Carousel) */}
        <div className="space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[#A7C4B5]/15 text-[#A7C4B5] flex items-center justify-center font-heading font-bold text-xl border border-[#A7C4B5]/30 mx-auto">
              02
            </div>
            <h3 className="text-3xl sm:text-4xl font-heading font-bold text-[#F7F3E8]">
              Pick up to 3 books each month
            </h3>
            <p className="text-[#F7F3E8]/80 text-base">
              Drag through our monthly catalog below. Mix and match titles across genres or let us send surprise staff picks!
            </p>
          </div>

          {/* 3D Interactive Carousel */}
          <InteractiveBookCarousel
            onSelectBook={onSelectBook}
            selectedBookIds={selectedBookIds}
          />
        </div>

        {/* Step 3: We deliver, you read & discuss (Animated Package + Chat Bubbles) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          
          {/* Animated Illustration Mockup */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="relative glass-card rounded-3xl p-8 border border-[#F7F3E8]/15 shadow-2xl flex flex-col items-center justify-center min-h-[380px] overflow-hidden"
          >
            {/* Background Glow */}
            <div className="absolute w-64 h-64 bg-[#FF6B5D]/15 rounded-full blur-[90px]" />

            {/* Package Illustration */}
            <motion.div
              animate={{ y: [0, -10, 0] }}
              transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
              className="relative z-10 w-44 h-44 rounded-3xl bg-gradient-to-tr from-[#161B38] to-[#1F274E] border-2 border-[#FF6B5D]/40 flex flex-col items-center justify-center shadow-glow-coral"
            >
              <Package className="w-20 h-20 text-[#FF6B5D] mb-2" />
              <span className="text-xs font-heading font-bold text-[#F7F3E8] tracking-widest uppercase">
                OpenShelves Box
              </span>
            </motion.div>

            {/* Chat Bubble Overlay 1 */}
            <motion.div
              animate={{ x: [0, 8, 0], y: [0, -4, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute top-6 left-6 z-20 glass-panel px-4 py-2.5 rounded-2xl rounded-bl-none text-xs text-[#F7F3E8] border border-[#A7C4B5]/40 flex items-center gap-2 shadow-lg"
            >
              <MessageCircle className="w-4 h-4 text-[#A7C4B5]" />
              <span>"Chapter 4 completely blew my mind!"</span>
            </motion.div>

            {/* Chat Bubble Overlay 2 */}
            <motion.div
              animate={{ x: [0, -8, 0], y: [0, 4, 0] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute bottom-6 right-6 z-20 glass-panel px-4 py-2.5 rounded-2xl rounded-br-none text-xs text-[#F7F3E8] border border-[#FF6B5D]/40 flex items-center gap-2 shadow-lg"
            >
              <MessageCircle className="w-4 h-4 text-[#FF6B5D]" />
              <span>"Who else joined tonight's Author Q&A?"</span>
            </motion.div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="space-y-6"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#FF6B5D]/15 text-[#FF6B5D] flex items-center justify-center font-heading font-bold text-xl border border-[#FF6B5D]/30">
              03
            </div>
            <h3 className="text-3xl sm:text-4xl font-heading font-bold text-[#F7F3E8]">
              We deliver, you read & discuss
            </h3>
            <p className="text-[#F7F3E8]/80 text-base leading-relaxed">
              Your customized box ships on the 5th with trackable express courier. Inside you'll find author notes, custom bookmarks, and exclusive access to live digital lounge discussions.
            </p>
            <Button
              variant="primary"
              size="md"
              onClick={onOpenQuiz}
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Configure Your Box Now
            </Button>
          </motion.div>
        </div>

      </div>
    </section>
  );
};
