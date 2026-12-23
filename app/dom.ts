export function byId(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing element #${id}`)
  return element
}

/** Where a link sent to someone else should point: the website, never the app's own pages. */
export const sharedLink = (hash: string) => new URL(hash, import.meta.env['VITE_SITE'] ?? location.href).href

export function makeButton(className: string, ...content: (string | Node)[]): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  button.append(...content)
  return button
}

/** The map's credit stands just above the panel. Pixels. */
const CREDIT = 24

/** Where the phone's own panel begins, from the top of the screen, where the cards are shown in one. Pixels. */
let panelTop: number | null = null
export const setPanelTop = (top: number) => void (panelTop = top)

/**
 * While the phone's own panel is about to change to another card, and so another height, where its top
 * will be: the map is framed for that at once, in one move, rather than for the old card and again after.
 */
let coming: () => number | null = () => null
export const setPanelComing = (where: () => number | null) => void (coming = where)

/** How much of the map is covered at the top and bottom of the screen, in pixels. */
export const freeSpace = () => ({
  top: Math.max(40, byId('top').getBoundingClientRect().bottom),
  bottom: innerHeight - (coming() ?? panelTop ?? byId('sheet').getBoundingClientRect().top) + CREDIT,
})
