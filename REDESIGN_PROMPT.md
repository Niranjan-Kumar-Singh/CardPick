# CardPick: fix and redesign brief

This is a patch brief for the existing repo, not a rebuild. Keep the engine (`src/engine/`), the data contract, and all unit tests passing. Do not change any rate or cap in `cards.json` except the edits listed in section 5. If something is unclear, ask me before guessing.

Live site: https://personalcardpick.vercel.app/

## 0. What the review found

I built the repo locally and ran it in a headless mobile browser (390x844, dark and light).

Working: the ranking engine (23 tests pass), search, Card/UPI toggle, cap meters, no console errors, small bundle.

Not good enough:
1. The app is probably not installable and may not work offline on Vercel (section 1).
2. It looks like a generic dark dashboard: every block is the same bordered rounded box, the five wallet cards are stacked as thin stripes that fill the whole home screen, and the bottom search bar is translucent and sits on top of content so text shows through it.
3. The most useful information (backup cards, the cap, perks) is pushed below the fold on the result screen.
4. Local shops default to Card instead of UPI, even though shop QR payments are the main use.

## 1. Fix these bugs first

1. **Missing icons.** `public/icons/` does not exist, but `manifest.webmanifest`, `index.html` and the service worker all point at `/icons/icon-192.png`, `/icons/icon-512.png`, `/icons/icon-512-maskable.png` and `/icons/apple-touch-icon.png`. Locally these URLs fall back to `index.html` (content type text/html). On Vercel they will return 404.
   - Design a proper icon (a card edge with a check mark, on the dark base colour) as an SVG, then generate the four PNGs and a favicon.svg from it with a small script (for example `sharp`). Commit the PNGs. The maskable icon needs a safe zone of 40% padding.
   - Verify after deploy that each icon URL returns `200` with `content-type: image/png`.
2. **Service worker install can fail.** `cache.addAll(PRECACHE_URLS)` rejects if any single URL 404s, which stops the worker from installing at all. Split the list: cache the shell, data and fonts as required, and cache icons with `Promise.allSettled` so a missing icon never blocks offline mode. Bump the cache names.
3. **Default channel for shops.** For merchants of kind `shop` (Kirana, restaurants, clothing store, pharmacy, metro), default the toggle to UPI when `upi` is in the merchant's channels. Remember the last channel chosen per merchant in local storage and use that next time.
4. **Content hidden under the dock.** Give the scrolling area `padding-bottom` equal to the dock height plus the safe-area inset, and make the dock solid (see section 3). Nothing may ever be readable through it.
5. **Duplicate data file.** `cards.json` exists in the repo root and in `public/data/`. Keep only `public/data/cards.json` and update the README to say so.
6. **Fonts.** The brief asked for Bricolage Grotesque (headings and the big rate) and Figtree (body). The build uses Manrope and Sora. Switch to the requested fonts, self-hosted woff2 (`@fontsource`), latin subset only.
7. **Confusing stat.** Remove "Bonus cap left ₹22,000" on My cards. It adds unrelated caps together and means nothing.

## 2. Design direction: modern finance PWA

Reference feel: premium fintech apps (CRED, Jupiter, Revolut). Confident big type, very few containers, real-looking card art, and colour that carries meaning. The one idea to keep: the winning card's colour tints the whole screen.

Remove: the bordered-box-on-box look, the five-stripe card stack, the "GoldX UPI spotlight" block, the "When unsure" box, the monitor icon in the header, and the tagline under the logo.

Tokens (dark is the default):
- Canvas `#0A0B10`, surface `#13151D`, raised `#1B1E29`, hairline `rgba(255,255,255,0.07)`.
- Text `#F4F5FA`, secondary `#9AA0B4`, muted `#6B7189`.
- Card accents: Axis `#FF5FA2`, Millennia `#FF7A45`, Power+ `#3DF2A6`, GoldX `#C6F432`, GoldX UPI `#6BFF8A`. Keep the per-card gradients already in `cards.json`.
- Light theme: canvas `#F4F6FB`, surface `#FFFFFF`, text `#0B0C14`. Card art keeps its colours. AA contrast everywhere.
- Radius 28 for hero card, 20 for sheets, 16 for rows, 999 for pills. Spacing scale 4, 8, 12, 16, 24, 32.
- Type: rate figure 64/64 Bricolage Grotesque 700; page titles 28; body 16 Figtree; captions 13. Sentence case only. No all-caps labels anywhere.
- Motion: 180ms for small changes, 420ms with a gentle overshoot for the winner card arriving, tint changes over 500ms. Honour `prefers-reduced-motion`. Light haptic tick (`navigator.vibrate(8)`) when a result opens or a toggle flips, where supported.

