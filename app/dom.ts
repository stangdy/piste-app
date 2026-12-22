export function byId(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`Missing element #${id}`)
  return element
}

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

/** How much of the map is covered at the top and bottom of the screen, in pixels. */
export const freeSpace = () => ({
  top: Math.max(40, byId('top').getBoundingClientRect().bottom),
  bottom: innerHeight - (panelTop ?? byId('sheet').getBoundingClientRect().top) + CREDIT,
})
