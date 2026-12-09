import { randomUUID } from 'node:crypto';
import {
  bigint,
  boolean,
  datetime,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

export const ROLES = ['super_admin', 'librarian', 'content_editor'] as const;
export type Role = (typeof ROLES)[number];

export const BOOK_STATUSES = ['draft', 'published', 'archived'] as const;
export type BookStatus = (typeof BOOK_STATUSES)[number];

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
    bio: text('bio'),
    createdAt: now('created_at'),
  },
  (t) => [uniqueIndex('authors_name_uq').on(t.name)],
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
    description: text('description'),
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
    createdAt: now('created_at'),
    updatedAt: datetime('updated_at', { mode: 'date' }).notNull().$defaultFn(() => new Date()).$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('books_slug_uq').on(t.slug),
    uniqueIndex('books_isbn_uq').on(t.isbn),
    index('books_status_idx').on(t.status),
    index('books_featured_idx').on(t.featured),
    index('books_category_idx').on(t.categoryId),
    index('books_created_idx').on(t.createdAt),
    index('books_updated_idx').on(t.updatedAt),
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
