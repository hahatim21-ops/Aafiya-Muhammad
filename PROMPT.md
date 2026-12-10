# Build: Aafiya & Muhammad — interactive wedding invitation website

Build a mobile-first, single-page animated wedding invitation website from the 5 illustrated images and the music track in `./assets/`. It should feel like a premium "storybook" digital invite: every scene change is a cinematic camera move, nothing ever overlaps or flickers, and it runs at a steady 60fps on a mid-range phone.

The reference is a viral Instagram invite reel (wearethestudionextdoor). I watched it frame by frame and this is its choreography, which we are recreating interactively:
1. A tilted postcard floats over a winding road while a decorated vintage car drives up the road and birds fly across the sky.
2. The inner stamp-edged card slides out of the postcard to the right, straightens, and grows to fill the screen while the postcard fades away.
3. Cut to the tree scene: the camera starts close on the lantern-filled canopy and tilts/pans down to reveal the whole garden.
4. The camera pushes into one of the hanging photo frames until the frame fills the screen, then the next page emerges out of the frame.
5. Event detail pages have petals falling and soft light flicker.

## Assets (in `./assets/`)

All coordinates below are in each image's own pixel space. They are my estimates, so open each image and verify or adjust them before using them.

| File | Size | Scene |
|---|---|---|
| `01-envelope-road.jpg` | 1080×1920 | Scene 1: postcard over the palace road with the car |
| `02-invitation-card.jpg` | 1449×2576 | Scene 2: stamp-edged invitation card (Bismillah, families, names) |
| `03-tree-garden.png` | 929×1693 | Scene 3: blossom tree with hanging frames and lanterns |
| `04-date-venue.jpg` | 1080×1920 | Scene 4: date, time and venue |
| `05-family-welcome.jpg` | 1080×1920 | Scene 5: "Awaiting to welcome you" family names |
| `music.mp3` | 40.5 s, 128 kbps | Background music |

All the text is baked into the images. Never re-typeset it, and never cover or distort any text except where the scratch layer below calls for it.

Key regions (approximate):
- **Image 1:** the postcard is a rotated quad, about TL(15,425), TR(940,232), BR(1068,748), BL(120,955). Car: (350,1455)–(765,1750). Hanging lanterns top-left: about (70,140)–(160,320) and (130,40)–(215,200). Street lamps on the left: (0,780)–(90,1440), plus smaller lamps along the road. Palace chandelier inside the main arch: about (680,990)–(780,1110).
- **Image 2:** the stamp-edged card is about (155,290)–(1290,2500). The postmark and stamp are top-right, at about (850,370)–(1240,700).
- **Image 3:** small empty hanging frames sit in a band at about y 790–960. There are roughly 9 of them, between x 25 and 760. Find each one exactly. The lanterns in the canopy are at about (85,165)–(120,300), (180,95)–(215,185), (255,495)–(290,570), (500,635)–(535,705), (580,395)–(610,470) and (630,395)–(665,470).
- **Image 4:** the date block ("20th December 2026") is about (215,730)–(840,985). "9:00 PM ONWARDS" is about (300,1050)–(760,1095). The venue "MINI TURF CLUB, MAHALAXMI RACECOURSE" is about (220,1140)–(835,1225). The two lanterns top-left are about (55,200)–(245,510).
- **Image 5:** the lanterns are bottom-left at about (25,1470)–(150,1720) and bottom-right at about (875,1600)–(1080,1830). The names text block is about (150,550)–(930,1400).

## Tech stack

