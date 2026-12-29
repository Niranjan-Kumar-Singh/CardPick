<p align="center">
  <img src="docs/cardpick-3d-banner.svg" alt="CardPick — Offline-first credit card chooser PWA showcase" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Niranjan-Kumar-Singh/CardPick/actions/workflows/ci.yml"><img src="https://github.com/Niranjan-Kumar-Singh/CardPick/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://personalcardpick.vercel.app/"><img src="https://img.shields.io/badge/Live%20PWA-personalcardpick.vercel.app-0F6B4A?style=flat-square" alt="Live App" /></a>
  <img src="https://img.shields.io/badge/Stack-Preact%20%2B%20TypeScript%20%2B%20Vite-13151D?style=flat-square" alt="Stack" />
  <img src="https://img.shields.io/badge/Offline-100%25%20Service%20Worker%20%2B%20Self--Hosted%20Fonts-116649?style=flat-square" alt="Offline Ready" />
  <img src="https://img.shields.io/badge/Tests-171%20Passing%20(Vitest)-059669?style=flat-square" alt="Tests Passing" />
</p>

# CardPick

Pick the right credit card at a billing counter or app checkout in under 5 seconds — offline-first, one-handed, and 100% private.

Type any shop, brand, app, or everyday phrase (like *"milk"*, *"shoes"*, *"recharge"*, or typos like *"zomtao"*), toggle **Card** or **UPI**, optionally enter an amount, and see the winning card, reward rate, exact rupee return, cap progress, backups, and warnings immediately.

---

## System Architecture & Data Flow

CardPick runs entirely on-device. Both rule data ([`public/data/cards.json`](public/data/cards.json)) and the local search index ([`public/data/search_data.json`](public/data/search_data.json)) are pre-fetched on load and precached by the Service Worker for instant cold offline launches.

```mermaid
flowchart LR
    U["User Input (Query, Channel, Amount)"] --> R["History API Router"]
    R --> App["Preact App Shell"]

    subgraph LocalData ["Offline Precached Data"]
        C["cards.json (5 Cards, 23 Categories, Caps)"]
        S["search_data.json (313 Merchants, 1,001 Keywords, 18 Payment Apps)"]
        LS["localStorage (Caps, Pins, Custom Words)"]
    end

    App --> IDX["In-Memory Search Index"]
    C --> IDX
    S --> IDX
    LS --> IDX

    IDX --> ENG["Deterministic Ranking Engine"]
    C --> ENG
    LS --> ENG
    ENG --> UI["Result Card, Rupees Back, Cap Meter & Backup Row"]
    SW["Service Worker (Stale-While-Revalidate)"] --> C
    SW --> S
```

---

## Local Smart Search & Learning Flow

When a query matches multiple merchants or everyday words, CardPick scores custom aliases, payment app hints, exact merchant/alias names, keywords, prefixes, multi-word voting (preferring product nouns over institution words), and safe typo tolerance (`>= 5` characters). Unknown terms never leave the phone — the fallback card recommends **GoldX 1%** as a safe guess and lets you teach CardPick the category in one tap.

```mermaid
flowchart TD
    Q["User types query"] --> N["Normalize (lowercase, strip accents and punctuation)"]
    N --> CA{"In My Words (customAliases)?"}
    CA -- Yes --> HIT["Top match (Score 1200)"]
    CA -- No --> EM{"Exact Merchant / Keyword / Alias?"}
    EM -- Yes --> HIT
    EM -- No --> SUB{"Prefix, Multi-word, or >=5-char Typo Match?"}
    SUB -- Yes --> DYM{"Top 2 categories close in score?"}
    DYM -- Yes --> CHIPS["Show Disambiguation + Sorted Matches"]
    DYM -- No --> HIT
    SUB -- No --> NF["Not Found Card (Logged Locally, Max 50)"]
    NF --> BG["Best Guess: GoldX 1% (Default)"]
    NF --> TEACH["Tap Category Chip -> Save to My Words + Open Result"]
```

---

## Why CardPick Does Not Call Any External AI Service

CardPick is intentionally **100% AI-API-free** by design:

1. **Zero-Latency Checkout Speed:** At a basement supermarket or petrol pump with one bar of signal, network round-trips take seconds or fail completely. In-memory lookup across 313+ merchants and 1,001 keywords runs in **< 2 ms offline**.
2. **Complete Privacy:** What you buy, where you shop, and how much you spend stays in your browser's `localStorage` (`"Nothing leaves this phone."`).
3. **Deterministic Reward Accuracy:** Financial rules (`min_txn`, monthly spend caps, `limit_group` sharing, exclusions like rent/fees/wallet loads) cannot hallucinate. Every rule is backed by automated Vitest unit tests (`101/101` passing).
4. **Learn Once Locally:** If you pay somewhere unfamiliar (e.g. a local bakery name), tapping one category chip saves it to **My words** (`customAliases`) so CardPick recognizes it immediately forever after.

