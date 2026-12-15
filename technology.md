# OpenShelves (`openshelves`) — Technology Stack & Architecture Reference

This document details both the **currently installed frontend stack** in `c:\Users\RCL\Documents\OpenShelves` and the **planned full-stack additions** outlined in [plan.md](./plan.md).

---

## 1. Current Frontend Stack (Implemented)

### Core Runtime & UI Framework
- **React (`^19.2.8`) & React DOM (`^19.2.8`):** Component architecture built with functional components and Hooks (`useState`, `useEffect`, `useRef`), rendered in `React.StrictMode` from `src/main.tsx`.
- **TypeScript (`~6.0.2`):** Strict type checking configured via project references (`tsconfig.json` -> `tsconfig.app.json` for `src/` and `tsconfig.node.json` for `vite.config.ts`), targeting `ES2023` with `moduleResolution: "bundler"`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, and `noUnusedParameters`.

### Build Tooling & Dev Server
- **Vite (`^8.2.0`) & `@vitejs/plugin-react` (`^6.0.4`):** Fast HMR development server and production bundler (`vite.config.ts`).
  - Path alias `@` maps to `./src`.
  - Dev server configured on port `3000` with `open: true`.
- **Package Scripts (`package.json`):**
  - `npm run dev` — starts Vite dev server.
  - `npm run build` — runs `tsc -b && vite build`.
  - `npm run lint` — runs `oxlint`.
  - `npm run preview` — serves the production `dist/` bundle locally.

### 3D Graphics, Animation & Visual Effects
- **Three.js (`^0.185.1`, `@types/three` `^0.185.4`):** Renders the procedural WebGL 3D subscription box, stacked hardcover books, metallic lighting, and floating particle field inside `src/components/3d/BookBoxScroll.tsx`.
- **HTML5 2D Canvas + WebP Sequence:** Fallback/alternate scroll-scrubbed renderer in `BookBoxScroll.tsx` drawing 60 preloaded `.webp` frames (`public/box-open-sequence/frame_000.webp` – `frame_059.webp`) with `requestAnimationFrame` LERP smoothing.
- **CSS 3D Transforms:** Scroll-driven perspective page-flip animations (`perspective-1200`, `transform-style-3d`, `rotateY`, `translateZ`, `skewY`) in `src/components/3d/OpenBookScrollSection.tsx`.
- **Framer Motion (`^13.1.0`):** Powers viewport reveal animations, accordion transitions (`AnimatePresence`), modal spring physics (`Modal.tsx`), and the 3D drag/click book carousel (`InteractiveBookCarousel.tsx`).
- **canvas-confetti (`^1.9.4`, `@types/canvas-confetti` `^1.9.0`):** Celebration particle burst on onboarding completion (`OnboardingModal.tsx`).

### Styling, Design System & Icons
- **Tailwind CSS (`^4.3.3`) & `@tailwindcss/postcss` (`^4.3.3`):** Configured via `postcss.config.js` (with `autoprefixer` `^10.5.4`), `@import "tailwindcss";` and `@theme` tokens in `src/index.css`, and extended theme definitions in `tailwind.config.js`.
- **Typography:** Google Fonts `Bricolage Grotesque` (headings) and `Inter` (body) loaded in `index.html`.
- **Lucide React (`^1.31.0`):** Consistent vector iconography across navigation, modals, cards, and 3D overlays.

### Linting & Utility Scripting
- **oxlint (`^1.75.0`):** Configured in `.oxlintrc.json` with `react`, `typescript`, and `oxc` plugins (`react/rules-of-hooks: error`, `react/only-export-components: warn`).
- **Node.js Tooling (`@types/node` `^24.13.3`):** Powers `vite.config.ts` and `scripts/download-sequence.js` (ESM script using built-in `fs`, `path`, and `fetch`).

### Client-Side Data & Persistence (Current)
- **Native Fetch Wrapper (`src/api/client.ts`):** `apiRequest<T>()` reading `import.meta.env.VITE_API_BASE_URL` (defaulting to `http://localhost:5000/api/v1`).
- **Browser `localStorage`:** Currently stores mock auth tokens (`openshelves_token`), user profile JSON (`openshelves_user`), and subscription state (`openshelves_active_subscription`).

---

## 2. Planned Full-Stack Additions (Roadmap from `plan.md`)

### Backend API & Validation
- **Node.js + TypeScript + Express (or Fastify):** REST API mounted under `/api/v1` (`auth`, `plans`, `books`, `subscriptions`, `orders`, `webhooks`, `health`).
- **Schema Validation & Security Middleware:** `zod` for typed payload validation, `cors`, `helmet`, rate limiting on auth/checkout endpoints, and structured logging.

### Database & Persistence
- **MySQL:** Primary relational store with `mysql2` (or Prisma/Knex) managing `users`, `plans`, `books`, `user_preferences`, `subscriptions`, `subscription_books`, `orders`, and `order_items` with versioned migrations and seed scripts.

### Authentication & Session Management
- **Password Hashing:** `bcrypt` or `argon2`.
- **Session Security:** Short-lived JWT access tokens paired with `HttpOnly`, `Secure`, `SameSite` refresh cookies and route-level ownership checks.

### Payments & Subscription Billing
- **Stripe (Checkout / Elements + PaymentIntents + Webhooks):** Handles card collection in `OnboardingModal` Step 4, self-serve billing portal sessions, and webhook-driven subscription lifecycle sync and recurring order generation.

### Media & Asset Delivery
- **Object Storage + CDN (S3 / Cloudflare R2 / CloudFront):** Self-hosted storage for original OpenShelves-branded WebP 3D sequences and catalog cover photography, replacing third-party CDN/Unsplash URLs.

### Testing, CI/CD & Hosting
- **Unit & Component Tests:** **Vitest** + **React Testing Library** for `src/api/*`, `OnboardingModal`, `CatalogSection`, and `PricingSection`.
- **API Integration Tests:** **Supertest** against a dedicated test MySQL instance.
- **End-to-End Tests:** **Playwright** verifying scroll/3D rendering, catalog filtering, and full checkout flows.
- **CI/CD & Infrastructure:** GitHub Actions (`npm run lint`, `npm run build`, automated tests), static frontend hosting (Vercel / Netlify / Cloudflare Pages), managed Node.js API hosting (Render / Fly.io / AWS), managed MySQL, and error monitoring (e.g., Sentry).

---

## 3. Summary Stack Matrix

| Layer | Current Implementation | Planned / Target Addition |
| :--- | :--- | :--- |
| **UI & Rendering** | React 19, TypeScript 6, Vite 8 | Same + Member Dashboard & Auth views |
| **3D & Motion** | Three.js, 2D Canvas (60 WebP frames), CSS 3D, Framer Motion | Original OpenShelves WebP renders, WebGL disposal, reduced-motion support |
| **Styling & Icons** | Tailwind CSS v4, PostCSS, Lucide React, Google Fonts | Consolidated Tailwind v4 theme cleanup |
| **API & State** | Mock async stubs (`src/api/`), `fetch` client, `localStorage` | Live REST API (`/api/v1`), typed error/401 handling |
| **Backend & DB** | None | Node.js + Express/Fastify (TS) + MySQL |
| **Auth & Payments** | Mock `localStorage` stubs | `bcrypt`/`argon2`, JWT + `HttpOnly` cookies, Stripe + webhooks |
| **Quality & Ops** | `oxlint`, `tsc -b` | Vitest, React Testing Library, Supertest, Playwright, GitHub Actions, Sentry |
