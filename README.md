# CardPick

> Pick the right credit card at checkout in under 5 seconds — offline-first, thumb-first, and zero tracking.

CardPick is a personal credit card chooser PWA built for one-handed use in a shop queue or app checkout. Type or tap where you are paying, toggle **Card** or **UPI**, optionally enter an amount, and immediately see the winning card, reward rate, rupee return, backup cards, perks, and warnings.

---

## Key Features

- **Instant Fuzzy Search:** Matches merchant names, aliases, and categories while tolerating typos (for example `zomtao` -> `Zomato`), plus optional Web Speech voice input where supported.
- **Exact Reward & Cap Engine:** Computes effective rewards with monthly spend caps, post-cap fallback rates, minimum transaction thresholds, `limit_group` collapsing, and confidence markers.
- **Colour-First Thumb Layout:** The screen takes on the winning card's theme colour for instant recognition, with the result at the top and search + controls anchored at the bottom.
- **Wallet & Cap Tracker:** Toggle cards on/off in **My cards**, track monthly cap meters with automatic billing-cycle rollover, and log spends in one tap.
- **100% Offline & Private:** Self-hosted `woff2` fonts, precached app shell, stale-while-revalidate `cards.json` with update toast, `localStorage` state export/import, and zero network calls, cookies, analytics, or card numbers.

---

## The Five Cards

| Card | Network | Form | Primary Role |
|---|---|---|---|
| **BOB Uni GoldX** | Visa | Physical | Everyday default (`1%` general, `5%` Uni Store) |
| **BOB Uni GoldX UPI** | RuPay | Virtual | Merchant UPI QR payments (shares limit with GoldX) |
| **IDFC FIRST Power+** | RuPay | Physical | Groceries, utility bills, FASTag & HPCL fuel (`5%`) |
| **IDFC FIRST Millennia** | Visa | Physical | Dining & flights/hotels (`1.25%`) |
| **Axis Bank REWARDS** | American Express | Physical | Apparel & department stores (`3.2%`) |

**Quick memory rule:** `G` = GoldX for General spends, `P` = Power+ for Provisions, `M` = Millennia for Meals and Miles, `A` = Axis for Apparel. When unsure, use **GoldX**. For UPI at shops, use **GoldX UPI**.

---

## Tech Stack

- **UI:** Preact + TypeScript + plain CSS frosted glassmorphism & custom properties (~28.8 KB gzipped app shell)
- **Fonts:** Self-hosted `@fontsource/sora` & `@fontsource/manrope` (latin `.woff2`, 100% offline)
- **Build & Test:** Vite + Vitest (23 acceptance & engine unit tests)
- **Hosting:** Static site + Service Worker (`vercel.json` configured)

---

## Local Development

```bash
npm install
npm test        # Run all 23 engine & acceptance tests
npm run typecheck
npm run build   # Build production bundle into dist/
npm run preview # Preview production build locally
```

---

## Install on Your Phone

### Android (Chrome)
1. Open the deployed HTTPS URL in Chrome.
2. Tap **Add to home screen** in the prompt (or **Settings -> Add to home screen**, or Chrome menu -> **Add to home screen**).
3. Launch CardPick from the home screen icon. Long-press the icon for quick shortcuts: **UPI at a shop**, **Groceries**, **Eating out**, and **My cards**.

### iPhone (Safari)
1. Open the deployed HTTPS URL in Safari.
2. Tap the **Share** button.
3. Tap **Add to Home Screen**, then **Add**.

---

## Updating Card Rules (`cards.json`)

[`public/data/cards.json`](public/data/cards.json) is the single source of truth read at runtime.

1. Edit `public/data/cards.json` (and keep root `cards.json` in sync if desired).
2. Bump `meta.data_version` and `meta.last_verified` (for example `"2027-01-15"`).
3. Run `npm test` and `npm run build` to verify all rules pass.
4. Push to GitHub / redeploy to Vercel.
5. Open CardPick on your phone while online; when the toast **"New card data ready. Reload to use it."** appears, tap **Reload**.

---

## Deploying to Vercel

1. Push this repository to GitHub.
2. In Vercel, click **Add New Project** and import the repository.
3. Vercel automatically uses `npm run build` and `dist` as the output directory.
4. [`vercel.json`](vercel.json) serves `/sw.js`, `/manifest.webmanifest`, and `/data/cards.json` with `Cache-Control: no-cache`, and caches hashed `/assets/*` for one year.
