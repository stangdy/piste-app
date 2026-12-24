import { byId } from './dom.ts'

/**
 * The way back to the menu, on the pages opened from it. They can be opened from elsewhere too, as friends by a
 * link: then there is no menu to go back to, and no arrow. SOS has none on purpose: nothing there but help.
 */
export function setUpBack(): void {
  const menu = byId('about') as HTMLDialogElement
  let fromMenu = false
  document.addEventListener('click', (event) => (fromMenu = menu.contains(event.target as Node)), true)
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-back="menu"]')) {
    const page = button.closest('dialog')!
    const showModal = page.showModal.bind(page)
    page.showModal = () => {
      button.hidden = !fromMenu
      showModal()
    }
    button.addEventListener('click', () => {
      page.close()
      menu.showModal()
    })
  }
}
