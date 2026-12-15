# OpenShelves (`openshelves`) — Full-Stack Roadmap & Implementation Plan

## 1. Current State Overview

The repository at `c:\Users\RCL\Documents\OpenShelves` is currently a **frontend-only MVP** built with **React 19**, **Vite 8**, **TypeScript**, **Tailwind CSS v4**, **Framer Motion**, and **Three.js**.

### Implemented Today
- **Landing & Interactive 3D Experience (`src/App.tsx`, `src/components/3d/`, `src/components/sections/`):**
  - `BookBoxScroll.tsx`: Sticky `120vh` scroll-driven container supporting both a Three.js procedural WebGL scene (`useProcedural = true` default) and a 60-frame 2D WebP image sequence (`public/box-open-sequence/frame_000.webp` – `frame_059.webp`).
  - `OpenBookScrollSection.tsx` & `InteractiveBookCarousel.tsx`: Scroll-driven 3D page-flip showcase and horizontal book carousel.
  - Marketing sections (`HeroSection`, `PricingSection`, `CatalogSection`, `CommunitySection`, `FAQSection`, `FinalCTASection`), `Navbar`, and `Footer`.
- **Interactive Modals (`src/components/modal/`):**
  - `BookDetailModal.tsx`: Preview modal with add/remove box selection.
  - `OnboardingModal.tsx`: 4-step wizard (Taste Quiz -> Choose Books -> Select Plan -> Shipping & Confirmation) with `canvas-confetti` celebration.
- **Decoupled API Stubs (`src/api/`):**
  - `client.ts`: `API_BASE_URL` (`VITE_API_BASE_URL || 'http://localhost:5000/api/v1'`) and `apiRequest<T>()`.
  - `auth.ts`, `books.ts`, `plans.ts`, `subscription.ts`, `orders.ts`: Mock implementations using hardcoded arrays (`MOCK_BOOKS`, `MOCK_PLANS`, `MOCK_ORDERS`) and `localStorage` keys (`openshelves_token`, `openshelves_user`, `openshelves_active_subscription`).

### Key Gaps to Close
1. **No backend or database:** All network calls resolve to local mock promises/arrays.
2. **Mock data imported directly in UI:** `CatalogSection.tsx`, `PricingSection.tsx`, and `OnboardingModal.tsx` import `MOCK_BOOKS` / `MOCK_PLANS` synchronously instead of calling `getBooks()` / `getPlans()`.
3. **Onboarding state sync & missing fields:** `App.tsx` `handleOpenOnboarding` does not forward the `billingCycle` selected in `PricingSection`, `OnboardingModal` does not sync `initialPlan` / `initialSelectedBooks` after initial mount, and `CreateSubscriptionPayload` lacks `email` and quiz preferences.
4. **No Auth UI, Member Dashboard, or Order Tracking UI:** `auth.ts` (`login`, `register`, `logout`, `getCurrentUser`), `orders.ts` (`getOrders`, `getOrderById`), and subscription management (`pauseSubscription`, `resumeSubscription`, `cancelSubscription`) are unused in the UI; `"Explore Dashboard"` in `OnboardingModal` only closes the modal.
5. **No real payment integration:** Step 4 in `OnboardingModal` submits without collecting or validating a payment method.
6. **Third-party / placeholder assets & cleanup:** `scripts/download-sequence.js` pulls frames from `aardvark-book-club.b-cdn.net`, `books.ts` / `orders.ts` rely on Unsplash URLs, `HowItWorksSection.tsx` exists alongside `OpenBookScrollSection.tsx`, and no test suite is configured in `package.json`.

---

## 2. Phase 1 — Frontend Hardening & Member Dashboard

**Goal:** Prepare the React client for real async APIs and complete the authenticated member experience.

- [ ] **Async API Wiring & Loading/Error States**
  - Update `CatalogSection.tsx`, `PricingSection.tsx`, and `OnboardingModal.tsx` to fetch via `getBooks()` and `getPlans()` with loading skeletons, empty states, and retry handling.
  - Harden `apiRequest<T>()` in `src/api/client.ts` to check `response.ok`, parse error payloads consistently, and handle `401 Unauthorized` responses cleanly.
  - Add `.env.example` documenting `VITE_API_BASE_URL=http://localhost:5000/api/v1`.
