import { XMLParser } from 'fast-xml-parser';
import type { CreditRole } from '../db/schema.js';

export type Confidence = 'high' | 'medium' | 'low';
export interface Found<T> {
  value: T;
  /** where it came from, in words the admin understands */
  source: string;
  confidence: Confidence;
  note?: string;
}

export const CREDIT_ROLE_LIST: readonly CreditRole[] = ['writer', 'artist', 'penciler', 'inker', 'colorist', 'letterer', 'cover_artist'];

/** what could be read from one source; every key is optional */
export interface Partial_ {
  title?: Found<string>;
  series?: Found<string>;
  issueNumber?: Found<string>;
  volume?: Found<string>;
  storyArc?: Found<string>;
  publisher?: Found<string>;
  publishedYear?: Found<number>;
  publishedMonth?: Found<number>;
  genre?: Found<string>;
  tags?: Found<string[]>;
  language?: Found<string>;
  ageRating?: Found<string>;
  synopsis?: Found<string>;
  characters?: Found<string[]>;
  readingDirection?: Found<'ltr' | 'rtl'>;
  credits?: Partial<Record<CreditRole, Found<string[]>>>;
  /** index (0-based) of the page ComicInfo names as the front cover */
  frontCoverIndex?: number;
  declaredPageCount?: number;
}

export interface ComicExtraction extends Omit<Partial_, 'frontCoverIndex' | 'declaredPageCount'> {
  pageCount: number;
  cover?: { source: 'archive_cover' | 'first_page' | 'comicinfo_front' | 'generated' | 'uploaded'; reason: string };
  /** fields that could not be found at all */
  missing: string[];
  /** fields that were found but are doubtful */
  lowConfidence: string[];
  warnings: string[];
  /** which sources were available, e.g. ["ComicInfo.xml", "file name"] */
  sources: string[];
}

const clean = (s: unknown) => (typeof s === 'string' || typeof s === 'number' ? String(s).replace(/\0/g, '').replace(/\s+/g, ' ').trim() : '') || undefined;
const found = <T>(value: T, source: string, confidence: Confidence, note?: string): Found<T> => ({ value, source, confidence, ...(note ? { note } : {}) });

const MIN_YEAR = 1900;
const yearOk = (n: number) => Number.isInteger(n) && n >= MIN_YEAR && n <= new Date().getFullYear() + 1;

