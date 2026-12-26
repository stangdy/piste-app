# How Ma Piste looks and moves

Decisions so far, gathered from feedback. Follow them in every change; ask before going against one.

## Overall

- It should feel like a current Apple app, Apple Maps above all: frosted glass, soft shadows, rounded corners, smooth motion.
- Nothing snaps or pops. Everything that comes or goes slides or fades. Check the change itself, not only where it ends: film it in the simulator.
- On iPhone, as much as possible is drawn natively: cards, buttons down the right, compass, notices, the sun bar, the opening logo.
- Light mode only. The iPhone app forces light (`UIUserInterfaceStyle`), and the bar behind the clock is light grey/white, not dark blue.
- Large controls, usable with gloves, from 360 px wide. Glove mode makes them bigger. Glove mode and SOS always stay.
- Plain words over numbers in controls (Slow/Fast, not 4×).

## Fonts

- The phone's own font everywhere: San Francisco on iPhone, Roboto on Android (`-apple-system, system-ui` on the page; `FONT = ['system-ui']` on the maps). There's no font server, so labels work offline.
- Map labels follow Apple Maps:
  - **Runs**: name written along the line itself, following its bends and repeated every so often, with a soft white glow.
  - **Lifts**: in capitals, a little spaced, purple with the same glow. The same capitals when selected or on a route.
  - **Peaks**: spaced capitals, like an old paper map.
  - **Villages**: dark grey, larger than anything else, placed first.

## Colour

- A run's colour is its coloured dot (`sign()`), never words like "red run". Name a line with `lineName()`. The words appear only where the colour is the point of a sentence.
- Run colours: `COLOURS` in `app/views/layers.ts`. Lifts are purple (`LIFT_COLOUR`). Accent blue is `#0071e3`.
- No yellow highlighting. To pick out a route or a run, dim everything else.

## Cards (bottom sheets)

