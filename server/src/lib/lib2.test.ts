import { describe, expect, it } from 'vitest';
import { isSafeUrl, sniffFile } from './files.js';
import { assertSafeSvg, ImageError } from './images.js';
import { visualConfigSchema, visualObjectSchema, defaultConfig } from './visuals.js';

describe('uploaded sample files', () => {
  it('recognises PDFs and audio by their first bytes', () => {
    expect(sniffFile(Buffer.from('%PDF-1.7\n....'))?.kind).toBe('pdf');
    expect(sniffFile(Buffer.concat([Buffer.from('ID3\x04\x00'), Buffer.alloc(20)]))).toMatchObject({ kind: 'audio', ext: 'mp3' });
    expect(sniffFile(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypM4A '), Buffer.alloc(8)]))).toMatchObject({ ext: 'm4a' });
    expect(sniffFile(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(20)]))).toMatchObject({ ext: 'ogg' });
    expect(sniffFile(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8)]))).toMatchObject({ ext: 'wav' });
  });
  it('refuses everything else, whatever it is called', () => {
    expect(sniffFile(Buffer.from('MZ\x90\x00 an executable pretending to be chapter1.pdf'))).toBeNull();
    expect(sniffFile(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(sniffFile(Buffer.alloc(4))).toBeNull();
  });
  it('allows only http(s) links', () => {
    expect(isSafeUrl('https://example.com/buy?x=1')).toBe(true);
    expect(isSafeUrl('http://example.com')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,<script>', 'file:///etc/passwd', 'ftp://x.y', '//evil.example', 'not a url']) expect(isSafeUrl(bad)).toBe(false);
  });
});

describe('SVG uploads', () => {
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="10" height="10"/></svg>';
  it('accepts a plain SVG, including internal references', () => {
    expect(() => assertSafeSvg(ok)).not.toThrow();
  });
  it('refuses scripts, event handlers and links to other files or sites', () => {
    for (const bad of [
      '<svg><script>alert(1)</script></svg>',
      '<svg><circle onload="x()"/></svg>',
      '<svg><image href="https://evil.example/a.png"/></svg>',
      '<svg><image xlink:href="file:///c:/secrets"/></svg>',
      '<svg><rect fill="url(https://evil.example/x)"/></svg>',
      '<svg><foreignObject/></svg>',
      '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg/>',
      '<svg><style>@import "x.css";</style></svg>',
    ]) expect(() => assertSafeSvg(bad), bad).toThrow(ImageError);
  });
});

describe('homepage visuals settings', () => {
  it('ships a valid default design with unique ids', async () => {
    const cfg = await defaultConfig();
    expect(visualConfigSchema.safeParse(cfg).success).toBe(true);
    expect(new Set(cfg.objects.map((o) => o.id)).size).toBe(cfg.objects.length);
  });
  it('rejects values outside their limits and unknown fields', async () => {
    const base = (await defaultConfig()).objects[0]!;
    expect(visualObjectSchema.safeParse(base).success).toBe(true);
    for (const patch of [{ size: 9 }, { opacity: 0 }, { blur: 2 }, { speed: -1 }, { x: 80 }, { color: 'red' }, { zIndex: 1.5 }, { style: 'spiral' }, { src: 'https://evil.example/x.png' }, { src: '/covers/../../etc/passwd' }, { responsive: { mobile: { size: 99 }, tablet: {}, desktop: {} } }, { extra: true }]) {
      expect(visualObjectSchema.safeParse({ ...base, ...patch }).success, JSON.stringify(patch)).toBe(false);
    }
  });
  it('needs the content that matches the type', async () => {
    const base = (await defaultConfig()).objects[0]!;
    expect(visualObjectSchema.safeParse({ ...base, kind: 'emoji', src: null, emoji: null }).success).toBe(false);
    expect(visualObjectSchema.safeParse({ ...base, kind: 'icon', src: null, icon: null }).success).toBe(false);
    expect(visualObjectSchema.safeParse({ ...base, kind: 'icon', src: null, icon: 'star' }).success).toBe(true);
    expect(visualObjectSchema.safeParse({ ...base, src: 'media:0b7d7f0c-6b1c-4e1e-9f43-0a1b2c3d4e5f' }).success).toBe(true);
  });
});
