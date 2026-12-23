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
- Step 6: deploy over https. Needs a host that works with a private repo; Cloudflare Pages suggested, waiting for Andy's account.
- Step 7: flight-mode check on a real iPhone. Needs step 6.

Deadline: the trip starts 2027-01-03. Phase 2 must be usable on the slopes by then.

OpenStreetMap check for Phase 2 (2026-12-19, Overpass, bbox 45.54,6.85,45.62,6.98):
- Use the resort boundary, way 601128808, to select features. The bounding box alone also returns La Rosière and Les Arcs lifts and runs.
- Inside it: 4 chairlifts (Grand Plan, Arpettaz, Aiguille, Marquise), 2 carpets (Marmottes, Galopins), 57 run lines and 23 run areas.
- All lifts and runs form one connected network with a 40 m join distance, and every lift end touches a run.
- Plan Bois and Natur'Renard join just outside the boundary; the pipeline now keeps runs that cross it.
- Retour Bataillettaz is a real dead end. It serves the Bataillettaz chalets, at 1,508 m beside Route de la Guersa, about 350 m in a straight line from the Grand Plan lift. No source found says how to get back; walking by road is an assumption.
- Heights come from IGN (France). The Aiguille lift tops out at 2,622 m, which agrees with the brief. The 2,552 m in OSM is the nearby col.
- Lift ride times are tagged (`aerialway:duration`), which helps routing later.

Phase 2 progress:
- Started before Phase 1 was fully closed, agreed with Andy because of the trip date. Still open from Phase 1: hosting and the flight-mode check on a real iPhone.
- Done: `pipeline/` downloads a resort (`npm run fetch sainte-foy`) and builds its pack (`npm run pack sainte-foy`). The build fails if a lift is missing or a lift cannot be reached from another.
- `resorts/sainte-foy/source.json` is the downloaded data; `pack.json` is generated from it. Never edit either by hand.
- Run times are estimates from rough speeds in `core/graph.ts`. Lift hours and the official map address are still unknown in `resort.json`.
- Done: the real map view (`app/views/real-map.ts`) with satellite and topo, runs, lifts, names, and a GPS dot that the map follows until dragged.
- Base maps are IGN satellite and Plan IGN, not Esri and OpenTopoMap as in the brief: no key, and Licence Ouverte 2.0 (checked on data.gouv.fr), so keeping tiles for offline use is allowed with credit. They are listed per resort in `resort.json`. They cover France only.
- Done: the generated piste map (`app/views/piste-map.ts`), the one-tap switch and the round inset (`app/views/switcher.ts`). Both maps run at once and share one interface, `MapView`, which the official map should also use.
- `npm run terrain <resort>` draws the shaded background from IGN heights. Run `npm run pack <resort>` again afterwards.
- Not done from the brief's switching section: the two-finger swipe and the Blend mode.
- Done: saving the maps for offline use (`app/download.ts`). 2,242 tiles, 49.7 MB, for satellite and topo together; 46 s on the Mac's connection. They go in the `offline-maps` cache, which never expires; viewed tiles stay in `map-tiles`. The button returns if the device ever clears them.
- On iPhone, a Home Screen app has its own storage, so maps must be saved from the installed app, not from Safari. Not yet checked on a real phone.
- Official map: the lift operator publishes it at the address in `official-map.json` (1600 by 1239 JPEG, linked from saintefoy-ski.com/plan-domaine, server date 2026-12-07, image edited 2022). Its server sends `access-control-allow-origin: *`, so the app can fetch it straight onto the device. A copy is in `resorts/sainte-foy/private/`, never in git.
- Done: the official map (`app/views/official-map.ts`). "Resort map" on the piste side fetches it from the resort, checks that it looks right and keeps it on the device; after that the app opens on it. The image is never in git or the build.
- `resorts/sainte-foy/official-map.json` matches 108 run and lift sections to the drawing by hand, keyed by OSM way id and end points. `npm run pack` turns it into paired points (`pipeline/official.ts`) and fails if a matched run has moved by 15 m or more. `core/drawn-map.ts` places positions on it.
- Measured fit: lines that cross agree within 12 image pixels (median 2); with a 10 m GPS error the dot is a median 2 px and 95% within 6 px of the right spot (0.39 px per metre). Off-piste positions are estimates, about 10 px out near known lines and more further away.
- Not on the drawing: Natur' Découverte Grand Bois. Drawn but not in OSM: the lower part of Le Toboggan and the top of La Savonnette.
- If the resort replaces its map, the app says it needs an update: redo `official-map.json`, its `version`, and the fingerprint.
- The resort's server (Bunny CDN) resizes and re-compresses images by device: plain `map.jpg` gives phones 800 px and computers 1600 px. The app therefore asks for `?width=3200&quality=80` (the original is 3203 px wide) and compares a 32 by 24 brightness grid (`core/fingerprint.ts`) instead of a hash. The first hash check rejected the map on Andy's iPhone.
- Hosting: Cloudflare Workers Builds (free plan), set up in `wrangler.jsonc`. Build command `npm run build`, deploy command `npx wrangler deploy`, production branch `live`, preview builds off. Publishing means moving `live` to a tested `main`, and only when Andy says so. Online at https://piste-map.m674cf9sv5.workers.dev since 2026-12-19.
- Phase 1 closed: Andy installed the app on a real iPhone and the flight-mode test passed (2026-12-19).
- Next: GPS check outdoors, then at the resort.

Needed for Phase 2:
- The prototype, `sainte-foy-piste-overlay.html`.


Top bar on iPhone (2026-12-20): iOS draws the bar behind the clock itself, over any installed web app (WebKit bugs 317153 and 301994), so the map can't fill it. `black-translucent` is deprecated and can blur the top of fresh installs; don't bring it back. The bar appears to copy the page background, so `body` was the app's dark blue. Since 2026-12-21 it is light grey (#f2f2f7), to suit the glass look; iOS then draws a dark clock.

