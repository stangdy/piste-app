import { byId } from './dom.ts'
import { setUpOffline } from './offline.ts'
import { createWebPlatform } from './platform/web.ts'
import { setUpPosition } from './position.ts'
import { loadResort } from './resorts.ts'
import { createRealMap, type RealMap } from './views/real-map.ts'

const platform = createWebPlatform()

byId('version').textContent = `Version ${__APP_VERSION__}`
platform.connectivity.watch((online) => {
  byId('connection').textContent = online ? 'Online' : 'Offline'
  byId('offline-badge').hidden = online
})

const about = byId('about') as HTMLDialogElement
byId('open-about').addEventListener('click', () => about.showModal())

setUpOffline()

const pack = await loadResort()
byId('credits').textContent = [...pack.attribution, ...pack.baseMaps.map((base) => base.attribution)].join('. ')

let map: RealMap
const position = { onUserMove: () => {} }
map = createRealMap(byId('map'), pack, () => position.onUserMove())
Object.assign(position, setUpPosition(platform, pack, () => map))

const base = byId('base')
let shown = 0
const label = () => {
  byId('map-credit').textContent = `${pack.attribution[0]} · ${pack.baseMaps[shown]!.attribution}`
  const next = pack.baseMaps[(shown + 1) % pack.baseMaps.length]!
  base.textContent = next.name
  base.setAttribute('aria-label', `Show ${next.name} map`)
}
base.hidden = pack.baseMaps.length < 2
base.addEventListener('click', () => {
  shown = (shown + 1) % pack.baseMaps.length
  map.showBase(pack.baseMaps[shown]!.id)
  label()
})
label()
