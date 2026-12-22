# Quipster!

A mobile-first party guessing game built with **vanilla HTML/CSS/ES modules** and **Firebase (free Spark plan)**, ready to host statically on **GitHub Pages** with zero build step.

3–8 players join a room on their phones using a 4-letter code (or invite link `#CODE`), write secret answers to a prompt, then try to match every anonymous answer back to the friend who wrote it.

---

## Features

- **Zero build step / zero frameworks**: pure static files (`index.html`, `style.css`, ES modules, `prompts.json`, `firestore.rules`).
- **82 original PG-13 prompts** in `prompts.json` (never repeated within a game).
- **Host-driven Firestore state machine**: `lobby → answering → guessing → reveal → next round / final`.
- **Resilient**:
  - Refreshing the page reconnects automatically via persisted Firebase Anonymous Auth + `localStorage`.
  - **Host handover**: if an active phase is 20+ seconds past `phaseEndsAt` without advancing, any current player can take over as host (enforced by `firestore.rules`).
  - Missing players never block the game — the host advances when the timer expires.
  - **Play Again**: host creates a fresh room and writes `nextRoom`, automatically pulling everyone into the new lobby.
- **Party polish**: Jackbox-inspired UI, animated timer bar that shakes in the last 5 seconds, 3D card-flip reveals, flying point badges, canvas confetti podium, WebAudio synthesized SFX with mute toggle, haptic feedback, and `prefers-reduced-motion` support.

---

## Firebase Setup (Free Spark Plan)

