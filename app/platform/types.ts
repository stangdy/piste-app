import type { Card, Piece, Stop as ColourStop } from '../../core/card.ts'
import type { PdfPart } from '../../core/resort.ts'
import type { Fix } from '../../core/types'

export type Failure = 'unsupported' | 'denied' | 'failed'
export type Result<T = void, R = Failure> = { ok: true; value: T } | { ok: false; reason: R }
export type Stop = () => void

export interface PickedFile {
  name: string
  data: Blob
}

/** One line in the search sheet: a place, a shortcut, a pin or a friend. Words already in their language. */
export interface SheetRow {
  id: string
  title: string
  detail?: string
  /** The round badge's colour, and what is on it: an SF Symbol's name, or a letter. */
  colour: string
  symbol?: string
  letter?: string
  /** Can be swiped away, as saved pins can. */
  removable?: boolean
}

export interface SheetSection {
  title: string
  rows: SheetRow[]
  /** Rows kept back until they are asked for, below a line that shows them and puts them away again. */
  more?: { show: string; hide: string; rows: SheetRow[] }
}

/** What happens in the phone's own panel: a press, a switch or slider moved, or the panel moved. */
/** The buttons that float on the map, for the phone to draw as its own. */
export interface Controls {
  /** Down the right, in a stack, top to bottom. */
  buttons: { id: string; label: string; symbol?: string; text?: string; on: boolean }[]
  /** The compass: which way north is on screen, in degrees clockwise. */
  compass?: { id: string; label: string; north: number; on: boolean }
  /** Where they sit: from the top of the screen, or this far above the panel. Points. */
  top?: number
  abovePanel?: number
  /** From the right of the screen. Points. */
  right: number
  big: boolean
  hidden: boolean
}

/** Where they are, for the phone to draw over the map: a capsule that opens the run or lift. */
export interface Place {
  /** The page's button, and the one that puts it away. */
  id: string
  close: { id: string; label: string }
  words: Piece[]
  /** From the top and the right of the screen, at the least. Points. */
  top: number
  right: number
  big: boolean
  hidden: boolean
}

/** Who made the map, for the phone to draw just above the panel, moving with it. */
export interface Credit {
  text: string
  /** In full, for a screen reader. */
  label: string
  hidden: boolean
}

/** Short messages over the map, for the phone to draw as its own, one under another. */
export interface Notices {
  items: {
    id: string
    text: string
    /** An SF Symbol. */
    symbol: string
    tone?: 'warning'
    /** Buttons beside the words, by the page's button ids. */
    actions?: { id: string; label: string }[]
    /** The page's close button, if it has one. */
    close?: { id: string; label: string }
    /** A slider under the words, by the page's input id; its track coloured in bands, if given. */
    slider?: { id: string; label: string; min: number; max: number; step: number; value: number; track?: ColourStop[] }
  }[]
  /** From the top of the screen. Points. */
  top: number
  /** From the right of the screen, clear of the buttons there. Points. */
  right: number
  hidden: boolean
}

/** The next turn, along the top while on the way, for the phone to draw as its own. */
export interface Banner {
  id: string
  way: string
  far: string
  now: Piece[]
  next: Piece[]
  /** The steps after this one, for a list pulled down from the banner. */
  steps: { way: string; far: string; now: Piece[] }[]
  hidden: boolean
  big: boolean
}

export type CardEvent =
  | { type: 'tap'; id: string }
  | { type: 'change'; id: string; value: number }
  | { type: 'input'; id: string; value: string }
  | { type: 'top'; top: number }
  /** The sheet over the panel was swiped away. */
  | { type: 'dismissed' }

/** Everything the search sheet shows. Rows are found by `searchable` titles as they type. */
export interface SearchSheet {
  placeholder: string
  cancel: string
  remove: string
  nothing: string
  caution: string
  nearbyTitle: string
  nearby: SheetRow[]
  sections: SheetSection[]
  searchable: SheetRow[]
  /** At most this many found. */
  most: number
  /** Whether to begin with the keyboard up. */
  typing: boolean
}

export interface SheetListener {
  pick(id: string): void
  remove(id: string): void
  /** A pin link they pasted. */
  paste(text: string): void
  closed(): void
}

/** The next turn, at a glance, while navigating. All in words already, in their language. */
export interface Glance {
  destination: string
  way: 'straight' | 'left' | 'right' | 'lift' | 'arrived'
  /** Such as "In 120 m". */
  far: string
  /** Such as "Left onto Plan Bois". */
  now: string
  /** Such as "Then Grand Plan". */
  next: string
  /** When they'll arrive, by the resort's clocks. */
  arrival: string
  minutes: number
}

/**
 * Everything the app may ask of the device. Each platform supplies one
 * implementation; a feature it lacks reports 'unsupported' and never throws.
 */
