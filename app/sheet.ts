import { byId } from './dom.ts'
import { beforeMode, mode } from './mode.ts'

/** A finger has to move this far before the panel moves with it, so that taps stay taps. Pixels. */
const SLOP = 8
/** Pulled this far, the panel goes on to the next size when let go. Pixels. */
const PULL = 40
/** Pulled up this far with the shortcuts showing, it opens "Where to?". Pixels. */
const OPEN_FULL = 70
/** Let go this fast, it goes on whatever the distance. Pixels a millisecond. */
const FLICK = 0.5
/** A finger pulling a panel down this far closes it. Pixels. */
const CLOSE = 100
/** A card pulled down shrinks no lower than this, then only grudgingly, as Apple's do. Pixels. */
const CARD_FLOOR = 150
/** Past where it should stop, a panel moves this share of the finger's way. */
const GRUDGING = 0.25
/** On screens shorter than this, the map needs the room more than the shortcuts do. Pixels. */
const SHORT = 700
/** How long panels take to change. Milliseconds. */
const MOVE = 320
/** Starts quickly and settles gently, as Apple's panels do. */
const EASE = 'cubic-bezier(0.2, 0.9, 0.3, 1)'

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The panel along the bottom follows a finger. In browse mode, pulled up it shows the shortcuts and
 * then "Where to?"; pulled down it hides them. A card pulled down closes. Any change of what it
 * holds grows or shrinks it smoothly, and the bigger panels slide in and out.
 */
