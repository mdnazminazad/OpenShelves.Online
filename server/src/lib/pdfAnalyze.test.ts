import { describe, expect, it } from 'vitest';
import { analyze, authorsFromPages, detectCategory, detectLanguage, detectTitle, detectYear, findIsbns, isValidIsbn, ruleDescription, titleFromPages, topThemes } from './pdfAnalyze.js';
import { classify } from './pdfRead.js';
import { coverFontSupports, generateCover, looksLikeCover } from './coverGen.js';
import type { PdfLine } from './pdfRead.js';
import sharp from 'sharp';

const line = (text: string, size: number, page = 1, y = 0): PdfLine => ({ text, size, page, y });
const ctx = {
  categories: [
    { id: 'c-fantasy', name: 'Fantasy', slug: 'fantasy' },
    { id: 'c-romance', name: 'Romance', slug: 'romance' },
    { id: 'c-fiction', name: 'Fiction', slug: 'fiction' },
    { id: 'c-nonfiction', name: 'Non-fiction', slug: 'non-fiction' },
  ],
  authors: [{ id: 'a1', name: 'Mira Okafor' }],
  currentYear: 2026,
};
const input = (over = {}) => ({ fileName: 'file.pdf', pageCount: 10, info: {}, pageTexts: [], lines: [], ...over });
const repeat = (s: string, n: number) => Array.from({ length: n }, () => s).join(' ');

describe('ISBN', () => {
  it('checks the check digit, for ISBN-13 and ISBN-10', () => {
    expect(isValidIsbn('978-0-306-40615-7')).toBe(true);
    expect(isValidIsbn('9780306406157')).toBe(true);
    expect(isValidIsbn('0-306-40615-2')).toBe(true);
    expect(isValidIsbn('080442957X')).toBe(true);
    expect(isValidIsbn('978-0-306-40615-8')).toBe(false); // one digit off
    expect(isValidIsbn('1234567890')).toBe(false);
    expect(isValidIsbn('978030640615')).toBe(false); // too short
  });
  it('finds labelled ISBNs first and ignores numbers that merely look like one', () => {
    const text = 'Order no 1234567890123. Phone 978 555 1212. ISBN 978-0-306-40615-7 and also 9780306406157 and ISBN: 0-306-40615-2.';
    const found = findIsbns(text);
    expect(found.map((f) => f.isbn)).toEqual(['9780306406157', '0306406152']);
    expect(found.every((f) => f.labelled)).toBe(true);
    expect(findIsbns('The year 1234567890123 and 978-0-306-40615-9')).toEqual([]); // bad check digits are never reported
  });
  it('does not invent one when there is none', () => {
    expect(analyze(input({ pageTexts: ['Just some words on a page.'] }), ctx).isbn).toBeUndefined();
  });
});

describe('title', () => {
  it('takes the biggest text on the first page, over several lines', () => {
    const lines = [line('THE LANTERN', 40, 1, 500), line('SEASON', 40, 1, 450), line('A Novel', 14, 1, 400), line('by Mira Okafor', 18, 1, 100)];
    expect(titleFromPages(lines)).toBe('The Lantern Season');
  });
  it('skips front matter and moves to the next page when page one is an image', () => {
    expect(titleFromPages([line('Contents', 30, 1), line('A Quiet Harbour', 28, 2)])).toBe('A Quiet Harbour');
  });
  it('prefers real metadata, and rejects junk metadata', () => {
    expect(detectTitle(input({ info: { title: 'The Lantern Season' }, lines: [line('The Lantern Season', 30)], pageTexts: ['The Lantern Season by Mira'] }))).toMatchObject({ value: 'The Lantern Season', source: 'PDF metadata', confidence: 'high' });
    for (const junk of ['Microsoft Word - draft3.docx', 'Untitled', 'Document1', 'manuscript.indd', 'C:\\work\\book.pdf']) {
      expect(detectTitle(input({ info: { title: junk }, lines: [line('Real Title', 30)] }))?.source, junk).toBe('largest text on the first pages');
    }
  });
  it('falls back to the file name, marked low confidence', () => {
    expect(detectTitle(input({ fileName: 'the_lantern_season.pdf' }))).toMatchObject({ value: 'The Lantern Season', confidence: 'low', source: 'file name' });
  });
});

