/**
 * Comic files, without a database: archive formats (CBZ/ZIP, and a hand-built RAR for CBR), page ordering, ComicInfo.xml, file-name
 * and credits parsing, merging, page images, and (when the model is installed) real OCR of a generated credits page.
 */
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { strToU8, zipSync } from 'fflate';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ComicError, formatOf, naturalCompare, openArchive, selectPages, sniffContainer } from './lib/comicArchive.js';
import { buildPage, PageError, SPREAD_RATIO } from './lib/comicPages.js';
import { fromPdf, mergeExtraction, parseComicInfo, parseCreditsText, parseFilename, splitNames } from './lib/comicMeta.js';
import { ocrAvailable, ocrPages } from './lib/comicOcr.js';

const png = (w: number, h: number, r = 200, g = 60, b = 60) => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).png().toBuffer();
const u8 = (b: Buffer) => new Uint8Array(b);

// ---- a minimal RAR5 archive with stored files (there is no RAR writer to lean on, and a CBR test needs a real one) ----
function vint(n: number) {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}
function rarBlock(type: number, flags: number, body: Buffer, data?: Buffer) {
  const rest = Buffer.concat([vint(type), vint(flags), data ? vint(data.length) : Buffer.alloc(0), body]);
  const sized = Buffer.concat([vint(rest.length), rest]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32LE(zlib.crc32(sized));
  return Buffer.concat([crc, sized, data ?? Buffer.alloc(0)]);
}
function rar(files: Array<{ name: string; data: Buffer }>) {
  const parts = [Buffer.from('526172211a070100', 'hex'), rarBlock(1, 0, vint(0))];
  for (const f of files) {
    const name = Buffer.from(f.name);
    const dataCrc = Buffer.alloc(4);
    dataCrc.writeUInt32LE(zlib.crc32(f.data));
    parts.push(rarBlock(2, 0x02, Buffer.concat([vint(0x04), vint(f.data.length), vint(0x20), dataCrc, vint(0), vint(1), vint(name.length), name]), f.data));
  }
  parts.push(rarBlock(5, 0, vint(0)));
  return Buffer.concat(parts);
}

describe('file types and names', () => {
  it('judges a file by its content, then pairs it with the name', async () => {
    const zip = Buffer.from(zipSync({ 'a.png': u8(await png(60, 60)) }));
    expect(sniffContainer(zip)).toBe('zip');
    expect(sniffContainer(Buffer.from('%PDF-1.7\n'))).toBe('pdf');
    expect(sniffContainer(rar([{ name: 'a.png', data: Buffer.from('x') }]))).toBe('rar');
    expect(sniffContainer(Buffer.from('MZ\x90\x00 an executable'))).toBeNull();
    expect(formatOf('Saga 01.cbz', 'zip')).toBe('cbz');
    expect(formatOf('Saga.zip', 'zip')).toBe('zip');
    expect(formatOf('Saga.cbr', 'rar')).toBe('cbr');
    expect(formatOf('Saga.cbr', 'zip')).toBe('cbz'); // many ".cbr" files are really ZIPs
    expect(formatOf('Saga.pdf', 'pdf')).toBe('pdf');
    expect(formatOf('Saga.pdf', 'zip')).toBeNull(); // a ZIP renamed to .pdf
    expect(formatOf('Saga.exe', 'zip')).toBeNull();
    expect(formatOf('Saga.cbz', null)).toBeNull();
  });
});

describe('page order and selection', () => {
  it('sorts the way a person counts', () => {
    const names = ['page10.jpg', 'page2.jpg', 'page1.jpg', 'page01a.jpg'];
    expect(names.sort(naturalCompare)).toEqual(['page1.jpg', 'page01a.jpg', 'page2.jpg', 'page10.jpg']);
    const e = ['Ch 10/002.jpg', 'Ch 2/010.jpg', 'Ch 2/002.jpg', 'Ch 10/001.jpg'].map((name) => ({ name, size: 10 }));
    expect(selectPages(e).pages.map((p) => p.name)).toEqual(['Ch 2/002.jpg', 'Ch 2/010.jpg', 'Ch 10/001.jpg', 'Ch 10/002.jpg']);
  });

  it('ignores junk, finds ComicInfo.xml and a cover, and keeps a cover-only page as a page', () => {
    const files = ['__MACOSX/._001.jpg', '.hidden.jpg', 'Thumbs.db', 'notes.txt', '002.jpg', '001.jpg', '003.png', 'cover.jpg', 'sub/ComicInfo.xml', 'empty.jpg'];
    const sel = selectPages(files.map((name) => ({ name, size: name === 'empty.jpg' ? 0 : 100 })));
    expect(sel.pages.map((p) => p.name)).toEqual(['001.jpg', '002.jpg', '003.png']);
    expect(sel.cover?.name).toBe('cover.jpg');
    expect(sel.comicInfo?.name).toBe('sub/ComicInfo.xml');
    const small = selectPages([{ name: 'cover.jpg', size: 5 }, { name: '001.jpg', size: 5 }]);
    expect(small.cover).toBeNull(); // too few pages to give one up
    expect(small.pages).toHaveLength(2);
  });
});

describe('opening archives', () => {
  it('reads a CBZ: pages, metadata file and cover, in memory', async () => {
    const a = await png(120, 180, 255, 0, 0);
    const b = await png(120, 180, 0, 255, 0);
    const c = await png(120, 180, 0, 0, 255);
    const zip = Buffer.from(zipSync({ '2.png': u8(b), '10.png': u8(c), '1.png': u8(a), 'cover.png': u8(a), 'ComicInfo.xml': strToU8('<ComicInfo><Series>X</Series></ComicInfo>') }));
    const arc = await openArchive(zip, 'zip');
    const sel = selectPages(arc.entries);
    expect(sel.pages.map((p) => p.name)).toEqual(['1.png', '2.png', '10.png']);
    expect(sel.cover?.name).toBe('cover.png');
    expect((await arc.read('2.png')).equals(b)).toBe(true);
    expect((await arc.read('ComicInfo.xml')).toString()).toContain('<Series>X</Series>');
  });

  it('reads a CBR (RAR5, stored files)', async () => {
    const a = await png(100, 150, 10, 20, 30);
    const archive = await openArchive(rar([{ name: '002.png', data: a }, { name: '001.png', data: a }]), 'rar');
    expect(selectPages(archive.entries).pages.map((p) => p.name)).toEqual(['001.png', '002.png']);
    expect((await archive.read('001.png')).equals(a)).toBe(true);
  });

  it('refuses damaged and dangerous archives with a clear reason', async () => {
    await expect(openArchive(Buffer.from('PK\x03\x04 this is not a real zip at all'), 'zip')).rejects.toMatchObject({ code: 'corrupt' });
    await expect(openArchive(Buffer.concat([Buffer.from('526172211a070100', 'hex'), Buffer.from('garbage garbage garbage')]), 'rar')).rejects.toBeInstanceOf(ComicError);
    // 3 MB of zeros compresses to a few KB: far more than any image does, so it is treated as a zip bomb
    const bomb = Buffer.from(zipSync({ 'page.png': new Uint8Array(3 * 1024 * 1024) }, { level: 9 }));
    await expect(openArchive(bomb, 'zip')).rejects.toMatchObject({ code: 'unsafe' });
  });
});

describe('ComicInfo.xml', () => {
  const xml = `<?xml version="1.0"?><ComicInfo><Title>The Long Night</Title><Series>Nightwatch</Series><Number>12</Number><Volume>2</Volume>
    <StoryArc>Winter Falls</StoryArc><Publisher>Acme Comics</Publisher><Year>2019</Year><Month>6</Month><Genre>Horror, Mystery</Genre><Tags>vampires, night</Tags>
    <LanguageISO>en</LanguageISO><AgeRating>Teen</AgeRating><Summary>&lt;p&gt;A watch that never ends.&lt;/p&gt;</Summary><Characters>Mara Voss, Jonas Pike</Characters>
    <Writer>Jane Doe, Sam Roe</Writer><Penciller>John Smith</Penciller><Inker>Ann Lee</Inker><Colorist>Bo Chen</Colorist><Letterer>Cy Park</Letterer><CoverArtist>Di Ross</CoverArtist>
    <Manga>YesAndRightToLeft</Manga><PageCount>3</PageCount><Pages><Page Image="0" Type="FrontCover"/><Page Image="1"/></Pages></ComicInfo>`;

  it('reads every field with high confidence', () => {
    const p = parseComicInfo(xml);
    expect(p.title?.value).toBe('The Long Night');
    expect(p.series?.value).toBe('Nightwatch');
    expect(p.issueNumber?.value).toBe('12');
    expect(p.volume?.value).toBe('2');
    expect(p.storyArc?.value).toBe('Winter Falls');
    expect(p.publisher?.value).toBe('Acme Comics');
    expect([p.publishedYear?.value, p.publishedMonth?.value]).toEqual([2019, 6]);
    expect(p.genre?.value).toBe('Horror');
    expect(p.tags?.value).toEqual(['Mystery', 'vampires', 'night']);
    expect(p.language?.value).toBe('English');
    expect(p.ageRating?.value).toBe('Teen');
    expect(p.synopsis?.value).toBe('A watch that never ends.');
    expect(p.characters?.value).toEqual(['Mara Voss', 'Jonas Pike']);
    expect(p.readingDirection?.value).toBe('rtl');
    expect(p.credits?.writer?.value).toEqual(['Jane Doe', 'Sam Roe']);
    expect(p.credits?.penciler?.value).toEqual(['John Smith']);
    expect(p.credits?.cover_artist?.value).toEqual(['Di Ross']);
    expect(p.frontCoverIndex).toBe(0);
    expect(p.declaredPageCount).toBe(3);
    expect(Object.values(p).filter((v) => v && typeof v === 'object' && 'confidence' in v).every((v) => (v as { confidence: string }).confidence === 'high')).toBe(true);
  });

  it('builds a title from series and number when none is stored, and ignores unusable values', () => {
    const p = parseComicInfo('<ComicInfo><Series>Saga</Series><Number>5</Number><Year>1066</Year><Month>13</Month><AgeRating>Unknown</AgeRating><Volume>-1</Volume></ComicInfo>');
    expect(p.title).toMatchObject({ value: 'Saga #5', confidence: 'medium' });
    expect(p.publishedYear).toBeUndefined();
    expect(p.publishedMonth).toBeUndefined();
    expect(p.ageRating).toBeUndefined();
    expect(p.volume).toBeUndefined();
  });

  it('survives hostile XML without expanding anything', () => {
    const bomb = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]><ComicInfo><Title>&c;</Title></ComicInfo>';
    const p = parseComicInfo(bomb);
    expect((p.title?.value ?? '').length).toBeLessThan(100);
    expect(parseComicInfo('<<<not xml')).toEqual({});
    expect(parseComicInfo('')).toEqual({});
  });
});

