<div align="center">
  <img src="favicon.svg" alt="Quipster! logo" width="92" height="92" />
  <h1>Quipster!</h1>
  <p>
    <strong>A Jackbox-style mobile party guessing game — zero frameworks, zero build step, runs free on Firebase Spark &amp; GitHub Pages.</strong>
  </p>
  <p>
    <a href="https://gioelebucci.github.io/JackBox/">
      <img src="https://img.shields.io/badge/PLAY%20LIVE-Quipster!-ffe640?style=for-the-badge&logo=githubpages&logoColor=120829&labelColor=ff3d9a" alt="Play Live on GitHub Pages" />
    </a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Players-3%E2%80%938-34e5ff?style=flat-square" alt="3–8 Players" />
    <img src="https://img.shields.io/badge/Languages-IT%20%7C%20EN-95f94c?style=flat-square" alt="Italian and English" />
    <img src="https://img.shields.io/badge/Stack-Vanilla%20ES%20Modules-7c3aed?style=flat-square" alt="Vanilla ES Modules" />
    <img src="https://img.shields.io/badge/Backend-Firebase%20Spark%20(Free)-ff7a2f?style=flat-square" alt="Firebase Spark Free Plan" />
  </p>
</div>

<br />

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="docs/media/lobby-characters.gif" alt="Lobby room code and custom SVG avatar picker" width="270" />
        <br />
        <sub><strong>Lobby &amp; Unique SVG Characters</strong></sub>
      </td>
      <td align="center">
        <img src="docs/media/finale-leaderboard.gif" alt="Grand Finale animation and confetti podium leaderboard" width="270" />
        <br />
        <sub><strong>Grand Finale &amp; Confetti Podium</strong></sub>
      </td>
    </tr>
  </table>
</div>

---

## Gameplay at a Glance

3–8 players join a room on their phones via a 4-letter code, invite link (`#CODE`), or built-in QR code — write secret answers to a prompt, then race to match every anonymous answer back to the friend who wrote it.

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="docs/media/answering.png" alt="Secret answer prompt screen" width="190" />
        <br />
        <sub><strong>1. Secret Prompts</strong></sub>
      </td>
      <td align="center">
        <img src="docs/media/guessing.png" alt="Anonymous answer matching screen" width="190" />
        <br />
        <sub><strong>2. Guess Who</strong></sub>
      </td>
      <td align="center">
        <img src="docs/media/reveal.png" alt="3D card flip reveal and breakdown" width="190" />
        <br />
        <sub><strong>3. Card-Flip Reveal</strong></sub>
      </td>
      <td align="center">
        <img src="docs/media/scoreboard.png" alt="Round scoreboard with merged speed bonus pill" width="190" />
        <br />
        <sub><strong>4. Sliding Standings</strong></sub>
      </td>
    </tr>
  </table>
</div>

### Scoring & Honorable Mentions

- **Base Score:** `+100 pts` for every friend you match correctly.
- **Relative Speed Bonus (`⚡`):** Locking in guesses faster than other players awards up to **+30% extra** per correct match, scaled linearly from fastest (`#1`) down to `0%` for last place and rounded to the nearest 10 (`+200 ⚡+60`). Speed only counts on guesses you actually get right.
- **Honorable Mentions:** Before the Final Podium, standout players receive full-screen themed takeover animations across 6 merit-based categories:
  - ⚡ **Speed Demon** — fastest average guess lock-in
  - 🕵️ **Master of Mystery** — fooled the most friends
  - 📖 **Open Book** — easiest voice to spot
  - 🎭 **The Usual Suspect** — wrongly blamed the most times
  - 🧠 **Mind Reader** — highest overall guessing accuracy
  - 💞 **Biggest Fan** — nailed one specific friend most consistently

