# Adding a resort

A resort is data, not code: everything below goes in `resorts/<id>/`.

## Data

1. Write `resort.json`: name, box, OpenStreetMap boundary way, lift names, emergency numbers, time zone, base maps.
2. `npm run fetch <id>`, then `npm run pack <id>`. Fix every PROBLEM, read every warning.
3. `npm run heights <id>`, `npm run roads <id>`, `npm run terrain <id>`, then `npm run pack <id>` again.
4. Lift hours, the lift feed and webcams: only from the resort, and only once it agrees.

## What makes it feel like that resort

Look for these at every resort, new or already in the app. Each needs a source: OpenStreetMap,
the resort's own pages, or the maker's. Measure from photos only what no source gives, and say so in the progress note.

- **Big letters for photos**, such as #TIGNES or #FOY. Search OpenStreetMap for `tourism=artwork` and the
  web for "lettres géantes <resort>". Add them under `signs` in `resort.json`: where they stand, each piece's
  height, wood or paint and its colours.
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
