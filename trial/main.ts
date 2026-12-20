import { Map, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { loadResort } from '../app/resorts.ts'
import { baseLayers, realStyle } from '../app/views/real-map.ts'
import { feature, position } from '../app/views/layers.ts'
import { remaining } from '../core/follow.ts'
import { bearing, pathLength, stretch } from '../core/geo.ts'
import { turnTowards } from '../core/heading.ts'
import { findRoute, mainLifts, upTo } from '../core/route.ts'

setWorkerUrl(workerUrl)
const byId = (id: string) => document.getElementById(id)!

/** How fast the pretend skier goes, in metres a second. */
const SKI_SPEED = 14
const LIFT_SPEED = 40
/** The camera looks towards where the skier will be this far on, so that it turns smoothly. Metres. */
const LOOK_AHEAD = 160
/** Any steeper, and on the way down the slope behind hides the skier. Degrees. */
const TILT = 50
const CLOSE = 15.3

const { pack } = await loadResort()
const { graph } = pack
const lifts = mainLifts(graph)
const highest = lifts.reduce((a, b) => (b.path.at(-1)!.ele > a.path.at(-1)!.ele ? b : a))
const lowest = lifts.reduce((a, b) => (b.path[0]!.ele < a.path[0]!.ele ? b : a))
const start = { edge: graph.edges.indexOf(highest), along: pathLength(highest.path), away: 0 }
const route = findRoute(graph, start, [{ edge: graph.edges.indexOf(lowest), along: 0, away: 0 }], upTo('intermediate'))
if (!route) throw new Error('No route to show')
const length = pathLength(route.path)

const style: StyleSpecification = realStyle(pack)
style.sources['heights'] = {
  type: 'raster-dem', encoding: 'terrarium', tileSize: 256, minzoom: 8, maxzoom: 13,
  tiles: [`${new URL('./heights/', location.href).href}{z}/{x}/{y}.png`],
}
style.terrain = { source: 'heights' }
style.sky = { 'sky-color': '#5b9bd8', 'horizon-color': '#dcebf7', 'fog-color': '#dcebf7', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.85 }
for (const layer of style.layers) if (layer.id === 'background') layer.paint = { 'background-color': '#dcebf7' }

// Shading under the topo map's lines. The satellite picture has real shadows already.
const firstLine = style.layers.findIndex((layer) => layer.type === 'line')
style.sources['shade'] = { ...style.sources['heights'] }
style.layers.splice(firstLine, 0, {
  id: 'shade', type: 'hillshade', source: 'shade', layout: { visibility: 'none' },
  paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#46628c' },
})

const [south, west, north, east] = pack.bbox
const map = new Map({
  container: 'map', style, attributionControl: false, maxPitch: 75, maxZoom: 18,
  maxBounds: [west - 0.1, south - 0.1, east + 0.1, north + 0.1],
  center: position(route.path[Math.floor(route.path.length / 2)]!), zoom: 13, pitch: 60, bearing: bearing(lowest.path[0]!, highest.path.at(-1)!),
})
const element = document.createElement('div')
element.className = 'you'
const marker = new Marker({ element }).setLngLat(position(route.path[0]!)).addTo(map)
byId('credit').textContent = [pack.attribution, pack.baseMaps.map((base) => base.attribution)].flat().join(' · ')

let along = 0
let riding = false
let flat = false
let base = 0

const at = (metres: number) => stretch(route.path, Math.max(0, metres - 1), Math.min(length, Math.max(1, metres))).at(-1)!
const describe = () => {
  const step = remaining(route, along).steps[0]
  byId('now').textContent = !riding && along === 0 ? 'Drag to look around, then tap Ride' : step ? `${step.kind === 'lift' ? 'Ride' : 'Ski'} ${step.name ?? 'on'}, ${Math.round(step.metres / 10) * 10} m` : ''
}
const aim = () => bearing(at(along), at(Math.min(length, along + LOOK_AHEAD)))

/** Shows one moment of the ride, for checking. */
const view = (metres: number, pitch: number) => {
  along = metres
  marker.setLngLat(position(at(along)))
  map.jumpTo({ center: position(at(along)), zoom: CLOSE, pitch, bearing: aim(), padding: { top: innerHeight * 0.35, bottom: 0, left: 0, right: 0 } })
}

let last = 0
const step = (time: number) => {
  if (!riding) return
  const seconds = Math.min(0.1, (time - last) / 1000)
  last = time
  const kind = remaining(route, along).steps[0]?.kind
  along = Math.min(length - 2, along + seconds * (kind === 'lift' ? LIFT_SPEED : SKI_SPEED))
  const here = at(along)
  marker.setLngLat(position(here))
  map.jumpTo({ center: position(here), zoom: CLOSE, pitch: flat ? 0 : TILT, bearing: turnTowards(map.getBearing(), aim(), Math.min(1, seconds * 1.5)) })
  describe()
  if (along >= length - 2) return stop()
  requestAnimationFrame(step)
}
const stop = () => {
  riding = false
  byId('ride').textContent = 'Ride'
  map.setPadding({ top: 0 })
}
const ride = () => {
  if (along >= length - 2) along = 0
  byId('ride').textContent = 'Stop'
  // Keeps the skier low on the screen, with the way ahead above.
  map.easeTo({ center: position(at(along)), zoom: CLOSE, pitch: flat ? 0 : TILT, bearing: aim(), padding: { top: innerHeight * 0.35 }, duration: 1500 })
  map.once('moveend', () => {
    riding = true
    last = performance.now()
    requestAnimationFrame(step)
  })
}
byId('ride').addEventListener('click', () => (riding ? stop() : ride()))
byId('flat').addEventListener('click', () => {
  flat = !flat
  byId('flat').textContent = flat ? '3D' : 'Flat'
  map.setTerrain(flat ? null : { source: 'heights' })
  if (!riding) map.easeTo({ pitch: flat ? 0 : 60 })
})
byId('base').addEventListener('click', () => {
  base = (base + 1) % pack.baseMaps.length
  byId('base').textContent = pack.baseMaps[(base + 1) % pack.baseMaps.length]!.name
  map.setLayoutProperty('shade', 'visibility', pack.baseMaps[base]!.style ? 'visible' : 'none')
  pack.baseMaps.forEach((each, i) => {
    for (const id of baseLayers(each)) map.setLayoutProperty(id, 'visibility', i === base ? 'visible' : 'none')
  })
})

map.on('load', () => {
  map.getSource<GeoJSONSource>('path')!.setData(feature({ type: 'LineString', coordinates: route.path.map(position) }))
  describe()
})

// Pictures drawn a second, while the map is moving. Below about 30 looks jerky.
let frames = 0
let worst = 0
let previous = 0
map.on('render', () => {
  const now = performance.now()
  if (previous && now - previous < 1000) worst = Math.max(worst, now - previous)
  previous = now
  frames++
})
setInterval(() => {
  byId('speed').textContent = frames > 2 ? `${frames} pictures a second · longest wait ${Math.round(worst)} ms` : 'Still'
  frames = worst = 0
}, 1000)
Object.assign(window, { trial: { map, length, jump: (metres: number) => (along = metres), view } })
