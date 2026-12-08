import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FAQ_DATA } from '../../data/faqData';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { ScrollWords } from '../ui/ScrollWords';
import { Button } from '../ui/Button';

export const FAQSection: React.FC = () => {
  const [openId, setOpenId] = useState<string | null>('faq-1');

  const toggleFAQ = (id: string) => {
    setOpenId(openId === id ? null : id);
  };

  return (
    <section
      id="faq"
      className="relative py-24 lg:py-32 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-4 space-y-5">
          <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">FAQ</span>
          <h2 className="premotio-h2 text-[#1d1d1f]"><ScrollWords text="Clear answers before you start." /></h2>
          <p className="text-sm text-[#6e6e73] leading-relaxed">
            Everything about billing cycles, monthly book swaps, and international tracked delivery.
          </p>

          <div className="pt-4">
            <Button
              variant="outline"
              size="md"
              icon={<ArrowRight className="w-4 h-4" />}
              onClick={() => (window.location.href = 'mailto:support@booknest.club')}
            >
              Contact support
            </Button>
          </div>
        </div>

        <div className="lg:col-span-8 border-b border-[#1d1d1f]/10">
          {FAQ_DATA.map((faq) => {
            const isOpen = openId === faq.id;

            return (
              <div key={faq.id} className="border-t border-[#1d1d1f]/10">
                <button
                  type="button"
                  onClick={() => toggleFAQ(faq.id)}
                  className="w-full py-6 text-left flex items-center justify-between gap-4 font-heading font-medium text-lg sm:text-xl text-[#1d1d1f] hover:text-[#6e6e73] transition-colors cursor-pointer"
                >
                  <span>{faq.question}</span>
                  <ChevronDown
                    className={`w-5 h-5 text-[#6e6e73] transition-transform duration-300 shrink-0 ${
                      isOpen ? 'rotate-180 text-[#1d1d1f]' : ''
                    }`}
                  />
                </button>

                <AnimatePresence>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.28 }}
                      className="overflow-hidden"
                    >
                      <div className="pb-6 pr-8 text-sm sm:text-base text-[#6e6e73] leading-relaxed">
                        {faq.answer}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
