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

/** How much of the map is covered at the top and bottom of the screen, in pixels. */
export const freeSpace = () => ({
  top: byId('inset').getBoundingClientRect().bottom,
  bottom: innerHeight - byId('controls').getBoundingClientRect().top,
})
