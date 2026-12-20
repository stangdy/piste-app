import type { LatLon } from './types.ts'

export interface LinkedPin {
  resort: string
  name: string | null
  at: LatLon
}

const LONGEST_NAME = 30

/** Tidies a name someone typed, or one that came in a link. Null if nothing is left. */
export const tidyName = (name: string): string | null =>
  [...name.replace(/[\p{C}\s]+/gu, ' ').trim()].slice(0, LONGEST_NAME).join('').trim() || null

/**
 * The part of a web address after the #, which browsers never send to a server:
 * where a pin is stays between the people sharing it.
 */
export function pinHash({ resort, name, at }: LinkedPin): string {
  const parts = [`pin=${at.lat.toFixed(5)},${at.lon.toFixed(5)}`, `resort=${encodeURIComponent(resort)}`]
  if (name) parts.push(`name=${encodeURIComponent(name)}`)
  return `#${parts.join('&')}`
}

const decode = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return ''
  }
}

/** Reads a pin from a link, or from a message with one in it. Links come from other people, so nothing in them is trusted. */
export function readPin(text: string): LinkedPin | null {
  const hash = /#(\S*)/.exec(text)?.[1]
  if (!hash) return null
  const parts = new Map(hash.split('&').map((part) => [part.split('=')[0]!, decode(part.slice(part.indexOf('=') + 1))]))
  const at = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(parts.get('pin') ?? '')
  const resort = parts.get('resort')
  if (!at || !resort) return null
  const [lat, lon] = [Number(at[1]), Number(at[2])]
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { resort, name: tidyName(parts.get('name') ?? ''), at: { lat, lon } }
}
