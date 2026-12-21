import type { ResortPack } from '../core/resort.ts'
import { t } from './i18n.ts'
import type { Detail } from './detail.ts'
import { byId, makeButton } from './dom.ts'
import type { OfficialStore } from './official.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'
import { createOfficialMap } from './views/official-map.ts'
import type { MapView } from './views/map-view.ts'
import { PLACE_LAYERS, type PisteMap } from './views/piste-map.ts'
import type { RealMap } from './views/real-map.ts'
import type { Switcher } from './views/switcher.ts'

const APP = 'piste'
const DRAWING = 'drawing'

interface Surroundings {
  platform: Platform
  pack: ResortPack
  views: Switcher
  pisteMap: PisteMap
  realMap: RealMap
  store: OfficialStore | null
  detail: Detail
  /** Small pictures of the maps, by name. The resort's drawing has none, as it isn't ours to copy. */
  pictures: ReadonlyMap<string, string>
  /** Shows a message until the next one, or only for a few seconds. */
  notice: (text: string, fleeting?: boolean) => void
  /** Called when another map comes on screen, or it leans. */
  onChange: () => void
}

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'

/** Chooses between the maps: all of them from a panel, and the last two with one tap on the small map. */
export async function setUpChooser({ platform, pack, views, pisteMap, realMap, store, detail, pictures, notice, onChange }: Surroundings) {
  const panel = byId('maps') as HTMLDialogElement
  const tiltSwitch = byId('tilt-switch') as HTMLInputElement
  const placesSwitch = byId('places-switch') as HTMLInputElement

  let base = 0
  // The piste side shows the app's own map or the resort's drawing, and the other side a real one.
  let piste: MapView = pisteMap
  let official: MapView | null = null

  const choices = [
    { id: APP, name: t('Piste map') },
    ...(pack.official ? [{ id: DRAWING, name: t('Resort’s drawing') }] : []),
    ...pack.baseMaps.map(({ id, name }) => ({ id, name: t(name) })),
  ]
  const nameOf = (id: string) => choices.find((choice) => choice.id === id)!.name
  const onPisteSide = () => views.main === piste
  const pisteId = () => (piste === pisteMap ? APP : DRAWING)
  const baseId = () => pack.baseMaps[base]!.id
  const current = () => (onPisteSide() ? pisteId() : baseId())

  const tiles = new Map(
    choices.map(({ id, name }) => {
      const picture = document.createElement('span')
      picture.className = 'picture'
      const url = pictures.get(id)
      if (url) picture.style.backgroundImage = `url("${url}")`
      else picture.innerHTML = '<svg viewBox="0 0 170 90" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><path d="M0 0h170v90H0z" fill="#8cc1ee"/><path d="M0 72 58 20l30 30 22-18 60 48v10H0z" fill="#fff"/><path d="m58 20 12 26 8 44H30z" fill="#dce8f4"/><path d="M60 26c6 16-14 22-4 60" stroke="#e0202b"/><path d="M108 38c-10 14 10 20-6 48" stroke="#1667e0"/></svg>'
      const tile = makeButton('tile', picture, name)
      tile.addEventListener('click', () => void choose(id))
      return [id, tile] as const
    }),
  )
  byId('map-tiles').replaceChildren(...tiles.values())
  // Before anything that takes a moment, so that an early tap is not lost.
  byId('open-maps').addEventListener('click', () => panel.showModal())

  const label = () => {
    for (const [id, tile] of tiles) tile.setAttribute('aria-pressed', String(id === current()))
    const other = nameOf(onPisteSide() ? baseId() : pisteId())
    byId('inset-name').textContent = other
    byId('inset').setAttribute('aria-label', t('Swap to {map}', { map: other }))
    // The resort's drawing already shows the mountain's shape.
    const flat = views.main === official
    byId('tilt').hidden = byId('tilt-row').hidden = flat
    byId('places-row').hidden = views.main !== pisteMap
    const credits = onPisteSide() ? pack.attribution : [pack.attribution[0], pack.baseMaps[base]!.attribution]
    byId('map-credit').textContent = flat ? pack.official!.credit : credits.join(' · ')
    onChange()
  }

  const usePiste = (next: MapView) => {
    if (next === piste) return
    views.replace(piste, next)
    piste = next
  }
  const useOfficial = (image: Blob) => {
    official ??= createOfficialMap(byId('official-map'), pack, pack.official!, URL.createObjectURL(image))
    usePiste(official)
  }

  const prefersDrawing = await load(platform, 'prefers-drawing', false, isBoolean)

  /** Gets the resort's drawing on screen, or says why it can't. */
  const fetchOfficial = async (): Promise<boolean> => {
    const tile = tiles.get(DRAWING)!
    tile.disabled = true
    notice(t('Getting the resort’s piste map…'))
    const result = await store!.fetch()
    tile.disabled = false
    if (result.ok) {
      notice(result.kept ? '' : t('This map couldn’t be saved, so it won’t be here without signal.'), true)
      useOfficial(result.image)
      return true
    }
    notice(
      t(
        result.reason === 'changed'
          ? 'The resort has changed its piste map, and this app doesn’t know the new one yet. Use the app’s piste map for now.'
          : 'Couldn’t get the resort’s piste map. Check your signal and try again.',
      ),
      true,
    )
    return false
  }

  async function choose(id: string) {
    panel.close()
    const place = pack.baseMaps.findIndex((each) => each.id === id)
    if (place >= 0) {
      base = place
      realMap.showBase(base)
      if (onPisteSide()) views.swap()
    } else {
      if (id === APP) usePiste(pisteMap)
      else if (official) usePiste(official)
      else if (!(await fetchOfficial())) return
      if (!onPisteSide()) views.swap()
      void prefersDrawing.set(id === DRAWING)
    }
    label()
  }

  const leans = await load<boolean | null>(platform, 'leans-back', null, (value): value is boolean | null => value === null || isBoolean(value))
  const tilt = (on: boolean) => {
    byId('tilt').setAttribute('aria-pressed', String(on))
    tiltSwitch.checked = on
    views.tilt(on)
    onChange()
  }
  const chooseTilt = (on: boolean) => {
    void leans.set(on)
    tilt(on)
  }
  byId('tilt').addEventListener('click', () => chooseTilt(byId('tilt').getAttribute('aria-pressed') !== 'true'))
  tiltSwitch.addEventListener('change', () => chooseTilt(tiltSwitch.checked))
  detail.onChange((rich) => {
    // A new choice of detail goes over what they did with the button before.
    void leans.set(null)
    tilt(rich)
  })

  const places = await load(platform, 'shows-places', true, isBoolean)
  const showPlaces = (on: boolean) => {
    placesSwitch.checked = on
    pisteMap.showLayers(PLACE_LAYERS, on)
  }
  if (!places.get()) showPlaces(false)
  else placesSwitch.checked = true
  placesSwitch.addEventListener('change', () => {
    showPlaces(placesSwitch.checked)
    void places.set(placesSwitch.checked)
  })

  byId('inset').addEventListener('click', () => {
    views.swap()
    label()
  })

  label()
  if (leans.get() ?? detail.rich()) tilt(true)
  if (prefersDrawing.get()) {
    void store?.saved().then((image) => {
      if (!image || official) return
      useOfficial(image)
      label()
    })
  }
}
