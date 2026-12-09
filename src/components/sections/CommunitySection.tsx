import React, { useSyncExternalStore } from 'react';
import { motion } from 'framer-motion';
import { ScrollWords } from '../ui/ScrollWords';
import { Star } from 'lucide-react';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { MOCK_PLANS } from '../../api/plans';
import { communityHandoff, coverAway, curatorHandoff, faqHandoff } from './coverHandoffs';

interface Testimonial {
  id: string;
  name: string;
  role: string;
  quote: string;
  rating: number;
  plan: string;
}

const MOCK_TESTIMONIALS: Testimonial[] = [
  {
    id: 't-1',
    name: 'Sophia Martinez',
    role: 'Architect & Avid Reader',
    quote:
      'BookNest restored my love for physical books. Opening that crisp hardcover box every month feels effortless.',
    rating: 5,
    plan: 'Bibliophile Pair',
  },
  {
    id: 't-2',
    name: 'David Chen',
    role: 'Software Engineer',
    quote:
      'The genre taste matching is remarkably accurate. I discovered three new favorite authors in four months.',
    rating: 5,
    plan: 'Literary Feast',
  },
  {
    id: 't-3',
    name: 'Amara Okafor',
    role: 'Creative Director',
    quote:
      'The live author Q&A sessions inside the digital lounge are worth the membership all by themselves.',
    rating: 5,
    plan: 'Bibliophile Pair',
  },
];

const PRESS_LOGOS = [
  { name: 'The New York Times', subtitle: 'Book Review' },
  { name: 'VOGUE', subtitle: 'Cultural Edit' },
  { name: 'WIRED', subtitle: 'Product Pick' },
  { name: 'ELLE', subtitle: 'Literary Guild' },
  { name: "Harper's BAZAAR", subtitle: 'Essential List' },
];

/** where cover k of n sits in a reader's little stack: fanned out from the middle, the outer ones turned out */
const fan = (k: number, n: number) => {
  const c = k - (n - 1) / 2;
  return { dx: c * 24, dy: Math.abs(c) * 3, tilt: c * 9 };
};

