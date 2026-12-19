import { byId } from './dom'
import { setUpOffline } from './offline'
import { createWebPlatform } from './platform/web'

const platform = createWebPlatform()

byId('version').textContent = `Version ${__APP_VERSION__}`

platform.connectivity.watch((online) => {
  byId('connection').textContent = online ? 'Online' : 'Offline'
})

setUpOffline()
