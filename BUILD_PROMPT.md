# Build brief: CardPick (working title)

Read this file and `cards.json` (same folder) fully before writing code. Then build the app described below in this repo. Do not change any number in `cards.json`. If a number looks wrong or a rule is unclear, stop and ask me.

## 1. What this is

A personal credit card chooser for one person with 5 cards. The user types or taps where they are paying (an app, a shop, a bill) and the app instantly says which card to use, why, and what the backup is. It is used one-handed, in a shop queue, in under 5 seconds.

It must be installable on an Android phone as a home screen icon (PWA), open instantly, and work fully offline. It is a static site: no backend, no login, no analytics, no network calls at runtime.

Primary device: Android Chrome. Secondary: iPhone Safari. Desktop works but is not the focus.

## 2. The five cards (details are in cards.json)

| id | Card | Network | Form | Role |
|---|---|---|---|---|
| axis | Axis Bank REWARDS | American Express | physical | Apparel and department stores |
| millennia | IDFC FIRST Millennia | Visa | physical | Dining and travel |
| power | IDFC FIRST Power+ | RuPay | physical | Groceries, bills, HPCL fuel |
| goldx | BOB Uni GoldX | Visa | physical | Everyday default |
| goldx_upi | BOB Uni GoldX UPI | RuPay | virtual | UPI QR payments |

`goldx` and `goldx_upi` share one credit limit (`limit_group: goldx`). Never store card numbers, expiry or CVV anywhere. Cards are identified by nickname and colour only.

Memory rule shown on the home screen: G = GoldX for General spends, P = Power+ for Provisions, M = Millennia for Meals and Miles, A = Axis for Apparel. When unsure, use GoldX. For UPI at shops, use GoldX UPI.

## 3. Tech and structure

- Vite + TypeScript + Preact (or vanilla TS if smaller). No UI kit, no CSS framework. Plain CSS with custom properties.
- Target under 150 KB gzipped for the app shell, excluding fonts. Fonts are self-hosted woff2 (latin subset), never loaded from a CDN, so the app works offline.
- `public/data/cards.json` is the single source of truth. The app reads it at runtime; no card data is hard-coded in components.
- `src/engine/` holds pure functions (ranking, caps, search) with unit tests (Vitest).
- Deploy as a static site on Vercel (HTTPS is required for install). Add `vercel.json` with: `sw.js` and `manifest.webmanifest` served with `Cache-Control: no-cache`; hashed assets cached for one year.
- Include a README with: install steps for Android and iPhone, how to edit `cards.json`, how to bump `data_version` and redeploy.

## 4. Data contract (cards.json)

- `meta`: `data_version`, `last_verified`, `stale_after_days`, `conf_levels`.
- `cards[]`: `id, name, short, network, form, role, theme{from,to,accent}, supports[], limit_group, acceptance, min_txn?, fees, notes[]`.
  - `supports` values: `swipe` (tap or POS), `online` (website or app checkout), `upi` (merchant QR or UPI checkout).
- `categories[]`: `id, label, group, icon, note?, avoid?, rates{cardId: rate}`.
  - Each rate: `rate` (percent of spend returned, may be null = unknown), `conf` (confirmed, assumed, unverified), optional `note`, optional `min_txn`, optional cap fields `cap_spend, cap_group, after_rate`.
- `merchants[]`: `name, aliases[], category, kind (app, web, shop, bill), channels[]`.
- `caps[]`: `id, card, label, limit_spend, period`. Used for the spend tracker.
- `perks[]`: `id, card, applies_to[], text, conf, volatile`. Offers and bonuses shown as extra info, never included in the ranking maths.
- `general_rules[]`: short reminders shown in a "Good to know" sheet.

## 5. Ranking engine (exact behaviour)

Inputs: merchant (or category), channel (`swipe`, `online` or `upi`), optional amount, spend already logged per `cap_group`, and which cards are switched on.

1. Eligible cards: switched on, and `supports` includes the channel. UPI channel therefore shows only `power` and `goldx_upi`.
2. For each eligible card take the category rate. If `rate` is null, the card is listed as "Unknown" and never ranked.
3. If an amount is entered and it is below the card's `min_txn`, reward is 0 and the card shows "Needs Rs{min_txn} or more".
4. If a rate has a cap: `left = max(cap_spend - used[cap_group], 0)`, `eligible = min(amount, left)`, `reward = eligible * rate/100 + (amount - eligible) * after_rate/100`. Without a cap: `reward = amount * rate/100`. Without an amount, rank by `rate`.
5. Sort by reward descending. Tie-breakers: `conf` (confirmed, then assumed, then unverified), then `acceptance` (wide, then limited, then upi_only).
6. Cards sharing a `limit_group` with an identical result collapse into one row (keep the physical card, mention the virtual one in small text).
7. Cards with zero reward go under "No rewards here" and are not offered as winners. If every card is zero, the headline is "No card earns here" plus the category note (for example "Pay from your bank").
8. Categories with `avoid: true` show a stop state: the note, and no winner.
9. Round money to the nearest paisa for display; show rupees with the Indian grouping (1,00,000).

