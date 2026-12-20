import type { Platform } from './platform/types.ts'
import { load } from './saved.ts'

/** Glove mode: fewer, bigger buttons. The stylesheet does the rest. */
export async function setUpGlove(platform: Platform): Promise<void> {
  const boxes = [...document.querySelectorAll<HTMLInputElement>('input.glove')]
  const show = (on: boolean) => {
    document.body.classList.toggle('gloves', on)
    for (const box of boxes) box.checked = on
  }
  const saved = await load(platform, 'glove-mode', false, (value) => typeof value === 'boolean')
  show(saved.get())
  for (const box of boxes) {
    box.addEventListener('change', () => {
      show(box.checked)
      void saved.set(box.checked)
    })
  }
}
