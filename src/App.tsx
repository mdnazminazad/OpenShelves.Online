import { Fragment, useState, type ReactNode } from 'react';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { CoverSwirl } from './components/3d/CoverSwirl';
import { useHeroVisuals } from './visuals/useHeroVisuals';
import { useSeo } from './library/seo';
import { HomepageProvider, useHomepage } from './homepage/HomepageProvider';
import { AnnouncementBar, BannerBlock, FeaturedBooksSection, PreviewBar, PromoCardsSection } from './homepage/blocks';
import { HeroSection } from './components/sections/HeroSection';
import { LibraryShowcaseSection } from './components/sections/LibraryShowcaseSection';
import { GenreFormationsSection } from './components/sections/GenreFormationsSection';
import { ShelfStory } from './components/sections/ShelfStory';
import { ScrollRuler } from './components/ui/ScrollRuler';
import { OpenBookScrollSection } from './components/3d/OpenBookScrollSection';
import { DistortInspectSection } from './components/sections/DistortInspectSection';
import { CuratorPromptSection } from './components/sections/CuratorPromptSection';
import { PricingSection } from './components/sections/PricingSection';
import { CatalogSection } from './components/sections/CatalogSection';
import { CommunitySection } from './components/sections/CommunitySection';
import { FAQSection } from './components/sections/FAQSection';
import { SendOffSection } from './components/sections/SendOffSection';
import { OnboardingModal } from './components/modal/OnboardingModal';
import { BookDetailModal } from './components/modal/BookDetailModal';
import type { Book } from './api/books';
import type { SubscriptionPlan } from './api/plans';

/** The home page. What it says, which sections show and in what order come from the admin's Homepage editor. */
function HomePage() {
  // the floating covers come from the admin's Homepage Visuals (or the built-in design)
  const visuals = useHeroVisuals();
  const { content, ready: contentReady } = useHomepage();
  // the home page's own head (this also resets what a book or comic page set when the visitor comes back here), and the FAQ as
  // structured data, taken from the same admin-edited questions the page shows
  const faqs = content.faq.filter((x) => x.enabled && x.question.trim() && x.answer.trim());
  useSeo({
    title: 'OpenShelves — Stories curated, delivered in motion',
    description: 'Monthly hardcover book boxes picked to your taste: choose up to 3 curated titles each month, delivered to your door. Browse the free library and read comics online.',
    path: '/',
    jsonLd: faqs.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) } : null,
  });
  const [isOnboardingOpen, setIsOnboardingOpen] = useState(false);
  const [inspectedBook, setInspectedBook] = useState<Book | null>(null);
  const [selectedBooks, setSelectedBooks] = useState<Book[]>([]);
  const [selectedPlanForModal, setSelectedPlanForModal] = useState<SubscriptionPlan | null>(null);
  const [selectedCycleForModal, setSelectedCycleForModal] = useState<'monthly' | 'annual'>('monthly');

  const handleOpenOnboarding = (plan?: SubscriptionPlan, cycle: 'monthly' | 'annual' = 'monthly') => {
    if (plan) {
      setSelectedPlanForModal(plan);
    }
    setSelectedCycleForModal(cycle);
    setIsOnboardingOpen(true);
  };

  const handleSelectBook = (book: Book) => {
    if (selectedBooks.some((b) => b.id === book.id)) {
      setSelectedBooks(selectedBooks.filter((b) => b.id !== book.id));
    } else if (selectedBooks.length >= 3) {
      setSelectedBooks([...selectedBooks.slice(1), book]);
    } else {
      setSelectedBooks([...selectedBooks, book]);
    }
  };

  const selectedBookIds = selectedBooks.map((b) => b.id);

  // every section the page can show; the admin decides which appear and in what order
  const sections: Record<string, ReactNode> = {
    shelf: <ShelfStory onInspectBook={(book) => setInspectedBook(book)} />,
    library: <LibraryShowcaseSection onInspectBook={(book) => setInspectedBook(book)} onStartSubscription={() => handleOpenOnboarding()} />,
    formations: <GenreFormationsSection onInspectBook={(book) => setInspectedBook(book)} onSelectBook={handleSelectBook} selectedBookIds={selectedBookIds} />,
    how: <OpenBookScrollSection onOpenQuiz={() => handleOpenOnboarding()} onSelectBook={handleSelectBook} selectedBookIds={selectedBookIds} />,
    inspect: <DistortInspectSection onInspectBook={(book) => setInspectedBook(book)} />,
    curator: <CuratorPromptSection onSelectBook={handleSelectBook} selectedBookIds={selectedBookIds} />,
    catalog: <CatalogSection onInspectBook={(book) => setInspectedBook(book)} onSelectBook={handleSelectBook} selectedBookIds={selectedBookIds} />,
    featured: <FeaturedBooksSection />,
    promos: <PromoCardsSection />,
    pricing: <PricingSection onSelectPlan={(plan, cycle) => handleOpenOnboarding(plan, cycle)} />,
    community: <CommunitySection />,
    faq: <FAQSection />,
    // ring of covers in a black box breaks out and swirls around the closing headline
    sendoff: <SendOffSection onStartSubscription={() => handleOpenOnboarding()} />,
  };

  return (
    <div className="relative min-h-screen bg-[#f5f5f7] text-[#1c4238] overflow-x-clip">
      {/* Floating Frosted-Glass Pill Navbar */}
      <Navbar
        onOpenOnboarding={() => handleOpenOnboarding()}
        selectedBookCount={selectedBooks.length}
      />

      {/* Hero: covers swirl around the headline, then gather into a ring */}
      {visuals.ready && contentReady ? (
        <CoverSwirl key={visuals.version} cards={visuals.cards} labels={visuals.labels} shelves={visuals.shelves} labelLinks={visuals.labelLinks} coverLinks={visuals.coverLinks} quick={visuals.preview}>
          <HeroSection onStartSubscription={() => handleOpenOnboarding()} />
        </CoverSwirl>
      ) : (
        <div className="h-screen w-full bg-[#f5f5f7]" aria-hidden="true" />
      )}

      {/* Main Premotio-Inspired Editorial Sections */}
      <main className="relative z-10 bg-[#f5f5f7]">
        {content.order.map((id) => {
          if (id.startsWith('banner:')) {
            const banner = content.banners.find((x) => `banner:${x.id}` === id);
            return banner?.enabled ? <BannerBlock key={id} banner={banner} /> : null;
          }
          if (content.sections[id]?.visible === false) return null;
          return <Fragment key={id}>{sections[id]}</Fragment>;
        })}
      </main>

      {/* Pure Black Inverse Footer */}
      <Footer />

      <AnnouncementBar />
      <PreviewBar />

      {/* Tick-mark scroll ruler in place of the browser scrollbar */}
      <ScrollRuler />

      {/* Interactive Modals */}
      <OnboardingModal
        isOpen={isOnboardingOpen}
        onClose={() => setIsOnboardingOpen(false)}
        initialPlan={selectedPlanForModal}
        initialBillingCycle={selectedCycleForModal}
        initialSelectedBooks={selectedBooks}
      />

      <BookDetailModal
        book={inspectedBook}
        isOpen={Boolean(inspectedBook)}
        onClose={() => setInspectedBook(null)}
        onSelectBook={handleSelectBook}
        isSelected={inspectedBook ? selectedBookIds.includes(inspectedBook.id) : false}
      />
    </div>
  );
}

export function App() {
  return (
    <HomepageProvider>
      <HomePage />
    </HomepageProvider>
  );
}

export default App;
