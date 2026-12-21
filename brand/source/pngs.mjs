// Renders logo.svg and icon.svg to full-size PNGs. Run from the brand folder: node source/pngs.mjs
import { readFileSync } from 'node:fs'
import { chromium } from '../../node_modules/@playwright/test/index.mjs'
const here = new URL('..', import.meta.url).pathname, b = await chromium.launch()
const still = async (file, w, h, out, bg = 'transparent', round = 0) => {
  const svg = readFileSync(here + file, 'utf8').replace('<svg ', `<svg width="${w}" height="${h}" `)
  const p = await b.newPage({ viewport: { width: w, height: h } })
  await p.setContent(`<body style="margin:0;background:${bg}"><div style="width:${w}px;height:${h}px;border-radius:${round}px;overflow:hidden">${svg}</div></body>`)
  await p.screenshot({ path: here + out, omitBackground: bg === 'transparent' }); await p.close()
}
await still('icon.svg', 1024, 1024, 'icon-1024.png', '#fff')
await still('icon.svg', 1024, 1024, 'icon-rounded-preview.png', 'transparent', 230)
await still('logo.svg', 4576, 1264, 'logo.png')
await still('logo.svg', 4576, 1264, 'logo-on-white.png', '#fff')
await b.close()