1. **Create a project**
   - Go to the [Firebase Console](https://console.firebase.google.com/) and create a new project on the **Spark (free)** plan (no credit card required).

2. **Enable Anonymous Authentication**
   - In the left sidebar: **Build → Authentication → Get started**.
   - Under **Sign-in method**, enable **Anonymous** and click **Save**.

3. **Create Cloud Firestore (Production mode)**
   - Go to **Build → Firestore Database → Create database**.
   - Choose a region close to your players and start in **Production mode** (deny all by default).

4. **Publish `firestore.rules`**
   - Open **Firestore Database → Rules**.
   - Copy the entire contents of [`firestore.rules`](firestore.rules) into the editor and click **Publish**.
   - *(Alternatively, deploy via the Firebase CLI: `firebase deploy --only firestore:rules`.)*

5. **Register the Web App & paste your config**
   - Go to **Project Settings (gear icon) → Your apps → Web (`</>`)**.
   - Register an app (you don't need Firebase Hosting checked if deploying to GitHub Pages).
   - Copy the `firebaseConfig` object into [`firebase-config.js`](firebase-config.js).
   - *Note*: Firebase web config values are public identifiers by design. Security is enforced by `firestore.rules` and App Check.

6. **Enable Firebase App Check (Recommended after testing)**
   - In [Google Cloud Console → Security → reCAPTCHA Enterprise](https://console.cloud.google.com/security/recaptcha), create a **Website** key for your GitHub Pages domain (e.g. `<username>.github.io`) and `localhost`.
   - Copy the **Site Key** into `recaptchaEnterpriseSiteKey` in [`firebase-config.js`](firebase-config.js).
   - In **Firebase Console → Build → App Check → Apps**, register your web app with **reCAPTCHA Enterprise** using that key.
   - **Testing on `localhost`**: the code automatically sets `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true` on `localhost`/`127.0.0.1`. Open your browser console on localhost, copy the printed debug token UUID, and add it in **App Check → Apps → (your web app) → Manage debug tokens**.
   - Once you confirm requests succeed in **App Check → Metrics**, click **Enforce** on **Cloud Firestore** (and optionally Authentication).

---

## Local Testing

Because ES modules require HTTP(S) (not `file://`), run a local static server from the project root:

```bash
python3 -m http.server 8080
```

Then open **3+ separate browser windows** (for example: normal window, Incognito/Private window, and a second browser profile — so each window gets its own anonymous Firebase UID) at:

```
http://localhost:8080/
```

### Testing `firestore.rules` with the Firebase Emulator (Optional)

If you have the Firebase CLI installed:

```bash
firebase init emulators   # select Firestore & Auth
firebase emulators:start
```

You can also paste `firestore.rules` into the **Rules Playground** in the Firebase Console to simulate `get`, `list`, `create`, `update`, and `delete` calls against every collection.

---

## Deploying to GitHub Pages

This repo includes a GitHub Actions workflow ([`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml)) that deploys only the static site files (`index.html`, `style.css`, `favicon.svg`, `firebase-config.js`, `prompts*.json`, and `js/`) on every push to `main`.

1. Push this repository (including your filled-in `firebase-config.js`) to GitHub on `main`.
2. Open your repository's **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. The workflow runs automatically on pushes to `main` (or trigger it manually under **Actions → Deploy to GitHub Pages → Run workflow**).
5. Once deployed, open `https://<your-username>.github.io/<repo-name>/`.
6. In **Firebase Console → Authentication → Settings → Authorized domains**, add `<your-username>.github.io` (if not already present).
7. If using App Check, make sure `<your-username>.github.io` is listed in your reCAPTCHA Enterprise key's allowed domains.

All routing uses the URL hash (`#ABCD`), so invite links work seamlessly on static GitHub Pages without server-side rewrites.

---

## Security Model & Known Limitations

- **Deny by default**: all reads/writes require Firebase Anonymous Auth; `rooms` supports `get` only (never `list`/enumeration); `delete` is disabled everywhere.
- **Strict subcollection isolation**: only players in a room (`players/{uid}` exists) can read its subcollections.
- **One answer per player per round (no edits)**: `answers` and `authors/{round}_{uid}` are create-only and must be created together in a single `writeBatch`, verified via `existsAfter`/`getAfter` in `firestore.rules`.
- **XSS protection**: every piece of player-provided text is rendered via `textContent` / text nodes (zero `innerHTML` usage).
- **Known limitation (trusted host browser)**: because there are no Cloud Functions on the free Spark plan, the room host's browser computes round scores and has read access to `authors` during `answering`/`guessing`. A technically savvy host could inspect DevTools to see authors early or tamper with scoring. Only server-side Cloud Functions (which require the paid Blaze plan) can remove host trust entirely.

---

## Firestore Spark Plan Quotas & Usage Estimate

Current **Firebase Spark (Free) Plan** Cloud Firestore daily quotas (reset daily at midnight Pacific Time):

| Resource | Free Spark Limit |
| :--- | :--- |
| Document Reads | **50,000 / day** |
| Document Writes | **20,000 / day** |
| Document Deletes | **20,000 / day** |
| Stored Data | **1 GiB** total |
| Network Egress | **10 GiB / month** |

### Estimated Usage for 1 Full Game (8 Players, 5 Rounds)

To keep usage low, non-host players never attach live listeners to `answers`, `authors`, or `guesses` — they perform one-shot `getDocs`/`getDoc` queries filtered to the current round, and listeners unsubscribe immediately when leaving a phase.

| Phase | Document Reads | Document Writes |
| :--- | :---: | :---: |
| Lobby (create + 8 joins + settings + start) | ~145 | ~17 |
| Answering × 5 rounds (host live listeners + 8 batches + live `submittedCount`) | ~400 | ~120 |
| Guessing × 5 rounds (8× `getDocs` answers + own author + host guesses listener + `submittedCount` + score tx) | ~765 | ~80 |
| Reveal × 5 rounds (8× `getDocs` authors & guesses + card steps + scoreboard) | ~1,000 | ~44 |
| Security rule `get()`/`exists()` evaluation overhead | ~550 | — |
| **Total per 8-player, 5-round game** | **~2,860 reads (~5.7% of daily quota)** | **~261 writes (~1.3% of daily quota)** |

That leaves room for **~17 full 8-player games per day** completely free on the Spark plan.

---

## Manual Test Checklist (3+ Browser Windows)

Use 3 separate browser contexts (e.g. Chrome normal, Chrome Incognito, Firefox) so each has a distinct anonymous UID:

- [ ] **Create & Join + Unique Avatars**: Window 1 creates a room; Windows 2 & 3 join via both the 4-letter code and the copied `#CODE` invite link. Verify player names bounce into the lobby, each player gets a unique avatar, taken avatars appear locked (`🔒`) and disabled for other players, and switching avatars updates live on every screen.
- [ ] **Validation & Error States**: Try joining an invalid code (`ZZZZ`), try joining after the game starts (4th browser window → "game already started"), try empty/long (>16 char) names.
- [ ] **Host Settings**: Host adjusts rounds (3–10) and answer/guess timers; non-hosts see updated summary chips. Start button stays disabled until 3 players are present.
- [ ] **Answering & Timers**: Host starts game. Verify prompt appears, character counter updates (max 140), submitting shows "Submitted! Waiting…", and game auto-advances once all 3 submit (or when timer expires / host clicks "Skip Waiting").
- [ ] **Guessing**: Verify answers appear in random order, each player's own answer is marked **YOURS** and cannot be assigned, each player chip dims with `✓` once used and can only be assigned once, and clearing (`×`) frees the chip.
- [ ] **Reveal & Scoring**: Verify cards flip one at a time, show the real author and right/wrong badges, animate `+1` points onto the mini-scoreboard without spoiling upcoming cards, then show the between-round scoreboard.
- [ ] **Reconnect**: Refresh Window 2 mid-answering, mid-guessing, and mid-reveal — verify it rejoins the same room and remembers whether it already submitted.
- [ ] **Host Handover**: Close/freeze the Host's tab during `answering`, `guessing`, or `reveal`. Wait 20 seconds past `phaseEndsAt`. Verify the `"Host seems stuck — take over?"` banner appears, click **Take Over**, and verify the new host advances the game cleanly.
- [ ] **Final Podium & Play Again**: Finish all rounds (or use **End Game**), verify confetti + podium + full standings. Host clicks **PLAY AGAIN!** and verify Windows 2 & 3 automatically follow into the new lobby.
- [ ] **Offline & Audio**: Toggle mute (`🔊`/`🔇`) and verify sounds/haptics mute. Toggle DevTools → Network → Offline and verify the offline banner appears and clears on reconnect.
