import React from 'react';
import { ArrowUp } from 'lucide-react';
import { useSectionText } from '../../homepage/HomepageProvider';

export const Footer: React.FC = () => {
  const t = useSectionText('footer');
  return (
    <footer className="relative bg-[#000000] text-[#f5f5f7] pt-20 pb-12 px-4 sm:px-8 lg:px-16 overflow-hidden">
      <div className="max-w-[90rem] mx-auto">
        {/* Top Split Row: Large Inverse Claim + 3 Link Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 pb-20 border-b border-[#2c2c2e]">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="premotio-h2 text-[#f5f5f7] max-w-md">
              {t('claim')}
            </h2>
            <a
              href={`mailto:${t('email')}`}
              className="inline-block text-sm font-medium text-[#98989d] hover:text-white transition-colors"
            >
              {t('email')}
            </a>
          </div>

          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-8 text-sm">
            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#98989d]">Product</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a href="#library" className="hover:text-[#98989d] transition-colors">
                    Library
                  </a>
                </li>
                <li>
                  <a href="/library" className="hover:text-[#98989d] transition-colors">
                    Browse all books
                  </a>
                </li>
                <li>
                  <a href="#formations" className="hover:text-[#98989d] transition-colors">
                    Formations
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="hover:text-[#98989d] transition-colors">
                    How it works
                  </a>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-[#98989d] transition-colors">
                    Pricing
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#98989d]">Socials</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a
                    href="https://instagram.com"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#98989d] transition-colors"
                  >
                    Instagram
                  </a>
                </li>
                <li>
                  <a
                    href="https://tiktok.com"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#98989d] transition-colors"
                  >
                    TikTok
                  </a>
                </li>
                <li>
                  <a href="#community" className="hover:text-[#98989d] transition-colors">
                    Community
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#98989d]">Support</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a href="#faq" className="hover:text-[#98989d] transition-colors">
                    FAQ
                  </a>
                </li>
                <li>
                  <a href="#catalog" className="hover:text-[#98989d] transition-colors">
                    Catalog
                  </a>
                </li>
                <li>
                  <a
                    href={`mailto:${t('email')}`}
                    className="hover:text-[#98989d] transition-colors"
                  >
                    Contact
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Bottom Oversized Squircle Emblem + Wordmark & Metadata */}
        <div className="pt-14 space-y-12">
          <div className="flex items-center gap-4 sm:gap-6">
            <div className="w-14 h-14 sm:w-20 sm:h-20 rounded-[16px] sm:rounded-[20px] bg-white flex items-center justify-center shrink-0">
              <svg width="36" height="36" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                <rect
                  x="3.5"
                  y="4.5"
                  width="5.5"
                  height="9.5"
                  rx="1.2"
                  transform="rotate(-14 3.5 4.5)"
                  fill="#1d1d1f"
                  fillOpacity="0.35"
                />
                <rect x="6.5" y="3.5" width="5.5" height="10" rx="1.2" fill="#1d1d1f" fillOpacity="0.65" />
                <rect
                  x="9.5"
                  y="3.5"
                  width="5.5"
                  height="10"
                  rx="1.2"
                  transform="rotate(12 9.5 3.5)"
                  fill="#1d1d1f"
                />
              </svg>
            </div>
            <span className="font-heading font-medium text-[clamp(2.75rem,7vw,6.25rem)] leading-none tracking-[-0.03em] text-white">
              booknest
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#98989d]">
            <span>© {new Date().getFullYear()} booknest · OpenShelves Club</span>
            <a
              href="#"
              className="inline-flex items-center gap-1.5 text-[#f5f5f7] hover:text-[#98989d] transition-colors font-medium"
            >
              <span>Back to top</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </a>
            <span>Curated monthly hardcovers</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