- Rounded like Apple's, frosted glass on iOS 26, follow the finger, and stop at the bottom of their visible part, as in Apple Maps.
- Every card has the grabber to slide it down; no ✕ where sliding does the job.
- Text stays normal size unless glove mode is on. Big figures are only for the route summary (as in Apple Maps' trip card); a run's or a lift's figures are details: normal size, spread across and centred, whether there are three or four.
- The Where to card holds only the search bar, the menu button and four shortcuts (Home, Piste, Lift, Pin). Their round icons match the search's own (same colours, symbols and size). Difficulty lives in the menu.
- The Where to card and the search are one card. Everywhere they can go is listed below the shortcuts, always there past the card's foot: pulling the card up, or tapping the bar or Piste or Lift, only uncovers more of it. Nothing in it moves, fades in or is drawn anew. Typing puts the title and shortcuts away so results have the room; the menu button stays, pulled up or not, and is a cross only while they are typing or have something typed.
- A route's card has its start above its destination, joined by three dots, as in Apple Maps. Either is tapped to change it in the Where to list, and a round button swaps them. From somewhere they chose, a way can be previewed, not started, and the card says so.
- The pulled-up card draws back a little under a sheet, and its size follows the sheet's own position, under a finger too: forward as it goes down, back if it returns. Never on a timer. Any new way of closing a sheet calls `growBack` (CardPanelPlugin.swift).
- A card opened from another changes into it in place, with a cross-fade:
  - never close one and open the next;
  - never let pieces slide in from below;
  - the page's own copy stays hidden from the first frame.

## On the map

- Picking a run or lift in 3D turns the map to the side that shows it best, as a piste map is drawn: looking up the slope at its face, with no mountain in front, large on screen. It turns far only when that is clearly better, and goes back to the old view on closing.
- In the Where to list, runs too hard for the chosen difficulty, and lifts that lead only to them, are kept back below a blue line, "Show harder runs (4)", which opens them in place. So are food, toilets, passes and letters that can only be got to by such runs; anything close to a car park always shows. Favourites, recents and anything searched for by name always show.
- Runs and lifts too hard for the chosen difficulty are greyed back, and so are a greyed lift's end circles.
- The mountains' heights are smoothed a little, so slopes don't show terraces close up.
- Save maps offline lives in the menu, with "Recommended" in a small green capsule; until the maps are saved, a small green dot sits on the menu button. The size isn't shown.
- Favourites: a run's or lift's card has "Add to favourites" with just a star beside Directions, under its name: empty, and filled once it is a favourite. No words on it. The same star is on the way-there card, so a favourite can be unstarred from there.
- Saved, in the menu, is like Apple Maps' Places: Favourites, then Home and your pins, each a row with its coloured icon. Tapping one dissolves the sheet into that run's card; nothing slides.
- Every card is exactly as tall as what it shows: no empty space below the last row. Never give a card or sheet a minimum height that is more than its contents (a 200-point minimum once padded short cards such as Saved). When adding a short card, look at its bottom edge in the simulator. The phone adds room for the home bar below a sheet's own height, so take it off again. The one exception is a card of a line and a row of buttons: any shorter than 110 points and the phone narrows it and cuts off its foot.
- A run's or lift's card puts its buttons (Directions, Favourite) straight under the name, as Apple Maps does, then how long to get there, then the details.
- Anything you can go to can be a favourite: runs and lifts from their card, restaurants, toilets and other places from their way-there card. Saved lists them all with their own icons.
- The Directions button always says Directions. If the way needs a run harder than they chose, pressing it shows the phone's own alert ("Go with a harder run?", Cancel / Show the way) rather than changing the button's words.
- Credits: one short line ("© OpenStreetMap · © IGN") in a small frosted box, bottom left. The full wording is in the menu.
- No picture-in-picture corner map. Maps switch from the layers button.
- The camera can't go far past the mapped area, in 2D or 3D. Beyond it, the hillshade keeps the ground from going grey.
- 3D: a dramatic, low angle. A detailed piste map: trees, chalets with windows and stone, moving lifts with loops at each end, cars and buses on the roads.
- Trees in 3D: firs with three layers of jagged boughs and a little trunk, dark green with frosted tips, some slim and some wide so that no two neighbours match. Further off, where the boughs can't be made out, a simpler shape in the same colours and widths takes their place.
- Lifts in 3D: what stands still (towers, cables, a moving carpet's low rails) is dark steel. Red is only for what carries people: seats, cabins and tow bars. A carpet's belt is a lighter grey than its rails, and small skiers in the purple of the lifts' names ride up it.
- Your position is a 3D puck, like Apple Maps, and friends get the same.
- Notices are native frosted capsules along the top, clear of the buttons down the right. None during a preview.

- A preview's speed is a frosted circle in its card showing just the speed ("4×"), the size of the menu button, opening the phone's own menu of ½× to 8×, ticked at the current one, as video players do. No bars under the turn banner.

- Lists people have made themselves (Saved) slide as in Mail: left to remove (red), right to share (blue), with the phone's own list and its full slide.

- Check slides and drags slowly as well as quickly, frame by frame: a quick one hides a late start.
- On iPhone, a list with lines that slide does its own scrolling, as Mail's; it never sits in a card that scrolls, which makes a slow slide start late and jump. Use `SlidingRow` and `LongList` (CardPanelPlugin.swift) for any new one, and try it long as well as short.

- A beginners' run or lift (under 200 m) is seen from nearer and from higher up in 3D than the rest, or it is lost behind the houses.
- Web: during a preview the title has a line of its own, so the End button never leaves a narrow screen. A panel's title gets a white backing once the panel is scrolled.
- The menu button carries one reminder at a time, the most pressing: a red number for answers not yet read, an amber dot while a report waits to send, a green dot for maps not yet saved. It goes by itself once there is nothing to do. The same words, in the same colours, stand beside the line in the menu.
- Anything that can be pulled follows the finger from the first touch, and carries on at its speed when let go: never an animation that waits for the finger to lift. The turn banner's steps fan out from under it this way, as in Apple Maps, and only as many as fit above the card at the foot.
- A card on its way out goes by its own height, not the next card's. A flash that shows only now and then is found by opening and closing the cards a dozen times on film and counting.
- Your own marker and your friends' fade to a quarter, gently, while a mountain stands in front of them in 3D, as on Apple Maps. Pins and the end of a route stay in full view: they are what you are looking for.
- The map names OpenStreetMap and IGN on screen at all times. Map credits, at the foot of the menu, says what comes from whom and from when, with a link to each licence.
- Compass: if they turned the map by hand, a tap straightens it and the next tap turns it back, until they move the map. Otherwise a tap turns it the way they face, and the next one straightens it.
- A report's state is always named as one ("Status: Resolved"), in the list and as the title of its page, and its page always has a response: a plain sentence for that state until someone has written a reply.
- A page opened from the menu, or from another page, has a round back arrow at the top left, which goes to the page before and keeps anything half written. On iPhone, sliding it to the right does the same: it follows the finger, with the page before showing beneath. The cross, or pulling the card down, closes to the map. Opened from elsewhere, there is no arrow. SOS has none on purpose.
- A report's page shows its state, the response and what was said, each with a coloured picture beside it; the state's is the one from the list. Below them, every step it has been through, with its date and time.
- Directions is always offered. With no run near, or away from the resort, the way starts at the nearest or lowest lift and says so, and there is only a preview until they are there.
- Where they are ("You're on" and the run, with the location arrow) is a small capsule at the top left of the map, not in the card, which is only for going places. A tap opens the run or lift. Its cross puts it away until they are somewhere else. Messages come in below it.
- The beam showing which way they face is there from the start, and small: about twice as wide as the dot.
- Zooming out in 3D, the camera rides up over a mountain that comes in the way, keeping the same place in the middle, and comes back down as they zoom in (`core/ride-over.ts`). It never ends up measuring from the ridge.
- The 3D map stops at its edge under the finger. It never lets them past and then springs back.
- A page always opens at its own top, never as far down as the one before it was scrolled. Each page has its own scroller (`.id` on the ScrollView in `CardPanelPlugin.swift`, `scrollTop` in `app/sheet.ts`): never share one between pages. Try it from the foot of the menu: Map credits.
- An empty list says so with a picture and a sentence on what to do, in a card tall enough to read.
- The credits on the map move with the card in the same frame: anything that sits just above the card is drawn by the phone, not the page, which hears where the card is a moment late.
- Runs on the maps are drawn as Apple Maps draws a route: a lighter middle with a thin, darker edge of the same colour, slim, no white halo, and the name in white on the dark colour (`RUN_MIDDLE`, `RUN_EDGE` in `app/views/layers.ts`). The dots beside names keep the standard colours.
- In 3D the runs are repainted together while zooming (`keepLinesFresh` in `app/views/map-view.ts`), or they would lag behind the trees and lifts.
- A run or lift they picked, and a route, is the same line a little wider, with a soft glow of its own colour, while the rest of the map fades. Its name stays white, on the line.
- Arrows on the runs are soft white chevrons down the middle, no wider than the lighter part of the line: never over its darker edge.
- The mountains beyond the ski area are drawn in the same colours (`far.webp`, `npm run far`): snow, streaks of rock, forest in the valleys. The forest is a likeness, not a survey.
- While they look at a route, a glow runs along it from start to finish, again every 5 seconds. Once only where the phone is set to reduce motion, and never on the way.
- Lifts are marked as Apple Maps marks its stations: where you get on, a round purple badge with a picture of the kind of lift (chair, gondola, cable car, drag, carpet, train); at the top, only a small dot with a thin purple ring. Far out, both ends are dots. No heavy rings.
- Food and toilets have badges of the same make, orange and green. Badges never pile up: lifts always show, names step aside for them, and places wait until there is room. All are drawn in `app/views/badges.ts`, with nothing to download.
- A run's graph is drawn true to life: metres up and metres along at one scale, so a 40% run looks like 40%. The box is 0.42 as high as it is wide, and only runs averaging more than that are squeezed.