> **Tip:** Preview all 8 full-screen takeover animations offline at [`#/animations/1`](https://gioelebucci.github.io/JackBox/#/animations/1) through [`#/animations/8`](https://gioelebucci.github.io/JackBox/#/animations/8).

---

## Highlights

- **Zero build step &amp; zero dependencies:** Pure HTML, CSS, and native ES modules hosted straight on GitHub Pages.
- **Bilingual (IT / EN):** **134 original prompts** in both [`prompts.it.json`](prompts.it.json) and [`prompts.json`](prompts.json) (never repeated in a game) with instant UI language switching.
- **Hand-crafted party polish:** 12 original paper-cutout SVG characters, custom sticker illustrations, 3D card-flip reveals with accelerating drumroll buildup, FLIP-animated leaderboard climbs, canvas confetti, synthesized Web Audio SFX &amp; brass fanfares, haptics, and `prefers-reduced-motion` support.
- **Built-in onboarding &amp; invites:** One-tap QR code modal (`js/qrcode.js`), shareable `#CODE` links, and a 4-tab visual **How to Play (`?`)** modal.
- **Built to survive party Wi-Fi:** Automatic session reconnect via Firebase Anonymous Auth + `localStorage`, automatic **Play Again** room follow, and a rule-enforced **Host Handover** if the host stalls 20+ seconds past a timer.

---

## Architecture

```text
├── index.html             # App shell, topbar chrome, modals
├── style.css              # Party UI theme, animations, responsive mobile rules
├── prompts.json           # 134 English prompts
├── prompts.it.json        # 134 Italian prompts
├── firestore.rules        # Deny-by-default security rules & atomic batch checks
├── firebase-config.js     # Firebase Web App & optional App Check config
└── js/
    ├── main.js            # Hash router, lazy view loader, global chrome
    ├── state.js           # Client state store, reconnect & room subscriptions
    ├── host.js            # Host state machine: lobby → answering → guessing → reveal → awards → final
    ├── firebase.js        # Firestore queries, atomic writeBatches & transactions
    ├── scoring.js         # Deterministic round & relative-speed bonus math
    ├── awards.js          # Per-round stat accumulation & standout award selection
    ├── avatars.js         # 12 original inline SVG characters
    ├── icons.js           # Custom sticker SVGs (waiting states, tutorial, controls)
    ├── sound.js           # Synthesized Web Audio SFX, drumrolls & gala fanfares
    ├── i18n.js            # IT / EN translations
    └── views/             # Lazy-loaded phase views (landing, lobby, answering, guessing, reveal, awards, final)
```

### Firebase Spark (Free) Plan Quotas

Verified against Cloud Firestore **Standard edition** free-tier daily/monthly limits (reset daily at midnight Pacific Time):

| Resource | Free Spark Quota | 1 Full Game (8 Players, 5 Rounds) |
| :--- | :---: | :---: |
| **Document Reads** | 50,000 / day | **~3,185** (~6.4% — **~15 full games/day**) |
| **Document Writes** | 20,000 / day | **~280** (~1.4%) |
| **Document Deletes** | 20,000 / day | **0** |
| **Stored Data** | 1 GiB | Negligible (~25 KB / room) |
| **Network Egress** | 10 GiB / month | Negligible |

<details>
<summary><strong>Detailed per-phase read/write breakdown (8 players, 5 rounds)</strong></summary>

Non-host clients never attach live listeners to `answers`, `authors`, or `guesses` — they perform one-shot `getDocs` queries scoped to the active round and reuse cached round data across phases.

| Phase | Reads | Writes |
| :--- | :---: | :---: |
| Lobby (create, 7 joins, avatar swaps, settings, start) | ~175 | ~21 |
| Answering × 5 (host listeners, 8 atomic batches/round, room sync) | ~485 | ~125 |
| Guessing × 5 (one-shot answers fetch, 8 guess batches/round, score tx) | ~845 | ~85 |
| Reveal × 5 (one-shot authors &amp; guesses fetch, 44 card/board steps) | ~1,036 | ~44 |
| Honorable Mentions &amp; Finale (intro + up to 3 awards + finale → podium) | ~45 | ~5 |
| Security rules `get()` / `exists()` evaluation overhead | ~600 | — |
| **Total** | **~3,186** | **~280** |

</details>

---

## Quick Start &amp; Self-Hosting

### Run Locally

ES modules require HTTP(S) rather than `file://`:

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080/` in **3+ separate browser contexts** (normal window, Incognito, or another profile so each player receives a distinct Anonymous Auth UID).

### Firebase Spark Setup &amp; GitHub Pages Deploy

1. Create a free **Spark** project in the [Firebase Console](https://console.firebase.google.com/), enable **Authentication → Anonymous**, and create **Cloud Firestore (Production mode)**.
2. Publish [`firestore.rules`](firestore.rules) in **Firestore → Rules** (or via `firebase deploy --only firestore:rules`).
3. Register a Web App and paste your `firebaseConfig` (plus optional reCAPTCHA Enterprise App Check key) into [`firebase-config.js`](firebase-config.js).
4. Push to `main` and enable **Settings → Pages → Source: GitHub Actions** — [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) deploys only the static site files automatically. Add `<username>.github.io` under **Authentication → Settings → Authorized domains**.

<details>
<summary><strong>Security Model &amp; Trust Note</strong></summary>

- **Deny by default:** All reads/writes require Firebase Anonymous Auth; `rooms` allows `get` by 4-letter code only (never `list`/enumeration); `delete` is disabled everywhere.
- **Atomic submissions:** `answers` + `authors/{round}_{uid}` + `submittedCount` increment must be written together in one `writeBatch`, verified via `existsAfter`/`getAfter` in [`firestore.rules`](firestore.rules).
- **XSS-safe rendering:** All player-entered strings are mounted via DOM text nodes (zero `innerHTML`).
- **Known Spark limitation:** Without paid Cloud Functions, the host browser computes round scores and reads `authors` during active rounds; a technical host could inspect DevTools early. Server-side scoring requires the Blaze plan.

</details>