/** a person's name as it appears in credits: 1 to 5 words, no digits, not a sentence */
export function looksLikeName(s: string) {
  const t = s.trim();
  if (t.length < 2 || t.length > 50 || /\d|@|https?:|[<>{}|]/.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 5) return false;
  return words.every((w) => /^[\p{Lu}][\p{L}'’.-]*$/u.test(w) || /^(de|di|da|van|von|der|den|la|le|del|dos|bin|al|el|ibn|of)$/i.test(w));
}

/** "Jane Doe, John Smith & Ann Lee" → three names; anything that does not look like a name is dropped */
export function splitNames(raw: string | undefined, strict = true): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/\s*(?:,|;|&|\+|\/|\band\b|\|)\s*/i)) {
    const n = part.replace(/^[\s.:\-–—]+|[\s.:\-–—]+$/g, '').replace(/\s+/g, ' ');
    if (n && n.length <= 80 && (!strict || looksLikeName(n)) && !seen.has(n.toLowerCase())) {
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out;
}

const LANGUAGES: Record<string, string> = {
  en: 'English', es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
  ru: 'Russian', bn: 'Bengali', hi: 'Hindi', ar: 'Arabic', nl: 'Dutch', pl: 'Polish', tr: 'Turkish', sv: 'Swedish', id: 'Indonesian', vi: 'Vietnamese', th: 'Thai', uk: 'Ukrainian',
};
export const languageName = (code: string | undefined) => (code ? LANGUAGES[code.toLowerCase().split(/[-_]/)[0]!] : undefined);

/** the five XML entities (the parser is told not to expand anything, so this is the only decoding that happens) */
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, '&');
/** a summary is often HTML inside the XML: decode it, drop the tags, tidy the spaces */
const stripTags = (s: string) => decode(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

// ───────────────────────── ComicInfo.xml (the standard metadata file in CBZ/CBR) ─────────────────────────

export function parseComicInfo(xml: string): Partial_ {
  let doc: Record<string, unknown>;
  try {
    // no entity expansion, no external anything: this is untrusted input
    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', processEntities: false, parseTagValue: false, trimValues: true });
    const parsed = parser.parse(xml) as { ComicInfo?: Record<string, unknown> };
    doc = parsed.ComicInfo ?? {};
  } catch {
    return {};
  }
  const S = 'ComicInfo.xml';
  const get = (k: string) => {
    const v = clean(typeof doc[k] === 'object' ? undefined : doc[k]);
    return k === 'Summary' ? v : v && decode(v); // the summary is decoded (and stripped) below
  };
  const out: Partial_ = { credits: {} };

  const series = get('Series');
  const number = get('Number');
  const title = get('Title');
  if (series) out.series = found(series, S, 'high');
  if (number) out.issueNumber = found(number, S, 'high');
  const volume = get('Volume');
  if (volume && volume !== '-1') out.volume = found(volume, S, 'high');
  const arc = get('StoryArc');
  if (arc) out.storyArc = found(arc, S, 'high');
  if (title) out.title = found(title, S, 'high');
  else if (series) out.title = found(`${series}${number ? ` #${number}` : ''}`, S, 'medium', 'Built from the series name and issue number; no title was stored in the file.');

  const publisher = get('Publisher') ?? get('Imprint');
  if (publisher) out.publisher = found(publisher, S, 'high');
  const year = Number(get('Year'));
  if (yearOk(year)) out.publishedYear = found(year, S, 'high');
  const month = Number(get('Month'));
  if (Number.isInteger(month) && month >= 1 && month <= 12) out.publishedMonth = found(month, S, 'high');

  const genres = (get('Genre') ?? '').split(/\s*[,;]\s*/).filter(Boolean);
  if (genres[0]) out.genre = found(genres[0], S, 'high');
  const tags = [...genres.slice(1), ...(get('Tags') ?? '').split(/\s*[,;]\s*/).filter(Boolean)].filter((t, i, a) => a.indexOf(t) === i).slice(0, 12);
  if (tags.length) out.tags = found(tags, S, 'high');

  const lang = languageName(get('LanguageISO'));
  if (lang) out.language = found(lang, S, 'high');
  const age = get('AgeRating');
  if (age && !/^(unknown|rating pending)$/i.test(age)) out.ageRating = found(age, S, 'high');
  const summary = get('Summary');
  if (summary) out.synopsis = found(stripTags(summary).slice(0, 4000), S, 'high');
  const chars = (get('Characters') ?? '').split(/\s*[,;]\s*/).filter(Boolean).slice(0, 40);
  if (chars.length) out.characters = found(chars, S, 'high');
  if (/yesandrighttoleft/i.test(get('Manga') ?? '')) out.readingDirection = found('rtl', S, 'high');

  const map: Array<[string, CreditRole]> = [['Writer', 'writer'], ['Penciller', 'penciler'], ['Inker', 'inker'], ['Colorist', 'colorist'], ['Letterer', 'letterer'], ['CoverArtist', 'cover_artist']];
  for (const [key, role] of map) {
    const names = splitNames(get(key), false); // the file's own credits are trusted; only text guessed from pages is checked for looking like a name
    if (names.length) out.credits![role] = found(names, S, 'high');
  }

  const pc = Number(get('PageCount'));
  if (Number.isInteger(pc) && pc > 0) out.declaredPageCount = pc;
  const pagesNode = (doc['Pages'] as { Page?: unknown } | undefined)?.Page;
  const list = Array.isArray(pagesNode) ? pagesNode : pagesNode ? [pagesNode] : [];
  const front = list.find((p) => (p as Record<string, string>)['@_Type'] === 'FrontCover') as Record<string, string> | undefined;
  if (front && Number.isInteger(Number(front['@_Image']))) out.frontCoverIndex = Number(front['@_Image']);
  if (!Object.keys(out.credits!).length) delete out.credits;
  return out;
}

// ───────────────────────── the file name: "Series v02 #015 (2020).cbz" ─────────────────────────

export function parseFilename(fileName: string): Partial_ {
  const S = 'the file name';
  const stem = fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  const parens = [...stem.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]!);
  let base = stem.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const out: Partial_ = {};

  let year: number | undefined;
  let yearSure = false;
  for (const p of parens) {
    const m = p.match(/^(?:19[3-9]\d|20[0-4]\d)$/);
    if (m && yearOk(Number(m[0]))) {
      year = Number(m[0]);
      yearSure = true;
      break;
    }
  }
  if (!year) {
    const m = base.match(/\b(19[3-9]\d|20[0-4]\d)\b/);
    if (m && yearOk(Number(m[1]))) {
      year = Number(m[1]);
      base = base.replace(m[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }
  if (year) out.publishedYear = found(year, S, yearSure ? 'medium' : 'low');

  let volume: string | undefined;
  base = base.replace(/\b(?:v|vol\.?|volume)\s*0*(\d{1,3})\b/i, (_m, n: string) => {
    volume = n;
    return ' ';
  });
  let issue: string | undefined;
  let issueSure = false;
  base = base.replace(/(?:#|\bissue\s*|\bno\.?\s*)0*(\d{1,4}(?:\.\d)?)\b/i, (_m, n: string) => {
    issue = n;
    issueSure = true;
    return ' ';
  });
  base = base.replace(/\s+/g, ' ').replace(/[\s\-–—:,]+$/g, '').replace(/^[\s\-–—:,]+/g, '').trim();
  if (!issue && !volume) {
    const m = base.match(/^(.*[\p{L}].*?)\s+0*(\d{1,3})$/u);
    if (m) {
      base = m[1]!.replace(/[\s\-–—:,]+$/g, '');
      issue = m[2];
    }
  }
  if (volume) out.volume = found(volume, S, 'medium');
  if (issue) out.issueNumber = found(issue, S, issueSure ? 'medium' : 'low');
  if (base) {
    if (issue || volume) {
      out.series = found(base, S, 'medium');
      out.title = found(issue ? `${base} #${issue}` : `${base} Vol. ${volume}`, S, 'medium');
    } else {
      out.title = found(base, S, 'medium', 'Taken from the file name.');
    }
  }
  return out;
}

// ───────────────────────── a credits / indicia page (read by OCR, or pasted text) ─────────────────────────

const LABELS: Array<{ re: RegExp; roles: CreditRole[] }> = [
  { re: /(?:story\s*(?:and|&)\s*art|written\s*(?:and|&)\s*(?:illustrated|drawn)|words?\s*(?:and|&)\s*(?:art|pictures))\s*(?:by|:)?/i, roles: ['writer', 'artist'] },
  { re: /(?:written|script(?:ed)?|story|writer|words|plot)\s*(?:by|:|-)/i, roles: ['writer'] },
  { re: /(?:cover\s*(?:art|artist|by)|cover\s*:)\s*(?:by|:|-)?/i, roles: ['cover_artist'] },
  { re: /(?:pencil(?:s|ler|led)?|pencils\s*by)\s*(?:by|:|-)?/i, roles: ['penciler'] },
  { re: /(?:ink(?:s|er|ed)?)\s*(?:by|:|-)?/i, roles: ['inker'] },
  { re: /(?:colou?r(?:s|ist|ed|ing)?)\s*(?:by|:|-)?/i, roles: ['colorist'] },
  { re: /(?:letter(?:s|er|ed|ing)?)\s*(?:by|:|-)?/i, roles: ['letterer'] },
  { re: /(?:art(?:work)?|artist|illustrat(?:ed|ion|or)(?:s)?|drawn)\s*(?:by|:|-)/i, roles: ['artist'] },
];

export function parseCreditsText(text: string, source = 'text read from the pages (OCR)'): Partial_ {
  const out: Partial_ = { credits: {} };
  const lines = text.split(/\r?\n|\s{3,}/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (const line of lines) {
    for (const { re, roles } of LABELS) {
      const m = line.match(re);
      if (!m || m.index === undefined) continue;
      const names = splitNames(line.slice(m.index + m[0].length).replace(/[.]+$/, ''));
      if (!names.length) continue;
      for (const role of roles) if (!out.credits![role]) out.credits![role] = found(names, source, 'medium', 'Read from a labelled credit; check the spelling.');
      break;
    }
    const pub = line.match(/(?:published\s+by|publisher\s*[:-])\s*([\p{L}][\p{L}0-9&'’., -]{2,60})/iu);
    if (pub && !out.publisher) out.publisher = found(pub[1]!.replace(/[., ]+$/, '').trim(), source, 'medium', 'Read from the publishing credit.');
    const copy = line.match(/(?:©|\(c\)|copyright)\s*(19[3-9]\d|20[0-4]\d)\s+([\p{L}][\p{L}0-9&'’., -]{2,60})/iu);
    if (copy) {
      if (!out.publishedYear && yearOk(Number(copy[1]))) out.publishedYear = found(Number(copy[1]), source, 'low', 'Read from a copyright line.');
      if (!out.publisher) out.publisher = found(copy[2]!.replace(/[., ]+$/, '').replace(/\s+(all rights.*|inc\.?|llc\.?|ltd\.?)$/i, (x) => x).trim(), source, 'low', 'Read from a copyright line; it may be the rights holder, not the publisher.');
    }
    const issue = line.match(/(?:issue\s*|#|\bno\.?\s*)0*(\d{1,4})\b/i);
    if (issue && !out.issueNumber) out.issueNumber = found(issue[1]!, source, 'low');
    const vol = line.match(/\bvol(?:ume)?\.?\s*0*(\d{1,3})\b/i);
    if (vol && !out.volume) out.volume = found(vol[1]!, source, 'low');
  }
  if (!Object.keys(out.credits!).length) delete out.credits;
  return out;
}

// ───────────────────────── PDF metadata ─────────────────────────

export function fromPdf(info: { title?: string; author?: string; subject?: string; keywords?: string; language?: string }, outline: string[]): Partial_ {
  const S = 'the PDF’s own properties';
  const out: Partial_ = {};
  if (info.title && info.title.length > 1 && !/^(untitled|microsoft word|adobe)/i.test(info.title)) out.title = found(info.title.slice(0, 255), S, 'medium');
  const authors = splitNames(info.author);
  if (authors.length) out.credits = { writer: found(authors, S, 'low', 'The PDF’s Author field; it may name the person who made the file, not the writer.') };
  if (info.subject && info.subject.length > 40) out.synopsis = found(info.subject.slice(0, 2000), S, 'low', 'The PDF’s Subject field.');
  const kw = (info.keywords ?? '').split(/\s*[,;]\s*/).filter((k) => k && k.length < 40).slice(0, 10);
  if (kw.length) out.tags = found(kw, S, 'low');
  const lang = languageName(info.language);
  if (lang) out.language = found(lang, S, 'medium');
  for (const t of outline) {
    const m = t.match(/(?:issue|no\.?|#)\s*0*(\d{1,4})\b/i);
    if (m) {
      out.issueNumber = found(m[1]!, 'the PDF’s bookmarks', 'low');
      break;
    }
  }
  return out;
}

// ───────────────────────── merging ─────────────────────────

const SCALAR_KEYS = ['title', 'series', 'issueNumber', 'volume', 'storyArc', 'publisher', 'publishedYear', 'publishedMonth', 'genre', 'tags', 'language', 'ageRating', 'synopsis', 'characters', 'readingDirection'] as const;
/** the fields an admin is asked to check when they could not be found */
const EXPECTED = ['title', 'writer', 'artist', 'publisher', 'issueNumber', 'publishedYear', 'genre', 'synopsis'] as const;

/** `parts` is in priority order: the first source that has a field wins */
export function mergeExtraction(parts: Partial_[], extra: { pageCount: number; sources: string[]; fileName: string }): ComicExtraction {
  const result: ComicExtraction = { pageCount: extra.pageCount, missing: [], lowConfidence: [], warnings: [], sources: extra.sources };
  const r = result as unknown as Record<string, unknown>;
  for (const key of SCALAR_KEYS) {
    for (const p of parts) {
      const v = (p as Record<string, unknown>)[key];
      if (v) {
        r[key] = v;
        break;
      }
    }
  }
  const credits: Partial<Record<CreditRole, Found<string[]>>> = {};
  for (const role of CREDIT_ROLE_LIST) for (const p of parts) if (p.credits?.[role]) {
    credits[role] = p.credits[role];
    break;
  }
  if (Object.keys(credits).length) result.credits = credits;

  // a title is always needed to save a draft: fall back to the file name, and say so
  if (!result.title) result.title = found(extra.fileName.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ').trim() || 'Untitled comic', 'the file name', 'low', 'Nothing better was found.');

  const declared = parts.find((p) => p.declaredPageCount)?.declaredPageCount;
  if (declared && declared !== extra.pageCount) result.warnings.push(`The file says it has ${declared} pages but ${extra.pageCount} were found. Check the pages.`);

  for (const key of EXPECTED) {
    const v = key === 'writer' || key === 'artist' ? result.credits?.[key] : (r[key] as Found<unknown> | undefined);
    if (!v) result.missing.push(key);
  }
  for (const key of SCALAR_KEYS) if ((r[key] as Found<unknown> | undefined)?.confidence === 'low') result.lowConfidence.push(key);
  for (const [role, f] of Object.entries(result.credits ?? {})) if (f.confidence === 'low') result.lowConfidence.push(role);
  return result;
}

/** the part of an extraction the form stores per field: where it came from and how sure we are */
export function fieldMetaOf(e: ComicExtraction): Record<string, { source: string; confidence: Confidence; note?: string }> {
  const meta: Record<string, { source: string; confidence: Confidence; note?: string }> = {};
  for (const key of SCALAR_KEYS) {
    const f = (e as unknown as Record<string, Found<unknown> | undefined>)[key];
    if (f) meta[key] = { source: f.source, confidence: f.confidence, ...(f.note ? { note: f.note } : {}) };
  }
  for (const [role, f] of Object.entries(e.credits ?? {})) meta[role] = { source: f.source, confidence: f.confidence, ...(f.note ? { note: f.note } : {}) };
  meta.pageCount = { source: 'counted in the file', confidence: 'high' };
  return meta;
}
