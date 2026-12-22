import { Capacitor } from '@capacitor/core'
import type { Platform } from './types'
import { createWebPlatform } from './web'

/** The platform the app is running on: the installed iPhone app, or a web browser. */
export async function createPlatform(): Promise<Platform> {
  if (!Capacitor.isNativePlatform()) return createWebPlatform()
  // Only the installed app needs this part.
  const { createNativePlatform } = await import('./native')
  return createNativePlatform()
}
