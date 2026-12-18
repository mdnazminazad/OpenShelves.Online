import React from 'react';
import { ArrowUp } from 'lucide-react';
import { useSectionText } from '../../homepage/HomepageProvider';

export const Footer: React.FC = () => {
  const t = useSectionText('footer');
  return (
    <footer className="relative bg-[#12302a] text-[#f5f5f7] pt-20 pb-12 px-4 sm:px-8 lg:px-16 overflow-hidden">
      <div className="max-w-[90rem] mx-auto">
        {/* Top Split Row: Large Inverse Claim + 3 Link Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 pb-20 border-b border-[#c19d57]/40">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="premotio-h2 text-[#f5f5f7] max-w-md">
              {t('claim')}
            </h2>
            <a
              href={`mailto:${t('email')}`}
              className="inline-block text-sm font-medium text-[#b9c7c0] hover:text-white transition-colors"
            >
              {t('email')}
            </a>
          </div>

          <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-3 gap-8 text-sm">
            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#c19d57]">Product</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a href="#library" className="hover:text-[#b9c7c0] transition-colors">
                    Library
                  </a>
                </li>
                <li>
                  <a href="/library" className="hover:text-[#b9c7c0] transition-colors">
                    Browse all books
                  </a>
                </li>
                <li>
                  <a href="#formations" className="hover:text-[#b9c7c0] transition-colors">
                    Formations
                  </a>
                </li>
                <li>
                  <a href="#how-it-works" className="hover:text-[#b9c7c0] transition-colors">
                    How it works
                  </a>
                </li>
                <li>
                  <a href="#pricing" className="hover:text-[#b9c7c0] transition-colors">
                    Pricing
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#c19d57]">Socials</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a
                    href="https://instagram.com"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#b9c7c0] transition-colors"
                  >
                    Instagram
                  </a>
                </li>
                <li>
                  <a
                    href="https://tiktok.com"
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-[#b9c7c0] transition-colors"
                  >
                    TikTok
                  </a>
                </li>
                <li>
                  <a href="#community" className="hover:text-[#b9c7c0] transition-colors">
                    Community
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-3">
              <span className="block text-xs font-medium text-[#c19d57]">Support</span>
              <ul className="space-y-2.5 font-medium">
                <li>
                  <a href="#faq" className="hover:text-[#b9c7c0] transition-colors">
                    FAQ
                  </a>
                </li>
                <li>
                  <a href="#catalog" className="hover:text-[#b9c7c0] transition-colors">
                    Catalog
                  </a>
                </li>
                <li>
                  <a
                    href={`mailto:${t('email')}`}
                    className="hover:text-[#b9c7c0] transition-colors"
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
            <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-[16px] sm:rounded-[20px] bg-white flex items-center justify-center shrink-0">
              <img src="/brand/logo-mark.png" alt="" width={59} height={72} className="h-12 sm:h-[72px] w-auto" />
            </div>
            <img src="/brand/wordmark-light.png" alt="OpenShelves" width={413} height={72} className="h-[clamp(2.25rem,6vw,4.5rem)] w-auto min-w-0" />
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#b9c7c0]">
            <span>© {new Date().getFullYear()} OpenShelves</span>
            <a
              href="#"
              className="inline-flex items-center gap-1.5 text-[#f5f5f7] hover:text-[#b9c7c0] transition-colors font-medium"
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
