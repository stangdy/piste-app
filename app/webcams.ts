import type { ResortPack } from '../core/resort.ts'
import { t } from './i18n.ts'
import { byId } from './dom.ts'
import type { Platform } from './platform/types.ts'

/** Where each one looks from, in words: the lift it stands by. */
function whereOf(pack: ResortPack, at: { lat: number; lon: number }): string {
  for (const lift of pack.graph.edges.filter((edge) => edge.kind === 'lift' && edge.name)) {
    if (lift.path[0]!.lat === at.lat && lift.path[0]!.lon === at.lon) return t('Bottom of {line}', { line: lift.name ?? '' })
    if (lift.path.at(-1)!.lat === at.lat && lift.path.at(-1)!.lon === at.lon) return t('Top of {line}', { line: lift.name ?? '' })
  }
  return ''
}

/** The resort's webcams, from the menu. Their pictures need signal, and the resort's agreement. */
export function setUpWebcams(platform: Platform, pack: ResortPack) {
  let online = false
  platform.connectivity.watch((now) => (online = now))
  const dialog = byId('webcams') as HTMLDialogElement
  const button = byId('open-webcams')
  button.hidden = pack.webcams.length === 0
  const list = byId('webcam-list')

  const fill = () => {
    list.replaceChildren(
      ...pack.webcams.map((camera) => {
        const item = document.createElement('li')
        const name = document.createElement('b')
        name.textContent = camera.name
        const where = document.createElement('small')
        where.textContent = whereOf(pack, camera.at)
        item.append(name, where)
        if (camera.approved && online) {
          // Only once the resort agrees: until then the app never loads their pictures.
          const frame = document.createElement('iframe')
          frame.src = camera.picture
          frame.title = t('{name} webcam', { name: camera.name })
          frame.loading = 'lazy'
          frame.referrerPolicy = 'no-referrer'
          item.append(frame)
        } else {
          const link = document.createElement('a')
          link.href = camera.page
          link.target = '_blank'
          link.rel = 'noopener'
          link.textContent = t('Open on the resort’s site ›')
          item.append(link)
        }
        return item
      }),
    )
    byId('webcam-note').textContent = t(online ? 'Webcams need signal. Pictures © the resort.' : 'Webcams need signal, and you’re offline.')
  }

  button.addEventListener('click', () => {
    ;(byId('about') as HTMLDialogElement).close()
    fill()
    dialog.showModal()
  })
  // Pictures keep loading while hidden, so they go when it closes.
  dialog.addEventListener('close', () => list.replaceChildren())
}
