import type { OfficialMap, ResortPack } from '../core/resort.ts'
import { byId } from './dom.ts'
import { locale, t } from './i18n.ts'

/** Whose maps and data these are, from when, and where their licences are: from the menu. The map itself names them in short. */
export function setUpCredits(pack: ResortPack, drawing: OfficialMap | null) {
  const dialog = byId('credits') as HTMLDialogElement
  const day = (date: string) => new Date(date).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })
  const credit = byId('credits-official')
  byId('open-credits').addEventListener('click', () => {
    byId('credits-osm').textContent = t('As it was on {date}.', { date: day(pack.mapDate) })
    byId('credits-ign').textContent = t('Heights, roads, buildings and trees as they were on {date}. The satellite and topographic maps come from IGN as you look.', { date: day(pack.ignDate) })
    credit.hidden = !drawing
    credit.textContent = drawing?.credit ?? ''
    ;(byId('about') as HTMLDialogElement).close()
    dialog.showModal()
  })
}
