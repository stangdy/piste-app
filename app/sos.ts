import { insideBox } from '../core/geo.ts'
import { t } from './i18n.ts'
import { locate } from '../core/locate.ts'
import type { ResortPack } from '../core/resort.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import type { Platform } from './platform/types.ts'
import { lineName, metres, sign } from './words.ts'

/** Older than this, a position may no longer be where they are. Seconds. */
const OLD = 30

const ago = (seconds: number) => (seconds < 90 ? t('{count} seconds', { count: Math.round(seconds) }) : t('{count} minutes', { count: Math.round(seconds / 60) }))

/**
 * Who to call, and what to tell them. Opening it calls nobody: that takes a tap on a
 * number, and the phone shows it first. `real` must never give a demo's position.
 */
export function setUpSos(platform: Platform, pack: ResortPack, real: () => Fix | null) {
  let online = false
  platform.connectivity.watch((now) => (online = now))
  const sos = byId('sos') as HTMLDialogElement
  let timer: ReturnType<typeof setInterval> | undefined

  byId('sos-calls').replaceChildren(
    ...pack.emergency.map(({ name, phone, shown }) => {
      const call = document.createElement('a')
      call.className = 'call'
      call.href = `tel:${phone}`
      const number = document.createElement('span')
      number.textContent = t(shown)
      call.append(t('Call {who}', { who: t(name) }), number)
      return call
    }),
  )

  const draw = () => {
    const fix = real()
    byId('sos-position').hidden = fix === null
    // what3words shows the three words for a position in its address. It needs signal, and sends the position only when tapped.
    const words = byId('sos-w3w') as HTMLAnchorElement
    words.hidden = fix === null || !online
    if (fix) words.href = `https://what3words.com/${fix.lat.toFixed(6)},${fix.lon.toFixed(6)}`
    if (!fix) {
      byId('sos-where').textContent = t('This phone doesn’t know where you are yet')
      byId('sos-more').textContent = t('Tell them the name of the run or lift, and the number on the nearest piste marker.')
      return
    }
    const spot = locate(pack.graph, fix, null)
    const edge = spot && pack.graph.edges[spot.edge]!
    if (edge) byId('sos-where').replaceChildren(sign(edge), lineName(edge))
    else byId('sos-where').textContent = insideBox(fix, pack.bbox) ? t('Not on a run or lift') : t('Away from {resort}', { resort: pack.name })
    byId('sos-position').textContent = `${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)}`
    const age = (Date.now() - fix.time) / 1000
    byId('sos-more').textContent = [
      t('Right to within {distance}.', { distance: metres(fix.accuracy) }),
      ...(age > OLD ? [t('This is from {time} ago, so check it is still right.', { time: ago(age) })] : []),
    ].join(' ')
  }

  byId('open-sos').addEventListener('click', () => {
    ;(byId('about') as HTMLDialogElement).close()
    draw()
    sos.showModal()
    timer = setInterval(draw, 1000)
  })
  sos.addEventListener('close', () => clearInterval(timer))
}