- Vite + vanilla JS (or TypeScript) + GSAP 3 (all of GSAP's plugins are free now) for every timeline. Don't use React; this is one immersive page.
- Use a small WebGL layer (hand-rolled shader or PixiJS v8) only for the "flowers moving" displacement effect described below. Use Canvas 2D for the petals and the scratch card.
- Output a static build (`dist/`) that deploys to Netlify, Vercel or GitHub Pages with no server.

## Asset preprocessing (Python script in `/scripts`, run once, output to `/public/img`)

The car, the lanterns and the chandeliers are painted into the images. To animate them without any "ghost" duplicate showing underneath, do this:

1. **Cut out each moving element** (the car; each hanging lantern on images 1, 4 and 5; optionally the larger tree lanterns on image 3) as transparent PNG/WebP layers. Use `rembg` on a tight crop, then clean up the alpha by hand-tuning the threshold and feathering 1–2 px.
2. **Inpaint the background plate** where each element was, so the base image becomes a clean plate. Use LaMa via `pip install simple-lama-inpainting`, which gives much better results than `cv2.inpaint` on the road and the sky. Dilate the mask 8–12 px before inpainting. View the results and iterate until the clean plates look natural. The road under the car is the most important one.
3. **Create a grayscale "sway mask" per scene** marking the floral clusters: the corners, the bushes and the flower borders. White means a lot of wind movement and black means none. Text areas, faces of buildings and the scratch zone must be pure black. Feather the mask heavily. You can generate it from color/saturation thresholds on the pink and green regions, then paint out the text regions as rectangles.
4. Export every image as WebP (quality about 85) at full size, plus a 720-px-wide version. Preload the size that matches `devicePixelRatio × viewport`.
5. Image 3 is lower resolution. If `realesrgan-ncnn-vulkan` or a similar tool is easy to install, upscale it 2×. Otherwise use it as it is.

## Layout / stage system (important for "no overlaps")

- Each scene is a fixed design **stage** in its image's coordinate space, scaled to the viewport with "cover" logic. Every hotspot, layer, cutout and scratch canvas is positioned in stage coordinates, so they stay locked to the artwork on every screen size.
- Define a **text safe-area** per scene (for example, image 2's card x 155–1290). If cover-scaling would crop into it on very tall or narrow phones, switch to "contain" for that scene and fill the margins with a blurred, darkened copy of the same image.
- Use `100svh`/`100dvh`, and handle the iOS safe-area insets.
- On desktop or tablet, show a centered 9:16 phone-width stage (max height 100vh), with the current scene blurred and dimmed full-bleed behind it.
- Scenes are absolutely stacked layers controlled by a **scene state machine** (`intro → s1 → s2 → s3 → s4 → s5`). Only the current and next scene are visible during a transition, and the rest are `visibility:hidden`. Lock input while a transition runs, so a double tap or fast swipe can never start two transitions at once.
- Disable native page scroll and pull-to-refresh (`overscroll-behavior: none`, `touch-action` set per element). Interpret swipes, wheel and arrow keys yourself, with a threshold and debounce. Swipe down or wheel up goes back to the previous scene by reversing the same timeline.

## The flow

### Intro / loader
- A cream screen with the A&M monogram (draw it in SVG, in the gold/rose script style of the artwork) and a thin gold progress line while all assets preload.
- When everything has loaded, show "Tap to open" with a soft pulse. That first tap unlocks audio: fade the music in from 0 to 0.7 volume over 2 s, then loop it. Then fade into Scene 1.

### Scene 1: the road and the postcard (image 1)
- **Car moving forward:** the car cutout drives up the winding road toward the palace. Use a GSAP MotionPath along a hand-traced SVG path that follows the road's centerline. Scale it down with perspective (from 1.0 to about 0.25) as it nears the arch, with a gentle 1–2 px suspension bob and a soft glow on the tail lights. Near the arch it fades into the warm light. After a pause it rolls in again from the bottom edge, in a seamless loop of about 9–10 s. It must never pass over the postcard.
- The postcard floats with a slow levitation (±6 px, ±0.6° rotation, 4 s ease in and out). Above it, a small "Tap the postcard" hint chip with a glow ring.
- **Tap the postcard:** treat the postcard quad as its own layer, clipped from image 1 with a `clip-path` polygon, with a clean plate behind it. Timeline:
  1. It lifts (scale 1.04, deeper shadow) and rotates to 0°.
  2. The stamp-edged card (cropped from image 2) slides out of it to the right and up, like the reference.
  3. The postcard drops and fades.
  4. The card does a FLIP into its exact position and size within image 2 while image 2's background crossfades in.
  Total about 1.8 s. The handoff to the real image 2 must be pixel-aligned, so there is no jump.

### Scene 2: the invitation card (image 2)
- After it lands, run a soft light sweep (a gold sheen gradient) once across the card. Make the wax seal "press" once (scale 0.92 → 1).
- A "Scroll down" hint at the bottom: a small gold chevron that bobs, with a label.
- **Scroll or swipe up into Scene 3: a vertical "camera tilt down."** The card lifts up and out (translateY −110%, slight scale and blur). Scene 3 enters already zoomed to about 1.35× and anchored on the canopy and sky, then pans down and zooms out to the full composition over about 1.6 s with ease `power2.inOut`. This mirrors the reel and keeps one direction of travel (down) through the whole invite, so I chose vertical over slide-right.

### Scene 3: the tree (image 3)
- The frames are the call to action. Give each frame a subtle shimmer and a soft glow ring that pulses with a stagger. Make the hit areas at least 56×56 CSS px. Small frames get transparent padding around them, and the hit areas must not overlap each other. Show a "Tap a frame ✨" hint near the frame band.
- Optional, if it looks clean: the frames sway like a pendulum (±1.5°) from their string top. Only do this if you cut them out over a clean plate. Otherwise, skip the sway and keep the glow.
- The lanterns in the tree flicker: radial-gradient glow overlays with `mix-blend-mode: screen` and randomized opacity of 0.55–0.9. The fairy-light strings twinkle with tiny sparkle particles.
- **Tap any frame into Scene 4:**
  1. The camera zooms toward the center of the tapped frame, ending at about 6–8×, with ease `power3.in`.
  2. While it zooms, a cream-colored rect matching the frame grows to fill the screen.
  3. Scene 4 emerges from inside it as a FLIP, from the frame's rect to full screen, with ease `power3.out`.
  Total about 1.6 s. It should feel like flying into the frame.

### Scene 4: date and venue (image 4)
- **Scratch to reveal the date:** draw a canvas exactly over the date block, in stage coordinates, with rounded corners.
  - Paint it with a gold-foil texture (a noisy gradient with a sheen), the text "Scratch to reveal ✨" and a small hand/finger icon that animates a scratch gesture.
  - Scratch with pointer events (mouse and touch) using `destination-out` round strokes. Use a brush radius of about 26 css px and interpolate between pointer samples, so the stroke has no gaps.
  - Sample the cleared percentage every few strokes. At ≥ 50%, fade out the rest of the foil (0.5 s), then fire a small burst of gold sparkles and petals from the date. Give a haptic `navigator.vibrate(30)` where supported.
  - While the pointer is on the canvas, block swipe navigation so scratching never triggers a scene change.
- **Tap for location:** put a hotspot over the venue text. Show a small animated map-pin icon and a "Tap for location" micro-label under it (fade in after the date is revealed, or after 4 s). On tap, open `https://www.google.com/maps/search/?api=1&query=Mini+Turf+Club+Mahalaxmi+Racecourse+Mumbai` in a new tab. Keep this URL in `config.js` so it can be swapped for an exact pin.
- The two lanterns swing as cutouts on a clean plate: a pendulum rotation of ±3° around the top of the chain, 3.2 s ease `sine.inOut`, with the two out of phase, plus a glow flicker.
- A "Scroll down" hint. It's available right away, so scratching isn't required to continue.
- **Scroll or swipe into Scene 5:** a continuous vertical slide. Scene 4 moves up −100% and Scene 5 comes up from +100% in lockstep, so the silk drape at the bottom of image 4 flows into the drape at the top of image 5. Add slight parallax on the petal layer. 1.2 s, `power2.inOut`.

### Scene 5: family welcome (image 5)
- Reveal the names text block with a soft top-to-bottom mask wipe: an animated gradient mask over a copy of that text region, or simply a vertical clip reveal of a cream overlay that recedes. Use a gentle 1.8 s.
- The bottom lanterns swing and glow like those in Scene 4. The drape at the top sways slightly through the displacement mask.
- At the end, a small, tasteful "↺ Replay" button that returns to Scene 1 with a crossfade.

## Ambient effects (all scenes)

- **Falling petals:** one shared Canvas 2D particle layer above the art and below the UI.
  - Draw the petals procedurally as bezier petal shapes in blush, pink and cream, with subtle shading.
  - Each petal falls with sway (a sine drift), 3D-ish flip (scaleX oscillation) and rotation. Use 2–3 depth layers with different size, speed and blur.
  - Use about 28 petals on mobile and about 45 on desktop.
  - Spawn them from the top, and from the blossom branches where those exist.
  - Pause the layer when the tab is hidden.
- **Flowers moving:** a WebGL pass per scene renders the base image with UV displacement = low-frequency animated noise × the sway mask, at 1.5–3 px amplitude and a slow "breeze" period of about 5 s with occasional gusts. Text and the scratch area have a mask of 0, so they never wobble.
- **Chandeliers and lights:** flicker the palace chandelier and the street lamps in Scene 1 and the lanterns everywhere with glow overlays. Lanterns that are cut out also swing as described above.
- **Birds** (images 1 and 3): leave them as painted. Only add animated birds if they never overlap the baked-in ones.

## Audio

- Loop `music.mp3`. Use a Web Audio gain node to fade in and out and for a short crossfade at the loop point.
- A floating mute/unmute button (top-right, gold outline, respects the safe area) that persists across scenes.
- Pause the music on `visibilitychange` (hidden) and resume it on return.

## Polish and quality bar

- Animate only `transform` and `opacity` (plus the canvas/WebGL layers). Use `will-change` sparingly. Never animate layout properties.
- Use one consistent easing language: `power2/power3` for camera moves and `sine.inOut` for ambient loops.
- Respect `prefers-reduced-motion`: cut the particles by 70%, use crossfades instead of zooms, and keep the scratch and location features.
- Tap targets ≥ 44 px. Add `aria-label` and alt text, and make every hint keyboard-accessible (Enter/Space activates the postcard and the frames, and the arrow keys navigate).
- Set the meta/OG tags: title "Aafiya & Muhammad · 20 December 2026", an OG image cropped from image 1, `theme-color` matching the pink sky, and a favicon from the monogram.
- No console errors, no layout shift, no white flashes between scenes, and no element from one scene showing in another.
- Total page weight under about 6 MB, with the hero assets prioritized.

## Verification (do this before you say it's done)

1. Run the dev server and use Playwright to screenshot every scene and the mid-point of every transition. Do this at 390×844 (iPhone 14), 430×932, 360×800 (Android) and 1440×900 (desktop).
2. Inspect the screenshots:
   - No ghost duplicates of the car or the lanterns.
   - The hotspots line up exactly with the postcard, the frames, the date and the venue.
   - No text is cropped.
   - No overlaps.
3. Run a Playwright script that taps through the whole flow: tap to open → postcard → swipe up → tap a frame → scratch the date (simulate a drag pattern) → tap location (assert the maps URL opens in a popup) → swipe up → replay.
4. Record a performance trace on a 4× CPU-throttled run and fix anything that drops frames.
5. Run `npm run build` and confirm `dist/` works when served statically.
6. Write a short README covering how to run it, how to deploy it to Netlify or Vercel, and where to change the maps link and the music.
