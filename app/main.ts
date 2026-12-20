import { createDrawnMap } from '../core/drawn-map.ts'
import { normalise } from '../core/heading.ts'
import { setUpCompass } from './compass.ts'
import { byId } from './dom.ts'
import { resortTiles, setUpDownload } from './download.ts'
import { setUpGlove } from './glove.ts'
import { setUpHeading } from './heading.ts'
import { setUpHere } from './here.ts'
import { createOfficialStore } from './official.ts'
import { setUpLines } from './lines.ts'
import { setUpOffline } from './offline.ts'
import { setUpPicker } from './picker.ts'
import { setUpPins } from './pins.ts'
import { createWebPlatform } from './platform/web.ts'
import { setUpPosition } from './position.ts'
import { setUpRoute } from './route.ts'
import { loadResort } from './resorts.ts'
import { surroundings, type MapView } from './views/map-view.ts'
import { setUpSos } from './sos.ts'
import { createOfficialMap } from './views/official-map.ts'
import { createPisteMap } from './views/piste-map.ts'
import { createRealMap } from './views/real-map.ts'
import { createSwitcher } from './views/switcher.ts'

const platform = createWebPlatform()

byId('version').textContent = `Version ${__APP_VERSION__}`
platform.connectivity.watch((online) => {
  byId('connection').textContent = online ? 'Online' : 'Offline'
  byId('offline-badge').hidden = online
})

const about = byId('about') as HTMLDialogElement
for (const id of ['open-about', 'trip-menu']) byId(id).addEventListener('click', () => about.showModal())

setUpOffline()
void setUpGlove(platform)

let noticeTimer: ReturnType<typeof setTimeout> | undefined

const { pack, terrainUrl, heights, scenery } = await loadResort()
byId('credits').textContent = [...pack.attribution, ...pack.baseMaps.map((base) => base.attribution), pack.official?.credit ?? []].flat().join('. ')

// Every map has the same direction at the top as the resort's drawing, or switching would turn people round.
const up = pack.official ? normalise(-createDrawnMap(pack.official.traces).north) : 0
const pisteMap = createPisteMap(byId('piste-map'), pack, up, terrainUrl, heights, true)
void scenery().then((found) => pisteMap.showScenery(found))
const realMap = createRealMap(byId('real-map'), pack, up, heights)
const views = createSwitcher(pisteMap, realMap, pack.bbox, () => position.onUserMove())
const heading = setUpHeading(platform, (degrees) => views.showHeading(degrees))
const here = setUpHere(pack, views)
const say = (text: string) => notice(text, true)
const route = setUpRoute({ platform, pack, views, here, heading, follow: () => position.follow(), pretend: (fix) => position.pretend(fix), glide: (fix, seconds) => position.glide(fix, seconds), say })
const pins = await setUpPins({ platform, pack, views, here, route, release: () => position.onUserMove(), say })
setUpPicker(pack, route, pins)
const lines = setUpLines({ pack, views, here, route, follow: () => position.follow() })
const position = setUpPosition(
  platform,
  pack,
  views,
  (fix, atResort) => {
    heading.onFix(fix)
    here.onFix(atResort ? fix : null)
    route.onFix(atResort ? fix : null)
    pins.onFix(atResort ? fix : null)
    lines.onFix()
  },
  // The facing beam is an extra, so a refusal needs no message.
  () => void heading.ask(),
  route.onFollow,
)
setUpSos(pack, position.real)

void setUpDownload(platform, resortTiles(pack, surroundings(pack), heights))

let base = 0
const nextBase = () => (base + 1) % pack.baseMaps.length

// The piste side shows the app's own map until the resort's drawing is on the device.
let piste: MapView = pisteMap
let official: MapView | null = null
const store = pack.official && createOfficialStore(platform, pack.official)

function label() {
  const onPisteSide = views.main === piste
  byId('switch').textContent = onPisteSide ? 'Real map' : 'Piste map'
  byId('inset').setAttribute('aria-label', onPisteSide ? 'Swap to real map' : 'Swap to piste map')

  const other = onPisteSide ? (piste === pisteMap ? 'Resort map' : 'App map') : pack.baseMaps[nextBase()]!.name
  byId('base').hidden = onPisteSide ? !pack.official : pack.baseMaps.length < 2
  byId('base').textContent = other
  byId('base').setAttribute('aria-label', onPisteSide ? `Show ${other.toLowerCase()}` : `Show ${other} map`)

  // The resort's drawing already shows the mountain's shape.
  byId('tilt').hidden = views.main === official

  const credits = onPisteSide ? pack.attribution : [pack.attribution[0], pack.baseMaps[base]!.attribution]
  byId('map-credit').textContent = piste === official && onPisteSide ? pack.official!.credit : credits.join(' · ')
  // Each map draws the route in its own place.
  route.fit()
  lines.fit()
}

/** Shows a message until the next one, or only for a few seconds. */
function notice(text: string, fleeting = false) {
  clearTimeout(noticeTimer)
  if (fleeting) noticeTimer = setTimeout(() => notice(''), 6000)
  byId('notice').textContent = text
  byId('notice').hidden = text === ''
}

function showPiste(next: MapView) {
  views.replace(piste, next)
  piste = next
  label()
}

function showOfficial(image: Blob) {
  official ??= createOfficialMap(byId('official-map'), pack, pack.official!, URL.createObjectURL(image))
  showPiste(official)
}

async function togglePiste() {
  if (piste === official) return showPiste(pisteMap)
  if (official) return showPiste(official)
  const button = byId('base') as HTMLButtonElement
  button.disabled = true
  notice('Getting the resort’s piste map…')
  const result = await store!.fetch()
  button.disabled = false
  if (result.ok) {
    notice(result.kept ? '' : 'This map couldn’t be saved, so it won’t be here without signal.', true)
    showOfficial(result.image)
  } else {
    notice(
      result.reason === 'changed'
        ? 'The resort has changed its piste map, and this app doesn’t know the new one yet. Use the app map for now.'
        : 'Couldn’t get the resort’s piste map. Check your signal and try again.',
      true,
    )
  }
}

setUpCompass(views, heading, () => position.follow(), say)

for (const id of ['switch', 'inset']) {
  byId(id).addEventListener('click', () => {
    views.swap()
    label()
  })
}
byId('base').addEventListener('click', () => {
  if (views.main === piste) return void togglePiste()
  base = nextBase()
  realMap.showBase(base)
  label()
})
byId('tilt').addEventListener('click', () => {
  const on = byId('tilt').getAttribute('aria-pressed') !== 'true'
  byId('tilt').setAttribute('aria-pressed', String(on))
  views.tilt(on)
  route.fit()
  lines.fit()
})
label()

/** A pin sent by a friend. Taken out of the address, so that reopening the app doesn't show it again. */
function openLink() {
  if (!location.hash.includes('pin=')) return
  const trouble = pins.open(location.hash)
  if (trouble) say(trouble)
  history.replaceState(null, '', location.pathname + location.search)
}
addEventListener('hashchange', openLink)
openLink()

void store?.saved().then((image) => {
  if (image && !official) showOfficial(image)
})