- [ ] **Onboarding Flow & State Fixes**
  - Pass both `(plan, billingCycle)` from `PricingSection` -> `App.tsx` -> `OnboardingModal`.
  - Sync `initialPlan`, `initialBillingCycle`, and `initialSelectedBooks` inside `OnboardingModal` when the modal opens.
  - Extend `CreateSubscriptionPayload` in `src/api/subscription.ts` to include contact email, quiz genre preferences, and reading goal; replace hardcoded default shipping values (`Jane Doe`) with empty/authenticated user defaults and client-side validation.
- [ ] **Authentication & Member Dashboard UI**
  - Build a `Login / Sign Up` modal (`auth.ts`) accessible from `Navbar` and Step 4 of `OnboardingModal`.
  - Build a Member Dashboard view/drawer wired to `"Explore Dashboard"` in `OnboardingModal` and a `Navbar` account menu, supporting:
    - Active subscription summary (`plan`, `billingCycle`, `nextShipmentDate`, selected books)
    - Box book swapping (`updateSubscription`)
    - Pause, resume, and cancel actions (`pauseSubscription`, `resumeSubscription`, `cancelSubscription`)
    - Order history and shipment tracking (`getOrders`, `getOrderById`)

---

## 3. Phase 2 — Node.js + Express + MySQL Backend

**Goal:** Implement the REST API under `/api/v1` and persist all catalog, user, subscription, and order data in MySQL.

- [ ] **Backend Project Setup**
  - Initialize a `server/` workspace (or sibling backend repository) using Node.js, Express (or Fastify), TypeScript, `mysql2` (or Prisma/Knex with MySQL), `zod` for request validation, `cors`, and `helmet`.
- [ ] **MySQL Schema & Migrations**
  - `users` (`id`, `name`, `email` UNIQUE, `password_hash`, `avatar_url`, `created_at`)
  - `plans` (`id`, `name`, `book_count`, `monthly_price`, `annual_price_monthly`, `description`, `shipping_info`, `features_json`, `is_popular`, `badge`, `active`)
  - `books` (`id`, `title`, `author`, `genre`, `blurb`, `cover_image`, `rating`, `pages`, `publish_year`, `accent_color`, `badge`, `active`)
  - `user_preferences` (`user_id` FK, `genres_json`, `reading_goal`, `updated_at`)
  - `subscriptions` (`id`, `user_id` FK, `plan_id` FK, `billing_cycle`, `status`, `next_shipment_date`, `shipping_address_json`, `provider_subscription_id`, `created_at`, `updated_at`)
  - `subscription_books` (`subscription_id` FK, `book_id` FK, `cycle_month`)
  - `orders` (`id`, `subscription_id` FK, `order_number` UNIQUE, `status`, `tracking_number`, `carrier`, `shipped_date`, `estimated_delivery_date`, `total_amount`, `created_at`)
  - `order_items` (`id`, `order_id` FK, `book_id` FK, `title_snapshot`, `author_snapshot`, `cover_image_snapshot`)
- [ ] **Seed Scripts & REST Endpoints**
  - Seed MySQL with the initial plans (`MOCK_PLANS`) and catalog titles (`MOCK_BOOKS`).
  - Implement endpoints matching `src/api/`:
    - `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`
    - `GET /api/v1/plans`, `GET /api/v1/plans/:id`
    - `GET /api/v1/books?genre=...`, `GET /api/v1/books/:id`
    - `GET /api/v1/subscriptions/me`, `POST /api/v1/subscriptions`, `PATCH /api/v1/subscriptions/:id`, `POST /api/v1/subscriptions/:id/pause|resume|cancel`
    - `GET /api/v1/orders`, `GET /api/v1/orders/:id`
    - `GET /api/v1/health` (DB connectivity check)