export const CommunitySection: React.FC = () => {
  // Each reader's month's box peeks over the corner of their card, as covers. The first reader on the
  // plan for two holds the Curator's two matches, which float down into the card from that plan in the
  // Pricing section as the page scrolls here (the Catalog flies them, and the card keeps their places
  // empty until they land), and scrolling on, float on down into the FAQ section; the other readers
  // hold some of the other books
  const curator = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const flight = useSyncExternalStore(communityHandoff.subscribe, communityHandoff.get);
  const onward = useSyncExternalStore(faqHandoff.subscribe, faqHandoff.get);
  const picks = curator.ids
    .map((id) => MOCK_BOOKS.find((b) => b.id === id))
    .filter((b): b is Book => b !== undefined);
  const picksPlan = MOCK_PLANS.find((p) => p.bookCount === picks.length);
  const picksReader = MOCK_TESTIMONIALS.find((t) => t.plan === picksPlan?.name);
  // the others from the back of the list, so these readers' boxes differ from the plans' above
  const others = MOCK_BOOKS.filter((b) => !curator.ids.includes(b.id)).reverse();
  const boxes: Record<string, Book[]> = {};
  let used = 0;
  for (const t of MOCK_TESTIMONIALS) {
    if (t === picksReader) {
      boxes[t.id] = picks;
    } else {
      const count = MOCK_PLANS.find((p) => p.name === t.plan)?.bookCount ?? 1;
      boxes[t.id] = others.slice(used, used + count);
      used += count;
    }
  }

  return (
    <section
      id="community"
      className="relative py-24 lg:py-32 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto">
        {/* Press Strip */}
        <div className="pb-14 mb-16 border-b border-[#1d1d1f]/10 flex flex-wrap items-center justify-between gap-8">
          <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">
            As featured in
          </span>
          <div className="flex flex-wrap items-center gap-8 sm:gap-12">
            {PRESS_LOGOS.map((press) => (
              <div key={press.name} className="group">
                <span className="block font-heading font-semibold text-base sm:text-lg text-[#1d1d1f]/75 group-hover:text-[#1d1d1f] transition-colors">
                  {press.name}
                </span>
                <span className="text-[11px] text-[#6e6e73]">{press.subtitle}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-12">
          <div>
            <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">
              Reader Community
            </span>
            <h2 className="premotio-h2 text-[#1d1d1f] mt-2"><ScrollWords text="Loved by 12,000+ readers" /></h2>
          </div>
          <p className="text-sm text-[#6e6e73] max-w-sm">
            Real notes from members unboxing new hardcover reads every month.
          </p>
        </div>

        {/* Testimonial Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {MOCK_TESTIMONIALS.map((t, idx) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.4, delay: idx * 0.08 }}
              className="relative rounded-[20px] bg-white p-7 border border-[#1d1d1f]/10 flex flex-col justify-between"
            >
              {/* The reader's month's box, peeking over the card's corner */}
              {boxes[t.id].length > 0 && (
                <div
                  className="absolute -top-3.5 right-3 lg:right-5 h-11 pointer-events-none"
                  style={{ width: 33 + (boxes[t.id].length - 1) * 24 + 8 }}
                  aria-hidden="true"
                >
                  {boxes[t.id].map((book, k, all) => {
                    const { dx, dy, tilt } = fan(k, all.length);
                    const pick = t === picksReader;
                    return (
                      <img
                        key={book.id}
                        src={book.coverImage}
                        alt=""
                        draggable={false}
                        data-community-cover={pick ? book.id : undefined}
                        data-tilt={tilt}
                        className="absolute left-1/2 top-1/2 w-[33px] h-11 object-cover rounded-[4px] shadow-[0_6px_14px_rgba(0,0,0,0.14)]"
                        style={{
                          transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${tilt}deg)`,
                          opacity: pick && coverAway(flight, onward, book.id) ? 0 : 1,
                        }}
                      />
                    );
                  })}
                </div>
              )}

              <div>
                <div className="flex items-center gap-1 mb-5">
                  {[...Array(t.rating)].map((_, i) => (
                    <Star key={i} className="w-3.5 h-3.5 text-[#1d1d1f] fill-[#1d1d1f]" />
                  ))}
                </div>
                <p className="text-base text-[#1d1d1f] font-medium leading-relaxed mb-6">
                  "{t.quote}"
                </p>
              </div>

              <div className="flex items-center gap-3.5 pt-5 border-t border-[#1d1d1f]/10">
                <div
                  className="w-10 h-10 rounded-full bg-[#1d1d1f] text-[#f5f5f7] flex items-center justify-center text-[13px] font-semibold tracking-tight"
                  aria-hidden="true"
                >
                  {t.name
                    .split(' ')
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join('')}
                </div>
                <div>
                  <h4 className="font-semibold text-sm text-[#1d1d1f]">{t.name}</h4>
                  <p className="text-xs text-[#6e6e73]">
                    {t.role} · {t.plan}
                  </p>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Minimalist Metrics Strip */}
        <div className="mt-10 rounded-[20px] bg-white border border-[#1d1d1f]/10 grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#1d1d1f]/10">
          <div className="p-6 sm:p-8">
            <span className="text-3xl sm:text-4xl font-medium text-[#1d1d1f] tabular-nums">
              450k+
            </span>
            <p className="text-xs text-[#6e6e73] mt-1">Books delivered</p>
          </div>
          <div className="p-6 sm:p-8">
            <span className="text-3xl sm:text-4xl font-medium text-[#1d1d1f] tabular-nums">
              98.4%
            </span>
            <p className="text-xs text-[#6e6e73] mt-1">Retention rate</p>
          </div>
          <div className="p-6 sm:p-8">
            <span className="text-3xl sm:text-4xl font-medium text-[#1d1d1f] tabular-nums">
              45+
            </span>
            <p className="text-xs text-[#6e6e73] mt-1">Countries shipped</p>
          </div>
          <div className="p-6 sm:p-8">
            <span className="text-3xl sm:text-4xl font-medium text-[#1d1d1f] tabular-nums">
              4.9/5
            </span>
            <p className="text-xs text-[#6e6e73] mt-1">Average rating</p>
          </div>
        </div>
      </div>
    </section>
  );
};
