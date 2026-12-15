import type { Announcement, FaqEntry, FeaturedConfig, PromoCard, Testimonial } from './types';

/**
 * Everything on the home page an admin can edit, and the text the site shipped with.
 * The page renders these defaults until something is published, so the design stays exactly as it
 * was until you change it. `fields` are text slots: the key is what the section's component asks for.
 */
export type FieldKind = 'text' | 'textarea' | 'url';
export interface FieldDef {
  key: string;
  label: string;
  default: string;
  kind?: FieldKind;
  hint?: string;
}
export interface SectionDef {
  id: string;
  label: string;
  description: string;
  /** can be moved and hidden (the hero and footer are fixed) */
  movable: boolean;
  /** the anchor the navigation bar links to, if any */
  anchor?: string;
  fields: FieldDef[];
}

const t = (key: string, label: string, def: string, kind: FieldKind = 'text', hint?: string): FieldDef => ({ key, label, default: def, kind, hint });
const steps = (items: Array<[string, string]>) => items.flatMap(([title, body], i) => [t(`step${i + 1}Title`, `Step ${i + 1} title`, title), t(`step${i + 1}Body`, `Step ${i + 1} text`, body, 'textarea')]);

export const SECTIONS: SectionDef[] = [
  {
    id: 'hero',
    label: 'Hero',
    description: 'The opening screen: headline, supporting lines and the main button. The floating covers are under Homepage visuals.',
    movable: false,
    fields: [
      t('heading1', 'Heading, left', 'Stories curated'),
      t('heading2a', 'Heading, right (first line)', 'Now unbox'),
      t('heading2b', 'Heading, right (animated word)', 'yours'),
      t('line1', 'Supporting line 1', 'OpenShelves turns your reading taste into monthly hardcover boxes — without endless browsing.', 'textarea'),
      t('line2', 'Supporting line 2', 'Pick your genres. Choose up to 3 titles. Delivered straight to your door.', 'textarea'),
      t('line3', 'Supporting line 3', 'No commitment required'),
      t('ctaLabel', 'Button text', 'Start your box'),
      t('ctaUrl', 'Button link', '', 'url', 'Leave empty to open the “start your box” sign-up, as now. Or enter a link such as /library, #pricing or https://…'),
    ],
  },
  {
    id: 'shelf',
    label: 'Shelf story',
    description: 'The scroll story that starts the page: a headline, four steps and a closing line.',
    movable: true,
    fields: [t('line', 'Headline', 'Skip the feed. Find the (right) book.'), ...steps([
      ['Tell us your taste', 'Pick genres, moods and a few favourites. Two minutes, no account needed.'],
      ['Inspect every edition', 'Turn each hardcover over before it ships. Spine, paper, print — all of it.'],
      ['Choose the wrap', 'Ink, paper, lilac or coral around the box. Tap a swatch to try one.'],
      ['Stack your box', 'Three books a month, packed in one tidy stack and sent to your door.'],
    ]), t('closeA', 'Closing line', 'Start from a finished shelf'), t('closeB', 'Closing line, second part', 'then make it yours')],
  },
  {
    id: 'library',
    label: 'Library showcase',
    description: 'The wall of covers with a statement and two buttons.',
    movable: true,
    anchor: 'library',
    fields: [
      t('title', 'Title', 'Open at chapter one'),
      t('body1', 'First paragraph', 'Skip the algorithm rabbit holes and generic bestseller shelves.', 'textarea'),
      t('body2', 'Second paragraph', 'Explore our curated monthly library and inspect every hardcover edition before it ships.', 'textarea'),
      t('primaryLabel', 'First button text', 'Explore catalog'),
      t('primaryUrl', 'First button link', '#catalog', 'url'),
      t('secondaryLabel', 'Second button text', 'Take taste quiz'),
    ],
  },
  {
    id: 'formations',
    label: 'Genre formations',
    description: 'Genres that arrange the covers into shapes as you scroll.',
    movable: true,
    anchor: 'formations',
    fields: [t('eyebrow', 'Small heading', 'Curated Formations'), t('hint', 'Hint', 'Click any genre label or scroll to preview formations'), t('linkLabel', 'Link text', 'View all 8 picks →'), t('linkUrl', 'Link', '#catalog', 'url')],
  },
  {
    id: 'how',
    label: 'How it works',
    description: 'The open-book story with four steps.',
    movable: true,
    anchor: 'how-it-works',
    fields: [t('eyebrow', 'Small heading', 'How OpenShelves works'), t('title', 'Title', 'From taste profile to doorstep unboxing.'), ...steps([
      ['Take the taste quiz', 'Pick your favorite literary moods, pacing, and genres in 60 seconds so our editorial curation matches your bookshelf.'],
      ['Swap & pick titles', 'Drag through our monthly spotlight editions and lock up to 3 hardcover reads for your box — or choose surprise staff picks.'],
      ['Choose box finish', 'Select your collector edition sleeve finish and optional gift note directly before dispatch.'],
      ['Ships every 5th', 'Tracked express delivery worldwide on the 5th of every month, plus live author Q&As inside the reading lounge.'],
    ])],
  },
  {
    id: 'inspect',
    label: 'Inspect every edition',
    description: 'The dark panel where covers can be inspected up close.',
    movable: true,
    fields: [t('title1', 'Title', 'Inspect'), t('title2', 'Title, second part', 'every edition'), t('subtitle', 'Subtitle', 'Preview hardcover depth, foil accents, and spread styling with live HUD controls.', 'textarea')],
  },
  {
    id: 'curator',
    label: 'Curator',
    description: 'The “Smart Match” prompt section.',
    movable: true,
    anchor: 'curator',
    fields: [t('titlePrefix', 'Title, first part', 'Curate with your taste via'), t('titleSuffix', 'Title, second part', 'Smart Match'), t('pill1', 'Badge 1', 'Taste Match'), t('pill2', 'Badge 2', 'Editorial Board'), t('pill3', 'Badge 3', 'First Editions')],
  },
  {
    id: 'catalog',
    label: 'Catalog',
    description: 'The grid of monthly spotlight editions.',
    movable: true,
    anchor: 'catalog',
    fields: [t('eyebrow', 'Small heading', 'Monthly Spotlight'), t('title', 'Title', 'Explore curated editions'), t('subtitle', 'Subtitle', 'Handpicked hardcover titles by our editorial board. Click any cover for full details or add directly to your box.', 'textarea')],
  },
  {
    id: 'featured',
    label: 'Featured books',
    description: 'A row of books from your library, chosen by hand or by a rule. Shows nothing until the library has books to show.',
    movable: true,
    anchor: 'featured',
    fields: [t('eyebrow', 'Small heading', 'From the library'), t('title', 'Title', 'Fresh on the shelves'), t('subtitle', 'Subtitle', 'Handpicked titles you can read about, sample and add to your monthly box.', 'textarea'), t('buttonLabel', 'Button text', 'Browse the whole library'), t('buttonUrl', 'Button link', '/library', 'url')],
  },
  {
    id: 'promos',
    label: 'Promotional cards',
    description: 'Cards for offers, gifts or news. Shows nothing until you add a card.',
    movable: true,
    anchor: 'offers',
    fields: [t('eyebrow', 'Small heading', 'Good to know'), t('title', 'Title', 'Offers and news'), t('subtitle', 'Subtitle', '', 'textarea')],
  },
  {
    id: 'pricing',
    label: 'Pricing',
    description: 'The plans. (Plan names and prices are part of the subscription system, not edited here.)',
    movable: true,
    anchor: 'pricing',
    fields: [t('title', 'Title', 'Pick your monthly box rhythm'), t('subtitle', 'Subtitle', 'Switch plans, pause a month, or cancel anytime with zero hidden fees.', 'textarea')],
  },
  {
    id: 'community',
    label: 'Reader community',
    description: 'Testimonials from readers. Edit the quotes under Testimonials.',
    movable: true,
    anchor: 'community',
    fields: [t('eyebrow', 'Small heading', 'Reader Community'), t('title', 'Title', 'Loved by 12,000+ readers'), t('subtitle', 'Subtitle', 'Real notes from members unboxing new hardcover reads every month.', 'textarea')],
  },
  {
    id: 'faq',
    label: 'FAQ',
    description: 'Questions and answers. Edit them under FAQ questions.',
    movable: true,
    anchor: 'faq',
    fields: [
      t('eyebrow', 'Small heading', 'FAQ'),
      t('title', 'Title', 'Clear answers before you start.'),
      t('subtitle', 'Subtitle', 'Everything about billing cycles, monthly book swaps, and international tracked delivery.', 'textarea'),
      t('buttonLabel', 'Button text', 'Contact support'),
      t('buttonUrl', 'Button link', 'mailto:support@openshelves.online', 'url'),
    ],
  },
  {
    id: 'sendoff',
    label: 'Closing call to action',
    description: 'The finale: plan chips, the black box of covers and the closing headline.',
    movable: true,
    anchor: 'contact',
    fields: [
      t('leftTitle1', 'Opening title', 'Pick it once.'),
      t('leftTitle2', 'Opening title, second line', '→ Get it monthly'),
      t('note1', 'Note 1', 'Built for real shelves — nightstands, commutes, long weekends.', 'textarea'),
      t('note2', 'Note 2', 'Hardcover or paperback, wrapped and shipped in one box.', 'textarea'),
      t('closeTitle1', 'Closing headline', 'Put your taste in.'),
      t('closeTitle2', 'Closing headline, second line', 'See what arrives (next)'),
      t('closeText', 'Closing text', 'No signup upfront. Choose your genres and first titles in 60 seconds.', 'textarea'),
      t('primaryLabel', 'First button text', 'Start your box'),
      t('secondaryLabel', 'Second button text', 'Explore catalog'),
      t('secondaryUrl', 'Second button link', '#catalog', 'url'),
    ],
  },
  {
    id: 'footer',
    label: 'Footer',
    description: 'The black footer.',
    movable: false,
    fields: [t('claim', 'Statement', 'Stories ready before you are'), t('email', 'Contact email', 'support@openshelves.online')],
  },
];

