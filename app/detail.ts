import { createPaceCheck } from '../core/pace.ts'
import { t } from './i18n.ts'
import { byId } from './dom.ts'
import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'

const CHOICES = ['auto', 'on', 'off'] as const
type Choice = (typeof CHOICES)[number]

const NOTES: Record<Choice, (rich: boolean) => string> = {
  auto: (rich) => t(rich ? 'On, as this phone is quick enough.' : 'Off, to keep the map quick on this phone.'),
  on: () => t('Trees, chalets and moving lifts. The map opens in 3D.'),
  off: () => t('A simpler map that opens flat. Uses the least battery.'),
}

export type Detail = Awaited<ReturnType<typeof setUpDetail>>

/** The "3D detail" setting. Left on automatic, it turns itself off on phones that can't keep up. */
export async function setUpDetail(platform: Platform) {
  const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="detail"]')]
  const choice = await load<Choice>(platform, '3d-detail', 'auto', (value): value is Choice => CHOICES.includes(value as Choice))
  const struggled = await load(platform, '3d-struggled', false, (value) => typeof value === 'boolean')
  const check = createPaceCheck()
  const listeners: ((rich: boolean) => unknown)[] = []
  const tell = (rich: boolean) => listeners.forEach((listener) => listener(rich))

  const rich = () => (choice.get() === 'auto' ? !struggled.get() && !platform.device.modest() : choice.get() === 'on')
  const show = () => {
    for (const radio of radios) radio.checked = radio.value === choice.get()
    byId('detail-note').textContent = NOTES[choice.get()](rich())
  }
  show()
  for (const radio of radios) {
    radio.addEventListener('change', () => {
      const before = rich()
      // Choosing automatic again gives the phone another chance.
      if (radio.value === 'auto') void struggled.set(false)
      void choice.set(radio.value as Choice)
      show()
      if (rich() !== before) tell(rich())
    })
  }

  return {
    /** Whether to draw trees, buildings and moving lifts, and open in 3D. */
    rich,
    onChange: (listener: (rich: boolean) => void) => void listeners.push(listener),
    /** Calls back now, and again whenever the answer changes. */
    onScenery(listener: (rich: boolean) => unknown) {
      listeners.push(listener)
      listener(rich())
    },
    /** Call with the milliseconds each picture took while all the detail is shown. Says whether that has just proved too much. */
    timed(took: number): boolean {
      if (!rich() || choice.get() !== 'auto' || check(took) !== 'slow') return false
      void struggled.set(true)
      show()
      tell(false)
      return true
    },
  }
}
