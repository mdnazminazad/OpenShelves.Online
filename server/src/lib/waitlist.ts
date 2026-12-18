import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { config } from '../config.js';
import { db, schema } from '../db/client.js';
import { escapeHtml, sendMail } from './mailer.js';

type Log = { info: (msg: string) => void; error: (obj: unknown, msg?: string) => void };

const { waitlist, books, comics, comicSeries } = schema;
const base = () => config.APP_URL.replace(/\/$/, '');
export const unsubscribeLink = (token: string) => `${base()}/api/v1/notify/unsubscribe?token=${token}`;
export const newToken = () => randomBytes(24).toString('hex');

function layout(heading: string, lines: string[], link: { href: string; label: string } | null, unsubscribe: string) {
  const text = `${heading}\n\n${lines.join('\n\n')}\n${link ? `\n${link.label}: ${link.href}\n` : ''}\nYou get this because you asked to be told. Unsubscribe: ${unsubscribe}\n`;
  const html = `<h2>${escapeHtml(heading)}</h2>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}${link ? `<p><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></p>` : ''}<p style="color:#6e6e73;font-size:12px">You get this because you asked to be told. <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a></p>`;
  return { text, html };
}

/** the "you're on the list" email sent right after someone signs up */
export async function sendConfirmation(row: { email: string; token: string; kind: 'book' | 'series' | 'newsletter' }, what: string, log: Log) {
  const mail = layout(
    row.kind === 'newsletter' ? 'You are subscribed to OpenShelves news' : `We will tell you about ${what}`,
    [row.kind === 'newsletter' ? 'Thanks for signing up. We will email you when something new is worth reading.' : `You are on the list. As soon as ${what} is ready we will send you one email.`],
    null,
    unsubscribeLink(row.token),
  );
  await sendMail(row.email, row.kind === 'newsletter' ? 'Welcome to OpenShelves' : `You are on the list for ${what}`, mail.text, mail.html, log).catch((err) => log.error({ err }, 'waitlist confirmation failed'));
}

/** a book that was coming soon has gone live: tell everyone waiting for it, once */
export async function notifyBookLive(bookId: string, log: Log) {
  const [book] = await db.select({ title: books.title, slug: books.slug }).from(books).where(eq(books.id, bookId)).limit(1);
  if (!book) return 0;
  const rows = await db.select().from(waitlist).where(and(eq(waitlist.bookId, bookId), isNull(waitlist.notifiedAt)));
  for (const r of rows) {
    const mail = layout(`“${book.title}” is here`, [`The book you were waiting for, “${book.title}”, is now on OpenShelves.`], { href: `${base()}/books/${book.slug}`, label: 'Open the book' }, unsubscribeLink(r.token));
    try {
      await sendMail(r.email, `“${book.title}” is now available`, mail.text, mail.html, log);
      await db.update(waitlist).set({ notifiedAt: new Date() }).where(eq(waitlist.id, r.id));
    } catch (err) {
      log.error({ err }, 'waitlist notification failed');
    }
  }
  return rows.length;
}

/** a new issue of a comic series is live: tell the people following that series */
export async function notifyIssueLive(comicId: string, log: Log) {
  const [c] = await db.select({ title: comics.title, slug: comics.slug, seriesId: comics.seriesId }).from(comics).where(eq(comics.id, comicId)).limit(1);
  if (!c?.seriesId) return 0;
  const [series] = await db.select({ name: comicSeries.name }).from(comicSeries).where(eq(comicSeries.id, c.seriesId)).limit(1);
  const rows = await db.select().from(waitlist).where(eq(waitlist.seriesId, c.seriesId));
  for (const r of rows) {
    const mail = layout(`New in ${series?.name ?? 'your series'}: ${c.title}`, [`A new issue of ${series?.name ?? 'a series you follow'} is ready to read.`], { href: `${base()}/comics/${c.slug}`, label: 'Read it now' }, unsubscribeLink(r.token));
    try {
      await sendMail(r.email, `New issue: ${c.title}`, mail.text, mail.html, log);
      await db.update(waitlist).set({ notifiedAt: new Date() }).where(eq(waitlist.id, r.id));
    } catch (err) {
      log.error({ err }, 'waitlist notification failed');
    }
  }
  return rows.length;
}
