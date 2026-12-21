import { writeFileSync } from "node:fs"
import { chromium } from '/Users/andy/Developer/piste-app/node_modules/@playwright/test/index.mjs'
const D=import.meta.dirname, names=['h0000','h0030','h0050','h0070','h0100','h0170','h0200'], b=await chromium.launch(), p=await b.newPage({viewport:{width:7*400+8*12,height:880}})
writeFileSync(D+"/strip.html",`<body style="margin:0;background:#888;display:flex;gap:12px;padding:12px">${names.map(n=>`<img src="file://${D}/${n}.jpg" style="width:400px">`).join('')}</body>`); await p.goto("file://"+D+"/strip.html")
await p.waitForTimeout(500); await p.screenshot({path:'/Users/andy/Developer/piste-app/brand/opening-frames.png'}); await b.close()
