import { createDrawnMap } from '../core/drawn-map.ts'
import { whereIs } from '../core/places.ts'
import { liftsBeyond } from '../core/reach.ts'
import { normalise } from '../core/heading.ts'
import { setUpBack } from './back.ts'
import { chooseResort } from './choose-resort.ts'
import { setUpOtherResort } from './other-resort.ts'
import { setUpCompass } from './compass.ts'
import { byId } from './dom.ts'
import { resortTiles, setUpDownload } from './download.ts'
import { setUpChooser } from './chooser.ts'
import { setUpDetail } from './detail.ts'
import { setUpFriends } from './friends.ts'
import { setUpGlove } from './glove.ts'
import { setUpHeading } from './heading.ts'
import { setUpHere } from './here.ts'
import { canFetch, createOfficialStore } from './official.ts'
import { loadFavourites } from './favourites.ts'
import { setUpLines } from './lines.ts'
import { setUpSaved } from './saved-card.ts'
import { setUpOffline } from './offline.ts'
import { setUpPicker } from './picker.ts'
import { setUpPins } from './pins.ts'
import { createPlatform } from './platform/index.ts'
import { fromHome, truly } from './platform/from-home.ts'
import { setUpPosition } from './position.ts'
import { liftVeil } from './veil.ts'
import { savedLanguage, setLanguage, t, translatePage } from './i18n.ts'
import { setUpLanguages } from './languages.ts'
import { setUpRoute } from './route.ts'
import { catalog, loadResort } from './resorts.ts'
import { setUpSun } from './sun.ts'
import { setUpLiftsOpen } from './lifts-open.ts'
import { setUpWebcams } from './webcams.ts'
import { surroundings } from './views/map-view.ts'
import { setUpSheet } from './sheet.ts'
import { useNativeCards } from './native-cards.ts'
import { setUpCredits } from './credits.ts'
import { setUpReport } from './report.ts'
import { setUpSos } from './sos.ts'
import { createPisteMap } from './views/piste-map.ts'
import { createRealMap } from './views/real-map.ts'
import { createSwitcher } from './views/switcher.ts'
import { serveStoredMaps } from './views/stored-maps.ts'
import { createHeightGauge } from '../core/height.ts'

const platform = await createPlatform()
if (platform.offlineMaps.tileScheme) serveStoredMaps(platform.offlineMaps.tileScheme)
// Every button answers with a light tap in the hand, where the phone can.
document.addEventListener('click', (event) => {
  if ((event.target as Element | null)?.closest('button, [role="switch"], input[type="checkbox"]')) platform.feel('tap')
})
// Before anything is shown: the language they chose, or else their phone's.
const chosenLanguage = await savedLanguage(platform)
setLanguage(chosenLanguage.get())
translatePage()

byId('version').textContent = t('Version {version}', { version: __APP_VERSION__ })
platform.connectivity.watch((online) => {
  byId('connection').textContent = t(online ? 'Online' : 'Offline')
  byId('offline-badge').hidden = online
})

const about = byId('about') as HTMLDialogElement
for (const id of ['open-about', 'trip-menu']) byId(id).addEventListener('click', () => about.showModal())

setUpOffline(platform.device.installed())
void setUpGlove(platform)
setUpSheet()
setUpBack()
useNativeCards(platform)
// The phone's own panel settles after a new card, later than the page's would: what the card is about is fitted again.
addEventListener('panelsettled', () => {
  route.fit()
  lines.fit()
})

// A panel's title stays put as the rest slides under it, so it needs something behind it then.
document.addEventListener('scroll', ({ target }) => {
  if (target instanceof HTMLDialogElement) target.classList.toggle('scrolled', target.scrollTop > 4)
}, { capture: true, passive: true })

let noticeTimer: ReturnType<typeof setTimeout> | undefined

const resort = await chooseResort(platform)
byId('switch-resort').addEventListener('click', resort.change)
setUpLanguages(chosenLanguage)
const { pack, terrainUrl, farUrl, heights, scenery, pictures } = await loadResort(resort.id)
const detail = await setUpDetail(platform)
// Blurring what is behind the controls is work too, so phones that can't keep up get nearly solid ones.
detail.onScenery((rich) => document.body.classList.toggle('glass', rich))
setUpCredits(pack, canFetch(platform, pack.official) ? pack.official : null)

