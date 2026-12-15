# OpenShelves (`openshelves`) — Reverse-Engineered Codebase Specification

This document describes the architecture, rendering mechanics, user flows, data contracts, and edge behaviors inferred directly from the current codebase in `c:\Users\RCL\Documents\OpenShelves`.

---

## 1. Boot Sequence & Application Entry

1. **`index.html`** configures dark mode (`class="dark scroll-smooth"`), loads Google Fonts (`Bricolage Grotesque` and `Inter`), sets OpenShelves SEO/Open Graph metadata, and mounts `#root` via `/src/main.tsx`.
2. **`src/main.tsx`** imports `./index.css` and renders `<App />` inside `<React.StrictMode>`.
3. **`src/App.tsx`** acts as the single-page state coordinator:
   - `isOnboardingOpen: boolean` — controls `OnboardingModal` visibility.
   - `inspectedBook: Book | null` — controls `BookDetailModal` visibility.
   - `selectedBooks: Book[]` — holds up to **3** user-selected books across the page; adding a 4th drops the oldest entry (`[...selectedBooks.slice(1), book]`).
   - `selectedPlanForModal: SubscriptionPlan | null` — stores the plan chosen from `PricingSection`.

---

## 2. Component Hierarchy & Layout Flow

```text
App (src/App.tsx)
├── Navbar (src/components/layout/Navbar.tsx)
├── Hero Track (120vh wrapper)
│   ├── BookBoxScroll (src/components/3d/BookBoxScroll.tsx)
│   └── Sticky Overlay -> HeroSection (src/components/sections/HeroSection.tsx)
├── <main>
│   ├── OpenBookScrollSection (src/components/3d/OpenBookScrollSection.tsx)
│   │   └── InteractiveBookCarousel (src/components/3d/InteractiveBookCarousel.tsx)
│   ├── PricingSection (src/components/sections/PricingSection.tsx)
│   ├── CatalogSection (src/components/sections/CatalogSection.tsx)
│   ├── CommunitySection (src/components/sections/CommunitySection.tsx)
│   ├── FAQSection (src/components/sections/FAQSection.tsx)
│   └── FinalCTASection (src/components/sections/FinalCTASection.tsx)
├── Footer (src/components/layout/Footer.tsx)
├── OnboardingModal (src/components/modal/OnboardingModal.tsx)
│   └── Modal (src/components/ui/Modal.tsx) + Button (src/components/ui/Button.tsx)
└── BookDetailModal (src/components/modal/BookDetailModal.tsx)
    └── Modal + Button + Badge (src/components/ui/Badge.tsx)
```

### Unused / Leftover Modules Present in Repo
- `src/components/sections/HowItWorksSection.tsx`: Alternate non-3D 3-step section (`#how-it-works`) superseded by `OpenBookScrollSection.tsx` in `App.tsx`.
- `src/components/ui/Card.tsx`: Reusable `.glass-card` wrapper component; sections currently inline `.glass-card` classes directly.
- `src/App.css` and `src/assets/hero.png`, `react.svg`, `vite.svg`: Unimported Vite scaffold assets.

---

## 3. Scroll-Driven & 3D Animation Mechanics

### 3.1 Hero Unboxing Scene (`src/components/3d/BookBoxScroll.tsx`)
- **Viewport & Preloader:**
  - Defines `TOTAL_FRAMES = 60` and `CANVAS_BG_COLOR = '#0F1226'`.
  - On mount, preloads `/box-open-sequence/frame_000.webp` through `frame_059.webp` into `framesRef`.
  - Sets `isLoading = false` once `loadedCount >= TOTAL_FRAMES - 5` (55 frames) or on any image `onerror`.
- **Bi-Directional Scroll Mapping:**
  - Listens to `window` `scroll` (`{ passive: true }`).
  - Computes normalized progress:
    `fraction = clamp(-rect.top / (rect.height - window.innerHeight), 0, 1)`
  - Maps to target frame index `0..59`: `min(floor(fraction * 59), 59)`.
- **Smooth Interpolation Loop:**
  - `requestAnimationFrame` applies linear interpolation (LERP) every frame:
    `currentFrame += (targetFrame - currentFrame) * 0.15`
