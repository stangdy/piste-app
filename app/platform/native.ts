import { KeepAwake } from '@capacitor-community/keep-awake'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import type { BackgroundGeolocationPlugin, Location } from '@capacitor-community/background-geolocation'
import { Geolocation, type Position } from '@capacitor/geolocation'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { tileFileName } from '../../core/tiles'
import type { PdfPart } from '../../core/resort.ts'
import type { Fix } from '../../core/types'
import type { Card } from '../../core/card.ts'
import type { Banner, Controls, Credit, Failure, Notices, Place, Glance, Platform, SearchSheet, SheetListener, SheetRow, Stop } from './types'
import { createWebPlatform } from './web'

/** Saved maps live in the app's own files: not backed up, and never cleared by the phone for space. */
const KEPT = Directory.LibraryNoCloud
const MAPS = 'maps'

/** Files are written as text, in base 64. */
const toBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

/** Between the two knocks for a turn coming up. Milliseconds. */
const TURN_GAP = 180

/** The phone reports a negative number for anything it doesn't know. */
const known = (value: number | null | undefined) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)

const fixOf = ({ coords, timestamp }: Position): Fix => ({
  lat: coords.latitude,
  lon: coords.longitude,
  accuracy: coords.accuracy,
  altitude: coords.altitude ?? null,
  course: known(coords.heading),
  speed: known(coords.speed),
  time: timestamp,
})

/** Keeps location coming with the app out of sight. Its own code is all on the phone's side. */
const Background = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation')

/** The barometer: the app's own small plugin, in ios/App/App/AltimeterPlugin.swift. */
interface AltimeterPlugin {
  requestPermission(): Promise<{ granted: boolean }>
  start(): Promise<void>
  stop(): Promise<void>
  addListener(event: 'change', onChange: (reading: { metres: number }) => void): Promise<{ remove(): Promise<void> }>
}
const Altimeter = registerPlugin<AltimeterPlugin>('Altimeter')

/** The phone's own compass: the app's own small plugin, in ios/App/App/HeadingPlugin.swift. */
interface HeadingPlugin {
  available(): Promise<{ available: boolean }>
  start(): Promise<void>
  stop(): Promise<void>
  addListener(event: 'change', listener: (data: { degrees: number }) => void): Promise<PluginListenerHandle>
}
const Heading = registerPlugin<HeadingPlugin>('Heading')

/** Pictures from PDFs: the app's own small plugin, in ios/App/App/PdfPagePlugin.swift. */
const PdfPage = registerPlugin<{ draw(options: { url: string } & PdfPart): Promise<{ path: string }> }>('PdfPage')

/** Location that carries on with the app out of sight. */
function outOfSight(options: { requestPermissions: boolean; distanceFilter?: number }, onFix: (fix: Fix) => void, onError: (reason: Failure) => void): () => void {
  let stopped = false
  const id = Background.addWatcher(
    // Android shows this while it runs; iPhones show their own sign instead.
    { backgroundMessage: 'Ma Piste is using your location.', stale: false, ...options },
    (location, error) => {
      if (stopped) return
      if (location) onFix(fixFrom(location))
      else if (error) onError(error.code === 'NOT_AUTHORIZED' ? 'denied' : 'failed')
    },
  ).catch(() => {
    if (!stopped) onError('failed')
    return null
  })
  return () => {
    stopped = true
    void id.then((watcher) => {
      if (watcher) void Background.removeWatcher({ id: watcher })
    })
  }
}