### Expected results (acceptance tests)

Write these as unit tests. Amounts are in rupees, "used" is spend already logged in that cap group this cycle.

| Merchant | Channel | Amount | Used | Expected order (reward) |
|---|---|---|---|---|
| Blinkit | online | 600 | none | power 30.00, goldx 6.00, millennia 2.25, axis 1.92 |
| Blinkit | online | 3000 | none | power 105.00, goldx 30.00 |
| Blinkit | online | 3000 | power_grocery_utility 2000 | goldx 30.00, power 15.00 |
| Zomato | online | 500 | none | millennia 6.25 (assumed), goldx 5.00 |
| Clothing store | swipe | 8000 | none | axis 227.20, goldx 80.00 |
| Clothing store | swipe | 9000 | axis_apparel 6000 | goldx 90.00, axis 57.60 |
| Kirana | upi | 500 | none | goldx_upi 5.00, power 2.50 |
| Kirana | upi | 80 | none | both zero: show "Below the minimum, pay by bank UPI" |
| Kirana | swipe | 400 | none | goldx 4.00, power 2.00, millennia 1.50, axis 1.28 |
| Electricity bill | online | 1600 | none | power 80.00, millennia 2.00 |
| Rent | upi | 6000 | none | stop state (avoid), no winner |
| HPCL pump | swipe | 6000 | none | power 300.00 and a perk line about HP Pay |
| Petrol pump | swipe | 1000 | none | no card earns |
| MakeMyTrip | online | 8000 | none | millennia 100.00 (assumed), goldx 80.00 |
| IRCTC | online | 1000 | none | goldx 10.00 (assumed), power 5.00 |
| Amazon | online | 2000 | none | goldx 20.00, power 10.00, millennia 7.50, axis 6.40 |
| Uni Store | online | 1000 | none | goldx 50.00 (assumed) |
| Abroad purchase | online | 10000 | none | no card earns; axis shown as Unknown |
| Zomato | upi | 500 | none | goldx_upi 5.00 (assumed), power 2.50 |

## 6. Screens and behaviour

Home (idle)
- The five cards as a fanned wallet stack with their G, P, M, A roles and the default rule: "When unsure, GoldX."
- Quick chips for the most used spends: Blinkit, Zomato, Amazon, UPI at a shop, Electricity, Petrol, Clothes, Flights.
- Recent searches (last 8, stored locally) and pinned merchants.

Search (the main interaction)
- Instant fuzzy search over merchant names, aliases and category labels. Tolerate typos (for example "zomtao"), ignore case, match partial words. Show up to 6 suggestions while typing. Enter selects the top one.
- Optional voice input through the Web Speech API where supported; hide the mic where it isn't.

Result
- The winning card shown as large card art, with the rate as the key figure, the rupee reward if an amount is entered, and a one-line plain reason built from the rule note (for example "5% on groceries, up to Rs2,000 a month. Rs1,400 left this cycle").
- A segmented control: Card or UPI. It defaults from the merchant's channels (shops default to the most likely, apps default to online) and recalculates instantly.
- Optional amount field with a numeric keypad and quick chips (500, 1000, 2000, 5000).
- Up to two backup cards below, with their rate and reward.
- A confidence marker on the winner: "Confirmed by the bank", or "Check your first statement" for assumed and unverified rules.
- Warnings when relevant: Amex acceptance, minimum transaction, pay the IDFC minimum due, card UPI works only for merchant QR codes.
- Perks for that merchant (from `perks[]`), marked "Check the app, offers change" when `volatile` is true.
- "Why this card?" opens a bottom sheet with all five cards and the arithmetic.
- "Log this spend" adds the amount to the matching cap meter (only shown when the winning rule has a cap).

Browse
- All categories grouped by `group`. Categories flagged `avoid` appear in a distinct "Do not use a card" group.

My cards
- Each card as a tile with art, role, network, a Virtual badge for goldx_upi, fees, and its notes.
- A switch "In my wallet" per card. Turning one off removes it from every ranking immediately (for example if Power+ is closed). `goldx` and `goldx_upi` switch independently.
- Cap meters from `caps[]`: used against limit, with a "Cycle resets on day N" setting per card (default 1). Usage resets automatically when the cycle rolls over. Each meter can be edited by hand.

Settings
- Theme: system, light, dark.
- Data freshness: show `data_version` and `last_verified`. If more than `stale_after_days` have passed, show a banner on Home: "Card rules were last checked on {date}. Compare with your bank app."
- Export and import local state (switches, usage, pins) as a JSON file.
- "Good to know" sheet from `general_rules[]`.
- A privacy line: "Nothing leaves this phone."