- **Dual Render Modes (toggled via floating button):**
  - **Mode B — Three.js Procedural WebGL (`useProcedural = true`, default):**
    - `PerspectiveCamera(45, width / height, 0.1, 1000)` positioned at `(-1.2, 3.2, 9.5)` on desktop (`>= 1024px`) or `(0, 3.2, 9.5)` on mobile, looking at `(1.2, 0.2, 0)` on desktop.
    - Lighting: `AmbientLight` (`0xfffdf9`, `1.4`), coral `DirectionalLight` (`0xff6b5d`, `3.0`), sage `DirectionalLight` (`0xa7c4b5`, `2.2`), and coral `PointLight` (`0xff6b5d`, `4`, distance `12`).
    - Geometry: indigo box base (`3.8 x 1.9 x 2.8`) with coral interior top face, hinged lid group (`boxLidGroup`) with cream metallic ribbon (`0xf7f3e8`, `metalness: 0.85`), 3 stacked hardcover books (coral, sage, indigo), and `150` `THREE.Points` particles (`AdditiveBlending`).
    - Scroll transforms (`progress = currentFrame / 59`): lid opens via `rotation.x = -progress * Math.PI * 0.78`, books lift and fan out (`y`, `rotation.y`, `rotation.z`, `z`), camera zooms (`y: 3.2 -> 2.6`, `z: 9.5 -> 7.7`), and particles continuously rotate (`rotation.y += 0.003`).
  - **Mode A — 2D Image Sequence (`useProcedural = false`):**
    - Draws `framesRef.current[round(currentFrame)]` onto `<canvas>`, scaled to `0.70` (desktop, centered at `70%` width) or `0.85` (mobile).

### 3.2 Sticky Open-Book Page Flip (`src/components/3d/OpenBookScrollSection.tsx`)
- Uses a `130vh` container (`#how-it-works`) with a sticky `h-screen` viewport and CSS 3D transforms (`perspective-1200`, `transform-style-3d`, `backfaceVisibility: 'hidden'`).
- Scroll progress (`0.0 -> 1.0`) drives two cosine-eased page turns (`easeCosine(t) = 0.5 - 0.5 * cos(t * PI)`):
  - **Leaf 1 (`scrollProgress` `0.04 -> 0.45`):** Step 01 Taste Profile Quiz preview rotates `0deg -> -180deg` around `origin-left`, lifts `translateZ` up to `40px`, and skews `-3.5deg` at mid-turn.
  - **Leaf 2 (`scrollProgress` `0.48 -> 0.90`):** Step 02 embeds `<InteractiveBookCarousel />` (Framer Motion spring coverflow rendering cards within `absOffset <= 3` with `x: offset * 180`, `scale: 1 - absOffset * 0.15`, `rotateY: offset * -25`, `z: -absOffset * 150`).
  - **Base Left & Right Spreads:** Base left chapter label updates at thresholds `< 0.45`, `0.45..0.85`, `>= 0.85`; base right spread reveals Step 03 delivery & lounge preview plus `"Start Subscription"` CTA.

---

## 4. User Flows & State Logic

1. **Box Curation (`App.tsx`, `CatalogSection.tsx`, `BookDetailModal.tsx`, `InteractiveBookCarousel.tsx`):**
   - Users can filter `MOCK_BOOKS` by 8 genre chips (`All`, `Fiction`, `Non-fiction`, `Romance`, `Thriller`, `Sci-Fi`, `Fantasy`, `Self-Help`), inspect a title in `BookDetailModal`, or toggle selection into `selectedBooks` (max 3).
   - `Navbar` displays a bag counter badge (`selectedBookCount`) when `selectedBooks.length > 0`, opening `OnboardingModal`.
2. **Pricing Selection (`PricingSection.tsx`):**
   - Toggles between `monthly` and `annual` billing (`annualPriceMonthly`, ~15% savings).
   - Clicking `"Choose this plan"` invokes `onSelectPlan(plan, billingCycle)`.
3. **4-Step Onboarding Wizard (`OnboardingModal.tsx`):**
   - **Step 1 (Taste Quiz):** Multi-select genre chips (default `['Fiction', 'Fantasy']`) and monthly reading goal dropdown (`1`, `2`, or `3` books/month).
   - **Step 2 (Choose Books):** Grid over `MOCK_BOOKS`; enforces `selectedPlan.bookCount` cap by replacing the oldest pick when exceeding limit.
   - **Step 3 (Select Membership Tier):** Switches `billingCycle` (`monthly` / `annual`) and `selectedPlan` across `MOCK_PLANS`.
   - **Step 4 (Shipping & Confirmation):** Collects shipping fields (prefilled with sample `Jane Doe` values) and calls `createSubscription(...)`. On resolve, sets `isSuccess = true` and triggers `canvas-confetti`. `"Explore Dashboard"` currently resets modal state (`step = 1`, `isSuccess = false`) and closes the modal.
4. **Community & FAQ (`CommunitySection.tsx`, `FAQSection.tsx`, `Footer.tsx`):**
   - `CommunitySection` renders 5 static press marks, 3 testimonials, and 4 highlight stats (`450k+`, `98.4%`, `45+`, `4.9/5`).
   - `FAQSection` implements a single-open accordion over `FAQ_DATA` (`openId` defaults to `'faq-1'`) and a `mailto:support@openshelves.online` button.
   - `Footer` renders links and an unsubmitted newsletter email input.

