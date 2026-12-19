# Progress

## 2026-12-19: Phase 1 started

Done:
- Mac set up: Xcode licence, Homebrew, Node 26, GitHub CLI.
- Step 1: local git repo, folder layout, `.gitignore`, `CLAUDE.md`.

Decisions:
- Local git only for now. No GitHub repo exists yet; hosting is undecided.
- `docs/brief.md` is gitignored, so it can stay private if the repo becomes public.

Next:
- Step 2: app skeleton (Vite + TypeScript).
- Step 3: platform layer, web adapter only.
- Step 4: manifest, icons and service worker.
- Step 5: CI. Checks can run locally, but CI needs a GitHub repo.
- Step 6: deploy over https. Needs the hosting decision.
- Step 7: flight-mode check on a real iPhone. Needs step 6.

Needed for Phase 2:
- Trip dates.
- The prototype, `sainte-foy-piste-overlay.html`.
