import type { LatLon } from '../core/types.ts'
import { post } from './http.ts'

const URL = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json'
const BATCH = 1000

/** Metres above sea level for each point, from IGN's height model of France. */
export async function ignHeights(points: readonly LatLon[]): Promise<number[]> {
  const heights: number[] = []
  for (let i = 0; i < points.length; i += BATCH) {
    const batch = points.slice(i, i + BATCH)
    const { elevations } = await post(URL, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lon: batch.map((p) => p.lon).join('|'),
        lat: batch.map((p) => p.lat).join('|'),
        resource: 'ign_rge_alti_wld',
        delimiter: '|',
        zonly: 'true',
      }),
    })
    if (elevations.length !== batch.length) throw new Error(`asked for ${batch.length} heights, got ${elevations.length}`)
    for (const [j, item] of elevations.entries()) {
      const z = typeof item === 'number' ? item : item.z
      // The service uses -99999 for places it has no data for.
      if (typeof z !== 'number' || z < -1000) throw new Error(`no height for ${batch[j]!.lat},${batch[j]!.lon}`)
      heights.push(z)
    }
  }
  return heights
}