// Every map has the same direction at the top as the resort's drawing, or switching would turn people round.
const up = pack.official ? normalise(-createDrawnMap(pack.official.traces).north) : 0
const pisteMap = createPisteMap(byId('piste-map'), pack, up, { terrainUrl, farUrl }, heights, detail.rich())
const realMap = createRealMap(byId('real-map'), pack, up, heights)
const views = createSwitcher(pisteMap, realMap, () => position.onUserMove())
const heading = setUpHeading(platform, (degrees) => views.showHeading(degrees))
// The barometer, where the phone lets the app read it, sharpens which run or lift they're on.
const gauge = platform.altimeter ? createHeightGauge() : null
if (gauge) platform.altimeter!.watch((climbed) => gauge.reading(climbed))
const here = setUpHere(pack, views, gauge)
const say = (text: string, symbol?: string) => notice(text, true, symbol)
const favourites = await loadFavourites(platform, pack.id)
const route = setUpRoute({ favourites, platform, pack, views, here, heading, follow: () => position.follow(), pretend: (fix) => position.pretend(fix), glide: (fix, seconds) => position.glide(fix, seconds), onTheWay: (on) => position.onTheWay(on), say })
const pins = await setUpPins({ platform, pack, views, here, route, release: () => position.onUserMove(), say })
// Runs harder than they ski, and lifts that lead only to them, are greyed back.
const picker = await setUpPicker(platform, pack, route, pins, favourites, () => position.real(), (level) => views.showReach(level, liftsBeyond(pack.graph, level)))
const sun = setUpSun(pack, heights, views, () => !detail.rich())
setUpWebcams(platform, pack)
const liftsOpen = setUpLiftsOpen(platform, pack, () => lines.redraw())
setUpSaved(() => picker.favourites(), pins, {
  openLine: (kind, name) => lines.showNamed(kind, name),
  unstar: ({ kind, name }) => favourites.toggle(`${kind}:${name}`),
  where: (to) => whereIs(pack, to),
  say,
})
const lines = setUpLines({ ask: (question) => platform.ask(question), pack, views, here, route, sun, liftsOpen, favourites, follow: () => position.follow() })
/** For trying it out away from the mountains, in a build made for that: their movements, on the longest run. */
const longest = pack.graph.edges.reduce((a, b) => (b.kind === 'run' && b.length > (a.kind === 'run' ? a.length : 0) ? b : a)).path
const placed = import.meta.env.VITE_TEST_FROM_HOME ? fromHome(platform, longest[longest.length >> 1]!) : platform
let found: () => void = () => {}
const firstFix = new Promise<void>((resolve) => (found = resolve))
const otherResort = setUpOtherResort(resort.id, resort.switchTo)
const position = setUpPosition(
  placed,
  pack,
  views,
  (fix, atResort) => {
    found()
    heading.onFix(fix)
    here.onFix(atResort ? fix : null)
    route.onFix(atResort ? fix : null)
    pins.onFix(atResort ? fix : null)
    lines.onFix()
    otherResort.onFix(fix)
  },
  // The facing beam is an extra, so a refusal needs no message.
  () => void heading.ask(),
  route.onFollow,
)
setUpSos(platform, pack, () => truly(position.real()))
void setUpReport({ platform, pack, real: () => truly(position.real()), version: __APP_VERSION__, say })
const ready = (map: HTMLElement) =>
  new Promise<void>((resolve) => {
    const check = () => ('ready' in map.dataset ? resolve() : requestAnimationFrame(check))
    check()
  })
liftVeil(Promise.all([ready(byId('piste-map')), ready(byId('real-map'))]).then(() => {}), firstFix)
const friends = await setUpFriends({ platform: placed, pack, views, real: position.real, pins, say })
picker.useGroup(() => friends.members(), (id) => friends.goTo(id))

void setUpDownload(platform, resortTiles(pack, surroundings(pack), heights), pack.id, catalog.map(({ id }) => id).filter((id) => id !== pack.id))

/** Shows a message until the next one, or only for a few seconds. */
function notice(text: string, fleeting = false, symbol?: string) {
  clearTimeout(noticeTimer)
  if (fleeting) noticeTimer = setTimeout(() => notice(''), 6000)
  // A picture for it, where the phone draws it: a tick for something done, or a plain "i".
  if (symbol) byId('notice').dataset['symbol'] = symbol
  else delete byId('notice').dataset['symbol']
  byId('notice').textContent = text
  byId('notice').hidden = text === ''
}

setUpCompass(views, heading, () => position.follow(), say)
await setUpChooser({
  platform, pack, views, pisteMap, realMap, detail, pictures, notice,
  store: pack.official && createOfficialStore(platform, pack.official),
  // Each map draws the route in its own place.
  onChange: () => {
    route.fit()
    lines.fit()
  },
})

detail.onScenery(async (rich) => {
  const found = rich ? await scenery().catch(() => null) : null
  // The setting may have changed while it was on its way.
  if (detail.rich() === rich) pisteMap.showScenery(found)
})
pisteMap.onFrame((took) => {
  if (views.main === pisteMap && detail.timed(took)) say(t('3D detail is now off, to keep the map quick. You can change it in the menu.'))
})

/** A pin or a group sent by a friend. Taken out of the address, so that reopening the app doesn't show it again. */
function openLink() {
  if (location.hash.includes('friends=')) friends.openLink(location.hash)
  else if (!location.hash.includes('pin=')) return
  else {
    const trouble = pins.open(location.hash)
    if (trouble) say(trouble)
  }
  history.replaceState(null, '', location.pathname + location.search)
}
addEventListener('hashchange', openLink)
openLink()