export function setUpSheet(): void {
  // Closing a menu hands focus back to the button that opened it, and some phones then ring it
  // as if a keyboard were in use. After a finger, let it go.
  let byFinger = true
  const using = (finger: boolean) => {
    byFinger = finger
    document.documentElement.classList.toggle('keys', !finger)
  }
  addEventListener('pointerdown', () => using(true), true)
  addEventListener('keydown', () => using(false), true)
  document.addEventListener('close', () => requestAnimationFrame(() => {
    if (byFinger && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }), true)

  const [sheet, grabber] = [byId('sheet'), byId('grabber')]
  // Things that float above it need to know how much of the screen it takes.
  // Where the phone shows the cards in its own panel, that panel says how much it takes instead.
  new ResizeObserver(() => {
    if (!document.body.classList.contains('native-cards')) document.body.style.setProperty('--sheet', `${innerHeight - sheet.getBoundingClientRect().top}px`)
  }).observe(sheet)
  // The on-screen keyboard covers the bottom of the page without making it any shorter, so panels are told how tall it is.
  const viewport = window.visualViewport
  const keyboard = () => {
    if (!viewport) return
    document.body.style.setProperty('--keyboard', `${Math.max(0, Math.round(innerHeight - viewport.height - viewport.offsetTop))}px`)
  }
  viewport?.addEventListener('resize', keyboard)
  viewport?.addEventListener('scroll', keyboard)

  /** Changes what the panel holds, growing or shrinking it to suit rather than jumping. */
  const morph = (change: () => void) => {
    const before = sheet.getBoundingClientRect().height
    change()
    // Text often changes just after, in the same moment; measure once it has.
    queueMicrotask(() => {
      const after = sheet.getBoundingClientRect().height
      if (still() || Math.abs(after - before) < 2) return
      sheet.getAnimations().forEach((animation) => animation.id === 'size' && animation.cancel())
      sheet.animate([{ height: `${before}px` }, { height: `${after}px` }], { id: 'size', duration: MOVE, easing: EASE })
    })
  }
  beforeMode(morph)

  const fold = (on: boolean) =>
    morph(() => {
      document.body.classList.toggle('folded', on)
      grabber.setAttribute('aria-expanded', String(!on))
    })
  document.body.classList.toggle('folded', innerHeight < SHORT)
  grabber.setAttribute('aria-expanded', String(innerHeight >= SHORT))
  grabber.addEventListener('click', () => {
    if (dragged || mode() !== 'browse') return
    fold(!document.body.classList.contains('folded'))
  })

  /** Puts it back where it belongs from wherever a finger left it. */
  const settle = () => {
    const [height, moved] = [sheet.style.height, sheet.style.translate]
    sheet.style.height = sheet.style.translate = ''
    if (still()) return
    const frames: Keyframe[] = [{}, {}]
    if (height) [frames[0]!.height, frames[1]!.height] = [height, `${sheet.getBoundingClientRect().height}px`]
    if (moved) [frames[0]!.translate, frames[1]!.translate] = [moved, '0 0']
    sheet.animate(frames, { duration: MOVE, easing: EASE })
  }

  /** Opens "Where to?" so that it seems to grow out of the panel. */
  const openFull = () => {
    const from = sheet.getBoundingClientRect().top
    // As if "Where to?" were pressed, which the pull would otherwise not count as a press.
    dragged = false
    byId('go').click()
    const picker = byId('picker')
    picker.getAnimations().forEach((animation) => animation.cancel())
    if (!still()) picker.animate([{ translate: `0 ${Math.max(0, from - picker.getBoundingClientRect().top)}px` }, { translate: '0 0' }], { duration: MOVE, easing: EASE })
    // Hidden behind it now, so it can go straight back.
    sheet.style.height = sheet.style.translate = ''
  }

  let start: { y: number; height: number; time: number; id: number } | null = null
  let dragging = false
  let dragged = false
  let last = { y: 0, time: 0, speed: 0 }
  sheet.addEventListener('pointerdown', (event) => {
    dragged = false
    const target = event.target as Element
    // The chart takes sliding fingers, and a long card scrolls.
    if (target.closest('#line-body, input') || !['browse', 'line', 'pin', 'preview'].includes(mode())) return
    start = { y: event.clientY, height: sheet.getBoundingClientRect().height, time: event.timeStamp, id: event.pointerId }
    last = { y: event.clientY, time: event.timeStamp, speed: 0 }
  })
  // Followed anywhere on screen: a quick finger is off the panel before it starts to move.
  addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return
    const pulled = event.clientY - start.y
    if (!dragging && Math.abs(pulled) < SLOP) return
    if (!dragging) {
      dragging = true
      sheet.setPointerCapture(event.pointerId)
      sheet.getAnimations().forEach((animation) => animation.cancel())
    }
    const gap = Math.max(1, event.timeStamp - last.time)
    last = { y: event.clientY, time: event.timeStamp, speed: (event.clientY - last.y) / gap }
    const folded = document.body.classList.contains('folded')
    const browse = mode() === 'browse'
    if (pulled < 0) {
      // Up: it grows, freely while there is somewhere to go, and grudgingly when there isn't.
      sheet.style.translate = ''
      sheet.style.height = `${start.height - (browse ? pulled : pulled * 0.25)}px`
    } else if (browse && folded) {
      sheet.style.height = ''
      sheet.style.translate = `0 ${pulled * GRUDGING}px`
    } else {
      // Down: a card shrinks towards the panel it came from, keeping its top in view, rather than leaving the screen.
      sheet.style.translate = ''
      const room = Math.max(0, start.height - CARD_FLOOR)
      sheet.style.height = `${start.height - (pulled <= room ? pulled : room + (pulled - room) * GRUDGING)}px`
    }
  })
  const end = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return
    const pulled = event.clientY - start.y
    start = null
    if (!dragging) return
    dragging = false
    dragged = true
    const speed = last.speed
    const folded = document.body.classList.contains('folded')
    if (event.type === 'pointercancel') return settle()
    if (mode() === 'browse') {
      const up = -pulled > PULL || speed < -FLICK
      const down = pulled > PULL || speed > FLICK
      if (up && (!folded ? -pulled > OPEN_FULL || speed < -FLICK : -pulled > 3 * OPEN_FULL)) return openFull()
      if (up && folded) {
        sheet.style.height = ''
        return fold(false)
      }
      if (down && !folded) {
        // Shrinks on from where the finger left it.
        fold(true)
        sheet.style.height = sheet.style.translate = ''
        return
      }
      return settle()
    }
    const close = sheet.querySelector<HTMLElement>(`[data-mode-of="${mode()}"] .x`)
    if (close && (pulled > CLOSE || (pulled > PULL && speed > FLICK))) {
      // The panel grows or shrinks from where the finger left it to what it holds next. The pull
      // stops its own taps from counting, but not this one.
      dragged = false
      close.click()
      dragged = true
      sheet.style.height = sheet.style.translate = ''
      return
    }
    settle()
  }
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
  // A pull that ends over a button is not a press of it.
  sheet.addEventListener(
    'click',
    (event) => {
      if (!dragged) return
      dragged = false
      event.stopPropagation()
      event.preventDefault()
    },
    { capture: true },
  )

  for (const dialog of document.querySelectorAll('dialog')) slideable(dialog)
}

