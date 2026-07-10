# Clag

Scoreboard for the family game of Clag. A single page, installable on phones, works offline. Settings and the game in progress live in the phone's own storage; the record book (games, players, honours) can optionally be shared across every phone with family cloud sync.

## What's in here

- `index.html` — the whole app (styles, logic and the Ace of Spades clip embedded)
- `arnie.mp3` — plays when somebody flips the table and storms off
- `manifest.webmanifest`, `sw.js`, `icons/` — make it installable and offline-capable

## Hosting it (once, ~3 minutes)

Any static host works. GitHub Pages is free and simple:

1. Push this folder to a GitHub repo (public or private with Pages enabled)
2. On GitHub: **Settings → Pages → Source: Deploy from a branch**, pick `main` and `/ (root)`, save
3. A minute later the app is live at `https://<you>.github.io/<repo>/`

From then on, any push to `main` updates the site automatically.

## Install it on phones

**iPhone:** open the URL in **Safari** → Share button → **Add to Home Screen** → Add.

**Android:** open the URL in **Chrome** → ⋮ menu → **Add to Home screen** (or "Install app").

You get a Clag icon, it opens full-screen like an app, and it works offline.

## Family cloud sync

One person taps **Set up family sync** on the home screen (or Game & App Settings → **Family cloud sync** → **Create the family code**); everyone else scans the **QR code shown on the home screen** (which opens the app with an invitation to join, then walks them through installing it) or types the code in once — there's a code box on the home screen for phones whose camera won't play along. From then on every finished game, every player account and every honour syncs to all phones automatically (after each game, on app open, and via **Sync now**). It works offline — games score fine with no signal and sync when you're back.

Leaving is on the home Family card (**Take this phone out of the family**) — the record book stays on the phone and in the cloud. Typing a different family's code (or scanning their QR) while already joined offers a choice: bring this phone's record book into the new family, or switch with a clean slate.

Behind the scenes this is a free Firebase Firestore project (`clag-mrflib`). The family code is a 24-character random secret that doubles as the storage key: the security rules only allow access to someone holding the exact code, nothing can be listed or browsed, and the Spark plan never bills — if the free quota were somehow exceeded it pauses until midnight rather than charging. Test-mode games never sync.

## The honours board

Every finished game is written into the record books on that phone: win/loss/draw records, bidding accuracy, streaks, misère heroics and a set of hard-earned honours. Find it from the setup screen or at full time. Since it's stored per device, keep one phone as the official scorer's phone if you want one true record.

## Making changes later

Edit the files (or let Claude Code do it), then commit and push. The site updates within a minute. If a phone shows the old version, close and reopen the app twice — the service worker updates in the background.

## Notes

- Game progress, settings and history survive switching apps, closing the browser and restarting the phone. Deleting the app/site data is the only thing that clears them.
- The page contains only first names and card scores, so there's nothing sensitive at the URL.
