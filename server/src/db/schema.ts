import { randomUUID } from 'node:crypto';
import {
  bigint,
  boolean,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

export const ROLES = ['super_admin', 'librarian', 'content_editor'] as const;
export type Role = (typeof ROLES)[number];

export const BOOK_STATUSES = ['draft', 'published', 'archived', 'coming_soon'] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

export const READING_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export const FORMATS = ['physical', 'ebook', 'audiobook'] as const;
export const AVAILABILITY = ['available', 'out_of_stock', 'preorder', 'coming_soon', 'unavailable'] as const;
export const LINK_KINDS = ['buy', 'read', 'listen', 'other'] as const;
export const FILE_KINDS = ['pdf', 'audio'] as const;

const id = () => varchar('id', { length: 36 }).primaryKey().$defaultFn(() => randomUUID());
const now = (name: string) => datetime(name, { mode: 'date' }).notNull().$defaultFn(() => new Date());

export const users = mysqlTable(
  'users',
  {
    id: id(),
    email: varchar('email', { length: 255 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    role: mysqlEnum('role', ROLES).notNull().default('content_editor'),
    status: mysqlEnum('status', ['active', 'disabled']).notNull().default('active'),
    failedLogins: int('failed_logins').notNull().default(0),
    lockedUntil: datetime('locked_until', { mode: 'date' }),
    lastLoginAt: datetime('last_login_at', { mode: 'date' }),
    twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
    /** AES-256-GCM encrypted base32 secret (see lib/crypto.ts) */
    twoFactorSecret: text('two_factor_secret'),
    /** counter of the last accepted TOTP step, so a code can't be replayed */
    twoFactorLastStep: bigint('two_factor_last_step', { mode: 'number' }),
    createdAt: now('created_at'),
    updatedAt: datetime('updated_at', { mode: 'date' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (t) => [uniqueIndex('users_email_uq').on(t.email)],
);

export const recoveryCodes = mysqlTable(
  'recovery_codes',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    codeHash: varchar('code_hash', { length: 64 }).notNull(),
    usedAt: datetime('used_at', { mode: 'date' }),
  },
  (t) => [index('recovery_codes_user_idx').on(t.userId)],
);

/** Server-side sessions. The cookie holds a random token; only its SHA-256 is stored here. */
export const sessions = mysqlTable(
  'sessions',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** "pending_2fa" sessions may only complete the second factor */
    stage: mysqlEnum('stage', ['pending_2fa', 'active']).notNull().default('active'),
    csrfToken: varchar('csrf_token', { length: 64 }).notNull(),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 255 }),
    twoFactorAttempts: int('two_factor_attempts').notNull().default(0),
    createdAt: now('created_at'),
    lastSeenAt: now('last_seen_at'),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId), index('sessions_expires_idx').on(t.expiresAt)],
);

export const passwordResets = mysqlTable(
  'password_resets',
  {
    id: id(),
    userId: varchar('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
    usedAt: datetime('used_at', { mode: 'date' }),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('password_resets_token_uq').on(t.tokenHash), index('password_resets_user_idx').on(t.userId)],
);

export const authors = mysqlTable(
  'authors',
  {
    id: id(),
    name: varchar('name', { length: 160 }).notNull(),
    /** URL slug; null only until the first backfill after the migration */
    slug: varchar('slug', { length: 180 }),
    bio: text('bio'),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('authors_name_uq').on(t.name), uniqueIndex('authors_slug_uq').on(t.slug)],
);

export const categories = mysqlTable(
  'categories',
  {
    id: id(),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('categories_name_uq').on(t.name), uniqueIndex('categories_slug_uq').on(t.slug)],
);

export const media = mysqlTable('media', {
  id: id(),
  storageKey: varchar('storage_key', { length: 255 }).notNull(),
  thumbKey: varchar('thumb_key', { length: 255 }).notNull(),
  mime: varchar('mime', { length: 100 }).notNull(),
  bytes: int('bytes').notNull(),
  width: int('width').notNull(),
  height: int('height').notNull(),
  originalName: varchar('original_name', { length: 255 }),
  altText: varchar('alt_text', { length: 255 }),
  uploadedBy: varchar('uploaded_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
  createdAt: now('created_at'),
});

export const books = mysqlTable(
  'books',
  {
    id: id(),
    title: varchar('title', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 280 }).notNull(),
    isbn: varchar('isbn', { length: 20 }),
    /** short text for cards and listings */
    shortDescription: varchar('short_description', { length: 300 }),
    /** long text for the detail page */
    description: text('description'),
    publisher: varchar('publisher', { length: 160 }),
    readingLevel: mysqlEnum('reading_level', READING_LEVELS),
    formats: json('formats').$type<string[]>(),
    price: decimal('price', { precision: 8, scale: 2, mode: 'number' }),
    currency: varchar('currency', { length: 3 }).notNull().default('USD'),
    availability: mysqlEnum('availability', AVAILABILITY).notNull().default('available'),
    metaTitle: varchar('meta_title', { length: 120 }),
    metaDescription: varchar('meta_description', { length: 320 }),
    viewCount: int('view_count').notNull().default(0),
    /** order among featured books (lower first); null when not featured */
    featuredPosition: int('featured_position'),
    deletedAt: datetime('deleted_at', { mode: 'date' }),
    deletedBy: varchar('deleted_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    pages: int('pages'),
    publishedYear: int('published_year'),
    language: varchar('language', { length: 40 }).notNull().default('English'),
    rating: decimal('rating', { precision: 3, scale: 2, mode: 'number' }),
    categoryId: varchar('category_id', { length: 36 }).references(() => categories.id, { onDelete: 'set null' }),
    coverMediaId: varchar('cover_media_id', { length: 36 }).references(() => media.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', BOOK_STATUSES).notNull().default('draft'),
    featured: boolean('featured').notNull().default(false),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    // milliseconds, so books created in the same second (a bulk import) still sort by when they were added
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('books_slug_uq').on(t.slug),
    uniqueIndex('books_isbn_uq').on(t.isbn),
    index('books_status_idx').on(t.status),
    index('books_featured_idx').on(t.featured),
    index('books_category_idx').on(t.categoryId),
    index('books_created_idx').on(t.createdAt),
    index('books_updated_idx').on(t.updatedAt),
    index('books_deleted_idx').on(t.deletedAt),
    index('books_views_idx').on(t.viewCount),
  ],
);

export const bookAuthors = mysqlTable(
  'book_authors',
  {
    bookId: varchar('book_id', { length: 36 }).notNull().references(() => books.id, { onDelete: 'cascade' }),
    authorId: varchar('author_id', { length: 36 }).notNull().references(() => authors.id, { onDelete: 'cascade' }),
    position: int('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.bookId, t.authorId] }), index('book_authors_author_idx').on(t.authorId)],
);

export const activityLog = mysqlTable(
  'activity_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().autoincrement(),
    userId: varchar('user_id', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 60 }).notNull(),
    entityType: varchar('entity_type', { length: 40 }),
    entityId: varchar('entity_id', { length: 36 }),
    summary: varchar('summary', { length: 500 }).notNull(),
    ip: varchar('ip', { length: 64 }),
    createdAt: now('created_at'),
  },
  (t) => [index('activity_created_idx').on(t.createdAt), index('activity_user_idx').on(t.userId), index('activity_entity_idx').on(t.entityType, t.entityId)],
);

export const tags = mysqlTable(
  'tags',
  {
    id: id(),
    name: varchar('name', { length: 60 }).notNull(),
    slug: varchar('slug', { length: 80 }).notNull(),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('tags_name_uq').on(t.name), uniqueIndex('tags_slug_uq').on(t.slug)],
);

export const bookTags = mysqlTable(
  'book_tags',
  {
    bookId: varchar('book_id', { length: 36 }).notNull().references(() => books.id, { onDelete: 'cascade' }),
    tagId: varchar('tag_id', { length: 36 }).notNull().references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.bookId, t.tagId] }), index('book_tags_tag_idx').on(t.tagId)],
);

/** buy / read / listen links to other sites */
export const bookLinks = mysqlTable(
  'book_links',
  {
    id: id(),
    bookId: varchar('book_id', { length: 36 }).notNull().references(() => books.id, { onDelete: 'cascade' }),
    kind: mysqlEnum('kind', LINK_KINDS).notNull().default('other'),
    label: varchar('label', { length: 80 }).notNull(),
    url: varchar('url', { length: 1000 }).notNull(),
    position: int('position').notNull().default(0),
  },
  (t) => [index('book_links_book_idx').on(t.bookId)],
);

/** uploaded sample chapters (PDF) and audio samples */
export const bookFiles = mysqlTable(
  'book_files',
  {
    id: id(),
    bookId: varchar('book_id', { length: 36 }).notNull().references(() => books.id, { onDelete: 'cascade' }),
    kind: mysqlEnum('kind', FILE_KINDS).notNull(),
    label: varchar('label', { length: 120 }).notNull(),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    mime: varchar('mime', { length: 100 }).notNull(),
    bytes: int('bytes').notNull(),
    originalName: varchar('original_name', { length: 255 }),
    position: int('position').notNull().default(0),
    createdAt: now('created_at'),
  },
  (t) => [index('book_files_book_idx').on(t.bookId)],
);

/** small key/value switches the Super Admin can change (for example soft delete) */
export const settings = mysqlTable('settings', {
  key: varchar('key', { length: 60 }).primaryKey(),
  value: json('value').notNull(),
});

/**
 * Homepage visuals. One draft row being edited, plus an append-only history of published and
 * scheduled versions: the live one is the newest whose publish_at has passed.
 */
export const visualVersions = mysqlTable(
  'visual_versions',
  {
    id: id(),
    state: mysqlEnum('state', ['draft', 'published', 'scheduled']).notNull(),
    payload: json('payload').notNull(),
    // milliseconds, so two publishes in the same second still order correctly
    publishAt: datetime('publish_at', { mode: 'date', fsp: 3 }),
    note: varchar('note', { length: 200 }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('visual_versions_state_idx').on(t.state, t.publishAt)],
);

/**
 * Homepage content (texts, section order and visibility, featured books, testimonials, banners…).
 * Same shape as visual_versions: one draft row, plus an append-only history of published and
 * scheduled versions. The live one is the newest whose publish_at has passed.
 */
export const homepageVersions = mysqlTable(
  'homepage_versions',
  {
    id: id(),
    state: mysqlEnum('state', ['draft', 'published', 'scheduled']).notNull(),
    payload: json('payload').notNull(),
    publishAt: datetime('publish_at', { mode: 'date', fsp: 3 }),
    note: varchar('note', { length: 200 }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('homepage_versions_state_idx').on(t.state, t.publishAt)],
);

/** Server errors (5xx and crashes), kept so an admin can find what went wrong without server access */
export const errorLog = mysqlTable(
  'error_log',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().autoincrement(),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
    requestId: varchar('request_id', { length: 40 }),
    method: varchar('method', { length: 10 }),
    route: varchar('route', { length: 200 }),
    statusCode: int('status_code'),
    message: varchar('message', { length: 500 }).notNull(),
    stack: text('stack'),
    userId: varchar('user_id', { length: 36 }),
    ip: varchar('ip', { length: 64 }),
  },
  (t) => [index('error_log_created_idx').on(t.createdAt)],
);

export const DOCUMENT_STATUSES = ['queued', 'extracting', 'analyzing', 'generating_cover', 'ready', 'failed'] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

/**
 * An uploaded book document (PDF) and what was read from it. This table is also the job queue:
 * a worker picks `queued` rows, moves them through the stages, and stores the result here so a
 * draft can be reviewed later. The PDF and its extracted text live in private storage.
 */
export const bookDocuments = mysqlTable(
  'book_documents',
  {
    id: id(),
    bookId: varchar('book_id', { length: 36 }).references(() => books.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', DOCUMENT_STATUSES).notNull().default('queued'),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    pageCount: int('page_count'),
    /** private storage keys; null once the file has been deleted */
    storageKey: varchar('storage_key', { length: 255 }),
    textKey: varchar('text_key', { length: 255 }),
    /** what was detected: each field with its value, where it came from and how sure we are (see lib/documentResult.ts) */
    result: json('result'),
    coverMediaId: varchar('cover_media_id', { length: 36 }).references(() => media.id, { onDelete: 'set null' }),
    error: varchar('error', { length: 500 }),
    attempts: int('attempts').notNull().default(0),
    startedAt: datetime('started_at', { mode: 'date', fsp: 3 }),
    finishedAt: datetime('finished_at', { mode: 'date', fsp: 3 }),
    /** set when a draft book was created from it */
    reviewedAt: datetime('reviewed_at', { mode: 'date', fsp: 3 }),
    sourceDeletedAt: datetime('source_deleted_at', { mode: 'date', fsp: 3 }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('book_documents_status_idx').on(t.status, t.createdAt), index('book_documents_sha_idx').on(t.sha256), index('book_documents_book_idx').on(t.bookId)],
);

// ───────────────────────── Comics (a content type beside books) and reader accounts ─────────────────────────

export const COMIC_STATUSES = ['draft', 'published', 'archived'] as const;
export type ComicStatus = (typeof COMIC_STATUSES)[number];
export const COMIC_ACCESS = ['public', 'registered', 'private'] as const;
export type ComicAccess = (typeof COMIC_ACCESS)[number];
export const READING_DIRECTIONS = ['ltr', 'rtl'] as const;
export const READING_MODES = ['single', 'spread'] as const;
export const CREDIT_ROLES = ['writer', 'artist', 'penciler', 'inker', 'colorist', 'letterer', 'cover_artist'] as const;
export type CreditRole = (typeof CREDIT_ROLES)[number];
export const LICENSE_TYPES = ['owned', 'permission', 'public_domain', 'creative_commons', 'licensed', 'other'] as const;
export const COMIC_UPLOAD_STATUSES = ['queued', 'reading', 'building_pages', 'generating_cover', 'ready', 'failed'] as const;
export type ComicUploadStatus = (typeof COMIC_UPLOAD_STATUSES)[number];

/** Visitors who sign up to read: separate from the staff `users` and with no admin rights at all */
export const readers = mysqlTable(
  'readers',
  {
    id: id(),
    email: varchar('email', { length: 255 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    passwordHash: varchar('password_hash', { length: 255 }).notNull(),
    status: mysqlEnum('status', ['active', 'disabled']).notNull().default('active'),
    failedLogins: int('failed_logins').notNull().default(0),
    lockedUntil: datetime('locked_until', { mode: 'date' }),
    lastLoginAt: datetime('last_login_at', { mode: 'date' }),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('readers_email_uq').on(t.email)],
);

export const readerSessions = mysqlTable(
  'reader_sessions',
  {
    id: varchar('id', { length: 64 }).primaryKey(),
    readerId: varchar('reader_id', { length: 36 }).notNull().references(() => readers.id, { onDelete: 'cascade' }),
    csrfToken: varchar('csrf_token', { length: 64 }).notNull(),
    ip: varchar('ip', { length: 64 }),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: now('created_at'),
    lastSeenAt: now('last_seen_at'),
    expiresAt: datetime('expires_at', { mode: 'date' }).notNull(),
  },
  (t) => [index('reader_sessions_reader_idx').on(t.readerId), index('reader_sessions_expires_idx').on(t.expiresAt)],
);

export const comicSeries = mysqlTable(
  'comic_series',
  {
    id: id(),
    name: varchar('name', { length: 200 }).notNull(),
    slug: varchar('slug', { length: 220 }).notNull(),
    description: text('description'),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('comic_series_name_uq').on(t.name), uniqueIndex('comic_series_slug_uq').on(t.slug)],
);

/** writers, artists and the rest: one row per person */
export const creators = mysqlTable(
  'creators',
  {
    id: id(),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 180 }).notNull(),
    bio: text('bio'),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('creators_name_uq').on(t.name), uniqueIndex('creators_slug_uq').on(t.slug)],
);

export const comics = mysqlTable(
  'comics',
  {
    id: id(),
    title: varchar('title', { length: 255 }).notNull(),
    slug: varchar('slug', { length: 280 }).notNull(),
    seriesId: varchar('series_id', { length: 36 }).references(() => comicSeries.id, { onDelete: 'set null' }),
    /** text, because issues can be "0", "1.5", "Annual 2" */
    issueNumber: varchar('issue_number', { length: 30 }),
    /** the sort key for issueNumber when it is a plain number */
    issueSort: decimal('issue_sort', { precision: 10, scale: 2, mode: 'number' }),
    volume: varchar('volume', { length: 30 }),
    storyArc: varchar('story_arc', { length: 200 }),
    publisher: varchar('publisher', { length: 160 }),
    publishedYear: int('published_year'),
    publishedMonth: int('published_month'),
    genre: varchar('genre', { length: 100 }),
    language: varchar('language', { length: 40 }).notNull().default('English'),
    ageRating: varchar('age_rating', { length: 40 }),
    synopsis: text('synopsis'),
    characters: json('characters').$type<string[]>(),
    pageCount: int('page_count').notNull().default(0),
    coverMediaId: varchar('cover_media_id', { length: 36 }).references(() => media.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', COMIC_STATUSES).notNull().default('draft'),
    featured: boolean('featured').notNull().default(false),
    readingDirection: mysqlEnum('reading_direction', READING_DIRECTIONS).notNull().default('ltr'),
    readingMode: mysqlEnum('reading_mode', READING_MODES).notNull().default('single'),
    access: mysqlEnum('access', COMIC_ACCESS).notNull().default('private'),
    /** stamp each page with the reader's email (or a guest id) */
    watermark: boolean('watermark').notNull().default(false),
    allowDownload: boolean('allow_download').notNull().default(false),
    copyrightHolder: varchar('copyright_holder', { length: 200 }),
    licenseType: mysqlEnum('license_type', LICENSE_TYPES),
    licenseNotes: text('license_notes'),
    licenseExpires: datetime('license_expires', { mode: 'date' }),
    /** the admin confirms they hold the rights; publishing is refused until they do */
    rightsConfirmed: boolean('rights_confirmed').notNull().default(false),
    metaTitle: varchar('meta_title', { length: 120 }),
    metaDescription: varchar('meta_description', { length: 320 }),
    /** what was read from the file for each field: { value-less } { source, confidence, note } — a field leaves this map once an admin edits it */
    fieldMeta: json('field_meta').$type<Record<string, { source: string; confidence: 'high' | 'medium' | 'low'; note?: string }>>(),
    /** fields that could not be detected or are doubtful */
    needsReview: json('needs_review').$type<string[]>(),
    viewCount: int('view_count').notNull().default(0),
    deletedAt: datetime('deleted_at', { mode: 'date' }),
    deletedBy: varchar('deleted_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
    updatedAt: datetime('updated_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('comics_slug_uq').on(t.slug),
    index('comics_status_idx').on(t.status),
    index('comics_series_idx').on(t.seriesId, t.issueSort),
    index('comics_deleted_idx').on(t.deletedAt),
    index('comics_created_idx').on(t.createdAt),
    index('comics_genre_idx').on(t.genre),
  ],
);

export const comicCredits = mysqlTable(
  'comic_credits',
  {
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    creatorId: varchar('creator_id', { length: 36 }).notNull().references(() => creators.id, { onDelete: 'cascade' }),
    role: mysqlEnum('role', CREDIT_ROLES).notNull(),
    position: int('position').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.comicId, t.creatorId, t.role] }), index('comic_credits_creator_idx').on(t.creatorId)],
);

export const comicTags = mysqlTable(
  'comic_tags',
  {
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    tagId: varchar('tag_id', { length: 36 }).notNull().references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.comicId, t.tagId] }), index('comic_tags_tag_idx').on(t.tagId)],
);

/** One row per page, in reading order. The images are private storage keys, served only through the API. */
export const comicPages = mysqlTable(
  'comic_pages',
  {
    id: id(),
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    /** 1-based reading order; stays stable until an admin reorders */
    pageNo: int('page_no').notNull(),
    thumbKey: varchar('thumb_key', { length: 255 }).notNull(),
    stdKey: varchar('std_key', { length: 255 }).notNull(),
    zoomKey: varchar('zoom_key', { length: 255 }).notNull(),
    width: int('width').notNull(),
    height: int('height').notNull(),
    /** a wide page (a double-page spread): shown alone, never paired */
    spread: boolean('spread').notNull().default(false),
    bytes: int('bytes').notNull().default(0),
    originalName: varchar('original_name', { length: 255 }),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('comic_pages_order_uq').on(t.comicId, t.pageNo)],
);

/** an uploaded comic file and what was read from it; also the job queue (see lib/comicQueue.ts) */
export const comicUploads = mysqlTable(
  'comic_uploads',
  {
    id: id(),
    comicId: varchar('comic_id', { length: 36 }).references(() => comics.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', COMIC_UPLOAD_STATUSES).notNull().default('queued'),
    format: mysqlEnum('format', ['pdf', 'cbz', 'cbr', 'zip']).notNull(),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    /** the original archive: private, never served; null once removed */
    storageKey: varchar('storage_key', { length: 255 }),
    pageCount: int('page_count'),
    /** progress while building pages: pages done */
    pagesDone: int('pages_done').notNull().default(0),
    result: json('result'),
    error: varchar('error', { length: 500 }),
    attempts: int('attempts').notNull().default(0),
    startedAt: datetime('started_at', { mode: 'date', fsp: 3 }),
    finishedAt: datetime('finished_at', { mode: 'date', fsp: 3 }),
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, { onDelete: 'set null' }),
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull().$defaultFn(() => new Date()),
  },
  (t) => [index('comic_uploads_status_idx').on(t.status, t.createdAt), index('comic_uploads_sha_idx').on(t.sha256), index('comic_uploads_comic_idx').on(t.comicId)],
);

/** one row per comic and reader (or anonymous visitor): how far they got */
export const comicReads = mysqlTable(
  'comic_reads',
  {
    id: id(),
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    /** a reader id, or a one-way hash of ip and browser for a visitor */
    viewerKey: varchar('viewer_key', { length: 64 }).notNull(),
    maxPage: int('max_page').notNull().default(0),
    completed: boolean('completed').notNull().default(false),
    startedAt: now('started_at'),
    lastAt: now('last_at'),
  },
  (t) => [uniqueIndex('comic_reads_viewer_uq').on(t.comicId, t.viewerKey)],
);

export const readerProgress = mysqlTable(
  'reader_progress',
  {
    readerId: varchar('reader_id', { length: 36 }).notNull().references(() => readers.id, { onDelete: 'cascade' }),
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    page: int('page').notNull().default(1),
    updatedAt: datetime('updated_at', { mode: 'date' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (t) => [primaryKey({ columns: [t.readerId, t.comicId] })],
);

export const readerBookmarks = mysqlTable(
  'reader_bookmarks',
  {
    readerId: varchar('reader_id', { length: 36 }).notNull().references(() => readers.id, { onDelete: 'cascade' }),
    comicId: varchar('comic_id', { length: 36 }).notNull().references(() => comics.id, { onDelete: 'cascade' }),
    page: int('page').notNull(),
    createdAt: now('created_at'),
  },
  (t) => [primaryKey({ columns: [t.readerId, t.comicId, t.page] })],
);
