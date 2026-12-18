export type BookStatus = 'published' | 'coming_soon';
export type Availability = 'available' | 'out_of_stock' | 'preorder' | 'coming_soon' | 'unavailable';

/** A book as the public site sees it. The admin's preview returns the very same shape. */
export interface PublicBook {
  id: string;
  slug: string;
  title: string;
  shortDescription: string | null;
  description: string | null;
  authors: Array<{ name: string; slug: string | null }>;
  category: { name: string; slug: string; parent?: { name: string; slug: string } | null } | null;
  tags: Array<{ name: string; slug: string }>;
  language: string;
  publisher: string | null;
  publishedYear: number | null;
  isbn: string | null;
  pages: number | null;
  readingLevel: 'beginner' | 'intermediate' | 'advanced' | null;
  formats: Array<'physical' | 'ebook' | 'audiobook'>;
  price: number | null;
  currency: string;
  availability: Availability;
  status: BookStatus;
  featured: boolean;
  rating: number | null;
  coverUrl: string | null;
  thumbUrl: string | null;
  links: Array<{ kind: 'buy' | 'read' | 'listen' | 'other'; label: string; url: string }>;
  files: Array<{ id: string; kind: 'pdf' | 'audio'; label: string; url: string }>;
  metaTitle: string | null;
  metaDescription: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Listing {
  items: PublicBook[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
  context: { type: 'category' | 'tag' | 'author'; name: string; slug: string; description: string | null } | null;
}

export interface Facet {
  name: string;
  slug: string;
  books: number;
}
