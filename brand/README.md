# Ma Piste brand

- `icon.svg`: master icon, square (iPhone rounds the corners). `icon-1024.png` is the App Store size; `icon-rounded-preview.png` shows it as on a home screen.
- `logo.svg`: master logo. "PISTE" is Avenir Next Heavy, turned into outlines, so no font is needed. `logo.png` (transparent) and `logo-on-white.png` are 4576 × 1264.
- `opening.webm`: the opening animation at iPhone resolution (1170 × 2532, 60 frames a second). In the app the logo holds until everything has loaded; the video shows a 1.5 second wait. `opening-frames.png` shows it frame by frame.
- `source/`: the animation page and the scripts that make these files (`pngs.mjs` remakes the PNGs from the SVGs). The app's opening is in `app/index.html` (`#veil`) and `app/style.css`; its icon is `app/public/icon.svg`.
- Colours: navy #0b2545, mountain blue #2f5d8a, snow #cfe0f1 (white on the icon), run red #e03a3a, sky #5aa0e6 to #d4e7f9.
