import { chromium } from '/Users/andy/Developer/piste-app/node_modules/@playwright/test/index.mjs'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const D=import.meta.dirname, OUT='/Users/andy/Developer/piste-app/brand', b=await chromium.launch()

// The logo, as laid out in the browser (letters spaced by their real widths).
let p=await b.newPage({viewport:{width:390,height:844}})
await p.goto('file://'+D+'/intro.html'); await p.waitForTimeout(300)
const logo=await p.evaluate(()=>{
  const s=document.getElementById('logo').cloneNode(true)
  s.removeAttribute('id'); s.removeAttribute('style'); s.querySelectorAll('[id]').forEach(e=>e.removeAttribute('id')); s.querySelectorAll('.l').forEach(e=>{e.removeAttribute('class')})
  s.setAttribute('xmlns','http://www.w3.org/2000/svg'); s.setAttribute('viewBox','10 4 590 166'); s.removeAttribute('width'); s.removeAttribute('height')
  return s.outerHTML.replace(/ style="[^"]*"/g, m => m.includes('font-family') ? m : '')
})
writeFileSync(OUT+'/logo.svg', logo)
const peaks=logo.slice(logo.indexOf('<polygon'), logo.indexOf('<g'))
// The icon: the peaks on sky blue, square (iPhone rounds the corners itself).
const icon=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa0e6"/><stop offset="1" stop-color="#d4e7f9"/></linearGradient></defs>
<rect width="1024" height="1024" fill="url(#sky)"/>
<g transform="translate(80.4 285.8) scale(2.6)">${peaks.replaceAll("#cfe0f1","#fff")}</g></svg>`
writeFileSync(OUT+'/icon.svg', icon)

const still=async (svg, w, h, file, bg='transparent', round=0) => {
  const q=await b.newPage({viewport:{width:w,height:h}})
  await q.setContent(`<body style="margin:0;background:${bg}"><div style="width:${w}px;height:${h}px;border-radius:${round}px;overflow:hidden">${svg.replace('<svg ','<svg width="'+w+'" height="'+h+'" ')}</div></body>`)
  await q.waitForTimeout(200); await q.screenshot({path:OUT+'/'+file, omitBackground:bg==='transparent'}); await q.close()
}
await still(icon,1024,1024,'icon-1024.png','#fff')
await still(icon,1024,1024,'icon-rounded-preview.png','transparent',230)
await still(logo,4720,1328,'logo.png')
await still(logo,4720,1328,'logo-on-white.png','#fff')

// The opening, frame by frame at 60 a second, 1170 × 2532 (iPhone resolution), made into a video.
p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:3})
await p.goto('file://'+D+'/intro.html'); await p.waitForTimeout(300)
await p.evaluate(()=>{ window.play(); window.ready(2800); document.getAnimations().forEach(a=>a.pause()) })
const frames=D+'/frames'; rmSync(frames,{recursive:true,force:true}); mkdirSync(frames)
const n=Math.round(3.6*60)
for (let i=0;i<n;i++) {
  await p.evaluate((t)=>document.getAnimations().forEach(a=>a.currentTime=t), i*1000/60)
  await p.screenshot({path:`${frames}/${String(i).padStart(4,'0')}.jpg`,type:'jpeg',quality:100})
}
await b.close()
const ff=process.env.HOME+'/Library/Caches/ms-playwright/ffmpeg-1013/ffmpeg-mac'
const r=spawnSync("sh",["-c",`cat ${frames}/*.jpg > ${D}/all.mjpeg && ${ff} -y -hide_banner -loglevel error -f image2pipe -framerate 60 -c:v mjpeg -i ${D}/all.mjpeg -c:v libvpx-vp9 -b:v 0 -crf 18 -deadline good -pix_fmt yuv420p ${OUT}/opening.webm && rm ${D}/all.mjpeg`],{stdio:"inherit"})
console.log('video', r.status)