---

## The Five Cards

| Card | Network | Form | Role & Best Categories |
|---|---|---|---|
| **BOB Uni GoldX** | Visa | Physical | Everyday default (`1%` general, `5%` Uni Store) |
| **BOB Uni GoldX UPI** | RuPay | Virtual | Merchant QR & UPI checkouts (shares cap/limit with GoldX) |
| **IDFC FIRST Power+** | RuPay | Physical | Groceries, utility bills, FASTag & HPCL fuel (`5%`) |
| **IDFC FIRST Millennia** | Visa | Physical | Dining & flights / travel (`1.25%`) |
| **Axis Bank REWARDS** | American Express | Physical | Apparel & department stores (`3.2%`) |

> **Memory shortcut:** When unsure, use **GoldX** (`1%`). Scanning a merchant UPI QR at a shop? Use **GoldX UPI**.

---

## Key Features

- **Native Back Button & Deep Links:** History-backed navigation (`history.pushState` / `replaceState`) across Home, Result (`/?m=...&ch=...&amt=...`), Search sheet, Browse, Cheat sheet, Why this card, My cards, and Settings — plus double-back exit confirmation in installed standalone mode.
- **Smart Local Search:** Understands brand names (*Blinkit*, *Bata*, *Zomato*), common terms (*milk*, *petrol*, *sneakers*, *dental*), Hinglish/everyday phrases (*kirana*, *medical store*, *light bill*), ambiguous hints (*"Did you mean"*), and typos (*zomtao*, *flpikart*).
- **Self-Teaching & Exportable Words:** Unmatched queries surface a friendly fallback with **Best guess (GoldX 1%)**, 6 suggested categories, **My words** management, and a **Copy unmatched searches** helper to expand your dictionary later.
- **Cap Meters & Billing Cycle Rollover:** Track spent amounts per monthly billing cycle with one-tap **Log this spend** + **Undo**, and JSON backup/restore.
- **Mobile-First Craft:** `16px+` inputs (no auto-zoom), `visualViewport` soft-keyboard dock tracking, dark/light AA contrast, dynamic `<meta name="theme-color">`, reduced-motion support, and clipboard execCommand fallback.

---

## Extending Search (`public/data/search_data.json`)

[`public/data/search_data.json`](public/data/search_data.json) powers extended merchants, everyday keywords, category overrides, and result callout notes without changing engine code:

1. **Add a merchant/shop/app** under `"merchants"`:
   ```json
   {
     "name": "Blue Tokai",
     "aliases": ["bluetokai", "coffee", "cafe"],
     "category": "dining",
     "kind": "shop"
   }
   ```
   (`kind` is one of `"app"`, `"shop"`, `"web"`, `"bill"`.)
2. **Add everyday keywords** under `"keywords.<categoryId>"`:
   ```json
   "dining": ["coffee", "cafe", "bakery", "tiffin", "ice cream"]
   ```
3. **Move a merchant category override** under `"move"`, or add a Result warning/note under `"notes"`.
4. **Collect missing words from your phone:** In CardPick, open **Settings -> Copy unmatched searches**, review words you searched that were missing, and add them to `search_data.json`.
5. Run `npm test && npm run build` and push to update all devices automatically via the Service Worker.

---

## Updating Card Rules (`public/data/cards.json`)

[`public/data/cards.json`](public/data/cards.json) is the single source of truth for reward rates, exclusions, caps, and perks:

1. Update rules/rates in [`public/data/cards.json`](public/data/cards.json).
2. Bump `meta.data_version` and `meta.last_verified`.
3. Run `npm test` and `npm run build` to verify all engine & acceptance rules pass.
4. Deploy/push. When CardPick reloads data online, an **"New card data ready. Reload to use it."** toast lets you apply updates in one tap.

---

## Optional Google Drive Backup & Sync

CardPick works **100% offline with zero sign-in**. If you want cross-device sync (or recovery after clearing browser data), you can optionally connect your own Google account in **Settings &rarr; Back up and sync with Google**.

### How Sync Works

1. **Your Google Drive, your data:** CardPick creates a single file named `cardpick-backup.json` inside your Google Drive hidden `appDataFolder`, using only these minimal scopes:
   - `openid`
   - `email`
   - `https://www.googleapis.com/auth/drive.appdata`
