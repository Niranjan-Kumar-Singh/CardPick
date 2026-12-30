<p align="center">
  <img src="docs/cardpick-3d-banner.svg" alt="CardPick — Offline-first credit card chooser PWA & Android app" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Niranjan-Kumar-Singh/CardPick/actions/workflows/ci.yml"><img src="https://github.com/Niranjan-Kumar-Singh/CardPick/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://personalcardpick.vercel.app/"><img src="https://img.shields.io/badge/Live%20PWA-personalcardpick.vercel.app-0F6B4A?style=flat-square" alt="Live App" /></a>
  <img src="https://img.shields.io/badge/Stack-Preact%20%2B%20TypeScript%20%2B%20Vite-13151D?style=flat-square" alt="Stack" />
  <img src="https://img.shields.io/badge/Android%20APK-v1.3.2%20Companion-065F46?style=flat-square" alt="Android Companion APK" />
  <img src="https://img.shields.io/badge/Tests-190%20Passing%20(Vitest)-059669?style=flat-square" alt="Tests Passing" />
</p>

# CardPick

Pick the right Indian credit card at a billing counter or app checkout in under 5 seconds — offline-first, one-handed, and privacy-first.

Type any shop, brand, app, or everyday phrase (like *"milk"*, *"shoes"*, *"recharge"*, or typos like *"zomtao"*), toggle **Card** or **UPI**, optionally enter an amount, and see the winning card, reward rate, exact rupee return, cap progress, and cycle analytics immediately.

---

## Choose Your App: Chrome PWA vs Android APK

| Feature | **Chrome PWA** (`personalcardpick.vercel.app`) | **Android Companion APK** (`CardPick.apk` `v1.3.2`) |
|---|---|---|
| Instant offline search & ranking | ✅ Yes | ✅ Yes |
| Install warnings (Play Protect) | ✅ None | ⚠️ Standard sideload prompt (due to SMS permissions) |
| Import past SMS via `.xml` file | ✅ Yes (*SMS Backup & Restore*) | ✅ Yes |
| Direct phone SMS & bank push-notification auto-log | ❌ Browsers cannot read SMS | ✅ Yes (`SmsReceiver` + `NotificationListenerService`) |
| Automatic local app-folder backup | Browser downloads | ✅ Auto-mirrors to `Documents/CardPick/` & `Android/data/app.cardpick.android/files/CardPick/` |
| Google Drive sync (hidden `appDataFolder`) | ✅ Works out of the box | ✅ Native Chrome PKCE + `AndroidKeyStore` silent refresh (1-time setup) |
| In-app & OS notifications | ✅ Yes | ✅ Yes (bill due, caps, SMS alerts) |
| Updates | ✅ Automatic web build | Web UI auto-updates; native changes require installing latest APK |

> **Important:** The Chrome PWA and Android APK keep **separate local databases** on your phone. Pick one as your primary copy so logs stay in one place.

---

## First-Time Android Setup Guide (Plain English)

### 1. Installing `CardPick.apk`
In India, Google Play Protect flags sideloaded APKs that request `READ_SMS` / `RECEIVE_SMS`. This is normal Android protection against SMS scams:
1. Copy `CardPick.apk` to **Files / Downloads** (do not install directly inside WhatsApp).
2. If blocked, temporarily open **Play Store → profile → Play Protect → Settings → pause *Scan apps with Play Protect***.
3. Install `CardPick.apk`, then **turn Play Protect back ON**.
*(Developers can also install directly with `adb install -r "android-app\build\CardPick.apk"`.)*

### 2. Allowing SMS & Notification Reader (Android 13–15)
If Android shows **"App was denied access to SMS"**:
1. Open phone **Settings → Apps → CardPick**.
2. Tap **⋮ (top right) → Allow restricted settings** (confirm PIN / fingerprint).
3. Go to **Permissions → SMS → Allow**.
4. Inside CardPick, open **My cards → Import SMS → Enable notification reading** and toggle ON **CardPick Bank Alert Reader** to also auto-log bank app push notifications (HDFC, ICICI, Axis, IDFC, SBI, Kotak, Google Messages).

> **Privacy:** OTPs, MPINs, CVVs, personal chats, ongoing banners, and promos are dropped **locally on your phone** before anything is queued. Raw SMS text is never stored or uploaded.

### 3. Automatic Local App-Folder & Google Drive Backup
- On first launch, **`CardPick.apk` (`v1.3.2`)** automatically creates:
  - `Android/data/app.cardpick.android/files/CardPick/cardpick-backup.json`
  - `Documents/CardPick/cardpick-backup.json`
- Every card/transaction change mirrors automatically.
- You can also tap **Settings → Save to Google Drive** anytime to send a backup straight to your Drive app.

