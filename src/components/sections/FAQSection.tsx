import React, { useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { ScrollWords } from '../ui/ScrollWords';
import { Button } from '../ui/Button';
import { HOME_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { coverAway, curatorHandoff, faqHandoff, sendOffHandoff } from './coverHandoffs';
import { useHomepage, useSectionText } from '../../homepage/HomepageProvider';
import { safeHref } from '../../homepage/resolve';

/** where cover k of n lies under the introduction: a casual pair, the second a little lower */
const pile = (k: number, n: number) => {
  const c = k - (n - 1) / 2;
  return { dx: c * 44, dy: c * 10, tilt: c * 13 - 1 };
};

export const FAQSection: React.FC = () => {
  const tx = useSectionText('faq');
  const faqItems = useHomepage().content.faq.filter((x) => x.enabled);
  const [openId, setOpenId] = useState<string | null>('faq-1');

  // The Curator's two matches come to rest under the introduction: they float down here from the
  // reader's card in the Community section as the page scrolls (the Catalog flies them, and their
  // places here stay empty until they land), and scrolling on, fly on into the send-off's black box
  const curator = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const flight = useSyncExternalStore(faqHandoff.subscribe, faqHandoff.get);
  const onward = useSyncExternalStore(sendOffHandoff.subscribe, sendOffHandoff.get);
  const picks = curator.ids
    .map((id) => HOME_BOOKS.find((b) => b.id === id))
    .filter((b): b is Book => b !== undefined);

  const toggleFAQ = (id: string) => {
    setOpenId(openId === id ? null : id);
  };

  return (
    <section
      id="faq"
      className="relative py-24 lg:py-32 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1c4238]/10"
    >
      <div className="max-w-[90rem] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-4 space-y-5">
          <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">{tx('eyebrow')}</span>
          <h2 className="premotio-h2 text-[#1c4238]"><ScrollWords text={tx('title')} /></h2>
          <p className="text-sm text-[#6e6e73] leading-relaxed">
            {tx('subtitle')}
          </p>

          <div className="pt-4">
            <Button
              variant="outline"
              size="md"
              icon={<ArrowRight className="w-4 h-4" />}
              onClick={() => (window.location.href = safeHref(tx('buttonUrl'), 'mailto:support@openshelves.online'))}
            >
              {tx('buttonLabel')}
            </Button>
          </div>

          {/* The Curator's matches, at rest under the introduction */}
          {picks.length > 0 && (
            <div className="relative w-[124px] h-[104px]" aria-hidden="true">
              {picks.map((book, k) => {
                const { dx, dy, tilt } = pile(k, picks.length);
                return (
                  <img
                    key={book.id}
                    src={book.coverImage}
                    alt=""
                    draggable={false}
                    data-faq-cover={book.id}
                    data-tilt={tilt}
                    className="absolute left-1/2 top-1/2 w-[60px] h-20 object-cover rounded-[6px] shadow-[0_8px_18px_rgba(0,0,0,0.14)]"
                    style={{
                      transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${tilt}deg)`,
                      opacity: coverAway(flight, onward, book.id) ? 0 : 1,
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 border-b border-[#1c4238]/10">
          {faqItems.map((faq) => {
            const isOpen = openId === faq.id;

            return (
              <div key={faq.id} className="border-t border-[#1c4238]/10">
                <button
                  type="button"
                  onClick={() => toggleFAQ(faq.id)}
                  className="w-full py-6 text-left flex items-center justify-between gap-4 font-heading font-medium text-lg sm:text-xl text-[#1c4238] hover:text-[#6e6e73] transition-colors cursor-pointer"
                >
                  <span>{faq.question}</span>
                  <ChevronDown
                    className={`w-5 h-5 text-[#6e6e73] transition-transform duration-300 shrink-0 ${
                      isOpen ? 'rotate-180 text-[#1c4238]' : ''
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
