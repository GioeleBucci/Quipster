# Background Music Folders

Drop one or more audio files (`.mp3`, `.ogg`, `.wav`, `.m4a`, `.aac`, `.flac`, or `.webm`) into any of these subfolders:

- `music/lobby/` — plays while waiting in the lobby before the game starts
- `music/writing/` — plays during custom prompt writing and the secret-answer writing phase
- `music/guessing/` — plays while players guess who wrote each answer
- `music/partial/` — plays during the partial leaderboard shown between rounds
- `music/final/` — plays during the final leaderboard and podium at the end of the game

If a folder contains multiple tracks, the game shuffles and cycles through them automatically. Empty folders stay silent.

## Updating the Track List

- **GitHub Pages:** Pushing your audio files to `main` automatically scans these folders and rebuilds `music/manifest.json` during deployment.
- **Local testing:** After adding or removing tracks locally, run:

```bash
python3 scripts/build_music_manifest.py
```