export const SECTION_BY_ID = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));

/** the order the page ships in (the hero comes first and the footer last, always) */
export const DEFAULT_ORDER = SECTIONS.filter((s) => s.movable).map((s) => s.id);

export const DEFAULT_ANNOUNCEMENT: Announcement = { enabled: false, text: '', linkLabel: '', linkUrl: '', tone: 'dark', dismissible: true };

export const DEFAULT_FEATURED: FeaturedConfig = { mode: 'newest', ids: [], categorySlug: null, limit: 6 };

export const DEFAULT_TESTIMONIALS: Testimonial[] = [
  { id: 't-1', enabled: true, name: 'Sophia Martinez', role: 'Architect & Avid Reader', quote: 'OpenShelves restored my love for physical books. Opening that crisp hardcover box every month feels effortless.', rating: 5, plan: 'Bibliophile Pair' },
  { id: 't-2', enabled: true, name: 'David Chen', role: 'Software Engineer', quote: 'The genre taste matching is remarkably accurate. I discovered three new favorite authors in four months.', rating: 5, plan: 'Literary Feast' },
  { id: 't-3', enabled: true, name: 'Amara Okafor', role: 'Creative Director', quote: 'The live author Q&A sessions inside the digital lounge are worth the membership all by themselves.', rating: 5, plan: 'Bibliophile Pair' },
];

