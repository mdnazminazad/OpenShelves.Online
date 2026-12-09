import type { PublicBook } from '../library/types';

/** Homepage content as stored by the API (mirrors server/src/lib/homepage.ts, which validates every save) */
export type Tone = 'dark' | 'light' | 'accent';
export type FeaturedMode = 'featured' | 'manual' | 'newest' | 'most_viewed' | 'top_rated' | 'category';

export interface SectionState {
  visible: boolean;
  fields: Record<string, string>;
}
export interface Announcement {
  enabled: boolean;
  text: string;
  linkLabel: string;
  linkUrl: string;
  tone: Tone;
  dismissible: boolean;
}
export interface FeaturedConfig {
  mode: FeaturedMode;
  ids: string[];
  categorySlug: string | null;
  limit: number;
}
export interface Testimonial {
  id: string;
  enabled: boolean;
  quote: string;
  name: string;
  role: string;
  rating: number;
  plan: string;
}
export interface FaqEntry {
  id: string;
  enabled: boolean;
  question: string;
  answer: string;
}
export interface Banner {
  id: string;
  enabled: boolean;
  title: string;
  text: string;
  buttonLabel: string;
  buttonUrl: string;
  tone: Tone;
  imageSrc: string | null;
}
export interface PromoCard {
  id: string;
  enabled: boolean;
  title: string;
  text: string;
  emoji: string | null;
  imageSrc: string | null;
  buttonLabel: string;
  buttonUrl: string;
  tone: Tone;
}

/** what is saved: every part optional, so an empty document means the shipped design */
export interface StoredHomepage {
  schemaVersion: 1;
  announcement?: Announcement;
  sections?: Record<string, SectionState>;
  order?: string[];
  featured?: FeaturedConfig;
  testimonials?: Testimonial[];
  faq?: FaqEntry[];
  banners?: Banner[];
  promos?: PromoCard[];
}

/** the complete content the page renders: stored values on top of the shipped defaults */
export interface HomepageContent {
  announcement: Announcement;
  sections: Record<string, SectionState>;
  order: string[];
  featured: FeaturedConfig;
  testimonials: Testimonial[];
  faq: FaqEntry[];
  banners: Banner[];
  promos: PromoCard[];
}

export interface HomepagePayload {
  content: StoredHomepage;
  featuredBooks: PublicBook[];
}