2. **No backend database:** OAuth access tokens stay strictly in JavaScript memory (never written to `localStorage` or `IndexedDB`). The Service Worker never caches or touches Google endpoints.
3. **Deterministic CRDT merge:** Every card, transaction, and cap adjustment carries `updatedAt`, and deletes record `{ id, type, deletedAt }` tombstones. Concurrent edits on multiple phones merge by newest `updatedAt` (tombstones beat older edits). Before overwriting remote state, CardPick re-checks remote `modifiedTime` and retries up to 3 merges on conflict.
4. **Optional end-to-end encryption:** Offered during first sync (and toggleable in Settings). Your payload is encrypted on-device with AES-GCM + PBKDF2 SHA-256 before upload. Your passphrase is never stored or sent.
5. **24-hour undo snapshot:** Before merging incoming remote changes, CardPick saves a local snapshot kept for 24 hours with **Undo last sync**.

See the live privacy policy at [`/privacy.html`](public/privacy.html).

### Configuring `VITE_GOOGLE_CLIENT_ID`

The client-side PWA uses Google Identity Services (`https://accounts.google.com/gsi/client`, loaded lazily only when you enable sync). It needs **only** the public OAuth Client ID and **never** uses a Google OAuth client secret:

1. Create a local git-ignored `.env.local` in the project root:
   ```bash
   VITE_GOOGLE_CLIENT_ID=your-oauth-client-id.apps.googleusercontent.com
   ```
2. In **Vercel &rarr; Project Settings &rarr; Environment Variables**, set `VITE_GOOGLE_CLIENT_ID` for both **Production** and **Preview**.
3. **No client secret:** Do not put any `client_secret` in `.env`, Vercel, or code. Keep downloaded `client_secret_*.json` files outside commits (`.gitignore` excludes `client_secret*.json`).
4. **Registered origins:** Sign-in is enabled on `https://personalcardpick.vercel.app`, `http://localhost`, and `http://localhost:5173`. Any unregistered origin (such as Vercel preview URLs) cleanly displays *"Sign-in is not available on this address"*.

### Owner Notes: Testing Mode & Verification (Part C)

While the Google OAuth app is in **Testing** status:

- **Adding testers:** Open **Google Cloud Console &rarr; Google Auth Platform &rarr; Audience &rarr; Test users**, and add up to **100** tester Gmail addresses. Anyone not listed sees *"This Google account hasn't been added as a tester yet"*.
- **What testers see:** Google displays *"Google hasn't verified this app"* (tap **Continue**) followed by the consent screen. Testers must keep the **Google Drive** checkbox ticked so CardPick can write to its hidden `appDataFolder`.
- **Pre-sign-in guidance flag:** Set `VITE_GOOGLE_TESTING_MODE=true` in `.env.local` and Vercel while testing so CardPick shows the one-time *"Before you continue"* guidance sheet before opening Google. Remove it or set it to `false` once published.
- **Publishing & verifying later:**
  1. Complete app branding, home page URL (`https://personalcardpick.vercel.app`), privacy policy URL (`https://personalcardpick.vercel.app/privacy.html`), and authorized domains.
  2. Switch Publishing Status from **Testing** to **In production** on the **Audience** page.
  3. Because `https://www.googleapis.com/auth/drive.appdata` is a non-sensitive scope (for most apps), verify in Google Cloud Console whether Google requires brand verification for your logo/name, and set `VITE_GOOGLE_TESTING_MODE=false`.

---

### Reviewing User Suggestions & Reports (Round 6 Part A)

User suggestions are **off by default** and sent only via a Google Form (no developer backend). Responses land in a linked Google Sheet:

1. Open the Sheet and sort by `type` (`keyword`, `merchant`, `card`, `wrong_rule`).
2. Group repeated `keyword` and `merchant` entries; add them to [`public/data/search_data.json`](public/data/search_data.json), bump its version, and redeploy. Users receive the update through the **"New card data ready"** toast.
3. For a `card` suggestion: verify every rate, cap, and minimum spend against the bank's official terms before adding it to [`public/data/cards.json`](public/data/cards.json), keeping `conf: "unverified"` until checked and setting the verified date once checked.
4. Check `wrong_rule` reports against bank documents first before changing any rule.

---

## Local Development

```bash
npm install
npm test          # Run all 101 ranking, cap, and smart-search tests
npm run typecheck # Run TypeScript strict typecheck
npm run build     # Build optimized bundle + precache manifest into dist/
npm run preview   # Preview production build locally on 127.0.0.1:4173
```