Card art (CSS and SVG only, no logos or photos): 1.586:1, rounded 20, slow gloss highlight that follows pointer or tilt, chip, network name in text. A distinct pattern per card: Axis a soft ribbon curve, Millennia bold overlapping shapes, Power+ flowing green lines, GoldX a vertical green-to-yellow stripe, GoldX UPI semi-transparent with a dashed edge and a small QR motif.

## 3. Screens

**Bottom dock (every screen).** One solid, blurred bar with safe-area padding: the search field (takes the width) plus three icon buttons: Browse, My cards, Settings. Tapping the logo or back returns Home, so there is no 4-tab bar. When the field is focused, suggestions open as a full-height sheet above the keyboard.

**Home.**
- Header: small wordmark left, theme toggle icon right.
- Headline "Where are you paying?" in two lines, large.
- Row of pinned and recent merchants as pills, each with a coloured dot and the winning rate, for example "Blinkit · 5%". Tapping opens the result.
- "Quick picks": six compact rows, each with a merchant avatar, the winning card's short name and rate. No boxes around the list.
- Your wallet: horizontal snap carousel of the real card art, next card peeking. Tapping a card goes to My cards.
- One line: "Unsure? GoldX. Shop QR? GoldX UPI." with the four colour dots for G, P, M, A.

**Search suggestions (new, important).** Each suggestion row shows the merchant, the winner's colour dot, the winning card's short name and rate, for example "Blinkit, Power+ 5%". The answer is visible while typing, so one tap often is not even needed. Enter opens the first result.

**Result.** From top to bottom:
1. Back arrow, merchant name, category.
2. Hero card art at about 40% of the screen height, with the rate as the big figure over the art, then "about ₹30 back on ₹600" and the one-line reason underneath. The cap meter is a thin bar attached here, not a separate box.
3. Card or UPI segmented pill and the amount field on one row, with horizontally scrolling amount chips below.
4. "Also works" as a swipeable row of backup mini-cards with rate and reward.
5. Perks and warnings as small tinted callouts (Amex acceptance, minimum transaction, IDFC minimum due, "check your first statement" for assumed rules).
6. "Why this card?" opens a bottom sheet with all five cards and the arithmetic. "Log this spend" appears only for capped rules and shows an undo toast.
All of this must be visible without hidden overlap on a 360x740 screen, scrolling only for items 5 and 6.

**Browse.** Two-column grid of category tiles grouped by section, with a distinct red-tinted "Do not use a card" group. A "Cheat sheet" button at the top opens a compact table of about 25 merchants with the winner dot, short name and rate, so a person can skim everything without searching.

**My cards.** Compact card tiles in a list with an "In my wallet" toggle on the right. Tapping one opens a bottom sheet with the details, fees, notes and its cap meters. Cap meters also appear together in a "Limits this cycle" section with quick add buttons and a reset-day setting.

**Settings.** Grouped list rows: theme (system, light, dark), install, data version and last verified date, export and import, good to know, privacy line.

## 4. Extra functionality

- Deep links: keep `?q=`, `?ch=`, `?view=`, and add `?m=<merchant>&amt=<amount>`.
- Press `/` on desktop to focus search.
- Copy button on the result that copies a one-line summary ("Blinkit: Power+ 5%, about ₹30 on ₹600").
- Install card on Home until installed, plus the iPhone instructions.
- Visible "Offline" state and the "New card data ready" toast.
- Keep the voice search button where supported.

## 5. Data edits allowed in cards.json

- Axis REWARDS: set annual fee to 0 with the note "Currently waived. Check at your card anniversary." Keep the other numbers.
- Keep Power+ in the file with the toggle on by default. It may be closed soon, and the "In my wallet" switch handles that.
- Bump `data_version` and `last_verified` to the deploy date.

## 6. Quality bar and process

1. Work in small commits: bugs in section 1 first, then the design system, then each screen.
2. Add tests for: shop default channel is UPI, remembered channel per merchant, suggestions carry the winner and rate.
3. Take mobile screenshots with Playwright at 390x844 and 360x740 in both themes (Home, typing, three results, Browse, Cheat sheet, My cards, Settings). Look at each one yourself and fix overlap, clipping, low contrast and awkward spacing before telling me it is done. Commit the screenshots to `docs/screenshots/`.
4. Lighthouse mobile: performance 95+, accessibility 95+, PWA installable.
5. After deploying, check on the live URL: all four icon URLs return `image/png`, the service worker is active, and the app opens in airplane mode.
6. Tell me what you changed and anything you could not verify.