- [ ] **Switch Frontend Stubs to Live Requests**
  - Replace mock delays in `src/api/auth.ts`, `books.ts`, `plans.ts`, `subscription.ts`, and `orders.ts` with `apiRequest(...)` calls.

---

## 4. Phase 3 — Authentication & Security

**Goal:** Replace `localStorage` mock tokens with production-grade session and API security.

- [ ] Hash passwords with `bcrypt` or `argon2` and enforce strong password / email validation.
- [ ] Issue short-lived JWT access tokens + `HttpOnly`, `Secure`, `SameSite` refresh cookies (or cookie-backed sessions with CSRF protection) so tokens are not exposed in `localStorage`.
- [ ] Enforce auth middleware and ownership checks on `/subscriptions` and `/orders` routes (`req.user.id === resource.userId`).
- [ ] Add rate limiting on `/auth/*` and `/subscriptions` endpoints, centralized error middleware, and structured request logging.

---

## 5. Phase 4 — Payments & Subscription Billing

**Goal:** Collect real payments during onboarding and automate monthly billing cycles.

- [ ] Integrate **Stripe** (PaymentIntents / Checkout / Elements) in Step 4 of `OnboardingModal.tsx`.
- [ ] Create backend billing endpoints (`POST /api/v1/billing/checkout-session` or `setup-intent`, `POST /api/v1/billing/portal-session`).
- [ ] Implement a verified webhook handler (`POST /api/v1/webhooks/stripe`) to:
  - Activate subscriptions on `checkout.session.completed` / `invoice.paid`
  - Sync `paused`, `past_due`, and `cancelled` states
  - Automatically generate a new `orders` + `order_items` record for each renewal cycle.

---

## 6. Phase 5 — 3D Assets, Branding & Performance

**Goal:** Replace temporary assets, optimize 3D rendering, and unify project branding.

- [ ] **Original 3D & Catalog Media**
  - Render original OpenShelves-branded 60-frame `.webp` sequences (`public/box-open-sequence/frame_000.webp` – `frame_059.webp`) and update or remove `scripts/download-sequence.js` (currently pointing to `aardvark-book-club.b-cdn.net`).
  - Move book cover photography from external Unsplash links to self-hosted CDN / object storage (S3/R2/CloudFront) with responsive `srcset` and `loading="lazy"`.
- [ ] **3D & Scroll Polish**
  - Decide production default in `BookBoxScroll.tsx` (custom 2D sequence vs Three.js procedural WebGL), hide or gate the debug mode-toggle pill behind a dev flag, and respect `prefers-reduced-motion`.
  - Ensure Three.js geometries, materials, and `WebGLRenderer` are properly disposed on unmount to prevent GPU memory leaks.
- [ ] **Codebase Hygiene**
  - Audit unused components (e.g., `src/components/sections/HowItWorksSection.tsx`) and align package/brand naming (`openshelves` in `package.json` vs `OpenShelves` in `README.md` / `index.html`).

---

## 7. Phase 6 — Testing, CI & Deployment

**Goal:** Establish automated quality gates and reliable production hosting.

- [ ] **Frontend Testing**
  - Add **Vitest** + **React Testing Library** for unit/integration tests covering `OnboardingModal` (step transitions, book quota limits, validation), `CatalogSection` (genre filtering), `PricingSection` (monthly/annual toggle), and `src/api/*`.
- [ ] **Backend & End-to-End Testing**
  - Add **Supertest** integration tests against a test MySQL database for auth, subscription CRUD, and webhook idempotency.
  - Add **Playwright** E2E tests verifying page load, scroll sections, modal flows, and full checkout.
- [ ] **CI/CD & Hosting**
  - Configure GitHub Actions to run `npm run lint` (`oxlint`), `npm run build` (`tsc -b && vite build`), backend build/migrations, and test suites on every PR.
  - Deploy frontend static bundle (`dist/`) to Vercel/Netlify/Cloudflare Pages, Node.js API to Render/Fly.io/AWS, and managed MySQL (PlanetScale/RDS/Railway) with automated backups and error monitoring (e.g., Sentry).