describe('file names', () => {
  it.each([
    ['Batman 012 (2019).cbz', { series: 'Batman', issue: '12', year: 2019, title: 'Batman #12' }],
    ['Amazing Spider-Man v02 #015 (2020) (Digital).cbz', { series: 'Amazing Spider-Man', volume: '2', issue: '15', year: 2020 }],
    ['Saga - Issue 5 (of 12).cbr', { series: 'Saga', issue: '5' }],
    ['Berserk_Vol_3.pdf', { series: 'Berserk', volume: '3', title: 'Berserk Vol. 3' }],
    ['My Indie Comic.pdf', { title: 'My Indie Comic' }],
  ])('reads %s', (name, want: { series?: string; issue?: string; volume?: string; year?: number; title?: string }) => {
    const p = parseFilename(name);
    if (want.series) expect(p.series?.value).toBe(want.series);
    else expect(p.series).toBeUndefined();
    if (want.issue) expect(p.issueNumber?.value).toBe(want.issue);
    if (want.volume) expect(p.volume?.value).toBe(want.volume);
    if (want.year) expect(p.publishedYear?.value).toBe(want.year);
    if (want.title) expect(p.title?.value).toBe(want.title);
  });

  it('never claims more than a file name can tell: no writer, artist or publisher, and low confidence for a bare number', () => {
    const p = parseFilename('Mystery Tales 7.cbz');
    expect(p.issueNumber).toMatchObject({ value: '7', confidence: 'low' });
    expect(p.credits).toBeUndefined();
    expect(p.publisher).toBeUndefined();
  });
});