export interface Platform {
  connectivity: {
    /** Calls back with the current state at once, then on every change. */
    watch(onChange: (online: boolean) => void): Stop
  }
  location: {
    /** Asks for permission now, by taking one reading, so the app can use it later without asking. */
    requestPermission(): Promise<Result>
    watch(onFix: (fix: Fix) => void, onError: (reason: Failure) => void): Stop
    /**
     * Only where the app can keep running out of sight, as in the iPhone app: keeps reporting
     * with the screen locked or another app open, after moving at least this far. Asks to use
     * location all the time, and the phone shows that it is in use.
     */
    watchAlways?(metres: number, onFix: (fix: Fix) => void, onError: (reason: Failure) => void): Stop
    /**
     * Only where the app can keep running out of sight: keeps reporting with the screen locked,
     * as long as it started on screen, without asking for more permission. The phone shows it is in use.
     */
    watchOnTheWay?(onFix: (fix: Fix) => void, onError: (reason: Failure) => void): Stop
  }
  /** Only in the iPhone app: the phone's own sliding panel, which shows the cards along the bottom (app/native-cards.ts). */
  cards?: {
    show(card: Card): void
    /** Out of the way, while a panel on the page is open. */
    hide(): void
    /** A sheet over the panel, for a menu, drawn the same way as a card. A different card replaces the one up. */
    present(card: Card): void
    /** `fade`: it dissolves into what is under it, when what was chosen in it shows on the panel. */
    dismiss(fade?: boolean): void
    /** The buttons floating on the map, drawn by the phone. */
    controls(state: Controls): void
    banner(state: Banner): void
    notices(state: Notices): void
    place(state: Place): void
    credit(state: Credit): void
    /** The opening: playing while the page starts, and lifted away once `ready`. */
    opening(ready: boolean): void
    listen(listener: (event: CardEvent) => void): void
  }
  /** Only in the iPhone app: the phone's own sliding sheet for "Where to?". */
  searchSheet?: {
    open(content: SearchSheet, listener: SheetListener): void
    /** What it would show, ahead of time, so the panel pulled up can turn into it on the way. */
    prepare(content: SearchSheet): void
    /** Something in the way of where they chose, and perhaps a way round it, shown at the top. */
    trouble(text: string | null, anyway: SheetRow | null): void
    close(): void
  }
  /** Only where the phone can show it, as on iPhones: the next turn on the lock screen and in the Dynamic Island. */
  glance?: {
    show(state: Glance): void
    end(): void
  }
  /** Only where the phone has a barometer the app can read, as in the iPhone app: metres climbed since it started. */
  altimeter?: {
    /** Asks to use it. Call from a tap, as part of set-up: reading it never asks by itself. */
    requestPermission(): Promise<Result>
    watch(onClimb: (metres: number) => void): Stop
  }
  compass: {
    /** Call from a tap: iOS only asks for permission in response to one. */
    requestPermission(): Promise<Result>
    watch(onHeading: (degrees: number) => void, onError: (reason: Failure) => void): Stop
  }
  files: {
    pick(accept: string): Promise<Result<PickedFile>>
    save(file: PickedFile): Promise<Result>
  }
  /** Only in the iPhone app: fetches a PDF, from servers that turn web pages away too, and draws part of a page. */
  pdf?: {
    draw(url: string, part: PdfPart): Promise<Blob>
  }
  share: {
    /** Opens the device's share sheet. Closing it without sharing is not a failure. */
    url(title: string, url: string): Promise<Result>
    /** Puts text where it can be pasted elsewhere. Call from a tap. */
    copy(text: string): Promise<Result>
  }
  storage: {
    get(key: string): Promise<Result<Blob | null>>
    set(key: string, value: Blob): Promise<Result>
    remove(key: string): Promise<Result>
  }
  /** Map tiles kept on the device until removed. On the web, the service worker serves them offline. */
  offlineMaps: {
    /** Which of these addresses are not stored yet. */
    missing(urls: string[]): Promise<Result<string[]>>
    save(url: string, signal: AbortSignal): Promise<Result<void, Failure | 'full'>>
    /** Removes stored maps that are not in this list. */
    keepOnly(urls: string[]): Promise<Result>
    /** Asks the device not to clear stored maps when it runs short of space. */
    protect(): Promise<Result>
    /**
     * Only where no service worker can serve stored maps, as in the iPhone app: the
     * address scheme the device itself answers tiles on, stored copy first, in place of https.
     */
    tileScheme?: string
  }
  device: {
    /** The languages the person reads, most wanted first, as tags like "fr-FR". */
    languages(): readonly string[]
    /** Whether it says it has little memory, and so is likely to be slow. Many devices don't say. */
    modest(): boolean
    /** Whether the app's own files came installed, as from an app store, so need no service worker. */
    installed(): boolean
    /** What kind of device and system it says it is, for a report of a problem. */
    describe(): Promise<string>
    /** Only in the iPhone app: a picture of the map on screen, without any sheet over it, as a `data:` address. */
    picture?(): Promise<string | null>
  }
  /** Asks a yes-or-no question, as the phone's own alert; true for yes. */
  ask(question: { title: string; message: string; yes: string; no: string }): Promise<boolean>
  /** A feel in the hand: a light tap, a turn coming up, something wrong, or arrived. Silent where the device can't. */
  feel(kind: 'tap' | 'turn' | 'warning' | 'arrived'): void
  keepAwake: {
    /** Keeps the screen on until the returned function is called, including after a trip to another app. */
    start(): Promise<Result<Stop>>
  }
}