### 4. One-Time Native Google Sign-In (APK Auto-Sync Forever)
WebView blocks Google OAuth (`disallowed_useragent`), so the APK uses an official **Chrome PKCE OAuth flow** (`app.cardpick.android:/oauth2redirect`) with zero client secret and stores the `refresh_token` encrypted inside **`AndroidKeyStore` (AES-256-GCM)**:
1. In **Google Cloud Console → Google Auth Platform → Clients → Create OAuth client ID → Android**:
   - **Package name:** `app.cardpick.android`
   - **SHA-1 fingerprint:** `86:40:F2:9B:C4:E3:3E:F7:41:72:9E:C5:8B:F8:B5:CA:57:62:11:AB` *(or run `keytool -list -v -keystore android-app\debug.keystore`)*
   - Under **Advanced settings**, ensure **Enable custom URI scheme** is checked (if shown).
2. Open CardPick APK → **Settings → Backup and sync → Android OAuth Client ID**.
3. Paste your Client ID (`123456-abc.apps.googleusercontent.com`) → tap **Save**.
4. Tap **Sign in with Google** once — CardPick silently refreshes tokens in the background from then on.

---

## Key Features

- **Smart Local Search & Deterministic Ranking:** Offline lookup across 313+ merchants and 1,001 keywords with typo tolerance, Hinglish aliases, custom **My words**, and zero hallucinations — backed by **190 automated Vitest tests**.
- **Auto-Matching SMS & Notification Import:** Matches cards by **last 4 digits** first, then by **unique bank/issuer name** (never guesses when you own 2+ cards from the same bank). Includes **Auto-import matched**, **Select all / Clear all**, and **bulk assign unmatched**.
- **Timestamp-Aware Duplicate Cleanup:** Exact duplicate SMS imports (same card, amount, date, merchant & `HH:mm` IST time) are removed automatically both during import and on app load. Same-day purchases at the same shop with **different or missing times** are never auto-deleted — they appear in **Transactions** for your confirmation. Manual/AI entries are never touched.
- **Cycle-End Archives & Full Analytics:** Roll up ended billing cycles into compact daily/cycle totals (**Insights → Expense history**: **Day | Week | Month | Year | Card**), clearing raw rows while keeping lifetime totals 100% accurate. Toggle **Auto-archive ended cycles** for hands-free cleanup.
- **In-App & OS Notifications:** Header **Bell** center + optional phone alerts for bill due dates, statement closing, reward caps (`80%`/`100%`), limit utilisation (`30%`/`70%`), possible SMS duplicates, and backup reminders.
- **Optional Gemini AI Assistant:** Bring your own free API key from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (note: consumer Jio Gemini mobile subscriptions do not include API calls). Supports natural-language expense logging (matching by last 4 digits or bank name) and live Google Search grounding — falling back gracefully to CardPick's built-in reward engine when free-tier grounding quota is hit.
- **Safe Auto-Updates (Zero Blank Pages):** Checks `/version.json` automatically on load, resume, reconnect, and every 5 minutes — verifies HTTP `200` before reloading, guards reloads with a 30s cooldown, handles stale Vite chunks (`vite:preloadError`), and never touches `localStorage` or `IndexedDB`. Also includes a manual **Settings → Help and data → Check for update** row displaying both **Web build** and **APK version**.

---

## System Architecture

```mermaid
flowchart LR
    U["User Input / SMS / Bank Notification"] --> R["History API Router"]
    R --> App["Preact App Shell"]

    subgraph Local ["100% On-Device Storage"]
        C["cards.json & search_data.json"]
        LS["localStorage (Prefs, Cycle Archives)"]
        IDB["IndexedDB (Cards, Ledger, Tombstones)"]
    end

    App --> IDX["Search & Deterministic Rank Engine"]
    C --> IDX
    LS --> IDX
    IDB --> IDX
    IDX --> UI["Home, Result, Cards, Transactions, Insights, Alerts"]
    SW["Service Worker (Network-first HTML, Safe Updates)"] --> C
    App -. Optional .-> GD["Google Drive appDataFolder (PKCE / GIS)"]
    App -. Optional .-> AI["Gemini API (User's own key)"]
```

---

## Web Google Drive Sync Configuration (`VITE_GOOGLE_CLIENT_ID`)

1. Create a git-ignored `.env.local` in the project root:
   ```bash
   VITE_GOOGLE_CLIENT_ID=your-web-oauth-client-id.apps.googleusercontent.com
   ```
2. Set `VITE_GOOGLE_CLIENT_ID` in **Vercel → Project Settings → Environment Variables** for **Production** and **Preview**.
3. **Never commit secrets:** Keep `client_secret*.json`, `.env.local`, and `*.keystore` git-ignored. The web app never uses a client secret.
4. **Registered origins:** `https://personalcardpick.vercel.app`, `http://localhost`, and `http://localhost:5173`.

See the privacy policy at [`/privacy.html`](public/privacy.html).

---

## Local Development & Building the APK

```bash
npm install
npm test          # Run all 190 Vitest tests
npm run typecheck # Run TypeScript strict typecheck
npm run build     # Build dist/ + version.json + precached sw.js
node scripts/check-a11y.mjs # Run headless axe accessibility checks
```

To build the Android Companion APK on Windows (requires Java JDK + Android SDK build-tools `36.0.0` + `android-34`):

```powershell
powershell -ExecutionPolicy Bypass -File "scripts\build-apk.ps1"
```

Output: `android-app\build\CardPick.apk` (signed with persistent `android-app\debug.keystore` so future versions upgrade cleanly in place).
