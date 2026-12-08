import React from 'react';
import { ArrowRight } from 'lucide-react';
import { ScrollWords } from '../ui/ScrollWords';
import { Button } from '../ui/Button';

interface FinalCTASectionProps {
  onStartSubscription: () => void;
}

export const FinalCTASection: React.FC<FinalCTASectionProps> = ({ onStartSubscription }) => {
  return (
    <section
      id="contact"
      className="relative min-h-[75vh] flex items-center justify-center py-28 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1d1d1f]/10 overflow-hidden"
    >
      <div className="max-w-5xl mx-auto text-center space-y-8">
        <h2 className="premotio-h1 text-[#1d1d1f]">
          <ScrollWords text="Put your taste in. See what arrives (next)" />
        </h2>

        <p className="text-base sm:text-lg text-[#6e6e73] font-medium max-w-md mx-auto">
          No signup required upfront. Choose your genres and inaugural titles in 60 seconds.
        </p>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Button
            variant="primary"
            size="lg"
            onClick={onStartSubscription}
            icon={<ArrowRight className="w-4 h-4" />}
          >
            Start creating your box
          </Button>

          <a href="#catalog">
            <Button variant="secondary" size="lg" icon={<ArrowRight className="w-4 h-4" />}>
              Explore catalog
            </Button>
          </a>
        </div>
      </div>
    </section>
  );
};
