import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui/Button';
import { HeroTypography } from './HeroTypography';

interface HeroSectionProps {
  onStartSubscription: () => void;
}

/**
 * Hero content layer. The floating cards themselves are drawn by CoverSwirl (WebGL) behind this;
 * card images, shapes, sizes and paths are set in src/data/heroCards.ts.
 */
export const HeroSection: React.FC<HeroSectionProps> = ({ onStartSubscription }) => (
  <section className="relative w-full min-h-[100svh] flex flex-col justify-between pt-28 sm:pt-32 pb-10 sm:pb-12 px-4 sm:px-8 lg:px-16 pointer-events-none overflow-hidden">
    <HeroTypography
      cta={
        <div className="hero-fade flex items-center gap-3 pointer-events-auto">
          <Button variant="inverse" size="lg" onClick={onStartSubscription} icon={<ArrowRight className="w-4 h-4" />}>
            Start your box
          </Button>
        </div>
      }
    />
  </section>
);
