import { useEffect, useState } from 'react';
import { assetUrl } from '../lib/apiOrigin';
import { imageUrl } from '../visuals/heroConfig';
import { useHomepage, useSectionText } from './HomepageProvider';
import { safeHref } from './resolve';
import type { Banner, PromoCard, Tone } from './types';

/* The home page's admin-managed blocks: announcement, banners, promo cards and featured books.
   They use the same type, colours and spacing as the rest of the page. */

const TONES: Record<Tone, { panel: string; text: string; muted: string; button: string }> = {
  dark: { panel: 'bg-[#1c4238]', text: 'text-white', muted: 'text-white/70', button: 'bg-white text-[#1c4238] hover:bg-[#f5f5f7]' },
  light: { panel: 'bg-white border border-[#1c4238]/10', text: 'text-[#1c4238]', muted: 'text-[#6e6e73]', button: 'bg-[#1c4238] text-white hover:bg-[#12302a]' },
  accent: { panel: 'bg-[#ff6b5d]', text: 'text-[#1c4238]', muted: 'text-[#1c4238]/75', button: 'bg-[#1c4238] text-white hover:bg-[#12302a]' },
};

const BUTTON = 'inline-flex items-center gap-2 rounded-full px-6 py-3 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0a58ca]';

/** a short message under the navigation, until it is dismissed or the page is scrolled */
export function AnnouncementBar() {
  const { content, preview } = useHomepage();
  const a = content.announcement;
  const key = `openshelves.announcement.${a.text.length}.${a.text.slice(0, 24)}`;
  const [closed, setClosed] = useState(() => {
    try {
      return preview === 'none' && localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 240);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  if (!a.enabled || !a.text.trim() || closed) return null;
  const tone = TONES[a.tone];
  const href = safeHref(a.linkUrl);
  return (
    <div role="region" aria-label="Announcement" className={`fixed left-1/2 top-[84px] z-40 w-[min(92vw,44rem)] -translate-x-1/2 transition-opacity duration-300 ${scrolled ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
      <div className={`flex items-center justify-between gap-3 rounded-full px-5 py-2.5 text-[13px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.12)] ${tone.panel} ${tone.text}`}>
        <p className="min-w-0 flex-1 truncate sm:whitespace-normal">
          {a.text}
          {href && a.linkLabel && (
            <>
              {' '}
              <a href={href} className="underline underline-offset-2">
                {a.linkLabel}
              </a>
            </>
          )}
        </p>
        {a.dismissible && (
          <button
            type="button"
            aria-label="Dismiss announcement"
            onClick={() => {
              setClosed(true);
              try {
                localStorage.setItem(key, '1');
              } catch {
                /* ignore */
              }
            }}
            className="grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-full hover:bg-black/10"
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function BannerBlock({ banner }: { banner: Banner }) {
  const tone = TONES[banner.tone];
  const href = safeHref(banner.buttonUrl);
  const img = banner.imageSrc ? imageUrl(banner.imageSrc) : null;
  return (
    <section id={`banner-${banner.id}`} className="relative bg-[#f5f5f7] px-4 py-10 sm:px-8 lg:px-16" aria-label={banner.title || 'Banner'}>
      <div className={`mx-auto grid max-w-[90rem] items-center gap-8 overflow-hidden rounded-[24px] p-8 sm:p-12 ${img ? 'lg:grid-cols-[1fr_minmax(0,28rem)]' : ''} ${tone.panel}`}>
        <div className="space-y-4">
          {banner.title && <h2 className={`premotio-h2 ${tone.text}`}>{banner.title}</h2>}
          {banner.text && <p className={`max-w-xl text-base font-medium ${tone.muted}`}>{banner.text}</p>}
          {href && banner.buttonLabel && (
            <a href={href} className={`${BUTTON} ${tone.button}`}>
              {banner.buttonLabel}
            </a>
          )}
        </div>
        {img && <img src={img} alt="" loading="lazy" className="max-h-72 w-full rounded-2xl object-cover" />}
      </div>
    </section>
  );
}

function PromoItem({ card }: { card: PromoCard }) {
  const tone = TONES[card.tone];
  const href = safeHref(card.buttonUrl);
  const img = card.imageSrc ? imageUrl(card.imageSrc) : null;
  return (
    <article className={`flex flex-col gap-4 rounded-[20px] p-6 ${tone.panel} ${tone.text}`}>
      {img ? <img src={img} alt="" loading="lazy" className="h-40 w-full rounded-xl object-cover" /> : card.emoji ? <span aria-hidden="true" className="text-4xl">{card.emoji}</span> : null}
      <h3 className="font-heading text-2xl font-medium tracking-tight">{card.title}</h3>
      {card.text && <p className={`text-[15px] leading-snug ${tone.muted}`}>{card.text}</p>}
      {href && card.buttonLabel && (
        <a href={href} className={`${BUTTON} mt-auto w-fit ${tone.button}`}>
          {card.buttonLabel}
        </a>
      )}
    </article>
  );
}

/** cards for offers, gifts or news; the section is left out entirely when there are none */
export function PromoCardsSection() {
  const { content } = useHomepage();
  const t = useSectionText('promos');
  const cards = content.promos.filter((c) => c.enabled && (c.title || c.text));
  if (cards.length === 0) return null;
  return (
    <section id="offers" className="relative border-t border-[#1c4238]/10 bg-[#f5f5f7] px-4 py-20 sm:px-8 lg:px-16 lg:py-28">
      <div className="mx-auto max-w-[90rem]">
        <div className="mb-10 max-w-2xl">
          {t('eyebrow') && <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">{t('eyebrow')}</span>}
          {t('title') && <h2 className="premotio-h2 mt-2 text-[#1c4238]">{t('title')}</h2>}
          {t('subtitle') && <p className="mt-3 text-base text-[#6e6e73]">{t('subtitle')}</p>}
        </div>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((c) => (
            <PromoItem key={c.id} card={c} />
          ))}
        </div>
      </div>
    </section>
  );
}

/** books from the library, chosen by hand or by a rule in the admin; nothing is shown when there are none */
export function FeaturedBooksSection() {
  const { featuredBooks } = useHomepage();
  const t = useSectionText('featured');
  if (featuredBooks.length === 0) return null;
  const href = safeHref(t('buttonUrl'), '/library');
  return (
    <section id="featured" className="relative border-t border-[#1c4238]/10 bg-[#f5f5f7] px-4 py-20 sm:px-8 lg:px-16 lg:py-28">
      <div className="mx-auto max-w-[90rem]">
        <div className="mb-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            {t('eyebrow') && <span className="text-xs font-medium uppercase tracking-wider text-[#6e6e73]">{t('eyebrow')}</span>}
            <h2 className="premotio-h2 mt-2 text-[#1c4238]">{t('title')}</h2>
          </div>
          {t('subtitle') && <p className="max-w-sm text-sm text-[#6e6e73]">{t('subtitle')}</p>}
        </div>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:grid-cols-6">
          {featuredBooks.map((b) => (
            <li key={b.id}>
              <a href={`/books/${b.slug}`} className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0a58ca]">
                <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-[#e9e6dd] shadow-[0_14px_30px_rgba(0,0,0,0.12)] transition-transform duration-300 group-hover:-translate-y-1">
                  {b.thumbUrl || b.coverUrl ? <img src={assetUrl(b.thumbUrl ?? b.coverUrl)!} alt={`Cover of ${b.title}`} loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center p-3 text-center text-sm font-semibold">{b.title}</div>}
                  {b.status === 'coming_soon' && <span className="absolute left-2.5 top-2.5 rounded-full bg-[#1c4238] px-2.5 py-1 text-[11px] font-medium text-white">Coming soon</span>}
                </div>
                <h3 className="mt-3 text-[15px] font-semibold leading-snug tracking-tight text-[#1c4238]">{b.title}</h3>
                <p className="mt-0.5 text-[13px] text-[#6e6e73]">{b.authors.map((a) => a.name).join(', ')}</p>
              </a>
            </li>
          ))}
        </ul>
        {t('buttonLabel') && (
          <div className="mt-10">
            <a href={href} className={`${BUTTON} bg-[#1c4238] text-white hover:bg-[#12302a]`}>
              {t('buttonLabel')}
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

/** the bar across the top of a full-page preview of unpublished changes */
export function PreviewBar() {
  const { preview } = useHomepage();
  if (preview !== 'tab') return null;
  return (
    <div role="status" className="fixed inset-x-0 bottom-0 z-[100] flex flex-wrap items-center justify-between gap-3 bg-[#1c4238] px-5 py-3 text-sm text-white">
      <span>
        <strong>Preview.</strong> This is the homepage with your unpublished changes, as visitors will see it once published. Nothing here is live.
      </span>
      <a href="/admin/homepage" className="rounded-full bg-white px-4 py-1.5 font-medium text-[#1c4238]">
        Back to the editor
      </a>
    </div>
  );
}
