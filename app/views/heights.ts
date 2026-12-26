import type { RasterDEMSourceSpecification, SkySpecification } from 'maplibre-gl'
import { coveredBy } from '../../core/tiles.ts'
import type { ResortPack } from '../../core/resort.ts'
import { shapeOf } from '../ground.ts'
import type { Heights } from '../resorts.ts'
import type { ViewOptions } from './map-view.ts'

/** Stands for the height tiles until the map asks for one, as each has its own address. */
const ADDRESS = 'https://heights.invalid/'
const HAZE = '#dcebf7'

export const SKY: SkySpecification = { 'sky-color': '#5b9bd8', 'horizon-color': HAZE, 'fog-color': HAZE, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.5, 'fog-ground-blend': 0.85 }

/** The mountain's shape, for maps that can be tilted. */
export function heightSource(heights: Heights): RasterDEMSourceSpecification {
  const tiles = [...heights.keys()].map((key) => {
    const [z, x, y] = key.split('/').map(Number)
    return { z: z!, x: x!, y: y! }
  })
  const levels = tiles.map(({ z }) => z)
  const widest = Math.min(...levels)
  // Beyond the widest level there is nothing to ask for.
  const [south, west, north, east] = coveredBy(tiles.filter(({ z }) => z === widest))
  return { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, tiles: [`${ADDRESS}{z}/{x}/{y}`], bounds: [west, south, east, north], minzoom: widest, maxzoom: Math.max(...levels) }
}

/** What a view needs to use a source called `heights`. */
export const tiltable = (pack: ResortPack, heights: Heights): Pick<ViewOptions, 'heights' | 'shape' | 'address'> => ({
  heights: 'heights',
  shape: () => shapeOf(pack, heights),
  address: (url) => (url.startsWith(ADDRESS) ? (heights.get(url.slice(ADDRESS.length)) ?? url) : url),
})
