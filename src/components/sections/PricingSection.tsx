import React, { useState, useSyncExternalStore } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { MOCK_PLANS } from '../../api/plans';
import type { SubscriptionPlan } from '../../api/plans';
import { MOCK_BOOKS } from '../../api/books';
import type { Book } from '../../api/books';
import { ScrollWords } from '../ui/ScrollWords';
import { Button } from '../ui/Button';
import { communityHandoff, curatorHandoff, pricingHandoff } from './coverHandoffs';

interface PricingSectionProps {
  onSelectPlan: (plan: SubscriptionPlan, cycle: 'monthly' | 'annual') => void;
}

const PLAN_CLAIMS: Record<string, string> = {
  plan_1_book: 'Just try it',
  plan_2_books: 'Most loved',
  plan_3_books: 'Remove the limits',
};

/** where cover k of n sits in a plan's tray: fanned out from the middle, the outer ones turned out */
const fan = (k: number, n: number) => {
  const c = k - (n - 1) / 2;
  return { dx: c * 42, dy: Math.abs(c) * 4, tilt: c * 8 };
};

export const PricingSection: React.FC<PricingSectionProps> = ({ onSelectPlan }) => {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');

  // Each plan shows its month's box as that many covers in a tray. The plan for two holds the
  // Curator's two matches, which float down into it from the Catalog as the page scrolls here (the
  // Catalog flies them, and this tray keeps their places empty until they land), and scrolling on,
  // float on down to a reader on this plan in the Community section; the other plans hold some of
  // the other books
  const curator = useSyncExternalStore(curatorHandoff.subscribe, curatorHandoff.get);
  const flight = useSyncExternalStore(pricingHandoff.subscribe, pricingHandoff.get);
  const onward = useSyncExternalStore(communityHandoff.subscribe, communityHandoff.get);
  const picks = curator.ids
    .map((id) => MOCK_BOOKS.find((b) => b.id === id))
    .filter((b): b is Book => b !== undefined);
  const picksPlan = MOCK_PLANS.find((p) => p.bookCount === picks.length);
  const others = MOCK_BOOKS.filter((b) => !curator.ids.includes(b.id));
  const boxes: Record<string, Book[]> = {};
  let used = 0;
  for (const plan of MOCK_PLANS) {
    if (plan === picksPlan) {
      boxes[plan.id] = picks;
    } else {
      boxes[plan.id] = others.slice(used, used + plan.bookCount);
      used += plan.bookCount;
    }
  }
  const coverAway = (id: string) =>
    flight.on &&
    flight.ids.includes(id) &&
    (!flight.landed || (onward.on && onward.started && onward.ids.includes(id)));

  return (
    <section
      id="pricing"
      className="relative py-24 lg:py-32 px-4 sm:px-8 lg:px-16 bg-[#f5f5f7] border-t border-[#1d1d1f]/10"
    >
      <div className="max-w-[90rem] mx-auto">
        {/* Centered Giant Editorial Header */}
        <div className="text-center max-w-4xl mx-auto mb-12 space-y-5">
          <h2 className="premotio-h1 text-[#1d1d1f]">
            <ScrollWords text="Pick your monthly box rhythm" />
          </h2>
          <p className="text-base text-[#6e6e73] font-medium max-w-xl mx-auto">
            Switch plans, pause a month, or cancel anytime with zero hidden fees.
          </p>

          {/* Monthly vs Annual Pill Switch */}
          <div className="pt-4 inline-flex items-center p-1 rounded-full bg-white border border-[#1d1d1f]/12 shadow-[0_2px_10px_rgba(0,0,0,0.03)]">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`h-9 px-5 rounded-full text-[13px] font-medium transition-all cursor-pointer ${
                billingCycle === 'monthly'
                  ? 'bg-[#1d1d1f] text-white'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={`h-9 px-5 rounded-full text-[13px] font-medium transition-all inline-flex items-center gap-2 cursor-pointer ${
                billingCycle === 'annual'
                  ? 'bg-[#1d1d1f] text-white'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <span>Yearly</span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                  billingCycle === 'annual'
                    ? 'bg-white text-[#1d1d1f]'
                    : 'bg-[#1d1d1f] text-white'
                }`}
              >
                -15%
              </span>
            </button>
          </div>
        </div>

        {/* 3 White Pricing Cards matching Premotio's tabular pricing grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 max-w-6xl mx-auto items-stretch">
          {MOCK_PLANS.map((plan) => {
            const displayPrice =
              billingCycle === 'annual' ? plan.annualPriceMonthly : plan.monthlyPrice;
            const claim = PLAN_CLAIMS[plan.id] || plan.name;

            return (
              <div
                key={plan.id}
                className={`rounded-[20px] bg-white p-7 sm:p-8 flex flex-col justify-between transition-all duration-300 ${
                  plan.isPopular
                    ? 'border border-[#1d1d1f] shadow-[0_18px_40px_rgba(29,29,31,0.08)]'
                    : 'border border-[#1d1d1f]/10 hover:border-[#1d1d1f]/30'
                }`}
              >
                <div>
                  {/* The month's box: its covers fanned out in a tray */}
                  <div className="relative h-[104px] rounded-[14px] bg-[#f5f5f7] mb-6" aria-hidden="true">
                    {boxes[plan.id].map((book, k, all) => {
                      const { dx, dy, tilt } = fan(k, all.length);
                      const pick = plan === picksPlan;
                      return (
                        <img
                          key={book.id}
                          src={book.coverImage}
                          alt=""
                          draggable={false}
                          data-pricing-cover={pick ? book.id : undefined}
                          data-tilt={tilt}
                          className="absolute left-1/2 top-1/2 w-[54px] h-[72px] object-cover rounded-[6px] shadow-[0_8px_18px_rgba(0,0,0,0.12)]"
                          style={{
                            transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) rotate(${tilt}deg)`,
                            opacity: pick && coverAway(book.id) ? 0 : 1,
                          }}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between mb-6">
                    <span className="text-sm font-semibold text-[#1d1d1f]">{plan.name}</span>
                    <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-[#f0f0f2] text-[#6e6e73]">
                      {plan.bookCount} {plan.bookCount === 1 ? 'book' : 'books'}/mo
                    </span>
                  </div>

                  {/* Giant Tabular Price */}
                  <div className="flex items-baseline gap-2 mb-3">
                    <span className="text-[4rem] sm:text-[4.5rem] font-medium leading-none tracking-[-0.03em] text-[#1d1d1f] tabular-nums">
                      ${displayPrice}
                    </span>
                    <span className="text-sm text-[#6e6e73] font-medium">/ month</span>
                  </div>

                  {billingCycle === 'annual' ? (
                    <p className="text-xs text-[#6e6e73] mb-6 tabular-nums">
                      ${displayPrice * 12} billed annually · {plan.shippingInfo}
                    </p>
                  ) : (
                    <p className="text-xs text-[#6e6e73] mb-6">{plan.shippingInfo}</p>
                  )}

                  <h3 className="premotio-h2 text-[#1d1d1f] mb-6">{claim}</h3>

                  {/* 44px Hairline-Separated Feature Rows */}
                  <ul className="mb-8">
                    {plan.features.map((feature, i) => (
                      <li
                        key={i}
                        className="min-h-[44px] py-2.5 border-t border-[#1d1d1f]/10 flex items-center gap-3 text-sm text-[#1d1d1f]/85 font-medium"
                      >
                        <Check className="w-4 h-4 text-[#1d1d1f] shrink-0" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  variant={plan.isPopular ? 'primary' : 'outline'}
                  size="lg"
                  fullWidth
                  onClick={() => onSelectPlan(plan, billingCycle)}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  {plan.isPopular ? `Go ${plan.name}` : `Choose ${plan.name}`}
                </Button>
              </div>
            );
          })}
        </div>

        <p className="text-center text-xs text-[#6e6e73] mt-8">
          100% Happiness Guarantee — swap any already-read title within 14 days ·{' '}
          <a href="#faq" className="underline text-[#1d1d1f]">
            Read FAQ
          </a>
        </p>
      </div>
    </section>
  );
};
