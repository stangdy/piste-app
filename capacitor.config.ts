import type { CapacitorConfig } from '@capacitor/cli'

/** The iPhone app: the same web app, built into dist/ and wrapped by Capacitor. */
const config: CapacitorConfig = {
  appId: 'com.mapiste.app',
  appName: 'Ma Piste',
  webDir: 'dist',
  ios: {
    // The map runs edge to edge; the app's own layout keeps clear of the notch.
    contentInset: 'never',
    backgroundColor: '#5aa0e6',
  },
}

export default config
