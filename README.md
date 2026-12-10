# Aafiya & Muhammad — animated wedding invitation

A mobile-first, single-page animated invitation (Vite + vanilla JS + GSAP 3).
It opens on the couple's A&M logo (`assets/am-logo.jpg`, tinted rose by the preprocessing script).
Six painted scenes are cut into layers, so the car drives, the postcard floats,
lanterns swing, foliage sways, and the date is revealed with a gold-foil scratch card.
The last three pages (date, family, regards) scroll as one continuous sheet, with soft seams between them.
On desktop it shows as a centered 9:16 card over a blurred backdrop.

## Run it

Needs Node 18+.

```powershell
npm install
npm run dev
```

Open http://localhost:5173 (use your phone on the same Wi-Fi via the "Network" URL Vite prints).

> The folder name contains `&`, which breaks the usual `npx`/`.cmd` shims on Windows,
> so the npm scripts call Vite through `node node_modules/vite/bin/vite.js`. Use `npm run …` and it just works.

| Command | What it does |
| --- | --- |
| `npm run dev` | dev server with hot reload |
| `npm run build` | production build into `dist/` (~4.5 MB, all relative paths) |
| `npm run preview` | serves `dist/` at http://localhost:4173 to check the build |
| `npm run verify` | Playwright screenshots (390×844, 430×932, 360×800, 1440×900), full tap/swipe/scratch flow, 4× CPU-throttle perf. Pass a URL to test another server: `node scripts/verify.mjs http://localhost:4173/` |
| `npm run assets` | re-runs the image preprocessing (only needed if you replace a painting, see below) |

The first time you run `verify`, install the browser with `node node_modules/playwright/cli.js install chromium`.
Screenshots go to `verify/<viewport>/`, and the results go to `verify/report.json`.

## Change the maps link

Edit **`src/config.js`**, and set `mapsUrl`. A Google Maps share link (`https://maps.app.goo.gl/…`) for the exact pin is best.
It opens in a new tab when guests tap the venue after scratching the date.

## Change the music

Replace **`public/audio/music.mp3`** with your track, keeping the same name, or point `musicUrl` in `src/config.js` at a new file in `public/audio/`.
`musicVolume`, `musicFadeIn` and `loopCrossfade` live in the same file.
Music starts only after the guest taps "Tap to open", because browsers block autoplay until a tap. It loops seamlessly, pauses when the tab is hidden, and the speaker button mutes it.

Other knobs in `src/config.js` are the petal counts and the scratch threshold and brush size.

## Deploy

The build is a plain static folder, so any static host works.

**Netlify**: drag the `dist/` folder onto https://app.netlify.com/drop. Or connect the repo with
build command `npm run build` and publish directory `dist`.

**Vercel**: `npx vercel` in the project, or import the repo in the dashboard (framework preset "Vite",
build `npm run build`, output `dist`).

**GitHub Pages or any sub-folder**: works as-is, because `base: './'` makes all asset paths relative.

**Live site**: https://aafiya-muhammad.vercel.app. The Vercel project is connected to the GitHub repo, so every push to `main` redeploys automatically.

**Link previews (WhatsApp, iMessage)**: `og:image` and `og:url` in `index.html` point at the live address.
If you move to a custom domain, update those two tags.

## Replacing a painting (advanced)

The originals live in `assets/` (`01-envelope-road.jpg` … `06-regards.jpg`, plus `am-logo.jpg`).
`scripts/preprocess.py` cuts out the moving parts with rembg, paints clean backgrounds behind them with LaMa,
builds the sway masks, and writes `public/img/*.webp` plus `src/generated/meta.json` (every coordinate the page uses).
Several coordinates in that script were measured by hand for these exact paintings (the postcard corners,
the car box and the lantern pivots), so a different painting means re-measuring those.

```powershell
python -m venv .venv
.venv\Scripts\pip install torch --index-url https://download.pytorch.org/whl/cpu
.venv\Scripts\pip install -r scripts/requirements.txt
.venv\Scripts\python scripts/preprocess.py
```

Add `--fresh` to ignore the cache in `.work/`. The rembg and LaMa models download on first run (~350 MB).

## Project layout

```
src/main.js        scenes, transitions, input, state machine
src/stage.js       cover/contain fit + text safe-areas
src/sway.js        WebGL foliage sway + lantern glows
src/petals.js      canvas petal particles
src/scratch.js     gold-foil scratch card
src/audio.js       Web Audio music loop
src/config.js      maps link, music, tunables
public/img         generated plates / cutouts / masks
scripts/           preprocessing, favicon render, Playwright verification
```

Accessibility: every hotspot is a real button or link, and you can reach and press them with the keyboard (Tab, Enter, arrow keys or Page Up/Down to change scenes).
With `prefers-reduced-motion`, scene changes become simple crossfades with no camera moves, and the swaying lanterns, bobbing car and floating postcard hold still.
Sway is turned down to 40% and petals to 30%.
