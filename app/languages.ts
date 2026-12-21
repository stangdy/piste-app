import { byId } from './dom.ts'
import { language, LANGUAGES, type Language, t } from './i18n.ts'
import type { Saved } from './saved.ts'

/** Language buttons, each named in its own language, with the current one marked. */
export function languageButtons(current: Language, onChoose: (chosen: Language) => void): HTMLElement[] {
  return (Object.entries(LANGUAGES) as [Language, string][]).map(([code, name]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'setup-card'
    button.lang = code
    button.setAttribute('aria-pressed', String(code === current))
    const words = document.createElement('span')
    const title = document.createElement('b')
    title.textContent = name
    words.append(title)
    button.append(words)
    button.addEventListener('click', () => onChoose(code))
    return button
  })
}

/** Menu → Language: choosing another starts the app afresh in it. */
export function setUpLanguages(saved: Saved<Language>) {
  const dialog = byId('languages') as HTMLDialogElement
  byId('switch-language').addEventListener('click', () => {
    ;(byId('about') as HTMLDialogElement).close()
    byId('language-list').replaceChildren(
      ...languageButtons(language(), async (chosen) => {
        if (chosen === language()) return dialog.close()
        await saved.set(chosen)
        location.reload()
      }),
    )
    dialog.showModal()
  })
  // Shows which language it is in, in that language, so anyone can find their way back.
  byId('switch-language').textContent = `${t('Language')} · ${LANGUAGES[language()]}`
}
