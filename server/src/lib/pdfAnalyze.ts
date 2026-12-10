import type { Confidence, Detected, DocumentResult } from './documentResult.js';
import type { PdfLine } from './pdfRead.js';

/**
 * Works out a book's details from what the PDF reader found. Everything here is a plain function
 * of its input, so it is tested directly. The rule throughout: a field is only filled when there is
 * real evidence for it. Nothing is guessed, and anything doubtful is marked low confidence.
 */

export interface AnalysisInput {
  fileName: string;
  pageCount: number;
  info: { title?: string; author?: string; subject?: string; keywords?: string; language?: string };
  pageTexts: string[];
  lines: PdfLine[];
}
export interface AnalysisContext {
  categories: Array<{ id: string; name: string; slug: string }>;
  authors: Array<{ id: string; name: string }>;
  currentYear: number;
}

const strip = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '');
/** lower-case letters and digits only, for comparing */
export const norm = (s: string) => strip(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/* ---------------- ISBN ---------------- */

export function isValidIsbn(raw: string): boolean {
  const d = raw.replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(d)) {
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += (10 - i) * Number(d[i]);
    sum += d[9] === 'X' ? 10 : Number(d[9]);
    return sum % 11 === 0;
  }
  if (/^(978|979)\d{10}$/.test(d)) {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
    return (10 - (sum % 10)) % 10 === Number(d[12]);
  }
  return false;
}

export const normalizeIsbn = (raw: string) => raw.replace(/[\s-]/g, '').toUpperCase();

/** every valid ISBN in the text; those introduced by the word ISBN come first */
export function findIsbns(text: string): Array<{ isbn: string; labelled: boolean }> {
  const found = new Map<string, boolean>();
  const labelled = /ISBN(?:[-\s]?1[03])?\s*[:.]?\s*((?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dXx])/gi;
  for (const m of text.matchAll(labelled)) {
    const v = normalizeIsbn(m[1]!);
    if (isValidIsbn(v)) found.set(v, true);
  }
  const bare = /\b(97[89][\s-]?\d{1,5}[\s-]?\d{1,7}[\s-]?\d{1,7}[\s-]?\d)\b/g;
  for (const m of text.matchAll(bare)) {
    const v = normalizeIsbn(m[1]!);
    if (isValidIsbn(v) && !found.has(v)) found.set(v, false);
  }
  return [...found].map(([isbn, l]) => ({ isbn, labelled: l })).sort((a, b) => Number(b.labelled) - Number(a.labelled));
}

/* ---------------- title ---------------- */

const JUNK_TITLE = /^(microsoft word\b|untitled|document\s*\d*$|new document|presentation\d*$|slide|book\s*\d*$|print|scan|chapter\s*\d*$|.+\.(docx?|pdf|indd|tex|rtf|pages|odt|txt)$)/i;
const FRONT_MATTER = /^(contents|table of contents|copyright|acknowledg|preface|foreword|dedication|isbn|all rights reserved|published by|first (published|edition)|printed in|about the author|introduction|prologue)/i;

const SMALL_WORDS = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'the', 'to', 'with']);
const titleCase = (s: string) =>
  s
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
const isAllCaps = (s: string) => /\p{L}/u.test(s) && s === s.toUpperCase() && s.replace(/[^\p{L}]/gu, '').length >= 4;