export const DEFAULT_FAQ: FaqEntry[] = [
  { id: 'faq-1', enabled: true, question: 'How does billing work?', answer: 'We bill on the 1st of every month for your upcoming box. If you choose an Annual subscription, you pay once per year upfront and save 15% on every box.' },
  { id: 'faq-2', enabled: true, question: 'Can I skip a month or pause my subscription?', answer: 'Absolutely! You can pause your subscription for 1, 2, or 3 months anytime directly from your dashboard with zero penalty or hidden fees.' },
  { id: 'faq-3', enabled: true, question: 'Where do you ship and what are the delivery times?', answer: 'We ship worldwide! Boxes are dispatched on the 5th of each month. Standard shipping takes 3–5 business days locally, and 7–10 days internationally with real-time tracking.' },
  { id: 'faq-4', enabled: true, question: 'How do I return a book if I already read it?', answer: 'If you receive a book you have already read or owned, notify our support team within 14 days and we will send a free replacement credit or replacement hardcover in your next box.' },
  { id: 'faq-5', enabled: true, question: 'Can I customize the genres in my box?', answer: 'Yes! Every month on the 20th, we unlock our monthly curation list. You can choose up to 3 titles from our spotlight selections or let our literary algorithms surprise you based on your taste profile.' },
  { id: 'faq-6', enabled: true, question: 'Can I gift a OpenShelves subscription?', answer: 'Yes! You can purchase 3, 6, or 12-month gift subscriptions complete with a personalized digital note or custom gift box delivered to their doorstep.' },
];

export const DEFAULT_PROMO: Omit<PromoCard, 'id'> = { enabled: true, title: 'Give a year of stories', text: 'Gift subscriptions come with a handwritten note and a wrapped box.', emoji: '🎁', imageSrc: null, buttonLabel: 'Learn more', buttonUrl: '#pricing', tone: 'light' };
