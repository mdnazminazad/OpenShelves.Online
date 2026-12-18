import type { Confidence, Paged } from './api';

export type ComicStatus = 'draft' | 'published' | 'archived';
export type ComicAccess = 'public' | 'registered' | 'private';
export type CreditRole = 'writer' | 'artist' | 'penciler' | 'inker' | 'colorist' | 'letterer' | 'cover_artist';
export type UploadStatus = 'queued' | 'reading' | 'building_pages' | 'generating_cover' | 'ready' | 'failed';
export type LicenseType = 'owned' | 'permission' | 'public_domain' | 'creative_commons' | 'licensed' | 'other';

export const CREDIT_ROLES: Array<[CreditRole, string]> = [
  ['writer', 'Writer(s)'],
  ['artist', 'Artist(s)'],
  ['penciler', 'Penciler(s)'],
  ['inker', 'Inker(s)'],
  ['colorist', 'Colorist(s)'],
  ['letterer', 'Letterer(s)'],
  ['cover_artist', 'Cover artist(s)'],
];

export const LICENSE_LABEL: Record<LicenseType, string> = {
  owned: 'I own the rights',
  permission: 'I have the rights holder’s written permission',
  public_domain: 'Public domain',
  creative_commons: 'Creative Commons licence',
  licensed: 'Licensed from a publisher',
  other: 'Other (explain in the notes)',
};

export interface FieldMeta {
  source: string;
  confidence: Confidence;
  note?: string;
}

export interface ComicUpload {
  id: string;
  comicId: string | null;
  status: UploadStatus;
  format: 'pdf' | 'cbz' | 'cbr' | 'zip';
  originalName: string;
  bytes: number;
  pageCount: number | null;
  pagesDone: number;
  error: string | null;
  hasSource: boolean;
  createdAt: string;
  finishedAt: string | null;
}

export interface UploadRow extends ComicUpload {
  comicTitle: string | null;
  comicStatus: ComicStatus | null;
  comicDeleted: boolean;
  needsReviewCount: number;
}

export interface ComicRow {
  id: string;
  title: string;
  slug: string;
  status: ComicStatus;
  access: ComicAccess;
  featured: boolean;
  series: string | null;
  issueNumber: string | null;
  pageCount: number;
  coverThumbUrl: string | null;
  needsReview: string[];
  deletedAt: string | null;
  updatedAt: string;
  createdAt: string;
  source: ComicUpload | null;
}

export interface ComicList extends Paged<ComicRow> {
  counts: { all: number; draft: number; published: number; archived: number; needs_review: number; trash: number };
  series: Array<{ id: string; name: string }>;
  limits: { maxMb: number; maxPages: number; maxFiles: number; extensions: string[]; ocr: boolean };
}

export interface ComicPageItem {
  id: string;
  pageNo: number;
  width: number;
  height: number;
  spread: boolean;
  thumbUrl: string;
  stdUrl: string;
}

export interface ComicStats {
  views: number;
  readers: number;
  completed: number;
  completionRate: number;
  avgPagesRead: number;
  pageCount: number;
}

export interface ComicDetail {
  id: string;
  title: string;
  slug: string;
  seriesName: string | null;
  issueNumber: string | null;
  volume: string | null;
  storyArc: string | null;
  publisher: string | null;
  publishedYear: number | null;
  publishedMonth: number | null;
  genre: string | null;
  categoryId: string | null;
  tags: string[];
  language: string;
  ageRating: string | null;
  synopsis: string | null;
  characters: string[];
  pageCount: number;
  status: ComicStatus;
  featured: boolean;
  readingDirection: 'ltr' | 'rtl';
  readingMode: 'single' | 'spread';
  access: ComicAccess;
  watermark: boolean;
  allowDownload: boolean;
  copyrightHolder: string | null;
  licenseType: LicenseType | null;
  licenseNotes: string | null;
  licenseExpires: string | null;
  rightsConfirmed: boolean;
  metaTitle: string | null;
  metaDescription: string | null;
  credits: Record<CreditRole, string[]>;
  coverUrl: string | null;
  coverThumbUrl: string | null;
  fieldMeta: Record<string, FieldMeta>;
  needsReview: string[];
  deletedAt: string | null;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  pages: ComicPageItem[];
  source: ComicUpload | null;
  extraction: { warnings?: string[]; sources?: string[]; cover?: { source: string; reason: string } } | null;
  stats: ComicStats;
}

export const UPLOAD_LABEL: Record<UploadStatus | 'uploading', string> = {
  uploading: 'Uploading',
  queued: 'Queued',
  reading: 'Reading the file',
  building_pages: 'Building pages',
  generating_cover: 'Making the cover',
  ready: 'Ready for review',
  failed: 'Failed',
};
export const uploadBusy = (s: UploadStatus) => s !== 'ready' && s !== 'failed';

export const FIELD_LABEL: Record<string, string> = {
  title: 'Title',
  series: 'Series',
  issueNumber: 'Issue number',
  volume: 'Volume',
  storyArc: 'Story arc',
  publisher: 'Publisher',
  publishedYear: 'Publication year',
  publishedMonth: 'Publication month',
  genre: 'Genre',
  tags: 'Tags',
  language: 'Language',
  ageRating: 'Age rating',
  synopsis: 'Synopsis',
  characters: 'Characters',
  readingDirection: 'Reading direction',
  pageCount: 'Page count',
  cover: 'Cover',
  rights: 'Copyright and licence',
  writer: 'Writer(s)',
  artist: 'Artist(s)',
  penciler: 'Penciler(s)',
  inker: 'Inker(s)',
  colorist: 'Colorist(s)',
  letterer: 'Letterer(s)',
  cover_artist: 'Cover artist(s)',
};

export const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