describe('authors', () => {
  it('reads "by" lines and a PDF author, and agrees when they match', () => {
    const r = analyze(input({ info: { author: 'Mira Okafor' }, lines: [line('by Mira Okafor', 18)], pageTexts: ['x'] }), ctx);
    expect(r.authors).toMatchObject({ confidence: 'high', value: [{ name: 'Mira Okafor', authorId: 'a1' }] }); // matched to the existing author
  });
  it('handles several authors and "Last, First"', () => {
    expect(authorsFromPages([line('by Tom Lindqvist and Ana Ruiz', 14)])).toEqual(['Tom Lindqvist', 'Ana Ruiz']);
    expect(analyze(input({ info: { author: 'Okafor, Mira' } }), ctx).authors?.value[0]).toEqual({ name: 'Mira Okafor', authorId: 'a1' });
  });
  it('rejects publishers, software and generic names, and leaves authors empty rather than guess', () => {
    for (const a of ['Harbour Press', 'Microsoft Word', 'admin', 'Owner', 'www.example.com', 'Penguin Random House Publishing']) expect(analyze(input({ info: { author: a } }), ctx).authors, a).toBeUndefined();
    expect(analyze(input(), ctx).missing).toContain('authors');
  });
  it('suggests a new author when none matches', () => {
    expect(analyze(input({ lines: [line('by Priya Nair', 14)] }), ctx).authors?.value[0]).toEqual({ name: 'Priya Nair', authorId: null });
  });
});

describe('year', () => {
  it('reads the copyright or first-published line only', () => {
    expect(detectYear(['Copyright © 2021 Mira Okafor. All rights reserved.'], 2026)).toMatchObject({ value: 2021, confidence: 'high' });
    expect(detectYear(['First published in 1998 by Harbour Press'], 2026)?.value).toBe(1998);
    expect(detectYear(['Published by Harbour Press, 2019'], 2026)).toMatchObject({ value: 2019, confidence: 'medium' });
  });
  it('never guesses from a year that is just in the text, or from the future', () => {
    expect(detectYear(['In 1815 the battle was fought, and by 2010 it was forgotten.'], 2026)).toBeNull();
    expect(detectYear(['Copyright 2099 Someone'], 2026)).toBeNull();
    expect(detectYear([], 2026)).toBeNull();
  });
});

describe('language', () => {
  it('tells English, French and German apart', () => {
    const en = repeat('The old man walked to the river and he said that it was the best day of his life for all of them.', 30);
    const fr = repeat('Le vieil homme est allé à la rivière et il a dit que ce était le meilleur jour de sa vie pour les enfants.', 30);
    const de = repeat('Der alte Mann ging zu dem Fluss und er sagte, dass es der beste Tag in seinem Leben war und nicht zu spät.', 30);
    expect(detectLanguage([en])?.value).toBe('English');
    expect(detectLanguage([fr])?.value).toBe('French');
    expect(detectLanguage([de])?.value).toBe('German');
  });
  it('recognises other scripts, and says nothing when there is too little text', () => {
    expect(detectLanguage([repeat('আমি বাংলায় গান গাই আমার সোনার বাংলা', 30)])?.value).toBe('Bengali');
    expect(detectLanguage(['hello world'])).toBeNull();
  });
});

describe('category', () => {
  it('picks the genre the words point to', () => {
    const fantasy = repeat('The wizard raised his sword and the dragon fled the kingdom while the witch cast a spell on the throne of the realm and the prophecy came true.', 40);
    const r = detectCategory(['', '', fantasy], ctx.categories);
    expect(r?.value).toEqual({ id: 'c-fantasy', name: 'Fantasy' });
    const romance = repeat('She felt her heart race as his kiss told her of his love, a passion that made the wedding and the whole romance feel like destiny.', 40);
    expect(detectCategory(['', '', romance], ctx.categories)?.value.name).toBe('Romance');
  });
  it('suggests nothing when the text does not say', () => {
    expect(detectCategory(['', '', repeat('We went to the shop and bought bread on Tuesday after lunch.', 60)], ctx.categories)).toBeNull();
    expect(detectCategory(['short'], ctx.categories)).toBeNull();
  });
});