describe('credits text (what OCR reads)', () => {
  it('finds labelled credits, a publisher and a copyright year', () => {
    const p = parseCreditsText(`NIGHTWATCH #12
      Written by Jane Doe & Sam Roe
      Art by John Smith
      Inks: Ann Lee
      Colors by Bo Chen
      Lettering: Cy Park
      Cover by Di Ross
      Published by Acme Comics
      © 2019 Acme Comics. All rights reserved.`);
    expect(p.credits?.writer?.value).toEqual(['Jane Doe', 'Sam Roe']);
    expect(p.credits?.artist?.value).toEqual(['John Smith']);
    expect(p.credits?.inker?.value).toEqual(['Ann Lee']);
    expect(p.credits?.colorist?.value).toEqual(['Bo Chen']);
    expect(p.credits?.letterer?.value).toEqual(['Cy Park']);
    expect(p.credits?.cover_artist?.value).toEqual(['Di Ross']);
    expect(p.publisher?.value).toBe('Acme Comics');
    expect(p.publishedYear?.value).toBe(2019);
    expect(p.issueNumber?.value).toBe('12');
    expect(p.credits?.writer?.confidence).toBe('medium');
  });

  it('handles "story and art by" and ignores noise that is not a name', () => {
    const p = parseCreditsText('STORY AND ART BY Mina Kato\nWritten by 4 8 15 16 23 42 lorem ipsum dolor sit amet\n');
    expect(p.credits?.writer?.value).toEqual(['Mina Kato']);
    expect(p.credits?.artist?.value).toEqual(['Mina Kato']);
    expect(parseCreditsText('just some words on a page').credits).toBeUndefined();
  });

  it('splits names and rejects what is not a name', () => {
    expect(splitNames('Jane Doe, Sam Roe and Ann Lee; Bo Chen / Cy Park')).toEqual(['Jane Doe', 'Sam Roe', 'Ann Lee', 'Bo Chen', 'Cy Park']);
    expect(splitNames('ACME 2019 inc., lower case words')).toEqual([]);
    expect(splitNames(undefined)).toEqual([]);
  });
});

