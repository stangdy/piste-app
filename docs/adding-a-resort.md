# Adding a resort

A resort is data, not code: everything below goes in `resorts/<id>/`.

## Data

1. Write `resort.json`: name, box, OpenStreetMap boundary way, time zone, base maps (tile addresses and their credits),
   and emergency numbers (only ones the resort publishes; they go behind the SOS menu).
2. `npm run fetch <id>`, then `npm run pack <id>`. Fix every PROBLEM, read every warning:
   - Every lift must be listed under `lifts`, by its name as the pack gives it. Codes French maps put in front
     ("TSD6 Chaudannes", "TCD10 des Boisses") are dropped by the pack (`liftName` in `core/names.ts`), so list
     "Chaudannes" and "Boisses". Check the list reads as people say the names.
   - Use `leaveOut` for mapping mistakes and lifts not for skiing, `links` for joins the map misses,
     `standalone` for beginners' areas of their own, `toiletsAtLifts` for toilets the resort lists but the map lacks.
   - Check each restaurant appears once, and that run names look right (a run mapped in pieces is shown whole).
3. `npm run heights <id>`, `npm run roads <id>`, `npm run terrain <id>` (shading, trees and buildings), then `npm run pack <id>` again, then `npm run far <id>` (the mountains beyond, drawn from the heights; the forest there is only a likeness). Set `ignDate` in `resort.json` to the day you ran them: the credits show it, as IGN's licence asks.
   The heights step smooths the mountains for you. IGN repeats rows of identical heights where its data is coarse, which a tilted map shows as terraces down the slopes and stripes on far peaks. Then look at a steep slope close up in 3D: if steps still show (a resort outside France, or another height source), raise `SOFTEN` in `pipeline/heights.ts` a little and run the step again.
4. `npm run pictures <id>` for the map chooser's small pictures (never of the official map).
5. The official piste map, for every resort: find this season's on the resort's own site and download it to `private/`
   (never in git, never published by us; each phone fetches its own copy from the resort).
   - Put its address in `official-map.json`, with `version`, `credit`, and the `width` and `height` the lines are measured in.
     A picture is saved as `official-map.jpg`. For a PDF, save `official-map.pdf`, add `page` (which page, and which
     part of it), then `swift scripts/official-page.swift <id>` draws the picture.
   - Check the server lets web pages read it (`access-control-allow-origin` in its headers). If not, or if it is a PDF,
     only the iPhone app can show it.
   - Match each lift and named run to its drawn line under `paths`. In a PDF the lines are often real shapes, so their
     points can be read out instead of measured by eye. Lay the matches over the drawing and look at every one.
   - `node scripts/fingerprint.mjs <id>` records how it looks, then `npm run pack <id>`.
   - Use it to check the data too: run names, colours, lifts, and anything on ours that the resort doesn't show.
   - Look for a new one each autumn: phones refuse a drawing that has changed until it is matched again.
6. Lift hours, the lift feed and webcams: only from the resort, and only once it agrees (`approved`).

## Check on the phone

- The resort is in the picker on first set-up and in Menu → Switch resort, and the app offers to switch when you are
  in its area.
- Villages and hamlets inside the area are named on the piste map and found in "Where to?"
  (OpenStreetMap `place=village|hamlet`). If the resort's own village is missing, check how it is tagged.
- "Where to?" finds lifts, runs, restaurants, toilets, car parks, peaks and passes, and the big letters.
- Lift names have no codes; run names follow their lines; difficulty colours are right.
- Routes from the main village reach every lift without a black run (the unit test in `tests/unit/follow.test.ts`
  does this for Sainte Foy; add the same for the new resort).
- 3D: trees, buildings, roads and traffic look right; lifts animate as the right kind (chair, gondola, cable car,
  drag, funicular).
- It works in flight mode after "Save maps offline".
- French and German: any new wording is translated (`app/languages/`).

## What makes it feel like that resort

Look for these at every resort, new or already in the app. Each needs a source: OpenStreetMap,
the resort's own pages, or the maker's. Measure from photos only what no source gives, and say so in the progress note.

- **Big letters for photos**, such as #TIGNES or #FOY. Search OpenStreetMap for `tourism=artwork` and the
  web for "lettres géantes <resort>". Add them under `signs` in `resort.json`: where they stand, each piece's
  height, wood or paint and its colours. Ask for photos from people who have been: they show the real heights.
  They are drawn in 3D and found in "Where to?" by what they say, with nothing more to do.
- **Landmarks people know the resort by**: rock formations (Tignes's Aiguille Percée, the "eye of the needle"),
  famous peaks seen from the pistes, chapels, statues, dams with murals. Search OpenStreetMap for
  `natural=arch`, `natural=rock`, `natural=peak` with a Wikipedia link, `historic=*` and `tourism=attraction`
  in the box, and the resort's "what to see" pages.
- **Photo spots and viewpoints** the resort itself promotes (`tourism=viewpoint`).

Checked so far:

| Resort | Letters | Landmarks |
|---|---|---|
| Sainte Foy | #FOY, dark steel, Plan Bois (top of Grand Plan) | to do |
| Tignes | #TIGNES, metal, by the lake | Aiguille Percée to do |
