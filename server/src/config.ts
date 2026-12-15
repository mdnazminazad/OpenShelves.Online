import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // which deployment this is: staging looks and behaves like production but is never indexed and says so
    APP_ENV: z.enum(['development', 'staging', 'production']).default('development'),
    // refuse plain-HTTP requests (set false only for a local test of a production build)
    REQUIRE_HTTPS: z.enum(['true', 'false']).optional(),
    // virus scanning of every upload through a ClamAV daemon (clamd). Empty = no scanning.
    CLAMAV_HOST: z.string().default(''),
    CLAMAV_PORT: z.coerce.number().int().default(3310),
    CLAMAV_REQUIRED: bool,
    ERROR_LOG_DAYS: z.coerce.number().int().positive().default(90),
    // PDF upload and auto-fill
    PDF_MAX_MB: z.coerce.number().positive().default(100),
    PDF_MAX_PAGES: z.coerce.number().int().positive().default(1000),
    DOC_WORKERS: z.coerce.number().int().min(0).max(8).default(2),
    // comic upload (PDF, CBZ, CBR, ZIP): size and page limits, workers, and optional OCR of covers and credit pages
    COMIC_MAX_MB: z.coerce.number().positive().default(300),
    COMIC_MAX_PAGES: z.coerce.number().int().positive().default(600),
    COMIC_WORKERS: z.coerce.number().int().min(0).max(4).default(1),
    COMIC_OCR: bool,
    // optional: lets the description be written by a Claude model from short excerpts of the book (otherwise a rule-based summary is used)
    ANTHROPIC_API_KEY: z.string().default(''),
    AI_MODEL: z.string().default('claude-sonnet-5-5'),
    // one-hosting mode: a folder holding the built website. When set, this server serves the site (and /admin) as well as the API.
    SITE_DIR: z.string().default(''),
    // apply database migrations when the server starts (for hosting without a terminal)
    AUTO_MIGRATE: bool,
    // creates a Super Admin on start-up if nobody has that email yet (an existing account is never changed). Remove these three once you can sign in.
    INITIAL_ADMIN_EMAIL: z.string().default(''),
    INITIAL_ADMIN_NAME: z.string().default('Admin'),
    INITIAL_ADMIN_PASSWORD: z.string().default(''),
    BACKUP_DIR: z.string().default('./backups'),
    BACKUP_KEEP: z.coerce.number().int().positive().default(14),
    PORT: z.coerce.number().int().default(5000),
    HOST: z.string().default('127.0.0.1'),
    DATABASE_URL: z.string().min(1).default('mysql://openshelves:openshelves@localhost:3306/openshelves'),
    ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
    APP_URL: z.string().url().default('http://localhost:3000'),
    COOKIE_DOMAIN: z.string().default(''),
    ENCRYPTION_KEY: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex characters (32 bytes)')
      .default('0'.repeat(64)),
    TRUST_PROXY: bool,
    SESSION_IDLE_MINUTES: z.coerce.number().int().positive().default(60),
    SESSION_ABSOLUTE_HOURS: z.coerce.number().int().positive().default(12),
    SMTP_HOST: z.string().default(''),
    SMTP_PORT: z.coerce.number().int().default(587),
    SMTP_SECURE: bool,
    SMTP_USER: z.string().default(''),
    SMTP_PASS: z.string().default(''),
    MAIL_FROM: z.string().default('OpenShelves <no-reply@localhost>'),
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().default('./uploads'),
    MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
    MAX_FILE_UPLOAD_MB: z.coerce.number().positive().default(25),
    S3_ENDPOINT: z.string().default(''),
    S3_REGION: z.string().default('auto'),
    S3_BUCKET: z.string().default(''),
    S3_ACCESS_KEY_ID: z.string().default(''),
    S3_SECRET_ACCESS_KEY: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (env.ENCRYPTION_KEY === '0'.repeat(64)) {
        ctx.addIssue({ code: 'custom', path: ['ENCRYPTION_KEY'], message: 'must be set to a random value in production' });
      }
      if (!env.SMTP_HOST) {
        ctx.addIssue({ code: 'custom', path: ['SMTP_HOST'], message: 'must be set in production (password reset emails)' });
      }
    }
    if (env.NODE_ENV === 'production' && env.REQUIRE_HTTPS !== 'false' && !env.TRUST_PROXY) {
      ctx.addIssue({ code: 'custom', path: ['TRUST_PROXY'], message: 'set TRUST_PROXY=true when a proxy ends TLS in front of the API (so https is detected), or REQUIRE_HTTPS=false' });
    }
    if (env.STORAGE_DRIVER === 's3' && !(env.S3_BUCKET && env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY)) {
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required for the s3 driver' });
    }
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}

const env = parsed.data;

export const config = {
  ...env,
  isProd: env.NODE_ENV === 'production',
  isStaging: env.APP_ENV === 'staging',
  requireHttps: env.REQUIRE_HTTPS ? env.REQUIRE_HTTPS === 'true' : env.NODE_ENV === 'production',
  allowedOrigins: env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  idleMs: env.SESSION_IDLE_MINUTES * 60_000,
  absoluteMs: env.SESSION_ABSOLUTE_HOURS * 3_600_000,
  maxUploadBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
  maxPdfBytes: Math.round(env.PDF_MAX_MB * 1024 * 1024),
  maxFileBytes: Math.round(env.MAX_FILE_UPLOAD_MB * 1024 * 1024),
  /** __Host- cookies need Secure, Path=/ and no Domain, so only when the API shares the site's host */
  cookiePrefix: env.NODE_ENV === 'production' && !env.COOKIE_DOMAIN ? '__Host-' : '',
};
