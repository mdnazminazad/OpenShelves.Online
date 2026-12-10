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
