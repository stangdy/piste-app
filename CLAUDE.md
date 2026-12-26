# Piste map app

Installable web app showing a skier's GPS position on the resort's piste map and on a real satellite/topographic map, with a one-tap switch between them. First resort: Sainte Foy Tarentaise. Adding a resort must be a data task, not a code change.

Read `docs/private/README.md` (on this Mac only, not in git) and `docs/design.md` (how the app looks and moves: fonts, colours, cards, motion) at the start of each session. Add new look-and-feel decisions to `docs/design.md`. `docs/adding-a-resort.md` is the checklist for a new resort.

## Layout

- `app/`: the web app (UI, views, switching)
- `app/platform/`: the only place device APIs may be used, behind one interface with an adapter per platform
- `core/`: pure TypeScript (transforms, snapping, geo maths, routing)
- `server/`: the friends relay, a Cloudflare worker with one small store per group
- `pipeline/`: build-time data pipeline (fetch OSM, detect, match, fit, gate)
- `resorts/<id>/`: `resort.json` (config), `pack.json` and `heights/` (generated), `private/` (official map, gitignored)
- `tests/`: unit, Playwright and fit-accuracy tests

## Rules

- Work one phase at a time. Meet its acceptance criteria before starting the next.
- `core/` has no DOM, browser or map-library imports. Every change to it comes with unit tests.
- Never call a device API (location, compass, files, share, storage, keep-awake) outside `app/platform/`.
- No resort-specific names or values in code. They belong in `resorts/<id>/`.
- Lift names, coordinates and elevations come from OSM or the resort, never from memory.
- Never commit or publish an official piste map image.
- Secrets go in environment variables, never in git. Tile URLs go in configuration, not code.
- Credit OpenStreetMap (ODbL) and each tile provider on screen.
- The app must work offline after its first load. No account, no server; data stays on the device. The one exception: the friends relay (`server/`), which holds a group's last positions, without accounts, and wipes them a day later.
- A run's colour is shown by its coloured dot (`sign()` in `app/words.ts`), never in words such as "red run". Name it with `lineName()`. Words for the colour only where the colour is the point of a sentence, such as a warning that a route needs a red run.
- On iPhone, a card opened from another changes into it in place and cross-fades (old fades out, new fades in on top), as in Apple Maps: never close one and open the next, never let pieces slide in from below. Film the change in the simulator and check it frame by frame.
- UI: large controls, high contrast, usable with gloves, from 360 px wide. Every UI change gets a Playwright screenshot at iPhone size and is tested on iPhone and Pixel profiles.
- Work on branches. Nothing deploys without the owner's approval.
- End each session with a short note in `docs/private/progress.md`, and commit it there (it has its own local history).
- This repository is public. Plans, ideas, dates, people, partners and how anything private works go in `docs/private/`, never in code comments, commit messages, pull requests or the other docs.

## Stack

- Node 26, TypeScript, Vite, a service worker for offline use, Vitest, Playwright.
- MapLibre GL JS for both views. Its worker is bundled through `setWorkerUrl`; without that the map never loads.
- No ESLint for now: typescript-eslint 8.76 does not support TypeScript 7.
- Playwright supports service workers only in Chromium, so offline use on iPhone is checked on a real device.
- GitHub runs only the quick checks and the iPhone profile, on pull requests only, to stay within the free minutes. Run the Pixel and small-Android profiles locally before every push.

## Phases

1. Foundations: an empty app that installs and loads offline
2. Sainte Foy MVP: both views, GPS dot, toggle, picture-in-picture
3. Auto-anchoring and snapping
4. Public-ready map flow
5. Maintenance agent
6. More resorts and native apps
7. Routing

## Commands

- `npm run dev`: run the app locally
- `npm run typecheck`, `npm test`, `npm run test:e2e`: the individual checks
- `npm run check`: everything, including a production build
- `npm run fetch <resort>`: download map data and heights
- `npm run pack <resort>`: rebuild `pack.json` from the downloaded data
- `npm run terrain <resort>`: remake the piste map's snow, trees and buildings from IGN's survey, then run `pack` again
- `npm run pictures <resort>`: retake the small pictures in the map chooser
- `npm run fingerprint <resort>`: record how `private/official-map.jpg` looks, then run `pack` again
- `npm run heights <resort>`: regenerate the mountain's shape for the 3D view
- `npm run icons`: regenerate the PNG icons after changing `app/public/icon.svg`

Keep the working copy outside iCloud-synced folders such as `~/Documents`; syncing `node_modules` makes builds hang.
