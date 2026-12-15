/**
 * Subscription Plans API Stubs
 * 
 * Replace with real Node.js + MySQL API calls (e.g. SELECT * FROM plans WHERE active = 1).
 */

export interface SubscriptionPlan {
  id: string;
  name: string;
  bookCount: number;
  monthlyPrice: number;
  annualPriceMonthly: number; // Discounted monthly rate when billed annually
  description: string;
  shippingInfo: string;
  features: string[];
  isPopular?: boolean;
  badge?: string;
}

export const MOCK_PLANS: SubscriptionPlan[] = [
  {
    id: 'plan_1_book',
    name: 'Solitary Reader',
    bookCount: 1,
    monthlyPrice: 18,
    annualPriceMonthly: 15,
    description: 'Perfect for steady readers looking for one exceptional book each month.',
    shippingInfo: 'Free standard shipping in North America & EU',
    features: [
      '1 Curated Hardcover / Month',
      'Exclusive Bookmark & Author Note',
      'Access to Digital Reading Lounge',
      'Pause or Cancel Anytime',
    ],
  },
  {
    id: 'plan_2_books',
    name: 'Bibliophile Pair',
    bookCount: 2,
    monthlyPrice: 32,
    annualPriceMonthly: 27,
    description: 'Our most loved tier. Double the stories, double the discussions.',
    shippingInfo: 'Free priority shipping worldwide',
    features: [
      '2 Curated Hardcovers / Month',
      'Exclusive OpenShelves Tote Bag',
      'Author Q&A Live Session Invites',
      '15% Store Discount on Past Boxes',
      'Pause or Cancel Anytime',
    ],
    isPopular: true,
    badge: 'Most Popular',
  },
  {
    id: 'plan_3_books',
    name: 'Literary Feast',
    bookCount: 3,
    monthlyPrice: 44,
    annualPriceMonthly: 37,
    description: 'For voracious readers who want complete monthly library variety.',
    shippingInfo: 'Free express courier shipping with tracking',
    features: [
      '3 Curated Hardcovers / Month',
      'Limited First Edition Prints when available',
      'VIP Reader Concierge Service',
      'Free Monthly Mystery Bonus Book',
      'Pause or Cancel Anytime',
    ],
  },
];

// Replace with real Node.js + MySQL API calls
export async function getPlans(): Promise<SubscriptionPlan[]> {
  console.log('[API Stub] Plans: Fetching all active plans');
  await new Promise((resolve) => setTimeout(resolve, 300));
  return MOCK_PLANS;
}

// Replace with real Node.js + MySQL API calls
export async function getPlanById(planId: string): Promise<SubscriptionPlan | undefined> {
  console.log('[API Stub] Plans: Fetching plan by ID', planId);
  await new Promise((resolve) => setTimeout(resolve, 200));
  return MOCK_PLANS.find((p) => p.id === planId);
}
