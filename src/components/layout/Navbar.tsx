import React, { useState, useEffect } from 'react';
import { ArrowRight, Menu, X, ShoppingBag } from 'lucide-react';
import { Button } from '../ui/Button';
import { useHomepage } from '../../homepage/HomepageProvider';

interface NavbarProps {
  onOpenOnboarding: () => void;
  selectedBookCount?: number;
}

const RollNavLink: React.FC<{ label: string; href: string; onClick?: () => void }> = ({
  label,
  href,
  onClick,
}) => (
  <a
    href={href}
    onClick={onClick}
    className="roll-link text-[15px] font-medium text-[#1d1d1f] tracking-tight h-[1.15em]"
  >
    <span className="roll-link__inner flex flex-col">
      <span>{label}</span>
      <span className="text-[#6e6e73]" aria-hidden="true">
        {label}
      </span>
    </span>
  </a>
);

export const Navbar: React.FC<NavbarProps> = ({ onOpenOnboarding, selectedBookCount = 0 }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hiddenAtFooter, setHiddenAtFooter] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const scrollBottom = window.scrollY + window.innerHeight;
      const docHeight = document.documentElement.scrollHeight;
      setHiddenAtFooter(docHeight - scrollBottom < 120);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // links to sections an admin has hidden would go nowhere, so they are left out
  const { content } = useHomepage();
  const navLinks = [
    { label: 'Library', href: '#library', section: 'library' },
    { label: 'Formations', href: '#formations', section: 'formations' },
    { label: 'How it works', href: '#how-it-works', section: 'how' },
    { label: 'Curator', href: '#curator', section: 'curator' },
    { label: 'Pricing', href: '#pricing', section: 'pricing' },
    { label: 'Catalog', href: '#catalog', section: 'catalog' },
  ].filter((l) => content.sections[l.section]?.visible !== false);

  return (
    <header
      className={`fixed top-5 inset-x-4 sm:inset-x-8 lg:inset-x-16 z-50 transition-all duration-500 ${
        hiddenAtFooter ? '-translate-y-24 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
      }`}
    >
      <div className="relative h-14 w-full rounded-full glass-capsule px-2.5 sm:px-3.5 flex items-center justify-between shadow-[0_2px_14px_rgba(0,0,0,0.04)]">
        {/* Left: Squircle Mark + Wordmark */}
        <a href="#" className="flex items-center gap-2.5 pl-1 group">
          <div className="w-9 h-9 rounded-[10px] bg-[#1d1d1f] flex items-center justify-center transition-transform duration-300 group-hover:scale-95">
            {/* Fanning cards / pages icon mirroring Premotio's squircle emblem */}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <rect
                x="3.5"
                y="4.5"
                width="5.5"
                height="9.5"
                rx="1.2"
                transform="rotate(-14 3.5 4.5)"
                fill="#FFFFFF"
                fillOpacity="0.45"
              />
              <rect x="6.5" y="3.5" width="5.5" height="10" rx="1.2" fill="#FFFFFF" fillOpacity="0.75" />
              <rect
                x="9.5"
                y="3.5"
                width="5.5"
                height="10"
                rx="1.2"
                transform="rotate(12 9.5 3.5)"
                fill="#FFFFFF"
              />
            </svg>
          </div>
          <span className="font-heading font-semibold text-[16px] tracking-tight text-[#000000]">
            openshelves
          </span>
        </a>

        {/* Center: Navigation Links */}
        <nav className="flex max-lg:hidden items-center gap-7 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          {navLinks.map((link) => (
            <RollNavLink key={link.label} label={link.label} href={link.href} />
          ))}
        </nav>

        {/* Right: Sign In / Box Counter + Solid Pill CTA */}
        <div className="flex max-md:hidden items-center gap-4">
          {selectedBookCount > 0 ? (
            <button
              onClick={onOpenOnboarding}
              className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#1d1d1f] hover:text-[#6e6e73] transition-colors cursor-pointer"
              title="View selected box reads"
            >
              <ShoppingBag className="w-4 h-4" />
              <span>Box ({selectedBookCount})</span>
            </button>
          ) : content.sections.faq?.visible !== false ? (
            <a
              href="#faq"
              className="text-[15px] font-medium text-[#1d1d1f] hover:text-[#6e6e73] transition-colors px-1"
            >
              FAQ
            </a>
          ) : null}

          <Button
            variant="primary"
            size="md"
            onClick={onOpenOnboarding}
            icon={<ArrowRight className="w-4 h-4" />}
          >
            Open box
          </Button>
        </div>

        {/* Mobile Hamburger */}
        <button
          onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          className="md:hidden w-10 h-10 rounded-full bg-white/80 border border-[#1d1d1f]/10 flex items-center justify-center text-[#1d1d1f]"
          aria-label="Toggle Navigation Menu"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden mt-2 rounded-[20px] bg-white/95 backdrop-blur-xl border border-[#1d1d1f]/10 p-5 shadow-[0_12px_32px_rgba(0,0,0,0.1)] flex flex-col gap-3">
          {navLinks.map((link) => (
            <a
              key={link.label}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              className="text-[15px] font-medium text-[#1d1d1f] py-2 border-b border-[#1d1d1f]/8 flex items-center justify-between"
            >
              <span>{link.label}</span>
              <ArrowRight className="w-4 h-4 text-[#6e6e73]" />
            </a>
          ))}
          <div className="pt-2">
            <Button
              variant="primary"
              size="md"
              fullWidth
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenOnboarding();
              }}
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Open box {selectedBookCount > 0 ? `(${selectedBookCount})` : ''}
            </Button>
          </div>
        </div>
      )}
    </header>
  );
};