Local storage (versioned keys): wallet switches, cap usage and cycle days, recents, pins, theme. Wrap reads and writes in try/catch and keep working if storage fails.

## 7. Visual design

Follow these choices. They are deliberate, so do not replace them with defaults.

Idea: colour is the answer. The whole screen takes the colour of the winning card (its `theme`), so the user can recognise "burgundy means Axis" at a glance before reading anything.

- Palette: Ink `#121521` (text), Mist `#EDEFF4` (light background), Deep `#0D1019` (dark background), Slate `#6B7385` (secondary text), and a dynamic Signal colour taken from the winning card's `theme.accent`. Do not use cream backgrounds with terracotta accents, and do not use near-black with a single acid-green accent.
- Type: Bricolage Grotesque for headings and the big rate figure, Figtree for body text. Sentence case everywhere. No all-caps labels, no tracked eyebrow text above headings, no middle-dot meta strings, no arrows appended to buttons.
- Layout: thumb-first. The result area sits at the top and the search field sits at the bottom, above the keyboard, like a message box. Left-aligned text.

```
+---------------------------+
|  Winner card (large art)  |
|  5%   up to Rs2,000/mo    |
|  Why in one line          |
|  Backup: GoldX 1%         |
|  Perks and warnings       |
|                           |
|  [Card | UPI]  [Rs amount]|
|  [ Search where you pay ] |
|  Home  Browse  Cards  ... |
+---------------------------+
```

- Card art is drawn with CSS from each card's `theme` (gradient, network mark as text or simple shape, chip, virtual cards with a dashed edge). Do not use real bank logos or card photos.
- Motion: one orchestrated moment. When a result resolves, the winning card slides up from the wallet stack and the background tint changes colour smoothly. Other motion only answers an action (sheet open, toggle, confirm). Respect `prefers-reduced-motion`.
- Do not build a grid of identical rounded cards with the same shadow. Give the winner clear dominance, and keep everything else quiet.
- Quality floor: AA contrast on every tint (adjust text colour per card), 48px minimum tap targets, visible keyboard focus, screen reader labels, works down to 320px wide, safe-area insets, no horizontal scroll.
- Empty and error states say what to do next, in plain words. Buttons name the action ("Log this spend", not "Submit"), and the confirmation uses the same wording ("Spend logged").

## 8. Installable on the phone (must work)

- `manifest.webmanifest`: `name` "CardPick", `short_name` "CardPick", `id` "/", `start_url` "/?source=pwa", `scope` "/", `display` "standalone", `orientation` "portrait", `background_color` and `theme_color` matching the Deep palette, `categories` ["finance"].
- Icons: 192, 512, a maskable 512, plus an Apple touch icon (180). Design a simple, distinctive icon (a card edge with a check), not a stock symbol.
- Manifest `shortcuts` (long-press the icon on Android): "UPI at a shop" (`/?ch=upi`), "Groceries" (`/?q=groceries`), "Eating out" (`/?q=dining`), "My cards" (`/?view=cards`). The app must read these query parameters on load.
- Service worker: precache the app shell, fonts and `cards.json`. Serve the shell cache-first. For `cards.json` use stale-while-revalidate, and when a new version is ready show a small toast: "New card data ready. Reload to use it." The app must open and work fully with airplane mode on.
- Install flow: listen for `beforeinstallprompt` and show an "Add to home screen" button in Settings and in a one-time hint. On iPhone, where that event does not exist, show instructions: Share, then Add to Home Screen. Hide the hint once the app runs in standalone mode.
- iOS meta tags: `apple-mobile-web-app-capable`, status bar style, title, touch icon. Add `theme-color` meta, with a dark variant.
- Acceptance: Lighthouse reports the PWA as installable, performance 95 or more on mobile, accessibility 95 or more. Manually verify on Android Chrome: install, open from the home screen icon, go offline, long-press the shortcuts.

## 9. Privacy and safety rules

- No analytics, no third-party scripts, no CDN requests, no cookies. No card numbers, expiry dates or CVVs, and no fields that accept them.
- The app gives information, not financial advice. Keep wording such as "Check your first statement" for anything not marked confirmed.

## 10. Out of scope for this version

Bank or SMS integration, automatic statement import, push notifications, multi-user accounts, Hindi translation (but keep all copy in one file so it can be added later), live offers feeds.

## 11. Deliverables

1. The full source, building cleanly with `npm run build`.
2. Unit tests for the engine, including every row in the acceptance table, passing.
3. README with install and update steps.
4. A short list of anything you assumed or could not verify.
5. After deploy, a check that the live URL passes the installability and offline tests in section 8.