/** Bigger panels slide up to open, slide down to close, and follow a finger pulling them down by the top. */
function slideable(dialog: HTMLDialogElement) {
  const close = dialog.close.bind(dialog)
  const showModal = dialog.showModal.bind(dialog)
  let leaving: Animation | null = null
  /**
   * How far it goes down before it is gone: to the top of the panel along the bottom, which it
   * settles into, as Apple's do. A panel that is no taller than that one slides off the screen.
   */
  const travel = () => {
    const room = byId('sheet').getBoundingClientRect().top - dialog.getBoundingClientRect().top
    return room > 60 ? room : null
  }
  const out = (from = '0 0', value?: string) => {
    if (!dialog.open || leaving) return
    if (still()) return close(value)
    dialog.getAnimations().forEach((animation) => animation.cancel())
    const to = travel()
    leaving = to === null
      ? dialog.animate([{ translate: from }, { translate: '0 100%' }], { duration: 220, easing: 'cubic-bezier(0.4, 0, 1, 1)' })
      : dialog.animate([{ translate: from, opacity: 1 }, { opacity: 1, offset: 0.6 }, { translate: `0 ${to}px`, opacity: 0 }], { duration: 260, easing: 'cubic-bezier(0.3, 0, 0.3, 1)' })
    try {
      dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, pseudoElement: '::backdrop' })
    } catch {
      // Older browsers can't fade the shade behind; it goes at the end instead.
    }
    leaving.onfinish = () => {
      leaving = null
      close(value)
    }
  }
  dialog.close = (value?: string) => out(undefined, value)
  dialog.showModal = () => {
    // Asked back while it was leaving: it stays.
    if (leaving) {
      leaving.cancel()
      leaving = null
      dialog.getAnimations().forEach((animation) => animation.cancel())
    }
    if (dialog.open) return
    showModal()
    // However far down it was left the last time, a page opens at its top.
    dialog.scrollTop = 0
  }
  // Escape, and the ✕ buttons that close it without code.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault()
    dialog.close()
  })
  for (const form of dialog.querySelectorAll<HTMLFormElement>('form[method="dialog"]')) {
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      dialog.close()
    })
  }

  // A tap beside a panel closes it. Its own padding counts as the panel.
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close()
  })

  let start: { y: number; id: number; room: number } | null = null
  let dragging = false
  let last = { y: 0, time: 0, speed: 0 }
  dialog.addEventListener('pointerdown', (event) => {
    const target = event.target as Element
    // Only by the top: further down, a finger is scrolling the list.
    if (event.clientY - dialog.getBoundingClientRect().top > 64 || target.closest('input, .x')) return
    start = { y: event.clientY, id: event.pointerId, room: travel() ?? Infinity }
    last = { y: event.clientY, time: event.timeStamp, speed: 0 }
  })
  addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return
    const pulled = event.clientY - start.y
    if (!dragging && pulled < SLOP) return
    if (!dragging) {
      dragging = true
      dialog.setPointerCapture(event.pointerId)
    }
    last = { y: event.clientY, time: event.timeStamp, speed: (event.clientY - last.y) / Math.max(1, event.timeStamp - last.time) }
    const { room } = start
    const down = Math.max(0, pulled)
    dialog.style.translate = `0 ${down <= room ? down : room + (down - room) * GRUDGING}px`
  })
  const end = (event: PointerEvent) => {
    if (!start || event.pointerId !== start.id) return
    const pulled = event.clientY - start.y
    start = null
    if (!dragging) return
    dragging = false
    const moved = dialog.style.translate
    dialog.style.translate = ''
    if (event.type !== 'pointercancel' && (pulled > CLOSE || (pulled > PULL && last.speed > FLICK))) return out(moved)
    if (!still()) dialog.animate([{ translate: moved }, { translate: '0 0' }], { duration: MOVE, easing: EASE })
  }
  addEventListener('pointerup', end)
  addEventListener('pointercancel', end)
}
