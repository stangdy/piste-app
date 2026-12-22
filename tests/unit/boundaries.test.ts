import { globSync, readFileSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'

// App code must reach the device through app/platform/, never directly.
const DEVICE_API =
  /['"]@capacitor|\bnavigator\b|\bDevice(Orientation|Motion)Event\b|['"]deviceorientation|\b(indexedDB|localStorage|sessionStorage)\b|\bshow(Open|Save)FilePicker\b|type=["']file["']|\.type\s*=\s*["']file["']/

const appFiles = globSync('app/**/*.{ts,html}').filter((path) => !path.startsWith('app/platform/'))

it('recognises device API use', () => {
  for (const code of ["from '@capacitor/geolocation'", 'navigator.geolocation', 'window.localStorage', "addEventListener('deviceorientationabsolute'", '<input type="file">']) {
    expect(code).toMatch(DEVICE_API)
  }
})

it('uses device APIs only inside app/platform/', () => {
  expect(appFiles).toContain('app/main.ts')
  expect(appFiles.filter((path) => DEVICE_API.test(readFileSync(path, 'utf8')))).toEqual([])
})

it('names no resort in code', () => {
  const ids = readdirSync('resorts', { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  expect(ids.length).toBeGreaterThan(0)
  const resort = new RegExp(ids.map((id) => id.replaceAll('-', '[-\\s]?')).join('|'), 'i')
  const code = globSync('{app,core,pipeline}/**/*.{ts,html}')
  expect(code.filter((path) => resort.test(readFileSync(path, 'utf8')))).toEqual([])
})