describe('merging sources', () => {
  it('prefers ComicInfo, then the PDF, then OCR, then the file name, field by field', () => {
    const info = parseComicInfo('<ComicInfo><Series>Nightwatch</Series><Number>12</Number><Writer>Jane Doe</Writer></ComicInfo>');
    const pdf = fromPdf({ title: 'Wrong Title', author: 'Some Person' }, []);
    const name = parseFilename('Nightwatch 99 (2001).cbz');
    const m = mergeExtraction([info, pdf, name], { pageCount: 20, sources: ['ComicInfo.xml', 'the file name'], fileName: 'Nightwatch 99 (2001).cbz' });
    expect(m.issueNumber?.value).toBe('12'); // not the 99 from the name
    expect(m.credits?.writer?.value).toEqual(['Jane Doe']); // not the PDF author
    expect(m.publishedYear?.value).toBe(2001); // only the file name had a year
    expect(m.title?.value).toBe('Nightwatch #12');
  });

  it('leaves unknown fields blank and lists them as missing, instead of inventing them', () => {
    const m = mergeExtraction([parseFilename('untitled.cbz')], { pageCount: 5, sources: ['the file name'], fileName: 'untitled.cbz' });
    expect(m.credits).toBeUndefined();
    expect(m.publisher).toBeUndefined();
    expect(m.issueNumber).toBeUndefined();
    expect(m.missing).toEqual(expect.arrayContaining(['writer', 'artist', 'publisher', 'issueNumber', 'publishedYear', 'synopsis', 'genre']));
    expect(m.title?.value).toBe('untitled');
  });

  it('flags low-confidence fields and a page count that disagrees with the file', () => {
    const info = parseComicInfo('<ComicInfo><Series>S</Series><PageCount>9</PageCount></ComicInfo>');
    const name = parseFilename('S 7.cbz');
    const m = mergeExtraction([info, name], { pageCount: 5, sources: [], fileName: 'S 7.cbz' });
    expect(m.lowConfidence).toContain('issueNumber');
    expect(m.warnings.join(' ')).toMatch(/9 pages but 5/);
  });
});

describe('page images', () => {
  it('makes a thumbnail, a standard and a zoom size, in WebP, never enlarging', async () => {
    const built = await buildPage(await png(1600, 2400));
    const [t, s, z] = await Promise.all([built.thumb, built.std, built.zoom].map((b) => sharp(b).metadata()));
    expect([t!.format, s!.format, z!.format]).toEqual(['webp', 'webp', 'webp']);
    expect(t!.width!).toBeLessThanOrEqual(260);
    expect(s!.width!).toBeLessThanOrEqual(1100);
    expect(z!.width!).toBeLessThanOrEqual(2000);
    expect(z!.width!).toBeGreaterThan(s!.width!);
    expect(built.spread).toBe(false);
    expect(built.width / built.height).toBeCloseTo(1600 / 2400, 1);
    const small = await buildPage(await png(300, 450));
    expect((await sharp(small.zoom).metadata()).width).toBe(300);
  });

  it('marks a wide page as a double-page spread, and refuses what is not an image', async () => {
    const wide = await buildPage(await png(2400, 1200));
    expect(wide.spread).toBe(true);
    expect(2400 / 1200).toBeGreaterThan(SPREAD_RATIO);
    await expect(buildPage(Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toBeInstanceOf(PageError);
    await expect(buildPage(Buffer.from('not an image'))).rejects.toBeInstanceOf(PageError);
    await expect(buildPage(await png(20, 20))).rejects.toBeInstanceOf(PageError);
  });
});

describe('OCR', () => {
  it.runIf(ocrAvailable())('reads the credits off a generated page and parses them', async () => {
    GlobalFonts.registerFromPath(fileURLToPath(import.meta.resolve('@fontsource/inter-tight/files/inter-tight-latin-700-normal.woff')), 'TestTight');
    const canvas = createCanvas(1400, 900);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1400, 900);
    ctx.fillStyle = '#000';
    ctx.font = '64px TestTight';
    ['Written by Jane Doe', 'Art by John Smith', 'Published by Acme Comics'].forEach((line, i) => ctx.fillText(line, 80, 200 + i * 150));
    const [text] = await ocrPages([await canvas.encode('png')]);
    const p = parseCreditsText(text ?? '');
    expect(p.credits?.writer?.value).toEqual(['Jane Doe']);
    expect(p.credits?.artist?.value).toEqual(['John Smith']);
    expect(p.publisher?.value).toMatch(/Acme Comics/);
  }, 120_000);
});