describe('summary and rating', () => {
  it('builds a factual summary and leaves out what is not known', () => {
    const d = ruleDescription({ title: 'The Lantern Season', authors: ['Mira Okafor'], category: 'Fantasy', pages: 288, themes: ['lantern', 'harbour', 'winter'], chapters: 12 });
    expect(d).toContain('“The Lantern Season” is a fantasy title by Mira Okafor, 288 pages long.');
    expect(d).toContain('12 chapters');
    expect(d).not.toMatch(/first published|\b(19|20)\d\d\b/); // no year was found, so none is claimed
    expect(ruleDescription({ title: 'X', authors: [], themes: [], chapters: 0 })).toBe('“X” is a book.');
  });
  it('never produces a rating, and always reports the real page count', () => {
    const r = analyze(input({ pageCount: 321 }), ctx) as unknown as Record<string, unknown>;
    expect(r.rating).toBeUndefined();
    expect(r.pages).toMatchObject({ value: 321, confidence: 'high' });
  });
  it('finds distinctive themes, not filler words', () => {
    const t = topThemes(['', '', repeat('the lantern keeper lit the lantern while the harbour slept and the harbour bell rang over the winter water', 12)], ['Title']);
    expect(t).toContain('lantern');
    expect(t).toContain('harbour');
    expect(t).not.toContain('while');
  });
});

describe('failure classification', () => {
  it('turns pdf.js errors into messages an admin can act on', () => {
    expect(classify({ name: 'PasswordException' }).failure).toBe('password');
    expect(classify({ name: 'InvalidPDFException' }).failure).toBe('corrupt');
    expect(classify(new Error('boom')).failure).toBe('unsupported');
  });
});

describe('generated covers', () => {
  it('draws a 900×1350 cover, different for different books, the same for the same book', async () => {
    const a = await generateCover({ title: 'The Lantern Season', authors: ['Mira Okafor'], category: 'Fantasy' });
    const b = await generateCover({ title: 'A Quiet Harbour', authors: ['Tom Lindqvist'], category: 'Fiction' });
    const a2 = await generateCover({ title: 'The Lantern Season', authors: ['Mira Okafor'], category: 'Fantasy' });
    const meta = await sharp(a).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([900, 1350, 'png']);
    expect(a.equals(b)).toBe(false);
    expect(a.equals(a2)).toBe(true);
    // not a flat colour: it has artwork and type
    expect((await sharp(a).greyscale().stats()).channels[0]!.stdev).toBeGreaterThan(30);
  });
  it('copes with very long titles', async () => {
    const png = await generateCover({ title: 'An Extraordinarily Long and Winding Title About Everything That Ever Happened in the Valley of Seven Quiet Rivers', authors: ['A. N. Author', 'B. Writer', 'C. Third'], category: null });
    expect((await sharp(png).metadata()).height).toBe(1350);
  });
  it('knows which scripts the cover font can draw', () => {
    expect(coverFontSupports('Café: A Story (1999)')).toBe(true);
    expect(coverFontSupports('আমার বই')).toBe(false);
  });
  it('tells a cover from a page of text', async () => {
    const white = await sharp({ create: { width: 600, height: 900, channels: 3, background: '#ffffff' } }).png().toBuffer();
    expect((await looksLikeCover(white, 600, 900, 5)).ok).toBe(false);
    expect((await looksLikeCover(white, 900, 600, 5)).ok).toBe(false); // landscape
    const art = await generateCover({ title: 'Art', authors: [], category: 'Fantasy' });
    const resized = await sharp(art).resize(600, 900).png().toBuffer();
    expect((await looksLikeCover(resized, 600, 900, 6)).ok).toBe(true);
    expect((await looksLikeCover(resized, 600, 900, 400)).ok).toBe(false); // a page of words
  });
});
