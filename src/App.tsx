import { useState } from 'react';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { CoverSwirl } from './components/3d/CoverSwirl';
import { useHeroVisuals } from './visuals/useHeroVisuals';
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

export function App() {
  // the floating covers come from the admin's Homepage Visuals (or the built-in design)
  const visuals = useHeroVisuals();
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

  return (
    <div className="relative min-h-screen bg-[#f5f5f7] text-[#1d1d1f] overflow-x-clip">
      {/* Floating Frosted-Glass Pill Navbar */}
      <Navbar
        onOpenOnboarding={() => handleOpenOnboarding()}
        selectedBookCount={selectedBooks.length}
      />

      {/* Hero: covers swirl around the headline, then gather into a ring */}
      {visuals.ready ? (
        <CoverSwirl key={visuals.version} cards={visuals.cards} quick={visuals.preview}>
          <HeroSection onStartSubscription={() => handleOpenOnboarding()} />
        </CoverSwirl>
      ) : (
        <div className="h-screen w-full bg-[#f5f5f7]" aria-hidden="true" />
      )}

      {/* Main Premotio-Inspired Editorial Sections */}
      <main className="relative z-10 bg-[#f5f5f7]">
        {/* Text slides over a cover pile, the pile drops into a dark panel, numbered steps follow */}
        <ShelfStory onInspectBook={(book) => setInspectedBook(book)} />

        <LibraryShowcaseSection
          onInspectBook={(book) => setInspectedBook(book)}
          onStartSubscription={() => handleOpenOnboarding()}
        />

        <GenreFormationsSection
          onInspectBook={(book) => setInspectedBook(book)}
          onSelectBook={handleSelectBook}
          selectedBookIds={selectedBookIds}
        />

        <OpenBookScrollSection
          onOpenQuiz={() => handleOpenOnboarding()}
          onSelectBook={handleSelectBook}
          selectedBookIds={selectedBookIds}
        />

        <DistortInspectSection onInspectBook={(book) => setInspectedBook(book)} />

        <CuratorPromptSection
          onSelectBook={handleSelectBook}
          selectedBookIds={selectedBookIds}
        />

        <CatalogSection
          onInspectBook={(book) => setInspectedBook(book)}
          onSelectBook={handleSelectBook}
          selectedBookIds={selectedBookIds}
        />

        <PricingSection onSelectPlan={(plan, cycle) => handleOpenOnboarding(plan, cycle)} />

        <CommunitySection />

        <FAQSection />

        {/* Ring of covers in a black box breaks out and swirls around the closing headline */}
        <SendOffSection onStartSubscription={() => handleOpenOnboarding()} />
      </main>

      {/* Pure Black Inverse Footer */}
      <Footer />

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

export default App;