Compass, current run, rotation and routes (2026-12-20, published the same day):
- **Facing beam** (`app/heading.ts`, `core/heading.ts`): compass when still, GPS direction above 2 m/s. iPhones and newer Android Chrome ask permission, after a tap. Directions are magnetic, about 3 degrees off true in the Alps.
- **Current run and next lift** (`core/locate.ts`, `nextLift` in `core/route.ts`): lifts that climb less than 30 m are left out of "nearest lift".
- **Rotation**: a camera's bearing is a real-world direction, or null for each map's own normal way up. The resort's drawing has north at 260 degrees overall (`DrawnMap.north`); local directions vary by about 9, so the beam uses the local one and rotation the overall one.
- **Routes** (`core/route.ts`, `core/follow.ts`, `core/places.ts`, `app/route.ts`): fewest runs within a colour limit (Andy's choice): changing run must save 5 min, and pieces under 80 m are not a change or a step (La Chapelle starts 28 m below the Arpettaz lift, on ground mapped as Les Combes). The search keeps a slower way to a junction if fewer changes lie behind it. 3 min per lift queue. Three readings in a row off the route plan a new one. Away from the resort, it shows the route from the lowest main lift.
- To tune on the mountain: run speeds, lift wait, and how far off the line still counts as on it (`WIDTH`, `OFF_ROUTE`).
- Not built: last-lift warnings, as `liftHours` is still unknown, and avoiding particular lifts or runs.
- **Topo map** (2026-12-20): IGN's vector version, drawn on the phone, so names stay upright when the map turns. `npm run topo-style` makes `styles/plan-ign.json` from IGN's own style, with larger names and no fonts or icons to fetch. Tiles stop at level 15. The whole offline download is about 26 MB, down from 49; tiles no longer used are deleted from the phone.
- Run browser tests with `npm run test:e2e`, not `npx playwright test` alone: they use their own build, `dist-e2e`.

Navigation, pins, glove mode and 3D (2026-12-20, branch `navigation`):
- **Screens**: `app/mode.ts` says what the screen is for (browse, aim, pin, preview, navigate) and the stylesheet shows and hides controls to suit. Choosing somewhere shows a preview; Start begins navigation, with the map turning, the skier low on screen and the screen kept on. The part of the route already covered turns grey.
- **Pins** (`core/pin.ts`, `app/pins.ts`): press and hold, or "Drop a pin". A pin within 50 m of a run moves onto it; further off, the route stops on the run and says how far the pin is. Routes never cross ground off the pistes. Where a finger could mean more than one run, the card asks. On the resort's drawing a tap uses the drawn line (`onLine`).
- **Saved pins** stay on the device (`app/saved.ts`). **Pin links** (`core/pin-link.ts`) keep the place after the `#`, which browsers don't send to the server. On iPhones a link opens in Safari, not the installed app, so "Where to?" also has "Open a pin link" to paste one.
- **Glove mode**: one class on `body`; fewer buttons, none under 68 px. The normal buttons are now finger-sized.
- **3D** (`pose` in `app/views/map-view.ts`): real map only, flat by default. Heights are in `resorts/<id>/heights/` (190 tiles, 8.7 MB), made by `npm run heights <resort>`, and saved with "Save maps offline" (now about 34 MB), not with the app itself. Tilt is 50 degrees: at 62 the slope behind hid the skier at 10 of 37 points.
- **Fixed**: at the top of a lift, GPS could pick a black run as the one the skier was on, and the route then took it whatever the colour limit. `startsFrom` now treats the first 50 m of a run as not yet chosen.
- Checked in the iPhone simulator with a skier moving at 50 km/h from the top of Aiguille to a pin at Grand Plan. Not checked: a real phone's speed, heat and battery in 3D, and real GPS.
- Not built: spoken directions, the route showing through ridges in 3D, live location sharing.

Same way up, and the demo (2026-12-20, branch `same-way-up`):
- Every map now has the resort drawing's direction at the top (about 100 degrees, looking up the mountain from the valley), in place of north for the app's own map and the real map (`upright` in `app/views/map-view.ts`). Andy found the quarter turn between maps confusing. The compass button returns to this way up, and its needle still shows north.
- **Try it** takes the place of Start away from the resort: a made-up, sped-up trip along the chosen route (`core/ride.ts`), fed through the same code as real GPS (`pretend` in `app/position.ts`), and marked as a demo throughout.
- The real map now has downhill arrows in its runs, as the app's own map does (`directions` in `app/views/layers.ts`). Level links skied both ways have none.
- When a place can't be reached within the colour limit, the app offers the route anyway. That holds for the one trip, the preview names each harder run, and a new route after a wrong turn goes back to the limit if it can.
- The yellow highlight for routes is gone. A route is drawn in the colours of its own runs and lifts, and everything else fades (`routeLayers` and `stepBack` in `app/views/layers.ts`). Looking at a single run or lift still uses yellow.
- "Where to?" has **Nearest toilet** and **Nearest restaurant**, by time to get there, counting lifts and the walk (`quickest` in `core/places.ts`). Toilets come from OpenStreetMap, which has two here: top of Grand Plan and the village.
- A pin saved as **Home** puts a house button on the map that plans the way there in one tap. It can be set from "Where to?".
- The **i** button is now a menu, also on the navigation screen, with **SOS** at the top: ski patrol, 112 and the real position to read out (`app/sos.ts`), never the demo's. Numbers are in `resort.json` under `emergency`. Ski patrol +33 4 79 06 95 15 was checked on 2026-12-20 against the resort's current piste map and page 15 of its 2025-26 welcome guide. Check it again each season.
- Page 11 of that guide lists toilets at the foot of Marquise, missing from OpenStreetMap, so they come from `toiletsAtLifts` in `resort.json`. It also lists some by the ski pass office, whose exact place isn't known, so they are left out.
- "Where to?" has a ✕ that stays in view.
- "Hardest run you'll ski" now includes green, and lights up every colour up to the one chosen.
- Tapping a run or lift shows a card about it: length, drop, steepest 100 m, time, a height chart to slide along, which lifts it joins, which way it faces and what is on the way (`app/lines.ts`, `core/line-details.ts`). Heights are only known at each bend in a run, so steepness is a guide.
- The app's own map can be seen in 3D too. 3D now leans back to 66 degrees, or 80 with two fingers, and 52 while navigating, so the slope behind doesn't hide the skier.

Smooth demo (2026-12-20, branch `smooth-demo`):
- The demo moves the dot and the map with every frame (`glide` in `app/views/switcher.ts`, `approach` in `app/views/map-view.ts`). Instructions and the route's grey part still update a few times a second. A slider sets the speed, from a quarter to four times (since 2026-12-21: Slow to Fast, a quarter to about 22 times, no numbers). Real GPS still moves once a second.
- Closing a run's card glides the map back to how it was before the tap, following included, unless it was moved by hand meanwhile (`remember` in `app/views/switcher.ts`).
- Fixed: in 3D, a tapped run could stay at the edge of the screen on slow phones, as the map stopped checking before the mountain's shape had arrived (`centreLeaning` in `app/views/map-view.ts`).
- The browser tests in 3D get longer limits: GitHub's machines have no graphics chip and can take seconds over a frame.

Scenery, new look and moving lifts (2026-12-20, branch `scenery`, waiting for Andy's OK to publish):
- **Scenery** (`core/scenery.ts`, `app/views/scenery.ts`): about 34,000 trees and 1,257 buildings, placed from IGN's laser survey and building data by `npm run terrain <resort>`. They are fewer and shorter beside runs than in life, so that runs stay visible in 3D. Nothing above the tree line counts as a tree: what the survey shows there is boulders.
- **Lifts** (`core/cable.ts`): chairs move at each lift's real speed, spaced by its capacity. The app can't tell whether a lift is open. They stop a minute after the last touch, to save battery. Bubbles show where OpenStreetMap has `aerialway:bubble=yes`; no lift here has.
- **3D detail** (`app/detail.ts`, `core/pace.ts`): Automatic, On or Off. Automatic starts off on phones with under 4 GB of memory, and turns itself off when drawing is slow. iPhones don't say how much memory they have, so there it goes by speed alone.
- **New look** (`app/sheet.ts`, `app/chooser.ts`): a panel at the bottom with a handle, shortcuts and search; a map chooser behind the layers button; a small map that swaps in one tap. Glove mode and SOS stay. `npm run pictures <resort>` retakes the chooser's pictures, never the resort's own drawing.
- The yellow highlight under the current run is now a pale blue glow.
- **Glass** (Andy asked for the latest iOS look): panels, buttons and the side controls are see-through and blurred, with light along their edges; switch and slider thumbs swell into clear glass while held. Off with glove mode, with 3D detail off, and when the phone asks for less transparency or more contrast. Every label measured at 4.6:1 or better over the satellite map.
- Browser tests run as a phone with little memory, so without scenery, except the "3D detail" test.
- Not checked: speed, heat and battery with scenery on a real iPhone. It runs at 60 frames a second on Andy's Mac.

Smoother panels and 3D framing (2026-12-21, branch `smooth-panel`):
- **Tapping a run in 3D** (`core/frame.ts`): the map library fits as if looking straight down, and aims at the ground under its centre, which can be hundreds of metres below the run. `frameTilted` allows for both, so the run fills the space above the card in one move. Up to three small corrections follow once the mountain's shape has arrived (`settleLeaning`).
- **Panel follows the finger** (`app/sheet.ts`): pull down to hide the shortcuts or close a card; pull up to show them, and further to open "Where to?", which grows out of the panel. Bigger panels slide in, slide out, and can be pulled down by their top to close. The panel grows and shrinks smoothly whenever what it holds changes (`beforeMode` in `app/mode.ts`).
- Notes, banner and buttons that come and go fade and slide rather than pop.
- The bar behind the iPhone clock is light grey again (#f2f2f7), to suit the glass look.
- Browser tests wait for panels to finish sliding away before touching the map.

Sun, lift hours, webcams, preview and windows (2026-12-21, branch `sun-lifts`):
- **Sun and shade** (`core/sun.ts`, `app/sun.ts`): the sun's place in the sky from the time and date, and whether each spot is in it, by stepping towards the sun over the mountain's heights (the level-12 height tiles, about 30 m, reaching 9 km beyond the resort for far ridges). Clouds aren't known. A run's card shows its sunny spells today ("Sun 10:10–13:20") and a slider through the day, coloured where the run is in sun; touching it shades the map for that time. "Sun and shade" in the map chooser shades the whole map, with its own slider and a Now button. The shade is a picture over the resort's box, coarser on modest phones; each new time takes about 40 ms on a Mac. Not on the resort's drawing, which isn't to scale.
- **Lift hours** (`core/lift-hours.ts`, `app/lifts-open.ts`): `liftHours` in `resort.json` takes seasons, each lift in one or more spells ("10:30-12:30", "14:00-17:00"). A lift's card says "Open until 16:30" or "Closed now. Opens at 09:00", and a closed lift's chairs stop (`stopLifts` in `app/views/scenery.ts`). **Still null for Sainte Foy**: the resort's site doesn't publish the hours in a form found so far, and they must come from the resort.
- **Live lift status**: `liftFeed` takes the resort's feed with `approved`. Until approved the app never asks it. Its reader is a stand-in (`example`): the real format is needed from the resort. The resort's word beats the timetable, and is ignored after 15 minutes.
- **Webcams** (`app/webcams.ts`): in the menu. The four on the resort's site (webcam-hd.com), placed by lift as the resort's piste map shows them. Each has `approved: false`, so the app only links to the resort's page; set it to true once the resort agrees, and the live picture shows in the app.
- **Preview** (was "Demo"): on a route's card, Preview plays the route without moving. At the resort, it sits beside Start.
- **Windows**: chalets have framed windows, a row to each floor (`windows` in `app/views/shapes.ts`).
- Waiting on the resort: lift hours, permission and format for live status, permission to show webcam pictures.
- **Handles, not ✕** on the panels that slide up ("Where to?", Map, Steps, the menu, SOS, Webcams): a handle at the top to pull them down by, or tap. Taller in glove mode. Cards in the bottom panel keep their ✕, as that panel already has its handle.
- **what3words on SOS**: with signal and a position, a button opens what3words at that position (no key or account; the position goes to what3words only when tapped). Offline, the coordinates above it still work.
- **Search above the keyboard**: panels sit above the on-screen keyboard (`--keyboard`, from the visual viewport in `app/sheet.ts`), and "Where to?" goes full height once searching, so the search box stays put as the list shrinks.
- **Runs hidden behind a mountain** (`hiddenShare`, `frameInView` in `core/frame.ts`): before framing a run in 3D, the view looks along the line from the camera to each point of the run. If higher ground hides more than 5%, it leans back less, 8 degrees at a time down to 20, never turning, so the map keeps facing the same way. Checked again once the mountain's shape has arrived.
- **Ending a preview** goes back to how the map was before it started, even if it was moved meanwhile (`remember` in `app/views/switcher.ts`, with `anyway`).
- **Names stand up in 3D**: run, lift and route names face the screen instead of lying on the slope (`text-pitch-alignment: viewport`).
- **Run summary** (`core/run-summary.ts`): a few sentences on a run's card from its shape alone: how long and steep, unusually steep or easy for its colour, where the steepest part is, long flat stretches (for snowboarders), and what facing north or south means for the snow.
- **Lift cards** show the runs from the top with their colour's dot, as elsewhere, instead of a colour in brackets.
- **Height chart easier to slide**: the whole box around it takes the finger, scrolls nothing, and selects no text on a long press, which on iPhones can take the finger away.
- **Chairs go round the wheels** (`hang` in `core/cable.ts`): the cable is one loop with a half turn round the wheel at each end, and chairs are spaced to fit it evenly, so none vanish at the ends.
- **Tap a restaurant or toilets** on the app's map to get its route card, as choosing it from "Where to?" would (`placeAt` in `app/lines.ts`). Only while their dots are showing, and not on the real map, which doesn't draw them.
- **Height charts to one scale**: every run's chart draws heights at 0.8 times their length's scale, so steep runs look steep and gentle ones gentle; only runs averaging over about 25% are squeezed to fit.
- **Each place once**: places mapped twice (a point and its building) with the same kind and name, under 100 m apart, become one when the pack is built. Les Marquises and car park P4 were listed twice.

## Friends (2026-12-21, branch `friends`)

- **Andy agreed to one server**: a relay for friends' positions, in the same Cloudflare worker that serves the app (`wrangler.jsonc`: `main`, `run_worker_first: ["/api/*"]`, a SQLite Durable Object per group, created on deploy with no dashboard step). No accounts; a group is an 8-letter code; each phone has a secret so only it can move or remove its place; positions are rounded to about a metre and wiped 24 h after they were sent (an alarm deletes them). At most 30 a group.
- `core/friends.ts` (codes, checks, keeping a day, "4 min ago"), `server/relay.ts` (tested with an in-memory store), `server/worker.ts` (Cloudflare glue). Checked with `wrangler deploy --dry-run` and a real local `wrangler dev` run.
- **App**: Menu → Friends. Start a group or join with a code or invitation link (`#friends=CODE`, which opens the panel ready to join). Sends every 30 s while the app is open and visible, if sharing is on and there is a real fix. Turning sharing off removes them from the relay at once. Friends show as purple lettered dots with names on every map (faded after 10 min); tapping a dot or a name opens their place as a pin, with Directions.
- **Limit**: a web app can't send its position in the background, so friends see where you were when you last had it open. An App Store app could; TestFlight is the plan if time allows.
- **Group lifetimes**: whoever starts a group picks 1 day, 1 week (usual), 2 weeks or no end; the app sends `{start: true, until}` at once, so it counts even before a fix. Only the first start counts. At the end the relay wipes everything and keeps an "ended" mark (410), so the code can't be started again; the app then says the group has ended. Positions are still wiped a day after they were sent. Checked on a local `wrangler dev` relay with a 3-second group.
- Not yet tried between two real phones, or on the live relay.
- **No ring on the menu button**: closing a dialog hands focus back to its button, and iPhones then drew the orange keyboard ring round it. After a tap the focus is now let go (`setUpSheet`), and the ring, still there for keyboards, is the app's blue.

## Roads and traffic (2026-12-21, branch `roads`)

- **Roads** come from IGN's BD TOPO (`npm run roads -- <id>` writes `roads.json`; `npm run pack` folds it into the pack as `roads`, each a flat list of lat, lon, height). OpenStreetMap's servers were all down, and IGN gives the height of every point anyway. Kept: driven roads in service, trimmed to the 3D ground, joined end to end where only two pieces meet (`pipeline/join.ts`), points with no height filled from either side. IGN importance 1–4 count as main. Credit now reads "Heights and roads © IGN".
- Drawn on the app's map from zoom 12, grey with a snowy edge, under the runs.
- **Traffic** (`core/traffic.ts`, drawn in `app/views/scenery.ts`): each road is a loop, up the right-hand lane, round the far end and back, so nothing vanishes. Cars every 220 m round main roads and 600 m on small ones, at 11 and 7 m/s, in five colours with snow on their roofs; one blue-and-white bus on each main road over 2.5 km. Drawn 2.2 times life size, or they are lost among the buildings. Only with 3D detail on, like the trees; they rest with the lifts after a minute untouched. There is no bus timetable or bus-stop data: the buses are decoration.
- **Resort time** (`core/clock.ts`, `timeZone` in `resort.json`): the sun slider, lift hours, arrival times and a friends group's end are shown by the resort's clocks, and "today" starts at the resort's midnight, even on a phone set to another country's time. The sun slider still runs from sunrise to sunset over a flat horizon; the mountains' shade is what the map shows within that.

## Resort picker, hardest-run shortcut, sun mode (21 Dec 2026)

- First run is a full-page set-up (`app/setup.ts`): resort, hardest run, save maps now or later, then Done opens the map. Each screen is one entry in `STEPS`, so new questions are a new entry. It can't be dismissed: if a back gesture closes it, it comes straight back. "Save them now" starts the download as soon as the map loads. Menu → Switch resort reopens it, with the current one marked "You’re here"; picking another reloads into it. A pin or invitation link still opens straight away once a resort is chosen.
- Resorts come from `resorts/*/resort.json` via `catalog` in `app/resorts.ts`; nothing resort-specific in code.
- Offline maps: each resort notes its own tile list (`tiles-<id>`), and clean-up keeps the union, so opening one resort no longer deletes another's saved maps.
- Bottom bar is now Home, Piste, Lift, Pin, a grey divider, then Difficulty. Difficulty's disc is the chosen colour; tapping it pops up a column of colours (chosen and easier lit, harder greyed); a tap lights the choice and the column goes. Kept between visits and drives Where to?. Food and toilets moved off the bar; they're in Where to? (with "nearest" buttons).
- Focus rings now show only for keyboard use, never after a tap.
- Sun mode hides the white glow round runs and piste areas, and lays the shade over them, so runs no longer look lit up.
- Connections: OSM has runs at Villaroger and Aiguille Rouge (Les Arcs) 2.4 km+ from Sainte Foy's nearest run, with no lift or run linking them. So no connection signposts for Sainte Foy; the idea waits for a resort that does connect.

## Permissions in set-up, smooth start (21 Dec 2026)

- Set-up has a screen "Allow location and compass", between difficulty and maps. `platform.location.requestPermission()` is new: it takes one reading, and counts a yes as soon as the browser's Permissions API says granted, without waiting for a fix.
- Start-up cover (`#veil`, `app/veil.ts`): the map used to jump from the whole resort to their position and then lean back as the 3D loaded. The cover now holds until both maps are ready and the first position has arrived (or 2.5 s), waits 0.7 s more, then fades. Never longer than 6 s; a CSS fallback removes it after 9 s if the app fails to start.

## French and German, chalets, smoother details (21 Dec 2026)

- The app now speaks English, French and German. It follows the phone's language at first; set-up opens with a Language screen, and Menu → Language changes it later.
- How it works: the English wording is the key (`t('…')` in `app/`, `en('…')` where English is stored and translated when shown, `Phrase` from `core/`). Dictionaries are in `app/languages/`. `tests/unit/languages.test.ts` fails if any wording lacks a French or German version, or a dictionary keeps wording the app no longer uses.
- The translations need checking by native speakers, the SOS wording above all.
- Cars sit on the 3D ground as drawn, so they no longer sink where a road is cut into a slope.
- Peak triangles have their own layer pinned to the summit, with the name underneath, so they no longer jump about.
- Buildings look like Savoie chalets: a stone ground floor laid in courses of separate stones, shutters, gable balconies, a low wide snowy roof with a dark edge.
- The difficulty pop-up grows out of its button, and glides back into it after a choice.
- The Pin button opens a pop-out of saved pins with Drop a pin at the bottom (`app/popout.ts` is shared with Difficulty). Difficulty's colours now have a few words beside them.
- A run mapped in pieces with a short shared stretch of another run between them (La Chapelle, Les Combes) is shown and measured whole (`wholeLine` in `core/locate.ts`).
- Run and lift lines have softened edges, so in 3D they don't look stepped.
- The map greys back runs harder than the chosen difficulty, and lifts that lead only to them (`liftsBeyond` in `core/reach.ts`, applied through MapLibre global state in `app/views/layers.ts`).

## Plan: iPhone app (agreed 21 Dec 2026)

- Wrap the web app with Capacitor, with a native adapter in `app/platform/`. Same code for web and iPhone.
- Andy enrols in the Apple Developer Program ($99/yr) and signs in to Xcode; TestFlight first, App Store after the trip.
- Native features to add, learned from comparing with PistePal (a similar app, $10/yr, 6,000 resorts):
  - Friends sharing in the background (web can only share while open). Relay unchanged: only each person's latest position, kept 24 h.
  - Lock-screen info: next turn while navigating, and friends (including above or below you).
  - Run stats for the day: runs, distance, vertical, time on snow, top speed. Kept on the phone only.
  - Group meetups: pick a meeting point and guide everyone in the group there.
- Before going public: check IGN's terms for offline tiles in an app, what3words terms, and the name on the UK and EU trademark registers.
- Name: still open. Taken or risky: PistePal (a direct competitor), On Piste (Rossignol's app and trademark), En Piste (Hermès trademark), La Piste (generic, hard to find).

## Ma Piste: name, icon and opening (21 Dec 2026)

- The app is now called Ma Piste (title, home-screen name, menu heading, friends invitation).
- New icon: the logo's "MA" as snowy peaks with a red run, on sky blue (`app/public/icon.svg`; PNGs from `npm run icons`).
- Opening: the icon's tile opens out to white as the peaks slide into place and PISTE rises in (CSS in `#veil`). The logo holds until the map is ready and in place (at least 1.6 s, at most 6 s, as before), then lifts away. No skipping. Reduced-motion phones get a plain fade.
- Brand masters in `brand/`: SVG icon and logo (lettering outlined from Avenir Next Heavy), full-size PNGs, the opening as a 60 fps video at iPhone resolution, colours, and the scripts that make them.
- The opening now plays before the first-time set-up too: set-up fades in over the logo, and after Done the logo waits for the map. The screen starts fully in the icon's blue and fades to white (opacity only, smoother on iPhone than the earlier opening-out tile).

## Tignes (21 Dec 2026, branch `tignes`)

- OSM maps Tignes and Val d'Isère as one ski area (way 45421423), so the resort is the whole linked area. `resorts/tignes/resort.json` and `source.json` are in; the pack does not build yet.
- Funiculars (`railway=funicular`, e.g. Perce-Neige, Funival) are now fetched and treated as lifts of type `train`, drawn with nothing above ground.
- 85 lifts; 49 form the main network. About a dozen gaps in the map data cut off the rest: Pissaillas (27 m, 20 m), Grande Motte top (15 m), Perce-Neige pieces (79–314 m), Signal (66 m), Poum (28 m), Lanche (48 m), Savonnette (237 m), Termignon (≈245 m), Rosolin (79 m, 447 m), plus beginner lifts (Club Med, PiouPiou, Village, Snowtubing).
- Emergency: only 112 so far; the resort's own rescue number was not found in a source it publishes.

## Plan: lift queue times and groomed pistes (asked 21 Dec 2026, not built)

**Queue times**
- Best source: the resort's own gate counts (lift passes scanned per minute at each turnstile, from Skidata/Axess systems). Ask Altta in January; build it like `liftFeed`, off until they approve.
- No server of our own, so no crowd-sourced waits from other users for now. A later option, if the native app has an opt-in, anonymous relay: time from joining the queue area to the lift starting.
- On screen: minutes in a small badge at each lift bottom, colour-coded; "about 5 min wait" on the lift card; routes count the wait, so a quiet lift can win over a busy one.
- Until there is data: show nothing, never a guess.

**Groomed status**
- Source: the resort's daily grooming report ("pistes damées"), often published through the same feed as lift status (Lumiplan / Skiplan). Ask Altta; same approval switch.
- On screen: fine corduroy lines on groomed runs, a "Groomed this morning" line on the run card, and a "groomed only" choice beside difficulty when routing.
- Update when the phone has signal; offline, show the last report with its time.

## Ideas list (not built)

- **Ski schools:** each school's meeting points on the map (ESF, Evolution 2 and others), "take me to my lesson" from the Where to bar, lesson times saved on the phone, and booking links, which could earn a commission. Ask the schools for their meeting points; check OSM first.
- **Lift queue times** and **groomed pistes:** see the plan above; both need the resort's data.
- **Battery saver:** lower-accuracy GPS while the phone is in a pocket, full accuracy when looked at.
- **Bluetooth beacons:** a trial with the resort at lift stations, or clipped to piste-marker poles when they go in each season.
- **Ski hire:** book skis through partners such as Skiset and Intersport, inside the app. Open it by tapping a hire shop on the map, or from "Ski hire" in the menu. One simple screen: the shop, then packages as large cards (skis only; skis + boots; skis + boots + helmet), each with a level (beginner / intermediate / expert), price and dates, then "Book with Skiset". Booking and payment happen on the partner's own page, so the app never handles card details and earns a commission per booking. Needs each partner's affiliate scheme or booking API; start with whoever has a public affiliate programme. Shops come from OSM (`shop=ski`), with each shop's brand.
- **Shared links open in the app:** pin and group links open the website today. With Universal Links (an `apple-app-site-association` file on the site, and the Associated Domains setting in the app) they would open Ma Piste for anyone who has it, and the website for everyone else. Needs the paid Apple Developer account.

## Tignes added (21 Dec 2026)

- Tignes is the second resort; Val d'Isère is left out for now (the shared OSM ski area is cut to Tignes' box). 39 lifts; 34 connect fully. Five stand alone: Club Méditerrannée and Club PiouPiou (beginner carpets), Rosolin I/II and Termignon 1/2 (glacier drags whose access the map doesn't show). Check them on the trip.
- New resort settings for imperfect map data: `leaveOut`, `links` (each with a note) and `standalone`. Two links: Grande Motte top (15 m) and the Perce-Neige bottom to the Bollin run (80 m).
- Offline download for Tignes: 64 MB. Emergency: 112 only, until Tignes' own rescue number is found in a source it publishes.
- The e2e stand-in for the official map now skips resorts that have none.

## Roads, cars, menu and mountain names (21 Dec 2026, branch `roads-cars`)

- Roads have a true width on the ground (7 m main, about 5 m small), so they grow with the land when zooming in.
- Cars are modelled on a Range Rover Sport from a side photo: 4.7 m long, 3 m wheelbase, upright tailgate, floating black roof, round five-spoke wheels. 984 triangles each (wheels and arches draw only their outer faces); about 220 cars at most, so roughly as much to draw as the trees.
- Menu buttons have space between them.
- Mountain and pass names are spaced capitals in dark slate, and summits and passes are kept anywhere on the resort's map, not only inside the ski area. They are names only, not destinations. Tignes now names 43.
- The e2e test "on a slow phone › stay in view in 3D" fails about half the time when repeated, on main too: it runs close to its time limit. Worth a look.

## Ending a preview goes back to the route

- Pressing End or Done in a preview now goes back to the route card (Start / Preview / Steps) with the route overview, instead of closing the route. The close button still closes it.
- Removed a `node_modules` link that the roads-and-cars change committed by mistake, and made the ignore rule cover links too.

## Place names on satellite

- The satellite view now shows the topo map's place names (villages, hamlets, peaks, lakes, rivers, woods) in white over the photo. Set per resort with `"names": "topo"` on the satellite base map. Works offline, as the topo tiles are already saved with the maps.

## Destination pin and route glow

- A dark pin marks where a route ends, on every view, from the route card through navigation (left off when the destination is their own pin).
- On the route card, a white glow runs once along the route from start to finish, to show the way it goes. It runs again when a preview ends.

## Keyboard straight away in Where to?

- Tapping Where to? now puts the cursor in the search box at once, so the keyboard comes up with the card. The shortcuts stay until they type.
- Fixed the reduced-motion style rule, which a past change had broken.

## Funiculars move

- A funicular's two cars run against each other: one goes up as the other comes down, they pass halfway and wait 25 s at each end (`core/cable.ts`: `track`, `shuttle`, `carsOn`).
- In a tunnel (OSM `tunnel=yes` or a layer below ground, kept as `underground` in the pack's lift styles), each car shows as a glowing light on the map, small when zoomed out and growing as it zooms in. In the open, each is a stepped 3D car.
- Tignes' Perce-Neige is underground. No resort so far has an open-air funicular, so the 3D car is only checked by a quick test of the shape.
- Perce-Neige's time in the pack (about 22 min) looks too slow for a funicular; worth checking against the resort.

## Cards settle into the panel when pulled down

- Pulled down, a card on the bottom panel (a run, a lift, a pin, a route) now shrinks towards the panel, its top staying in view, instead of sliding off the screen. The main panel does the same when folding.
- Panels that open over it ("Where to?", the menu, the steps) slide down only as far as the panel along the bottom and fade into it.
- Fixed: pulling a card down far enough never closed it, as the pull's own tap-blocking swallowed the close.
- The satellite test now expects the topo data to load with satellite, for the place names.

## Cable cars and drag lifts look like themselves

- Cable cars (OSM `aerialway=cable_car`, type `tram`) now have one big cabin each way that shuttle, passing halfway and waiting 40 s at the stations (`core/cable.ts`: `sideOf`, `cabinsOn`). Gondolas still loop with many small cabins. Tignes' Grande Motte is the one cable car so far. Named "cable car" (fr téléphérique, de Pendelbahn) on its card.
- Drag lifts keep what they pull with in the pack (`bar`): T-bars (and plain drag lifts) have a bar across for two, platters a disc for one, rope tows only a handle.

## iPhone app started (22 Dec 2026, branch `iphone-app`)

- Capacitor 9 wraps the same web build (`dist/`) into `ios/`. App id `com.mapiste.app`, name Ma Piste, the Ma Piste icon, and a plain blue launch screen that leads into the opening.
- `app/platform/index.ts` picks the platform at start-up. `app/platform/native.ts` is the web platform plus:
  - the phone's own location (one permission prompt, not two)
  - keep-awake through the phone
  - stored maps served by the app, because WKWebView has no service worker. `app/views/stored-maps.ts` sends web tile addresses through a `stored://` map protocol that reads the stored copy first, then fetches and keeps one (capped at 3000, like the web).
  - the app's own built-in files (such as heights) are not stored again; the phone's cache refuses them.
- The boundaries test now also keeps `@capacitor` imports inside `app/platform/`.
- Tried in the iPhone 17 Pro simulator (iOS 26.0.1): set-up, location, compass, 3D map, satellite with place names, saving maps to "Satellite and topo maps saved".
- Not yet tried: flight mode on a real phone, keep-awake on a real phone, the compass on a real phone.
- To build: `npm run ios` (builds with `.env.ios`, which holds the relay's address, then syncs), then build the `App` scheme in Xcode.
- Andy's part: sign in to Xcode with his Apple ID to put it on his own iPhone (free, lasts 7 days per install); enrol in the Apple Developer Program ($99/yr) for TestFlight and the App Store.

## Friends share in the background on iPhone (22 Dec 2026, branch `iphone-app`)

- While "Share where I am" is on, the iPhone app keeps sending your position with the phone locked or another app open: after moving 50 m, at most every 30 s. Turning sharing off, leaving, or the group ending stops it.
- Uses `@capacitor-community/background-geolocation` behind `platform.location.watchAlways` (iPhone only). iPhone asks "Change to Always Allow" when sharing starts, and shows its blue arrow while it runs. Info.plist has the Always message and the `location` background mode.
- The app reaches the relay at its full address (`VITE_RELAY` in `.env.ios`; the website keeps its own relative address). The relay now answers the app (`capacitor://localhost`) and still no other site: `preflight` and `forApp` in `server/relay.ts`, with tests.
- Wording in the app says "even with your phone locked" (not "closed": swiping the app away stops it).
- Tried in the simulator against a local copy of the relay: started a group, allowed Always, moved 400 m in the background and the relay got the new position; with sharing off, nothing was sent.
- Needs publishing before the app can use the live relay. Then try on two real phones.

## iPhone: lock screen, haptics, saved maps in files, barometer (22 Dec 2026, branch `iphone-native`)

- Lock screen and Dynamic Island while navigating: next step, distance, arrival time and minutes left, in Ma Piste blue. A widget extension target (`ios/App/Widgets`, bundle `com.mapiste.app.widgets`) and the app's own `LiveActivityPlugin`; `NavigationActivity.swift` is shared by both. Fed from `drawNavigation` through `platform.glance`.
- While really navigating, positions carry on with the screen locked (`platform.location.watchOnTheWay`), with only "While Using" permission; iPhone shows a blue sign. Tried in the simulator: the lock screen updated and re-planned while locked.
- Haptics (`platform.feel`): a light tap on buttons, two firm knocks before a turn, a warning buzz when off route, a success buzz on arrival. Android web buzzes for turns, warnings and arrival.
- Saved maps in the iPhone app are files in `Library/NoCloud/maps` (not backed up, not cleared by the phone), named by `tileFileName` in `core/tiles.ts`. Tried: 1,500 files, 29 MB.
- Barometer: the app's own `AltimeterPlugin` gives metres climbed; `core/height.ts` ties it to the map's heights whenever it's clear which run someone is on, and `locate` then prefers runs and lifts at the right height. The simulator has no barometer: try on a phone.
- Also translated "Your route starts there", which had been left in English.
- Swift plugins are registered in `MainViewController.swift`. New files must be added to `project.pbxproj` by hand (objectVersion 60).

## Motion in set-up, trees cleared along routes, first install on Andy's iPhone (22 Dec 2026, branch `motion-setup`)

- Motion & Fitness is asked on the set-up "Allow access" screen (iPhone app only, `platform.altimeter.requestPermission`). `AltimeterPlugin.start` no longer asks by itself. The pop-up text now speaks of heights, not the compass.
- While a route is shown, trees within 30 m of it are taken away (`treesAlong` in `core/scenery.ts`), so none stands in front of it on a tilted map. Redone only when the route changes, not at every step.
- Installed on Andy's iPhone with his free Apple ID (lasts 7 days). His signing team is in `ios/App/team.local` (gitignored); build with `DEVELOPMENT_TEAM=$(cat ios/App/team.local)` and `-allowProvisioningUpdates`, then `xcrun devicectl device install app`.
- Xcode is now 27.3 with the iOS 27.3 simulator (iPhone 18 Pro); the iOS 26 simulator was removed.
- Flaky once: iPhone e2e "give the map back as it was when closed" (passed 4 of 4 on re-run).

## Double tap, and another resort (22 Dec 2026, branch `double-tap`)

- A double tap only zooms. A single tap waits 350 ms (iPhone's own double-tap window) and is forgotten if a finger comes down again or the map starts zooming; the second tap's click is ignored. The e2e test now taps with a finger, which the old code failed every time.
- When their position is inside another resort's area (`otherResortAt` in `core/resort.ts`), a bar offers "You're in Tignes. Switch". Closing it keeps it away until the app next starts. The catalogue now carries each resort's `bbox`.
- Flaky under full load, passing alone: iPhone "give the map back as it was when closed" (tapping the dot) and small-Android "however late the mountain's shape arrives".

## 3D puck for you and friends (22 Dec 2026, branch `puck`)

- The blue dot and friends' purple dots are raised pucks, like Apple Maps. Your position is two markers: the beam lies on the map, the puck stands upright and looks deeper as the map tilts (`leanPuck` in `map-view.ts`). Andy chose the depth.
 (22 Dec 2026, branch `search-sheet`)

- In the iPhone app, "Where to?" opens the phone's own sliding sheet (`SearchSheetPlugin.swift`, SwiftUI in a page sheet), like Apple Maps: search with the keyboard up, Cancel, "Find nearby" (home, toilets, food, drop a pin), Recents, your pins (swipe to remove), your group, then lifts, runs and the rest, each with how far away. The page sends everything already translated (`content()` in `app/picker.ts`) and hears back the row's id.
- On the web the same panel is now grey with white rounded groups and round "Find nearby" buttons. The difficulty choice moved below Recents.
- Recents: the last 5 places chosen, per resort (`remember` in `core/search.ts`). Searching ignores accents and case, names that start with it first (`findByName`), in both versions.
- Not yet tried on a real phone: pasting a pin link from the native sheet.

## iPhone app serves map tiles itself (22 Dec 2026, branch `native-tiles`)

- Andy found the maps slower in the iPhone app than on the web. Cause: with no service worker, every tile went through the page's main thread (MapLibre `addProtocol`), with a Cache API look-up and copy each time.
- Now `TileSchemeHandler.swift` answers `mapiste-tile://` addresses (registered in `MainViewController.webViewConfiguration`), so the map's own workers fetch tiles directly. Saved maps first (`Library/NoCloud/maps`, same names as `tileFileName`, checked to match), then tiles seen lately (`Library/Caches/seen-tiles`, up to 3,000), then the web.
- Timed in the simulator, 8 jumps to new places on the satellite map: 13–20 s before, 9–14 s after. Jumps to places already seen: about 0.65 s each, before and after; that is the map's own drawing and fade.

## Native cards in the iPhone app (22 Dec 2026, branch `native-cards`)

- Andy asked for every card to be the phone's own, done one standard way. The bottom cards (browse, run and lift, pin, route, navigation) are now drawn by `CardPanelPlugin.swift` (SwiftUI in a sheet that stays up, with the map usable behind it). Web and Android keep the page's cards.
- The standard way: each card is still written once, as page HTML. `app/native-cards.ts` reads it into parts, `core/card.ts` turns them into a short list of standard blocks (title, text, search, shortcuts, buttons, figures, list, toggle, slider, chart), and the phone draws those. Taps and changes go back to the page's own elements, so the logic stays in one place. Hints in the HTML: `data-card` (search, shortcuts, skip), `data-symbol` (an SF Symbol), `data-tone="warning"`, `data-chart` (the height chart's data, as JSON).
- Sizes like Apple Maps: folded to the search bar, half way for long cards (the map then fits the run above it), and full. Pulling a card with a close button down to folded closes it.
- The height chart is Apple's Charts, with sliding along it moving the dot on the map.
- On iOS 26 the panel is Liquid Glass (see-through, frosted), as Apple Maps; solid white on older iPhones.
- What sits above the panel (satellite box, credits) follows it: the panel reports its top up to 120 times a second, a moment ahead while moving (the page draws a frame later), and the page slides those few things with `translate`.
- Previews no longer show the next turn on the lock screen or in the Dynamic Island, and never buzz (`previewing` in `app/route.ts`); a test checks no buzz.
- The compass is now Apple Maps style: a dial of ticks and a red pointer that turn with the map, with the N kept upright in the middle.
- Words with colour marks (a route's runs, "from the top" lists) keep their dots and lift squares natively: `pieces` on text and list blocks.
- Menus and dialogs (menu, SOS, friends, languages, resorts, webcams, map layers, steps) now open as the phone's own sheets, from the same standard: new blocks `section`, `rows` (with tiles, ticks, pictures, colour dots and a button at the end), `field` and `choice`; `present`/`dismiss` on the plugin. The page's dialog stays open but hidden, so closing and logic are unchanged.
- The floating map buttons (map layers, 3D, follow me, compass) and the turn banner in navigation are drawn natively too, in Liquid Glass, read from the page's own buttons (`controls` and `banner` on the plugin). In navigation the buttons ride just above the panel.
- Navigation looks like Apple Maps: the banner has the next turn big, a lighter "Then" band with the next run's colour dot (colour words dropped where the dot shows it), and pulled down it lists the next few steps as cards (`data-way` on each step in `app/route.ts`); the map buttons are separate circles; the trip figures are big and centred.
- The iPhone app is always light (`UIUserInterfaceStyle` in Info.plist): it looked poor in dark mode. Sheets use iOS 26's own corners; buttons, search and fields are pills.
- Map labels use the phone's own font (`system-ui`: San Francisco on iPhone, not Helvetica) with Apple's thin soft white glow (`GLOW` in `app/views/layers.ts`). Lift names on the piste map are purple words with the glow, on the line.
- Runs have their corners rounded off as the resort loads (`core/smooth.ts`, Chaikin's way, ends kept so junctions still meet, cuts at most 10 m from a corner). The run edges get a crisp thin white edge, and the glow under the run you're on is softer.
- Fixed: the glove mode switch in the native menu sprang back. A switch's state changes no attribute, so the panel and sheet are now sent again after every change.
- The set-up screens stay as the page draws them (`data-card="web"`): Andy prefers them. A native version was tried and dropped.

## Map labels, panel and framing tidy (22 Dec 2026, branch `native-cards`)

- Run names follow the run's line, as road names do in Apple Maps, and are a little smaller. Lift names are in capitals with a little letter spacing.
- iPhone: switching resort or language closes any open sheet first; the panel and map buttons slide away while the opening veil shows, and come back once the map is ready (`veiled()` in `app/native-cards.ts`, and `pagehide`).
- iPhone: choosing a run or lift used to frame the map twice (once for the old card, again when the new one settled), a visible jump. Now it frames once, for where the new card will stop (`setPanelComing` in `app/dom.ts`), and only again if it stopped somewhere else. A framed line also keeps clear of the buttons on the right.
## Friends panel tidy (22 Dec 2026, branch `join-button`)

- The Join button is now the same height as the group code box (the box's bottom margin used to stretch the button). The panel's contents also fit its width on iPhone, so it no longer shifts sideways; the friends e2e test checks both.
## Big letters for photos (22 Dec 2026, branch `resort-signs`)

- Each resort can list its photo letters in `resort.json` (`signs`); the pack places them (`placeSign` in `core/signs.ts`) and the 3D map draws them in wood or painted metal (`photoSign` in `app/views/shapes.ts`), standing on the ground.
- Tignes: #TIGNES by the lake, placed on its OpenStreetMap outline (way 1313042504, 9.9 m long). Blue #, red letters, on a steel base with chequer plate, as made by Aupied2lalettre. Letter height (about 2.5 m) and base (0.35 m) estimated from photos.
- Sainte Foy: #FOY on the Plan Bois plateau (top of Grand Plan), with Mont Pourri behind it, from two photos Andy sent: five pieces all 2 m tall, dark steel, "ste" in white up a square panel. Not in OpenStreetMap; a travel blog's "photo spot in Grand Plan" and the photos' larches agree (the Marquise summit is above the trees). It stands 60 m south-south-west of the lift's top, on open snow clear of runs; trees in front of it are cleared (`clearing` in `core/signs.ts`). Move it in `resort.json` if the real spot differs.
- `docs/adding-a-resort.md` now has a checklist of what makes a resort feel like itself (letters, landmarks such as the Aiguille Percée, photo spots). Landmarks are not built yet.

## Village names on the piste map (22 Dec 2026, branch `village-names`)

- The app's own piste map now names villages and hamlets (`village-names` in `app/views/piste-map.ts`), from zoom 11, dark grey and larger than run names, as Apple Maps names towns. They come from the pack's `settlement` places (OSM `place=village|hamlet` inside the ski area).
- Sainte Foy has only Bonconseil (the station) and l'Arpettaz inside its area; Sainte-Foy-Tarentaise village itself is down in the valley, outside it. Tignes has Tignes, Val-d'Isère, Le Fornet, les Boisses, La Daille and Le Laisinant.

## Photo letters in "Where to?" (23 Dec 2026, branch `searchable-signs`)

- The big photo letters can be searched for and navigated to, under what they say ("#Ste FOY", "#TIGNES"), with a camera badge, in their own "Big letters for photos" group (`signName` in `core/signs.ts`, added in `destinations` in `core/places.ts`). French and German words added.
- Andy asked why navigating doesn't need "Always Allow": iPhone keeps giving location in the background to a session the user started in the app (blue badge), as Apple Maps does. Always is only asked for when friends sharing starts.

## Lift names without codes (23 Dec 2026, branch `lift-names`)

- The pack drops the type codes French maps put in front of lift names, and the "des"/"du" left behind: "TSD6 Chaudannes" is "Chaudannes", "TCD10 des Boisses" is "Boisses" (`liftName` in `core/names.ts`, with tests). 12 Tignes lifts renamed in `resort.json`; the pack changed in names only.
- `docs/adding-a-resort.md` brought up to date with what we've built: the data steps, a check-on-the-phone list, and the big letters being searchable.

## Smooth sun slider (23 Dec 2026, branch `smooth-sun`)

- Andy found the sun and shade slider laggy on iPhone. Each step worked out the whole map's shade on the page (26,000 points at Sainte Foy, 90,000 at Tignes, each looking up to 20 km towards the sun: 130–200 ms on a Mac), which held up the slider itself.
- Now a helper (`app/sun-worker.ts`, a Web Worker) works it out off the page. Once the sun is shown it does the whole day, every ten minutes, nearest the time asked for first, and keeps each picture. Moving the slider swaps pictures; a time not yet worked out shows the nearest one until its own arrives.
- The run card's slider on iPhone lost its sun and shade colours when cards went native. The page now gives them in `data-track` ("colour place" pairs), read into the slider block (`core/card.ts`), and `TrackSlider` in `CardPanelPlugin.swift` draws the bands with a white thumb.

## Sharing on iPhone, notices, opening (23 Dec 2026, branch `share-and-notices`)

- Sharing a pin did nothing in the iPhone app: the page's share needs a tap on the page itself, and a tap on the phone's own panel isn't one. Now the app uses the phone's own share sheet (`share` and `copy` in `CardPanelPlugin.swift`).
- Shared links (pins, friends invitations) pointed at the app's own pages (`capacitor://localhost`), which nobody else can open. They now point at the website (`VITE_SITE` in `.env.ios`, `sharedLink` in `app/dom.ts`).
- Notices over the map ("You're 1000 km from Tignes", "Pin saved", the switch-resort offer, offline, download problems) are drawn by the phone on iPhone, as frosted capsules that drop in from the top, each with a coloured SF Symbol (`data-symbol` on the page, `NoticesView` in Swift). On the web they are light frosted glass with dark words, instead of dark blue.
- The opening logo's PISTE letters could all appear at once: drawn inside one SVG, WebKit animates them on the main thread, which is busy loading. Each letter is now its own layer, animated by the graphics chip.
- The map can't be moved or zoomed out past its edges, flat or in 3D: `core/inside.ts` works out the ground in view (allowing for the turn and the lean) and the map library's camera is held inside the drawn ground (piste map) or the area saved for offline use (satellite and topo). `tests/e2e/edges.spec.ts` checks nothing beyond shows.
- On iPhone, the map buttons no longer show over the opening logo, and notices stop short of the buttons down the right.
- Andy found the limit too tight (Tignes above all): now only the middle half of the screen is held over the map, and the far ground in 3D isn't counted. Past the drawn ground the 2D piste map shows the mountains' shading on snow white, as 3D already did, instead of grey.

## Opening letters and sun speed (23 Dec 2026, branch `opening-letters`)

- The opening's letters each sit in an HTML box (`span.l`): iPhones run animations on the graphics chip only for boxes, not SVG drawings, so the letters keep coming while the page is busy. The opening starts from its first frame on screen (a script in `index.html` adds `.go`), and `openingPlayed` counts from then. Checked in the simulator with a 2.5 s stall at start.
- With Reduce Motion on, the opening used to skip straight to the whole logo. Now nothing moves, but the white and the letters still fade in, in turn.
- Sun and shade: each check stops once the line to the sun is above the highest point on the grid (about half the work by day). The day is worked out on the coarse 60 m grid first, then the fine one, and the time wanted comes first at each size, so the slider always has a near picture at once.
- Still all at once on Andy's iPhone (fine in the simulator, even with the page stalled), so on iPhone the opening is now drawn by the phone: `OpeningView` in `MainViewController.swift`, the same shapes (copied from `index.html`), colours and timings, shown from the app's first frame. The page lifts it with its own (`cards.opening(true)` from `native-cards.ts` once the veil goes or set-up opens); it also lifts itself after 9 s.
- Buildings, trees, lifts and cars are shaded with the ground: the scenery's shader reads the same shade picture (`shade()` on the drawing, fed by `showShade` in `map-view.ts`).
- On iPhone the map-wide sun bar is now a native bubble with a native slider, among the other notices; it slides in and out instead of vanishing. Notices can carry a slider (`slider` on a notice item).
- Removed the small satellite square in the bottom-left corner; maps switch from the layers button. The other map now waits hidden and is only moved when it comes on screen.
- iPhone: going from one sheet to another (menu → Switch resort) no longer flashes the next sheet up and away; a change-over under way opens once with the latest content (`comingSheet`).
- Map credits: one short line in a small frosted capsule ("© OpenStreetMap · © IGN", from `shortCredit` in `core/credit.ts`); the full wording is its accessible label and stays in the menu.
- Rule (in CLAUDE.md): a run's colour is its dot, never "red run" in words. `lineName()` names a line beside its dot; card titles carry the mark (`mark` on the title block) and the phone draws it before the name. Only sentences where the colour is the point (warnings, "steeper than most red runs") keep the word.
- iPhone: a sheet opened from another (menu → Friends, Switch resort, Language…) now changes in place, as in Apple Maps, instead of closing and reopening, so the map's own panel no longer shows between.

## 23 Dec 2026: Where to card

- Difficulty moved from the card into the menu: a row showing the colour and words ("Difficulty · Most runs") that opens its own small card of four choices.
- The card's icons now match the search's (Home #0a84ff, Pin #d6246e with mappin.and.ellipse, Lift purple, same symbol size).
- Pulling the card up opens the search. On iPhone the search's contents fade in through the card as it rises (PullOverlay in CardPanelPlugin.swift, fed by SearchSheet.prepare), and a picture of the screen covers the handover.
- "Save maps offline" no longer gives the size.
- Picking a run or lift in 3D now chooses its best side (frameBest in core/frame.ts), not always north.
- Save maps offline moved to the menu, with a green "Recommended" tag and a green dot on the menu button until saved.
- A greyed-back lift's end circles grey with it.
- Heights are fetched with a margin and blurred about a pixel (pipeline/heights.ts): IGN repeats rows and columns where its data is coarser, which showed as terraces.
- Favourites: a star on run and lift cards (app/favourites.ts, kept per resort), listed first in Where to, and a Saved page in the menu with favourites and pins (app/saved-card.ts). Choosing from Saved fades the sheet into the run's card (dismiss with fade in CardPanelPlugin).
- Smoother 3D: choosing a run's best view checks 12 points every 100 m (was every point every 40 m), with each height read once per tap: the same views on all 163 named lines, about 7x fewer lookups. The sun along a run is worked out 0.4 s after its card opens.
- Closing a run's card no longer flashes the search: the card only turns into the search while a finger drags it.
- Preview speed: the yellow Slow/Fast bar (hidden under the turn banner on iPhone) is gone. The preview card says Preview and has a frosted Speed button that opens the phone's own menu: ½×, 1×, 2×, 4×, 8×.
- Any way that uses a run harder than chosen now asks first, from Where to, a run or lift card, a pin or Home: also when the run is unavoidable, such as the one they're on.
- Saved: slide a line left to remove it, right to share it, as Mail (all the way across does it at once). A shared favourite is a pin link with its name; a shared home doesn't call itself Home. Nothing asks before removing.
- The harder-run question is asked before the card or list it came from closes, or on iPhone the closing sheet takes the question down with it: Cancel leaves them where they were.