function cleanTitle(s: string) {
  let t = s.replace(/\s+/g, ' ').replace(/^["“'‘]+|["”'’]+$/g, '').trim();
  if (isAllCaps(t)) t = titleCase(t);
  return t;
}

const filenameTitle = (name: string) =>
  titleCase(
    name
      .replace(/\.pdf$/i, '')
      .replace(/[_]+/g, ' ')
      .replace(/\s*[-–]\s*(z-?lib|libgen|pdfdrive)[^.]*$/i, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );

/** the biggest text on the first pages: the title, possibly over several lines */
export function titleFromPages(lines: PdfLine[]): string | null {
  for (const page of [1, 2, 3]) {
    const pl = lines.filter((l) => l.page === page);
    if (pl.length === 0) continue;
    const sizes = pl.map((l) => l.size).sort((a, b) => a - b);
    const median = sizes[Math.floor(sizes.length / 2)]!;
    const max = sizes[sizes.length - 1]!;
    if (pl.length > 12 && max < median * 1.25) continue; // a page of ordinary text
    const big = pl.filter((l) => l.size >= max * 0.9 && !FRONT_MATTER.test(l.text) && !/^[\d\s.,-]+$/.test(l.text));
    if (!big.length) continue;
    // keep the run of big lines that sit next to each other
    const first = pl.indexOf(big[0]!);
    const run: PdfLine[] = [];
    for (let i = first; i < pl.length; i++) {
      const l = pl[i]!;
      if (l.size >= max * 0.9 && !FRONT_MATTER.test(l.text)) run.push(l);
      else if (run.length) break;
    }
    const t = cleanTitle(run.map((l) => l.text).join(' '));
    if (t.length >= 3 && t.length <= 200 && !/^(by|written by)\b/i.test(t)) return t;
  }
  return null;
}

export function detectTitle(input: AnalysisInput): Detected<string> | null {
  const frontText = norm(input.pageTexts.slice(0, 3).join(' '));
  const meta = input.info.title?.trim();
  const fromPages = titleFromPages(input.lines);
  const metaOk = meta && meta.length >= 3 && meta.length <= 250 && !JUNK_TITLE.test(meta) && !/[\\/]/.test(meta);
  if (metaOk) {
    const inFront = norm(meta).length > 2 && frontText.includes(norm(meta));
    return { value: cleanTitle(meta), source: 'PDF metadata', confidence: inFront || (fromPages && norm(fromPages) === norm(meta)) ? 'high' : 'medium', note: inFront ? 'Also appears on the first pages.' : undefined };
  }
  if (fromPages) return { value: fromPages, source: 'largest text on the first pages', confidence: 'medium' };
  const fn = filenameTitle(input.fileName);
  if (fn.length >= 3) return { value: fn, source: 'file name', confidence: 'low', note: 'Taken from the file name: check it.' };
  return null;
}

/* ---------------- authors ---------------- */

const NOT_A_PERSON = /\b(microsoft|adobe|acrobat|indesign|libreoffice|openoffice|word|office|latex|calibre|pdf|printer|distiller|quartz|google|docs|press|publishing|publishers?|books?|university|inc\.?|ltd\.?|llc|company|editions?|media|group|library|magazine|team|staff|department)\b/i;
const GENERIC_AUTHOR = /^(admin|administrator|user|owner|author|unknown|anonymous|microsoft|adobe|windows|pc|computer|guest|default|www\..+|.+\.(com|net|org))$/i;

function splitNames(raw: string): string[] {
  const parts = raw
    .replace(/\band\b|&|\bwith\b/gi, ';')
    .split(/;|\/|\s+\+\s+/)
    .flatMap((p) => {
      const commas = p.split(',').map((x) => x.trim()).filter(Boolean);
      // "Last, First" is one name; a list of full names is several
      return commas.length > 1 && commas.every((c) => c.split(/\s+/).length >= 2) ? commas : [p.trim()];
    });
  const out: string[] = [];
  for (let part of parts) {
    part = part.replace(/^(by|written by|authors?|text by)\s*[:\-]?\s*/i, '').replace(/[\d_*]+/g, '').replace(/\s+/g, ' ').trim();
    if (/^[^,]+,[^,]+$/.test(part) && part.split(/[\s,]+/).length <= 4) part = part.split(',').reverse().map((x) => x.trim()).join(' '); // Okafor, Mira -> Mira Okafor
    const tokens = part.split(' ');
    if (tokens.length < 2 || tokens.length > 5) continue;
    if (!tokens.every((t) => /^[\p{Lu}][\p{L}'’.-]*$/u.test(t) || /^(de|van|von|der|la|le|bin|ibn|al|el|da|di|dos|du)$/i.test(t))) continue;
    if (NOT_A_PERSON.test(part) || GENERIC_AUTHOR.test(part)) continue;
    out.push(isAllCaps(part) ? titleCase(part) : part);
  }
  return [...new Set(out)];
}

const BYLINE = /^(?:written\s+)?by\s+(.{3,100})$/i;
const AUTHORS_LABEL = /^authors?\s*[:\-]\s*(.{3,120})$/i;

export function authorsFromPages(lines: PdfLine[]): string[] {
  const names: string[] = [];
  const front = lines.filter((l) => l.page <= 3);
  front.forEach((l, i) => {
    const m = BYLINE.exec(l.text) ?? AUTHORS_LABEL.exec(l.text);
    if (m) names.push(...splitNames(m[1]!));
    else if (/^by$/i.test(l.text) && front[i + 1]) names.push(...splitNames(front[i + 1]!.text));
  });
  return [...new Set(names)];
}

export function matchAuthor(name: string, existing: AnalysisContext['authors']): string | null {
  const key = (s: string) => norm(s).split(' ').sort().join(' ');
  const want = key(name);
  return existing.find((a) => key(a.name) === want)?.id ?? null;
}

export function detectAuthors(input: AnalysisInput, existing: AnalysisContext['authors'], title?: string): Detected<Array<{ name: string; authorId: string | null }>> | null {
  const meta = input.info.author ? splitNames(input.info.author).filter((n) => !title || norm(n) !== norm(title)) : [];
  const page = authorsFromPages(input.lines);
  let names: string[];
  let source: string;
  let confidence: Confidence;
  let note: string | undefined;
  const agree = meta.filter((m) => page.some((p) => norm(p) === norm(m)));
  if (agree.length) {
    names = page.length >= meta.length ? page : meta;
    source = 'PDF metadata and title page';
    confidence = 'high';
  } else if (page.length) {
    names = page;
    source = 'title page ("by …")';
    confidence = 'medium';
    if (meta.length) note = `PDF metadata says ${meta.join(', ')}.`;
  } else if (meta.length) {
    names = meta;
    source = 'PDF metadata';
    confidence = 'medium';
  } else return null;
  return { value: names.slice(0, 10).map((name) => ({ name, authorId: matchAuthor(name, existing) })), source, confidence, note };
}

/* ---------------- year ---------------- */

export function detectYear(pageTexts: string[], currentYear: number): Detected<number> | null {
  const front = [...pageTexts.slice(0, 8), ...pageTexts.slice(-2)].join('\n');
  const ok = (y: number) => y >= 1450 && y <= currentYear + 1;
  const patterns: Array<[RegExp, Confidence, string]> = [
    [/(?:©|\(c\)|copyright)\s*(?:by\s+)?(?:[^\d\n]{0,60}?)((?:1[4-9]|20)\d{2})/gi, 'high', 'copyright line'],
    [/first\s+(?:published|edition|printed|publication)[^\d\n]{0,40}((?:1[4-9]|20)\d{2})/gi, 'high', '"first published" line'],
    [/\bpublished\b[^\d\n]{0,50}((?:1[4-9]|20)\d{2})/gi, 'medium', '"published" line'],
  ];
  for (const [re, confidence, source] of patterns) {
    for (const m of front.matchAll(re)) {
      const y = Number(m[1]);
      if (ok(y)) return { value: y, source, confidence };
    }
  }
  return null;
}

/* ---------------- language ---------------- */

const STOP: Record<string, string[]> = {
  English: 'the of and to in is that it was for with as his her he she you on at by this had not but from they have be are which one were all there their what we so an or when who will would said'.split(' '),
  French: 'le la les de des du et en un une est que qui dans pour pas sur au avec il elle ce se ne plus par mais son sa ses nous vous ils je tout comme été être'.split(' '),
  German: 'der die das und ist nicht zu den von mit sich des auf für ein eine dem er sie es auch als an im aber wie nach wird bei oder noch war haben'.split(' '),
  Spanish: 'el la los las de que y en un una es se no por con para su al lo como más pero sus le ya o fue este si porque esta entre cuando muy sin sobre'.split(' '),
  Italian: 'il lo la i gli le di che e un una è non per con del della si da in come ma più anche al nel sono ha era questo suo loro io tu lui lei'.split(' '),
  Portuguese: 'o a os as de que e do da em um uma é não com para por se na no mais como mas foi ao ele ela seu sua os já também'.split(' '),
  Dutch: 'de het een en van ik te dat die in is niet zijn op aan met als voor had er maar om hem dan zou of wat mijn men dit zo'.split(' '),
  Swedish: 'och att det som en på är av för med den till inte har de han jag ett var om men så sig vi kan från'.split(' '),
};
const SCRIPTS: Array<[RegExp, string]> = [
  [/[ঀ-৿]/g, 'Bengali'],
  [/[ऀ-ॿ]/g, 'Hindi'],
  [/[؀-ۿ]/g, 'Arabic'],
  [/[Ѐ-ӿ]/g, 'Russian'],
  [/[぀-ヿ]/g, 'Japanese'],
  [/[가-힯]/g, 'Korean'],
  [/[一-鿿]/g, 'Chinese'],
  [/[Ͱ-Ͽ]/g, 'Greek'],
  [/[֐-׿]/g, 'Hebrew'],
  [/[฀-๿]/g, 'Thai'],
];
const LANG_CODES: Record<string, string> = { en: 'English', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', pt: 'Portuguese', nl: 'Dutch', sv: 'Swedish', bn: 'Bengali', hi: 'Hindi', ar: 'Arabic', ru: 'Russian', ja: 'Japanese', ko: 'Korean', zh: 'Chinese', el: 'Greek', he: 'Hebrew', th: 'Thai' };

export function detectLanguage(pageTexts: string[], metaLang?: string): Detected<string> | null {
  // body text rather than front matter, when there is enough of it
  const body = pageTexts.length > 6 ? pageTexts.slice(3, 60) : pageTexts;
  const text = body.join(' ').slice(0, 120_000);
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (letters < 80) return null;
  const metaName = metaLang ? LANG_CODES[metaLang.toLowerCase().slice(0, 2)] : undefined;

  for (const [re, name] of SCRIPTS) {
    const n = (text.match(re) ?? []).length;
    if (n / letters > 0.3) return { value: name, source: 'the language of the text', confidence: n / letters > 0.6 ? 'high' : 'medium' };
  }
  const tokens = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (tokens.length < 40) return null;
  const scores = Object.entries(STOP)
    .map(([lang, words]) => {
      const set = new Set(words);
      return [lang, tokens.filter((t) => set.has(t)).length / tokens.length] as const;
    })
    .sort((a, b) => b[1] - a[1]);
  const [best, second] = [scores[0]!, scores[1]!];
  if (best[1] < 0.05) return null;
  const strong = best[1] >= 0.12 && best[1] >= second[1] * 1.5;
  return { value: best[0], source: metaName === best[0] ? 'the text and the PDF metadata' : 'the language of the text', confidence: strong || metaName === best[0] ? 'high' : 'medium' };
}

/* ---------------- category ---------------- */

const KEYWORDS: Record<string, string[]> = {
  fantasy: 'magic wizard dragon kingdom sword realm spell prophecy elves elf quest sorcerer throne enchanted witch mage myth legend curse dwarf goblin warrior prince princess'.split(' '),
  'sci-fi': 'spaceship galaxy planet alien robot android quantum future starship colony artificial intelligence cyber orbit interstellar laser technology dystopian universe mars space cosmic'.split(' '),
  romance: 'love kiss heart wedding desire passion romance lover relationship marry darling beloved affair boyfriend girlfriend engaged'.split(' '),
  thriller: 'murder detective killer police victim crime suspect investigation gun danger conspiracy agent hostage chase assassin mystery evidence corpse witness'.split(' '),
  'self-help': 'habit habits mindset productivity success goals focus confidence practice exercise journal strategy discipline wellbeing mindfulness personal growth motivation routine anxiety stress meditation'.split(' '),
  'non-fiction': 'history research study economy political society century historical analysis theory references bibliography scientific culture war trade government evidence data'.split(' '),
  fiction: 'whispered replied smiled laughed shouted murmured sighed nodded'.split(' '),
};
const GENERIC = new Set(['fiction', 'non-fiction', 'nonfiction']);

const STOPWORDS = new Set(
  [...Object.values(STOP).flat(), ...'would could should about their there which these those other than then them into over after before while where being because through between under again against during without within upon only also even such very much many some more most just like still back down away every another around though might must shall each both same does done made make makes first last never always'.split(' ')].map((w) => w.toLowerCase()),
);

const words = (text: string) => text.toLowerCase().match(/\p{L}{3,}/gu) ?? [];

export function detectCategory(pageTexts: string[], cats: AnalysisContext['categories']): (Detected<{ id: string; name: string }> & { alternatives?: string[] }) | null {
  if (!cats.length) return null;
  const text = pageTexts.slice(2, 120).join(' ').slice(0, 400_000) || pageTexts.join(' ');
  const toks = words(text);
  if (toks.length < 300) return null;
  const counts = new Map<string, number>();
  for (const t of toks) counts.set(t, (counts.get(t) ?? 0) + 1);
  const quotes = (text.match(/[“”"]/g) ?? []).length / (toks.length / 1000);

  const scored = cats
    .map((c) => {
      const slug = c.slug.replace(/nonfiction/, 'non-fiction');
      const kws = KEYWORDS[slug] ?? words(c.name).filter((w) => w.length > 3);
      let hits = 0;
      for (const k of kws) hits += Math.min(counts.get(k) ?? 0, 40);
      let score = (hits / toks.length) * 1000;
      if (slug === 'fiction') score += Math.min(quotes, 40) * 0.12; // dialogue
      if (slug === 'non-fiction') score += Math.max(0, 6 - quotes) * 0.2;
      if (GENERIC.has(slug)) score *= 0.7; // a specific genre wins over the general shelf
      return { cat: c, score };
    })
    .sort((a, b) => b.score - a.score);
  const [top, next] = [scored[0]!, scored[1]];
  if (top.score < 1.2) return null;
  const ratio = next && next.score > 0 ? top.score / next.score : 3;
  const confidence: Confidence = ratio >= 1.8 ? 'high' : ratio >= 1.3 ? 'medium' : 'low';
  return {
    value: { id: top.cat.id, name: top.cat.name },
    source: 'words that recur in the text',
    confidence,
    alternatives: scored.slice(1, 3).filter((s) => s.score >= 1.2).map((s) => s.cat.name),
  };
}

/* ---------------- themes and description ---------------- */

export function topThemes(pageTexts: string[], exclude: string[] = [], n = 8): string[] {
  const text = pageTexts.slice(2, 150).join(' ').slice(0, 500_000) || pageTexts.join(' ');
  const skip = new Set(exclude.flatMap((e) => words(e)));
  const counts = new Map<string, number>();
  for (const w of words(text)) {
    if (w.length < 5 || STOPWORDS.has(w) || skip.has(w)) continue;
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, c]) => c >= 4)
    .sort((a, b) => b[1] * Math.log(b[0].length) - a[1] * Math.log(a[0].length))
    .slice(0, n)
    .map(([w]) => w);
}

const countChapters = (pageTexts: string[]) => {
  const found = new Set<string>();
  for (const t of pageTexts) for (const m of t.matchAll(/\bchapter\s+(\d{1,3}|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/gi)) found.add(m[1]!.toLowerCase());
  return found.size;
};

const list = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** A short, factual summary built only from what was detected. Used when no AI key is set. */
export function ruleDescription(d: { title: string; authors: string[]; category?: string; pages?: number; year?: number; language?: string; themes: string[]; chapters: number }): string {
  const kind = d.category ? `${/^[aeiou]/i.test(d.category) ? 'an' : 'a'} ${d.category.toLowerCase()} title` : 'a book';
  const parts = [`“${d.title}” is ${kind}${d.authors.length ? ` by ${list(d.authors)}` : ''}${d.pages ? `, ${d.pages} pages long` : ''}${d.year ? `, first published in ${d.year}` : ''}.`];
  if (d.chapters >= 3) parts.push(`It is organised into ${d.chapters} chapters.`);
  if (d.themes.length >= 3) parts.push(`Recurring ideas in the text include ${list(d.themes.slice(0, 5))}.`);
  if (d.language && d.language !== 'English') parts.push(`The text is in ${d.language}.`);
  return parts.join(' ');
}

/** plain-text excerpts for the optional AI description: the opening, then short samples spread through the book */
export function excerptsFor(pageTexts: string[], maxWords = 5000): string {
  const take = (t: string, n: number) => t.split(/\s+/).slice(0, n).join(' ');
  const out: string[] = [];
  out.push(`[Opening pages]\n${take(pageTexts.slice(0, 4).join(' '), 700)}`);
  const body = pageTexts.slice(4);
  const picks = Math.min(8, Math.floor(body.length / 6));
  for (let i = 1; i <= picks; i++) {
    const idx = Math.floor((body.length * i) / (picks + 1));
    out.push(`[Page ${idx + 5}]\n${take(body[idx] ?? '', 450)}`);
  }
  return take(out.join('\n\n'), maxWords + 200);
}

/* ---------------- the whole analysis ---------------- */

export function analyze(input: AnalysisInput, ctx: AnalysisContext): DocumentResult & { chapters: number } {
  const r: DocumentResult & { chapters: number } = { missing: [], lowConfidence: [], warnings: [], chapters: 0 };
  const flag = (key: string, d: { confidence: Confidence } | null) => {
    if (!d) r.missing.push(key);
    else if (d.confidence === 'low') r.lowConfidence.push(key);
  };

  const title = detectTitle(input);
  if (title) r.title = title;
  flag('title', title);

  const authors = detectAuthors(input, ctx.authors, title?.value);
  if (authors) r.authors = authors;
  flag('authors', authors);

  const isbns = findIsbns([...input.pageTexts.slice(0, 10), ...input.pageTexts.slice(-3), input.info.subject ?? '', input.info.keywords ?? ''].join('\n'));
  if (isbns.length) {
    const [first, ...rest] = isbns;
    r.isbn = { value: first!.isbn, source: first!.labelled ? 'copyright page (labelled ISBN)' : 'the front matter', confidence: first!.labelled ? 'high' : 'medium', alternatives: rest.map((x) => x.isbn).slice(0, 4) };
    if (rest.length) r.warnings.push(`Several valid ISBNs were found (${isbns.map((x) => x.isbn).join(', ')}); check that the first is the right edition.`);
  }
  flag('isbn', r.isbn ?? null);

  const lang = detectLanguage(input.pageTexts, input.info.language);
  if (lang) r.language = lang;
  flag('language', lang);

  r.pages = { value: input.pageCount, source: 'the PDF', confidence: 'high' };

  const year = detectYear(input.pageTexts, ctx.currentYear);
  if (year) r.publishedYear = year;
  flag('publishedYear', year);

  const category = detectCategory(input.pageTexts, ctx.categories);
  if (category) r.category = category;
  flag('category', category);

  r.themes = topThemes(input.pageTexts, [title?.value ?? '', ...(authors?.value.map((a) => a.name) ?? [])]);
  r.chapters = countChapters(input.pageTexts);
  return r;
}
