import { registerSW } from 'virtual:pwa-register'
import { t } from './i18n.ts'
import { byId } from './dom'

/**
 * Stores the app for offline use and offers new versions when they arrive.
 * An installed app already has its files, and gets new versions from the app store.
 */
export function setUpOffline(installed: boolean): void {
  const status = byId('offline-ready')
  const button = byId('update')
  const ready = () => (status.textContent = t('Ready for offline use'))
  const failed = () => (status.textContent = t('Offline use is not available'))
  if (installed) return void ready()

  const update = registerSW({
    immediate: true,
    onOfflineReady: ready,
    onNeedRefresh: () => (button.hidden = false),
    onRegisterError: failed,
    onRegisteredSW(_url, registration) {
      if (!registration) failed()
      else if (registration.active) ready()
    },
  })
  button.addEventListener('click', () => void update())
}