/** The phone's own sliding sheet for "Where to?": the app's own small plugin, in ios/App/App/SearchSheetPlugin.swift. */
interface SearchSheetPlugin {
  open(content: SearchSheet): Promise<void>
  prepare(content: SearchSheet): Promise<void>
  trouble(options: { text: string | null; anyway: SheetRow | null }): Promise<void>
  close(): Promise<void>
  addListener(event: 'pick' | 'remove', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'paste', listener: (data: { text: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'closed', listener: () => void): Promise<PluginListenerHandle>
}
const Sheet = registerPlugin<SearchSheetPlugin>('SearchSheet')
/** Whoever opened the sheet last hears what happens in it. */
let sheetListener: SheetListener | null = null
void Sheet.addListener('pick', ({ id }) => sheetListener?.pick(id))
void Sheet.addListener('remove', ({ id }) => sheetListener?.remove(id))
void Sheet.addListener('paste', ({ text }) => sheetListener?.paste(text))
void Sheet.addListener('closed', () => sheetListener?.closed())

/** The phone's own sliding panel for the cards: the app's own small plugin, in ios/App/App/CardPanelPlugin.swift. */
interface CardPanelPlugin {
  show(card: Card): Promise<void>
  hide(): Promise<void>
  present(card: Card): Promise<void>
  dismiss(options?: { fade: boolean }): Promise<void>
  ask(question: { title: string; message: string; yes: string; no: string }): Promise<{ yes: boolean }>
  controls(state: Controls): Promise<void>
  banner(state: Banner): Promise<void>
  notices(state: Notices): Promise<void>
  place(state: Place): Promise<void>
  credit(state: Credit): Promise<void>
  addListener(event: 'input', listener: (data: { id: string; value: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'dismissed', listener: () => void): Promise<PluginListenerHandle>
  addListener(event: 'tap', listener: (data: { id: string }) => void): Promise<PluginListenerHandle>
  addListener(event: 'change', listener: (data: { id: string; value: number }) => void): Promise<PluginListenerHandle>
  addListener(event: 'top', listener: (data: { top: number }) => void): Promise<PluginListenerHandle>
  /** The phone's own share sheet. `shared` is false if it was closed without sharing. */
  share(options: { title: string; url: string }): Promise<{ shared: boolean }>
  copy(options: { text: string }): Promise<void>
  picture(): Promise<{ picture: string }>
  device(): Promise<{ model: string; system: string }>
  /** The phone's own opening (MainViewController.swift): shown if not already, and lifted away. */
  opening(): Promise<void>
  opened(): Promise<void>
}
const Panel = registerPlugin<CardPanelPlugin>('CardPanel')

/** The lock screen and Dynamic Island: the app's own small plugin, in ios/App/App/LiveActivityPlugin.swift. */
const LiveActivity = registerPlugin<{ show(state: Glance): Promise<void>; end(): Promise<void> }>('LiveActivity')

const fixFrom = (location: Location): Fix => ({
  lat: location.latitude,
  lon: location.longitude,
  accuracy: location.accuracy,
  altitude: location.altitude,
  course: known(location.bearing),
  speed: known(location.speed),
  time: location.time ?? Date.now(),
})

/**
 * The installed iPhone app: the web platform, with the phone's own location and
 * keep-awake, and stored maps served by the app as there is no service worker.
 */
export function createNativePlatform(win: Window = window): Platform {
  const web = createWebPlatform(win)
  /** Only maps from the web need storing: the app's own files, such as heights, came installed with it. */
  const fromWeb = (url: string) => {
    const address = new URL(url, win.location.href)
    return /^https?:$/.test(address.protocol) && address.origin !== win.location.origin
  }
  /** What the lock screen last showed, so it isn't sent again unchanged. */
  let lastGlance = ''

  /** Names of the stored tiles, read once and then kept up to date. */
  let names: Set<string> | null = null
  const storedNames = async () => {
    if (names) return names
    try {
      names = new Set((await Filesystem.readdir({ path: MAPS, directory: KEPT })).files.map((file) => file.name))
    } catch {
      // No folder yet: nothing stored.
      names = new Set()
    }
    return names
  }

  return {
    ...web,
    // The phone's own: the page's would need a tap on the page itself, and taps on the phone's panel aren't.
    share: {
      url: async (title, url) => {
        try {
          await Panel.share({ title, url })
          return { ok: true, value: undefined }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
      copy: async (text) => {
        try {
          await Panel.copy({ text })
          return { ok: true, value: undefined }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
    },
    location: {
      async requestPermission() {
        try {
          const status = await Geolocation.requestPermissions({ permissions: ['location'] })
          return status.location === 'denied' ? { ok: false, reason: 'denied' } : { ok: true, value: undefined }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
      watch(onFix, onError) {
        let stopped = false
        const id = Geolocation.watchPosition({ enableHighAccuracy: true }, (position, error) => {
          if (stopped) return
          if (position) onFix(fixOf(position))
          else onError(/denied|permission/i.test(String(error?.message ?? error)) ? 'denied' : 'failed')
        }).catch(() => {
          if (!stopped) onError('failed')
          return null
        })
        return () => {
          stopped = true
          void id.then((callbackId) => {
            if (callbackId) void Geolocation.clearWatch({ id: callbackId })
          })
        }
      },
      watchAlways: (metres, onFix, onError) => outOfSight({ requestPermissions: true, distanceFilter: metres }, onFix, onError),
      // Started on screen, iPhones carry on with only "while using" permission, showing a blue sign.
      watchOnTheWay: (onFix, onError) => outOfSight({ requestPermissions: false }, onFix, onError),
    },
    cards: {
      show(card) {
        void Panel.show(card).catch(() => {})
      },
      hide() {
        void Panel.hide().catch(() => {})
      },
      present(card) {
        void Panel.present(card).catch(() => {})
      },
      dismiss(fade = false) {
        void Panel.dismiss({ fade }).catch(() => {})
      },
      controls(state) {
        void Panel.controls(state).catch(() => {})
      },
      opening(ready) {
        void (ready ? Panel.opened() : Panel.opening()).catch(() => {})
      },
      credit(state) {
        void Panel.credit(state).catch(() => {})
      },
      place(state) {
        void Panel.place(state).catch(() => {})
      },
      notices(state) {
        void Panel.notices(state).catch(() => {})
      },
      banner(state) {
        void Panel.banner(state).catch(() => {})
      },
      listen(listener) {
        void Panel.addListener('tap', ({ id }) => listener({ type: 'tap', id }))
        void Panel.addListener('change', ({ id, value }) => listener({ type: 'change', id, value }))
        void Panel.addListener('top', ({ top }) => listener({ type: 'top', top }))
        void Panel.addListener('input', ({ id, value }) => listener({ type: 'input', id, value }))
        void Panel.addListener('dismissed', () => listener({ type: 'dismissed' }))
      },
    },
    searchSheet: {
      open(content, listener) {
        sheetListener = listener
        void Sheet.open(content).catch(() => {})
      },
      prepare(content) {
        void Sheet.prepare(content).catch(() => {})
      },
      trouble(text, anyway) {
        void Sheet.trouble({ text, anyway }).catch(() => {})
      },
      close() {
        void Sheet.close().catch(() => {})
      },
    },
    glance: {
      show(state) {
        const said = JSON.stringify(state)
        if (said === lastGlance) return
        lastGlance = said
        void LiveActivity.show(state).catch(() => {})
      },
      end() {
        lastGlance = ''
        void LiveActivity.end().catch(() => {})
      },
    },
    ask: async (question) => (await Panel.ask(question).catch(() => ({ yes: false }))).yes,

    feel(kind) {
      const done = () => {}
      if (kind === 'tap') void Haptics.impact({ style: ImpactStyle.Light }).catch(done)
      else if (kind === 'warning') void Haptics.notification({ type: NotificationType.Warning }).catch(done)
      else if (kind === 'arrived') void Haptics.notification({ type: NotificationType.Success }).catch(done)
      else {
        // Two firm knocks: easy to tell from anything else in a pocket.
        void Haptics.impact({ style: ImpactStyle.Heavy }).catch(done)
        setTimeout(() => void Haptics.impact({ style: ImpactStyle.Heavy }).catch(done), TURN_GAP)
      }
    },
    // The page's own compass needs a tap each time the app opens; the phone's is there from the start.
    compass: {
      async requestPermission() {
        const own = await Heading.available().catch(() => ({ available: false }))
        return own.available ? { ok: true, value: undefined } : web.compass.requestPermission()
      },
      watch(onHeading, onError) {
        let stopped = false
        let stopWeb: Stop | null = null
        const listening = Heading.addListener('change', ({ degrees }) => !stopped && onHeading(degrees))
        Heading.start().catch(() => {
          if (!stopped) stopWeb = web.compass.watch(onHeading, onError)
        })
        return () => {
          stopped = true
          stopWeb?.()
          void listening.then((listener) => listener.remove())
          void Heading.stop().catch(() => {})
        }
      },
    },
    altimeter: {
      async requestPermission() {
        try {
          return (await Altimeter.requestPermission()).granted ? { ok: true, value: undefined } : { ok: false, reason: 'denied' }
        } catch {
          return { ok: false, reason: 'unsupported' }
        }
      },
      watch(onClimb) {
        let stopped = false
        const listening = Altimeter.addListener('change', ({ metres }) => !stopped && onClimb(metres))
        // A phone without a barometer just never reports.
        void Altimeter.start().catch(() => {})
        return () => {
          stopped = true
          void listening.then((listener) => listener.remove())
          void Altimeter.stop().catch(() => {})
        }
      },
    },
    keepAwake: {
      async start() {
        try {
          await KeepAwake.keepAwake()
          // The phone keeps this through trips to other apps, so nothing to renew.
          return { ok: true, value: () => void KeepAwake.allowSleep() }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
    },
    pdf: {
      async draw(url, part) {
        const { path } = await PdfPage.draw({ url, ...part })
        return (await fetch(Capacitor.convertFileSrc(path))).blob()
      },
    },
    offlineMaps: {
      async missing(urls) {
        try {
          const stored = await storedNames()
          return { ok: true, value: urls.filter(fromWeb).filter((url) => !stored.has(tileFileName(url))) }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
      async save(url, signal) {
        if (!fromWeb(url)) return { ok: true, value: undefined }
        try {
          const response = await win.fetch(url, { signal, cache: 'no-store' })
          if (response.status !== 200) throw new Error(`${response.status} for ${url}`)
          const name = tileFileName(url)
          await Filesystem.writeFile({ path: `${MAPS}/${name}`, data: toBase64(await response.arrayBuffer()), directory: KEPT, recursive: true })
          names?.add(name)
          return { ok: true, value: undefined }
        } catch (error) {
          return { ok: false, reason: /space|full|quota/i.test(String(error)) ? 'full' : 'failed' }
        }
      },
      async keepOnly(urls) {
        try {
          const wanted = new Set(urls.map(tileFileName))
          const extra = [...(await storedNames())].filter((name) => !wanted.has(name))
          await Promise.all(extra.map((name) => Filesystem.deleteFile({ path: `${MAPS}/${name}`, directory: KEPT })))
          for (const name of extra) names?.delete(name)
          return { ok: true, value: undefined }
        } catch {
          return { ok: false, reason: 'failed' }
        }
      },
      // TileSchemeHandler.swift: the map's own workers fetch tiles from the app, with no trip through the page.
      tileScheme: 'mapiste-tile',
      // Kept in the app's own files, which the phone doesn't clear for space.
      protect: async () => ({ ok: true, value: undefined }),
    },
    device: {
      ...web.device,
      installed: () => true,
      describe: async () => {
        const phone = await Panel.device().catch(() => null)
        return `iPhone app, ${phone ? `${phone.model}, iOS ${phone.system}` : await web.device.describe()}`
      },
      picture: async () => (await Panel.picture().catch(() => null))?.picture ?? null,
    },
  }
}
