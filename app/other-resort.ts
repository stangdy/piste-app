import { otherResortAt } from '../core/resort.ts'
import type { Fix } from '../core/types.ts'
import { byId } from './dom.ts'
import { t } from './i18n.ts'
import { catalog } from './resorts.ts'

/**
 * Notices when they are in another resort than the one shown, and offers to switch to it.
 * Once turned down, it doesn't offer that resort again until the app starts afresh.
 */
export function setUpOtherResort(current: string, switchTo: (id: string) => Promise<void>) {
  const note = byId('other-resort')
  const text = byId('other-resort-text')
  const turnedDown = new Set<string>()
  let offered: string | null = null

  byId('other-resort-switch').addEventListener('click', () => {
    if (offered) void switchTo(offered)
  })
  byId('other-resort-close').addEventListener('click', () => {
    if (offered) turnedDown.add(offered)
    offered = null
    note.hidden = true
  })

  return {
    /** Each real reading. */
    onFix(fix: Fix | null) {
      const other = fix ? otherResortAt(fix, catalog, current) : null
      const next = other && !turnedDown.has(other) ? other : null
      if (next === offered) return
      offered = next
      note.hidden = next === null
      if (next) text.textContent = t('You’re in {resort}.', { resort: catalog.find((resort) => resort.id === next)!.name })
    },
  }
}
