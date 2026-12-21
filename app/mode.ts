/** What the screen is for right now. The stylesheet shows and hides controls to suit. */
export type Mode =
  /** Looking around. */
  | 'browse'
  /** Moving the map under a fixed pin. */
  | 'aim'
  /** Reading about a run or lift. */
  | 'line'
  /** Looking at a pin. */
  | 'pin'
  /** Looking at a route before setting off. */
  | 'preview'
  /** On the way, or just arrived. */
  | 'navigate'

export const mode = () => document.body.dataset['mode'] as Mode
const listeners: ((next: Mode) => void)[] = []
export const onMode = (listener: (next: Mode) => void) => void listeners.push(listener)
/** Called with each change, to make it, so that it can be eased in. */
let wrap = (change: () => void) => change()
export const beforeMode = (wrapper: (change: () => void) => void) => void (wrap = wrapper)
export function setMode(next: Mode) {
  if (mode() !== next) wrap(() => void (document.body.dataset['mode'] = next))
  for (const listener of listeners) listener(next)
}
