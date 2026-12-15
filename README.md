# OpenShelves — 3D Scroll Landing & Subscription Club

OpenShelves is an editorial, playful, and high-end marketing + onboarding experience for a book subscription club. It features a sticky **3D scroll-driven animation sequence** where a stylized book box opens and books lift out as the user scrolls down the page.

---

## 🎨 Color Palette & Design System

- **Deep Indigo**: `#0F1226` (Primary page background)
- **Warm Cream**: `#F7F3E8` (Typography & card elements)
- **Accent Coral**: `#FF6B5D` (CTAs, active highlights & glows)
- **Soft Sage**: `#A7C4B5` (Badges, secondary highlights & pricing perks)

---

## 🚀 Quick Start Guide

### 1. Installation

```bash
# Clone or navigate to the project directory
cd d:\OpenShelves

# Configure npm cache to D drive (if C drive disk space is constrained)
npm config set cache d:\.npm-cache

# Install dependencies
npm install
```

### 2. Development Server

```bash
npm run dev
```

Visit `http://localhost:3000` in your browser.

---

## 🔐 Admin dashboard

The admin area lives at `/admin` (React, lazy-loaded, so the public site is untouched) and talks to the API in [`server/`](./server/README.md): Node + Fastify + MySQL, with Super Admin / Librarian / Content Editor roles, password reset, optional two-factor sign-in and secure cover uploads. Setup and security notes are in [`server/README.md`](./server/README.md); deployment, staging and backups are in [`DEPLOYMENT.md`](./DEPLOYMENT.md).

## 📦 How to Replace the 3D Image Sequence

The 3D scroll animation component ([BookBoxScroll.tsx](file:///d:/OpenShelves/src/components/3d/BookBoxScroll.tsx)) is wired to look for frame sequence images inside:

```
public/
└── box-open-sequence/
    ├── frame_000.webp
    ├── frame_001.webp
    ├── ...
    └── frame_059.webp
```

### Exporting New 3D Animation Frames:
1. Render your 3D box opening animation in Blender / Cinema 4D / Maya as a 60-frame image sequence.
2. Export as `.webp` or `.png` with background color `#0F1226`.
3. Save the exported images in `public/box-open-sequence/` named sequentially: `frame_000.webp` through `frame_059.webp`.
4. *Note*: If local WebP sequence files are absent or loading, **OpenShelves automatically runs a built-in Three.js WebGL procedural renderer** so the 3D animation works flawlessly right out of the box!

---

## 🔌 Plugging in a Node.js + MySQL Backend

All backend network calls are decoupled and localized inside the `src/api/` folder:

```
src/api/
├── client.ts         # Base HTTP client with API_BASE_URL env variable
├── auth.ts           # Authentication stubs (login, register, logout, me)
├── plans.ts          # Subscription tiers (getPlans, getPlanById)
├── subscription.ts   # Subscriptions (create, update, pause, resume, cancel)
├── books.ts          # Catalog endpoints (getBooks, filter by genre, getById)
└── orders.ts         # User order tracking (getOrders, getOrderById)
```

### Steps to Connect:
1. **Environment Variables**: Create a `.env` file in the root directory:
   ```env
   VITE_API_BASE_URL=http://localhost:5000/api/v1
   ```
2. **Replace Mock Functions**: Open each file in `src/api/` (e.g. `auth.ts`, `subscription.ts`, `books.ts`).
3. Replace the mock delay promises with calls to `apiRequest('/endpoint')` or `fetch()` connecting to your Express / Node.js controllers and MySQL queries:
   ```typescript
   // Example in src/api/subscription.ts:
   export async function createSubscription(payload: CreateSubscriptionPayload) {
     // Replace mock logic with real Express + MySQL API call:
     return apiRequest('/subscriptions', {
       method: 'POST',
       body: JSON.stringify(payload),
     });
   }
   ```

---

## 🛠️ Project Structure

- `src/components/3d/BookBoxScroll.tsx`: 400vh sticky scroll canvas with preloader and smooth linear interpolation (LERP).
- `src/components/3d/InteractiveBookCarousel.tsx`: Horizontal 3D draggable book carousel for Step 2 of How It Works.
- `src/components/sections/`: Hero, HowItWorks, Pricing, Catalog, Community, FAQ, FinalCTA.
- `src/components/modal/OnboardingModal.tsx`: Interactive multi-step onboarding wizard (Quiz -> Select Books -> Choose Plan -> Checkout).
- `src/components/modal/BookDetailModal.tsx`: Book details preview modal.

---

## 📄 License

MIT © OpenShelves Club Inc.
