# Progress

## 2026-12-19: Phase 1, steps 1 to 4

Done:
- Mac set up: Xcode licence, Homebrew, Node 26, GitHub CLI.
- Step 1: local git repo, folder layout, `.gitignore`, `CLAUDE.md`.
- Step 2: app skeleton (Vite + TypeScript).
- Step 3: platform layer with a web adapter. Working: connectivity, location, share, keep-awake. Reporting "unsupported" until built: compass, files, storage.
- Step 4: manifest, icons and service worker. Updates wait for a tap on "Update ready".

Checked:
- Unit tests, type-check and build pass.
- Playwright on Pixel 7 and a 360 px wide phone: layout, offline opening, update prompt, install requirements.
- iPhone 16 Pro simulator (iOS 18.5): added to the Home Screen, then opened from a cold start with the server shut down.

Problems on this Mac:
- The project moved from `~/Documents/Piste Map App` to `~/Developer/piste-app` because iCloud Drive syncs Documents: builds hung, and iCloud later offloaded files that could not be read back. The old folder is a stale copy; do not work in it.
- The disk is full (under 1 GB free). Free space before Phase 2.
- Playwright's WebKit crashes at launch, even on a blank page, on macOS 26.0.1. The `iphone` test project therefore fails here, and so does `npm run check`. It has been uninstalled to save space; after a macOS update, run `npx playwright install webkit` and try again.

Known and accepted:
- `npm audit` reports 4 moderate issues from `minimatch`, used by `vite-plugin-pwa` at build time only. It is not in the app.

Decisions:
- GitHub repo is private (`stangdy/piste-app`). The app host is still to be chosen: free GitHub accounts cannot use Pages with a private repo.
- `docs/brief.md` is gitignored, so it exists only on the Mac.

Next:
- Step 5: CI runs on every pull request; merge the first one.
- Step 6: deploy over https. Needs a host that works with a private repo.
- Step 7: flight-mode check on a real iPhone. Needs step 6.

Deadline: the trip starts 2027-01-03. Phase 2 must be usable on the slopes by then.

OpenStreetMap check for Phase 2 (2026-12-19, Overpass, bbox 45.54,6.85,45.62,6.98):
- Use the resort boundary, way 601128808, to select features. The bounding box alone also returns La Rosière and Les Arcs lifts and runs.
- Inside it: 4 chairlifts (Grand Plan, Arpettaz, Aiguille, Marquise), 2 carpets (Marmottes, Galopins), 57 run lines and 23 run areas.
- All lifts and runs form one connected network with a 40 m join distance, and every lift end touches a run.
- Run ends that do not meet anything: Retour Bataillettaz (135 m away) and Plan Bois (52 m). Check these against the piste map.
- Col de l'Aiguille is 2,552 m in OSM; the brief says the ski area reaches roughly 2,620 m. Take elevations from a terrain source.
- Lift ride times are tagged (`aerialway:duration`), which helps routing later.

Needed for Phase 2:
- The prototype, `sainte-foy-piste-overlay.html`.
