import { insideBox } from '../../core/geo.ts'
import type { Box } from '../../core/resort.ts'
import type { Fix, LatLon } from '../../core/types.ts'
import type { MapView } from './map-view.ts'

const FOLLOW_ZOOM = 15
/** The inset shows a wider area than its size would give, so there is some context. */
const INSET_ZOOM_OUT = 1.2

export interface Switcher {
  readonly main: MapView
  /** Swaps the two views, keeping the same area on screen. */
  swap(): void
  /** Puts another view in the place of one of the two, showing the same area. */
  replace(old: MapView, next: MapView): void
  showPosition(fix: Fix): void
  /** Which way the user faces, in degrees from north, or null if unknown. */
  showHeading(degrees: number | null): void
  /** Highlights a run, a lift or a route on every view. An empty list clears it. */
  showPath(paths: LatLon[][]): void
  /** Keeps the position centred until the user moves the map. */
  follow(on: boolean): void
}

/** Runs two views at once: one full screen, the other in a round inset. */
export function createSwitcher(main: MapView, inset: MapView, area: Box, onUserMove: () => void): Switcher {
  let latest: Fix | null = null
  let following = false
  let heading: number | null = null
  let paths: LatLon[][] = []

  const aimInset = () => {
    const { centre, zoom } = main.camera()
    // Someone far away should see the resort in the inset, not its nearest edge.
    const skier = latest && insideBox(latest, area) ? latest : null
    inset.look({ centre: skier ?? centre, zoom: zoom - INSET_ZOOM_OUT })
  }

  const arrange = () => {
    main.container.classList.remove('inset')
    inset.container.classList.add('inset')
    main.container.removeAttribute('aria-hidden')
    inset.container.setAttribute('aria-hidden', 'true')
    main.resize()
    inset.resize()
    main.showNames(true)
    inset.showNames(false)
  }

  const centre = (animate: boolean) => {
    if (latest) main.look({ centre: latest, zoom: Math.max(main.camera().zoom, FOLLOW_ZOOM) }, animate)
  }

  const known = new Set<MapView>()
  const watch = (view: MapView) => {
    if (known.has(view)) return
    known.add(view)
    view.onMove((byUser) => {
      if (view !== main) return
      if (byUser && following) {
        following = false
        onUserMove()
      }
      aimInset()
    })
  }

  watch(main)
  watch(inset)
  arrange()
  aimInset()

  return {
    get main() {
      return main
    },
    swap() {
      const camera = main.camera()
      ;[main, inset] = [inset, main]
      arrange()
      main.look(camera)
      // Finishes the job if the swap came while the old view was still gliding to the skier.
      if (following) centre(false)
      aimInset()
    },
    replace(old, next) {
      const camera = main.camera()
      if (main === old) main = next
      else inset = next
      watch(next)
      old.container.hidden = true
      next.container.hidden = false
      if (latest) next.showPosition(latest)
      next.showHeading(heading)
      next.showPath(paths)
      arrange()
      main.look(camera)
      if (following) centre(false)
      aimInset()
    },
    showPosition(fix) {
      latest = fix
      main.showPosition(fix)
      inset.showPosition(fix)
      if (following) centre(true)
      aimInset()
    },
    showHeading(degrees) {
      heading = degrees
      main.showHeading(degrees)
      inset.showHeading(degrees)
    },
    showPath(next) {
      paths = next
      main.showPath(paths)
      inset.showPath(paths)
    },
    follow(on) {
      following = on
      if (on) centre(true)
    },
  }
}
