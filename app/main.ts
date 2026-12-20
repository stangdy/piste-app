import { setUpCompass } from './compass.ts'
import { byId } from './dom.ts'
import { resortTiles, setUpDownload } from './download.ts'
import { setUpHeading } from './heading.ts'
import { setUpHere } from './here.ts'
import { createOfficialStore } from './official.ts'
import { setUpOffline } from './offline.ts'
import { createWebPlatform } from './platform/web.ts'
import { setUpPosition } from './position.ts'
import { setUpRoute } from './route.ts'
import { loadResort } from './resorts.ts'
import { surroundings, type MapView } from './views/map-view.ts'
import { createOfficialMap } from './views/official-map.ts'
import { createPisteMap } from './views/piste-map.ts'
import { baseLayers, createRealMap } from './views/real-map.ts'
import { createSwitcher } from './views/switcher.ts'

const platform = createWebPlatform()

byId('version').textContent = `Version ${__APP_VERSION__}`
platform.connectivity.watch((online) => {
  byId('connection').textContent = online ? 'Online' : 'Offline'
  byId('offline-badge').hidden = online
})

const about = byId('about') as HTMLDialogElement
byId('open-about').addEventListener('click', () => about.showModal())

setUpOffline()

let noticeTimer: ReturnType<typeof setTimeout> | undefined

const { pack, terrainUrl } = await loadResort()
byId('credits').textContent = [...pack.attribution, ...pack.baseMaps.map((base) => base.attribution), pack.official?.credit ?? []].flat().join('. ')

const pisteMap = createPisteMap(byId('piste-map'), pack, terrainUrl)
const realMap = createRealMap(byId('real-map'), pack)
const views = createSwitcher(pisteMap, realMap, pack.bbox, () => position.onUserMove())
const heading = setUpHeading(platform, (degrees) => views.showHeading(degrees))
const here = setUpHere(pack, views)
const route = setUpRoute(pack, views, here, (text) => notice(text, true))
const position = setUpPosition(
  platform,
  pack,
  views,
  (fix, atResort) => {
    heading.onFix(fix)
    here.onFix(atResort ? fix : null)
    route.onFix(atResort ? fix : null)
  },
  // The facing beam is an extra, so a refusal needs no message.
  () => void heading.ask(),
)

void setUpDownload(platform, resortTiles(pack, surroundings(pack)))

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

  const credits = onPisteSide ? pack.attribution : [pack.attribution[0], pack.baseMaps[base]!.attribution]
  byId('map-credit').textContent = piste === official && onPisteSide ? pack.official!.credit : credits.join(' · ')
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

setUpCompass(views, heading, () => position.follow(), (text) => notice(text, true))

for (const id of ['switch', 'inset']) {
  byId(id).addEventListener('click', () => {
    views.swap()
    label()
  })
}
byId('base').addEventListener('click', () => {
  if (views.main === piste) return void togglePiste()
  base = nextBase()
  pack.baseMaps.forEach((map, i) => realMap.showLayers(baseLayers(map), i === base))
  label()
})
label()
void store?.saved().then((image) => {
  if (image && !official) showOfficial(image)
})
