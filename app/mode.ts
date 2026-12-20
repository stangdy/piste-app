/** What the screen is for right now. The stylesheet shows and hides controls to suit. */
export type Mode =
  /** Looking around. */
  | 'browse'
  /** Moving the map under a fixed pin. */
  | 'aim'
  /** Looking at a pin. */
  | 'pin'
  /** Looking at a route before setting off. */
  | 'preview'
  /** On the way, or just arrived. */
  | 'navigate'

export const mode = () => document.body.dataset['mode'] as Mode
export const setMode = (next: Mode) => void (document.body.dataset['mode'] = next)
