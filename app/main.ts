import { byId } from './dom.ts'
import { resortTiles, setUpDownload } from './download.ts'
import { setUpOffline } from './offline.ts'
import { createWebPlatform } from './platform/web.ts'
import { setUpPosition } from './position.ts'
import { loadResort } from './resorts.ts'
import { surroundings } from './views/map-view.ts'
import { createPisteMap } from './views/piste-map.ts'
import { baseLayer, createRealMap } from './views/real-map.ts'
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

const { pack, terrainUrl } = await loadResort()
byId('credits').textContent = [...pack.attribution, ...pack.baseMaps.map((base) => base.attribution)].join('. ')

const pisteMap = createPisteMap(byId('piste-map'), pack, terrainUrl)
const realMap = createRealMap(byId('real-map'), pack)
const views = createSwitcher(pisteMap, realMap, pack.bbox, () => position.onUserMove())
const position = setUpPosition(platform, pack, views)

void setUpDownload(platform, resortTiles(pack, surroundings(pack)))

let base = 0
const nextBase = () => (base + 1) % pack.baseMaps.length

function label() {
  const onPisteMap = views.main === pisteMap
  byId('switch').textContent = onPisteMap ? 'Real map' : 'Piste map'
  byId('inset').setAttribute('aria-label', onPisteMap ? 'Swap to real map' : 'Swap to piste map')
  const next = pack.baseMaps[nextBase()]!.name
  byId('base').hidden = onPisteMap || pack.baseMaps.length < 2
  byId('base').textContent = next
  byId('base').setAttribute('aria-label', `Show ${next} map`)
  const credits = onPisteMap ? pack.attribution : [pack.attribution[0], pack.baseMaps[base]!.attribution]
  byId('map-credit').textContent = credits.join(' · ')
}

for (const id of ['switch', 'inset']) {
  byId(id).addEventListener('click', () => {
    views.swap()
    label()
  })
}
byId('base').addEventListener('click', () => {
  base = nextBase()
  pack.baseMaps.forEach(({ id }, i) => realMap.showLayer(baseLayer(id), i === base))
  label()
})
label()