---

## 5. Inferred Data Models & API Contracts (`src/api/`)

### 5.1 Base Client (`src/api/client.ts`)
- `API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1'`
- `ApiResponse<T>`: `{ success: boolean; data?: T; message?: string; error?: string }`
- `apiRequest<T>(endpoint, options)`: Sends JSON `fetch` with `Authorization: Bearer <localStorage 'openshelves_token'>`.

### 5.2 Entity Interfaces & Stub Functions

| Module | Interfaces | Stub Functions & Behavior | LocalStorage / Mock Data |
| :--- | :--- | :--- | :--- |
| `src/api/auth.ts` | `User`, `AuthResponse` | `register()`, `login()`, `logout()`, `getCurrentUser()` | `openshelves_token`, `openshelves_user` |
| `src/api/books.ts` | `Book` (`7` genres) | `getBooks(genre?)`, `getBookById(id)` | `MOCK_BOOKS` (`8` items) |
| `src/api/plans.ts` | `SubscriptionPlan` | `getPlans()`, `getPlanById(planId)` | `MOCK_PLANS` (`3` tiers: `$18/$15`, `$32/$27`, `$44/$37`) |
| `src/api/subscription.ts` | `Subscription`, `CreateSubscriptionPayload` | `createSubscription()`, `updateSubscription()`, `pauseSubscription()`, `resumeSubscription()`, `cancelSubscription()` | `openshelves_active_subscription` |
| `src/api/orders.ts` | `Order`, `OrderItem` | `getOrders()`, `getOrderById(id)` | `MOCK_ORDERS` (`1` shipped order `BN-2026-0801`) |
| `src/data/faqData.ts` | `FAQItem` | Static export `FAQ_DATA` | `6` FAQs (`Billing`, `Account`, `Shipping`, `Books`) |

---

## 6. Design System Tokens & Asset Pipeline

- **Palette (`tailwind.config.js`, `src/index.css`):**
  - Deep Indigo (`#0F1226`, `#161B38`, `#1F274E`, `#2C376B`)
  - Warm Cream (`#FFFDF9`, `#F7F3E8`, `#EBE5D5`, `#DDD5BE`)
  - Accent Coral (`#FF6B5D`, `#E05345`, `#FF887C`)
  - Soft Sage (`#A7C4B5`, `#8EB2A0`, `#C2D9CD`)
- **Custom CSS Effects (`src/index.css`):** `.bg-grain` (inline SVG fractal noise), `.glass-panel`, `.glass-card`, `.text-glow-coral`, `.text-glow-cream`, `.shadow-glow-coral`, `.shadow-glow-sage`, `.shadow-glow-indigo`, `.perspective-1000`, `.transform-style-3d`.
- **3D Frame Asset Script (`scripts/download-sequence.js`):** Downloads `60` WebP frames (`frame_000.webp` – `frame_059.webp`) from `https://aardvark-book-club.b-cdn.net/` into `public/box-open-sequence/` (all 60 files are currently present on disk at ~222 KB each).

---

## 7. Observed Discrepancies & Unwired Code

1. **Direct mock imports bypass async API layer:** `CatalogSection.tsx`, `InteractiveBookCarousel.tsx`, `PricingSection.tsx`, and `OnboardingModal.tsx` import `MOCK_BOOKS` and `MOCK_PLANS` directly instead of calling `getBooks()` and `getPlans()`.
2. **Billing cycle & prop sync gaps:** `PricingSection.tsx` invokes `onSelectPlan(plan, billingCycle)`, but `App.tsx` `handleOpenOnboarding(plan?: SubscriptionPlan)` ignores `billingCycle`. Additionally, `OnboardingModal` only reads `initialPlan` and `initialSelectedBooks` in initial `useState` calls and does not re-sync when props change on subsequent opens.
3. **Payload mismatch:** `OnboardingModal` passes `shippingData` (which includes `email`) to `createSubscription()`, whereas `CreateSubscriptionPayload` in `src/api/subscription.ts` defines only `{ fullName, street, city, country, postalCode }` on `shippingAddress`.
4. **Unused API modules:** `auth.ts`, `orders.ts`, and subscription lifecycle functions (`updateSubscription`, `pauseSubscription`, `resumeSubscription`, `cancelSubscription`) are not wired into any UI component yet.
5. **Three.js resource cleanup:** `BookBoxScroll.tsx` calls `renderer.dispose()` on unmount, without explicitly disposing geometries, materials, or `BufferGeometry` instances.
6. **External & third-party asset dependencies:** `books.ts`, `orders.ts`, `HeroSection.tsx`, and `CommunitySection.tsx` reference external `images.unsplash.com` URLs, and `public/box-open-sequence/` holds frames sourced via `scripts/download-sequence.js`.
