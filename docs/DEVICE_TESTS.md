# CardPick Real-Device Android Checklist

Run this checklist on a real Android phone (Chrome) before sharing CardPick widely.

## 1. Install & Shortcuts
- [ ] Open `https://personalcardpick.vercel.app/` in Chrome and tap **Install app** (from banner or Settings).
  - *Expected:* CardPick icon appears on the home screen and launches full screen without browser address bar.
- [ ] Long-press the home-screen app icon.
  - *Expected:* Shortcuts menu displays and opens the linked screen cleanly.

## 2. Back Button & Exit Toast
- [ ] Open Search -> press Android Back.
  - *Expected:* Search sheet closes and returns to Home.
- [ ] Open Result -> open **Why this card?** -> press Back -> press Back again.
  - *Expected:* First Back closes the bottom sheet; second Back returns to Home.
- [ ] Open My cards -> open a card detail -> switch to Rules tab -> press Back -> press Back.
  - *Expected:* First Back closes card detail; second Back returns to Home.
- [ ] On Home (installed standalone mode), press Back once.
  - *Expected:* Shows `"Press back again to exit"` toast; pressing Back again within 2 seconds exits.

## 3. Offline Cold Launch (Airplane Mode)
- [ ] Turn on **Airplane mode**, force-close CardPick, and reopen from the home screen.
  - *Expected:* App loads instantly from Service Worker cache with fonts, icons, cards, search, and offline badge intact.
- [ ] Search `"Blinkit"` and `"Kirana"` while offline.
  - *Expected:* Results display immediately with zero errors.

## 4. PIN Lock & App Switcher Curtain
- [ ] Set a 4–6 digit PIN in Settings > Privacy & security.
- [ ] Open Android Recents / app switcher.
  - *Expected:* CardPick screen is covered by the privacy curtain so card details and amounts are not visible.
- [ ] Leave CardPick in the background for > 60 seconds, then return.
  - *Expected:* PIN unlock screen appears and unlocks cleanly with the right PIN.

## 5. Google Drive Sign-In, Sync & Restore
- [ ] On `https://personalcardpick.vercel.app/`, open **Settings > Back up and sync with Google** and tap **Sign in with Google**.
  - *Expected:* While in Testing mode, **"Before you continue"** sheet appears explaining the unverified-app prompt and Drive checkbox.
- [ ] Complete sign-in keeping the **Google Drive** box ticked.
  - *Expected:* Status shows `"Synced just now"` and your email; **My cards** also shows the sync status chip.
- [ ] Repeat sign-in and **untick** the Google Drive permission box.
  - *Expected:* Token is discarded, local data stays untouched, and CardPick shows `"CardPick needs the Google Drive permission to back up your data..."`.
- [ ] Open CardPick on a second device (or incognito/different profile), sign in with the same Google account.
  - *Expected:* Restore confirmation appears and restores cards and transactions accurately.
- [ ] Clear site data on the phone, reopen, sign in with Google, and restore.
  - *Expected:* Full wallet and transactions are restored. (If encryption was turned on, entering the passphrase restores cleanly; a wrong passphrase leaves local data untouched.)

## 6. Accessibility, Text Scale & Themes
- [ ] Set Android **Font size** to maximum.
  - *Expected:* No overlapping labels, truncated primary buttons, or horizontal scrolling across Home, Result, My cards, and Settings.
- [ ] Switch between **Light** and **Dark** themes in Settings.
  - *Expected:* All text, Google button, sync chips, banners, and sheets remain clearly readable.
