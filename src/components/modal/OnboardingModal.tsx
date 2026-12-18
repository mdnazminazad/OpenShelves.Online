import React, { useEffect, useState } from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { HOME_BOOKS, homeGenres, homeState } from '../../api/books';
import type { Book } from '../../api/books';
import { MOCK_PLANS } from '../../api/plans';
import type { SubscriptionPlan } from '../../api/plans';
import { createSubscription } from '../../api/subscription';
import { ApiFail, loadAccount, register, useReader } from '../../lib/readerAccount';
import { Sparkles, ArrowRight, ArrowLeft, CreditCard, Check } from 'lucide-react';
import confetti from 'canvas-confetti';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlan?: SubscriptionPlan | null;
  initialBillingCycle?: 'monthly' | 'annual';
  initialSelectedBooks?: Book[];
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  initialPlan = null,
  initialBillingCycle = 'monthly',
  initialSelectedBooks = [],
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(homeState.demo ? ['Fiction', 'Fantasy'] : homeGenres().slice(0, 2));
  const [readingGoal, setReadingGoal] = useState<string>('2 books / month');

  const [selectedBooks, setSelectedBooks] = useState<Book[]>(
    initialSelectedBooks.length > 0 ? initialSelectedBooks : HOME_BOOKS.slice(0, 2)
  );
  const [selectedPlan, setSelectedPlan] = useState<SubscriptionPlan>(initialPlan || MOCK_PLANS[1]);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(initialBillingCycle);

  const [shippingData, setShippingData] = useState({
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    street: '742 Evergreen Terrace',
    city: 'Springfield',
    country: 'United States',
    postalCode: '97477',
  });
  const { user } = useReader();
  const [accountPassword, setAccountPassword] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Sync external selections and reader session whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSubmitError('');
    void loadAccount()
      .then((acc) => {
        if (acc.user) {
          setShippingData((prev) => ({
            ...prev,
            fullName: acc.user!.name || prev.fullName,
            email: acc.user!.email || prev.email,
          }));
        }
      })
      .catch(() => undefined);
    if (initialPlan) {
      setSelectedPlan(initialPlan);
    }
    setBillingCycle(initialBillingCycle);
    if (initialSelectedBooks.length > 0) {
      setSelectedBooks(initialSelectedBooks);
    }
  }, [isOpen, initialPlan, initialBillingCycle, initialSelectedBooks]);

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const toggleSelectBook = (book: Book) => {
    if (selectedBooks.some((b) => b.id === book.id)) {
      setSelectedBooks(selectedBooks.filter((b) => b.id !== book.id));
    } else if (selectedBooks.length >= selectedPlan.bookCount) {
      setSelectedBooks([...selectedBooks.slice(1), book]);
    } else {
      setSelectedBooks([...selectedBooks, book]);
    }
  };

  const handleCompleteOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setSubmitError('');

    try {
      if (!user && accountPassword.trim()) {
        await register(shippingData.fullName, shippingData.email, accountPassword);
      }

      await createSubscription({
        planId: selectedPlan.id,
        billingCycle,
        genres: selectedGenres,
        readingGoal,
        selectedBookIds: selectedBooks.map((b) => b.id),
        shippingAddress: {
          fullName: shippingData.fullName,
          street: shippingData.street,
          city: shippingData.city,
          country: shippingData.country,
          postalCode: shippingData.postalCode,
        },
      });

      setIsSubmitting(false);
      setIsSuccess(true);

      confetti({
        particleCount: 90,
        spread: 65,
        origin: { y: 0.6 },
        colors: ['#1c4238', '#6e6e73', '#dc2626', '#f5f5f7'],
      });
    } catch (err) {
      setSubmitError(err instanceof ApiFail ? err.message : 'Could not complete your order. Please try again.');
      setIsSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setIsSuccess(false);
    setStep(1);
    onClose();
  };

  const sampleQuizGenres = homeGenres();

  return (
    <Modal isOpen={isOpen} onClose={resetAndClose} maxWidth="xl">
      {!isSuccess && (
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs text-[#6e6e73] font-medium mb-2">
            <span>Step {step} of 4</span>
            <span className="text-[#1c4238]">
              {step === 1 && 'Taste Quiz'}
              {step === 2 && 'Choose Your Books'}
              {step === 3 && 'Select Membership Tier'}
              {step === 4 && 'Shipping & Confirmation'}
            </span>
          </div>
          <div className="w-full h-1 bg-[#ededf0] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#1c4238] transition-all duration-300"
              style={{ width: `${(step / 4) * 100}%` }}
            />
          </div>
        </div>
      )}

      {isSuccess ? (
        <div className="text-center py-6 space-y-6">
          <div className="w-16 h-16 bg-[#1c4238] text-white rounded-full flex items-center justify-center mx-auto">
            <Sparkles className="w-7 h-7" />
          </div>
          <h3 className="text-3xl font-heading font-semibold text-[#1c4238] tracking-tight">
            Welcome to OpenShelves
          </h3>
          <p className="text-sm text-[#6e6e73] max-w-md mx-auto">
            Your inaugural monthly box has been configured. We are preparing your selected hardcover editions.
          </p>

          <div className="bg-[#f5f5f7] p-4 rounded-[16px] border border-[#1c4238]/10 text-left max-w-md mx-auto text-xs space-y-2.5 text-[#1c4238]">
            <div className="flex items-center justify-between font-semibold">
              <span>Selected plan</span>
              <span>
                {selectedPlan.name} ({billingCycle})
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-[#6e6e73] shrink-0">Monthly books</span>
              <span className="text-right truncate">
                {selectedBooks.map((b) => b.title).join(', ')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6e6e73]">Estimated dispatch</span>
              <span>5th of next month</span>
            </div>
          </div>

          <Button variant="primary" size="lg" onClick={resetAndClose}>
            Done
          </Button>
        </div>
      ) : (
        <div>
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xl font-heading font-semibold text-[#1c4238]">
                  What genres captivate you?
                </h3>
                <p className="text-xs text-[#6e6e73] mt-1">
                  Select all that apply so we can customize your monthly picks.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {sampleQuizGenres.map((g) => {
                  const active = selectedGenres.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleGenre(g)}
                      className={`h-9 px-4 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        active
                          ? 'bg-[#1c4238] text-white'
                          : 'bg-[#f0f0f2] text-[#6e6e73] hover:text-[#1c4238]'
                      }`}
                    >
                      {active ? `✓ ${g}` : `+ ${g}`}
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor="reading-goal-select" className="text-xs font-medium text-[#6e6e73] block mb-2">
                  Monthly reading goal
                </label>
                <select
                  id="reading-goal-select"
                  name="readingGoal"
                  value={readingGoal}
                  onChange={(e) => setReadingGoal(e.target.value)}
                  className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[12px] px-4 py-3 text-sm text-[#1c4238] focus:outline-none focus:border-[#1c4238]"
                >
                  <option value="1 book / month">1 Book / Month (Steady reader)</option>
                  <option value="2 books / month">2 Books / Month (Regular reader)</option>
                  <option value="3 books / month">3 Books / Month (Voracious reader)</option>
                </select>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  variant="primary"
                  onClick={() => setStep(2)}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  Next: Choose books
                </Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-xl font-heading font-semibold text-[#1c4238]">
                    Pick up to {selectedPlan.bookCount} {selectedPlan.bookCount === 1 ? 'book' : 'books'}
                  </h3>
                  <p className="text-xs text-[#6e6e73] mt-1">
                    Choose your inaugural hardcover titles below.
                  </p>
                </div>
                <span className="text-xs font-medium px-3 py-1 rounded-full bg-[#f0f0f2] text-[#1c4238] tabular-nums shrink-0">
                  {selectedBooks.length} / {selectedPlan.bookCount}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pr-1">
                {HOME_BOOKS.map((book) => {
                  const isSelected = selectedBooks.some((b) => b.id === book.id);
                  return (
                    <div
                      key={book.id}
                      onClick={() => toggleSelectBook(book)}
                      className={`p-3 rounded-[14px] border cursor-pointer flex items-center gap-3 transition-all ${
                        isSelected
                          ? 'border-[#1c4238] bg-[#f5f5f7]'
                          : 'border-[#1c4238]/10 hover:border-[#1c4238]/30'
                      }`}
                    >
                      <img
                        src={book.coverImage}
                        alt={book.title}
                        className="w-12 h-16 object-cover rounded-[8px] shrink-0"
                      />
                      <div className="overflow-hidden flex-1">
                        <h4 className="font-semibold text-sm text-[#1c4238] truncate">
                          {book.title}
                        </h4>
                        <p className="text-xs text-[#6e6e73] truncate">{book.author}</p>
                        <span className="text-[10px] text-[#6e6e73] uppercase">{book.genre}</span>
                      </div>
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center border shrink-0 ${
                          isSelected
                            ? 'bg-[#1c4238] text-white border-[#1c4238]'
                            : 'border-[#1c4238]/20 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="ghost"
                  onClick={() => setStep(1)}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Back
                </Button>
                <Button
                  variant="primary"
                  onClick={() => setStep(3)}
                  disabled={selectedBooks.length === 0}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  Next: Select plan
                </Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-xl font-heading font-semibold text-[#1c4238]">
                  Select membership tier
                </h3>
                <p className="text-xs text-[#6e6e73] mt-1">
                  Choose your monthly book quota and billing frequency.
                </p>
              </div>

              <div className="flex items-center justify-center gap-1 p-1 bg-[#f0f0f2] rounded-full max-w-xs mx-auto text-xs">
                <button
                  type="button"
                  onClick={() => setBillingCycle('monthly')}
                  className={`flex-1 py-2 rounded-full font-medium transition-all cursor-pointer ${
                    billingCycle === 'monthly' ? 'bg-[#1c4238] text-white' : 'text-[#6e6e73]'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setBillingCycle('annual')}
                  className={`flex-1 py-2 rounded-full font-medium transition-all cursor-pointer ${
                    billingCycle === 'annual' ? 'bg-[#1c4238] text-white' : 'text-[#6e6e73]'
                  }`}
                >
                  Annual (-15%)
                </button>
              </div>

              <div className="space-y-2.5">
                {MOCK_PLANS.map((plan) => {
                  const active = selectedPlan.id === plan.id;
                  const price =
                    billingCycle === 'annual' ? plan.annualPriceMonthly : plan.monthlyPrice;

                  return (
                    <div
                      key={plan.id}
                      onClick={() => setSelectedPlan(plan)}
                      className={`p-4 rounded-[16px] border cursor-pointer flex items-center justify-between transition-all ${
                        active
                          ? 'border-[#1c4238] bg-[#f5f5f7]'
                          : 'border-[#1c4238]/10 hover:border-[#1c4238]/30'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                            active ? 'border-[#1c4238] bg-[#1c4238]' : 'border-[#1c4238]/25'
                          }`}
                        >
                          {active && <div className="w-2 h-2 rounded-full bg-white" />}
                        </div>
                        <div>
                          <h4 className="font-semibold text-sm text-[#1c4238]">
                            {plan.name} ({plan.bookCount} {plan.bookCount === 1 ? 'Book' : 'Books'}/mo)
                          </h4>
                          <p className="text-xs text-[#6e6e73]">{plan.shippingInfo}</p>
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <span className="text-xl font-semibold text-[#1c4238]">${price}</span>
                        <span className="text-xs text-[#6e6e73]">/mo</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="ghost"
                  onClick={() => setStep(2)}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Back
                </Button>
                <Button
                  variant="primary"
                  onClick={() => setStep(4)}
                  icon={<ArrowRight className="w-4 h-4" />}
                >
                  Next: Checkout
                </Button>
              </div>
            </div>
          )}

          {step === 4 && (
            <form onSubmit={handleCompleteOrder} className="space-y-4">
              <div>
                <h3 className="text-xl font-heading font-semibold text-[#1c4238]">
                  Shipping details & confirmation
                </h3>
                <p className="text-xs text-[#6e6e73] mt-1">
                  Where should we send your monthly box?
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="shipping-full-name" className="block text-[#6e6e73] mb-1 font-medium">
                    Full name
                  </label>
                  <input
                    id="shipping-full-name"
                    name="fullName"
                    type="text"
                    required
                    value={shippingData.fullName}
                    onChange={(e) => setShippingData({ ...shippingData, fullName: e.target.value })}
                    className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="shipping-email" className="block text-[#6e6e73] mb-1 font-medium">
                    Email address
                  </label>
                  <input
                    id="shipping-email"
                    name="email"
                    type="email"
                    required
                    value={shippingData.email}
                    onChange={(e) => setShippingData({ ...shippingData, email: e.target.value })}
                    className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="shipping-street" className="block text-[#6e6e73] mb-1 font-medium">
                    Street address
                  </label>
                  <input
                    id="shipping-street"
                    name="street"
                    type="text"
                    required
                    value={shippingData.street}
                    onChange={(e) => setShippingData({ ...shippingData, street: e.target.value })}
                    className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="shipping-city" className="block text-[#6e6e73] mb-1 font-medium">
                    City
                  </label>
                  <input
                    id="shipping-city"
                    name="city"
                    type="text"
                    required
                    value={shippingData.city}
                    onChange={(e) => setShippingData({ ...shippingData, city: e.target.value })}
                    className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="shipping-postal-code" className="block text-[#6e6e73] mb-1 font-medium">
                    Postal code
                  </label>
                  <input
                    id="shipping-postal-code"
                    name="postalCode"
                    type="text"
                    required
                    value={shippingData.postalCode}
                    onChange={(e) => setShippingData({ ...shippingData, postalCode: e.target.value })}
                    className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                  />
                </div>
                {!user && (
                  <div className="sm:col-span-2">
                    <label htmlFor="account-password" className="block text-[#6e6e73] mb-1 font-medium">
                      Save to your OpenShelves account (optional, 12+ characters)
                    </label>
                    <input
                      id="account-password"
                      name="accountPassword"
                      type="password"
                      placeholder="Leave blank for guest, or set a password to save your shelf"
                      value={accountPassword}
                      onChange={(e) => setAccountPassword(e.target.value)}
                      className="w-full bg-[#f0f0f2] border border-[#1c4238]/10 rounded-[10px] px-3 py-2.5 text-xs text-[#1c4238] focus:border-[#1c4238] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {submitError && (
                <p role="alert" className="rounded-xl bg-[#fdf0ef] px-3 py-2 text-xs text-[#8c1d18]">
                  {submitError}
                </p>
              )}

              <div className="p-4 rounded-[14px] bg-[#f5f5f7] border border-[#1c4238]/10 text-xs space-y-1.5">
                <div className="flex justify-between font-semibold text-[#1c4238]">
                  <span>
                    {selectedPlan.name} ({billingCycle})
                  </span>
                  <span className="tabular-nums">
                    $
                    {billingCycle === 'annual'
                      ? selectedPlan.annualPriceMonthly
                      : selectedPlan.monthlyPrice}
                    /mo
                  </span>
                </div>
                <div className="flex justify-between text-[#6e6e73]">
                  <span>Tracked express shipping</span>
                  <span className="text-[#1c4238] font-medium">Free</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => setStep(3)}
                  icon={<ArrowLeft className="w-4 h-4" />}
                >
                  Back
                </Button>
                <Button
                  variant="primary"
                  type="submit"
                  disabled={isSubmitting}
                  icon={<CreditCard className="w-4 h-4" />}
                >
                  {isSubmitting ? 'Confirming...' : 'Start subscription'}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
};
