export interface FAQItem {
  id: string;
  question: string;
  answer: string;
  category: 'Billing' | 'Shipping' | 'Books' | 'Account';
}

export const FAQ_DATA: FAQItem[] = [
  {
    id: 'faq-1',
    question: 'How does billing work?',
    answer: 'We bill on the 1st of every month for your upcoming box. If you choose an Annual subscription, you pay once per year upfront and save 15% on every box.',
    category: 'Billing',
  },
  {
    id: 'faq-2',
    question: 'Can I skip a month or pause my subscription?',
    answer: 'Absolutely! You can pause your subscription for 1, 2, or 3 months anytime directly from your dashboard with zero penalty or hidden fees.',
    category: 'Account',
  },
  {
    id: 'faq-3',
    question: 'Where do you ship and what are the delivery times?',
    answer: 'We ship worldwide! Boxes are dispatched on the 5th of each month. Standard shipping takes 3–5 business days locally, and 7–10 days internationally with real-time tracking.',
    category: 'Shipping',
  },
  {
    id: 'faq-4',
    question: 'How do I return a book if I already read it?',
    answer: 'If you receive a book you have already read or owned, notify our support team within 14 days and we will send a free replacement credit or replacement hardcover in your next box.',
    category: 'Books',
  },
  {
    id: 'faq-5',
    question: 'Can I customize the genres in my box?',
    answer: 'Yes! Every month on the 20th, we unlock our monthly curation list. You can choose up to 3 titles from our spotlight selections or let our literary algorithms surprise you based on your taste profile.',
    category: 'Books',
  },
  {
    id: 'faq-6',
    question: 'Can I gift a OpenShelves subscription?',
    answer: 'Yes! You can purchase 3, 6, or 12-month gift subscriptions complete with a personalized digital note or custom gift box delivered to their doorstep.',
    category: 'Billing',
  },
];
