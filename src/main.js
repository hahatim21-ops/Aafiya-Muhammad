import '@fontsource/great-vibes/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/500-italic.css';
import './style.css';

import gsap from 'gsap';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import meta from './generated/meta.json';
import { CONFIG } from './config.js';
import { computeFit, fitTransform, toVP, visibleRect } from './stage.js';
import { SwayLayer, makeBreeze } from './sway.js';
import { Petals } from './petals.js';
import { Scratch } from './scratch.js';
import { Music } from './audio.js';
import { monogramSVG } from './monogram.js';

gsap.registerPlugin(MotionPathPlugin);
gsap.defaults({ overwrite: 'auto' });

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const BASE = import.meta.env.BASE_URL;
const img = (f) => `${BASE}img/${f}`;
const $ = (s, r = document) => r.querySelector(s);
const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const place = (node, [x0, y0, x1, y1]) => {
  Object.assign(node.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
  return node;
};
const M = meta.scenes;

const root = document.documentElement;
root.classList.add('pre'); // petals fall over the intro screen until it is opened
const viewport = $('#viewport');
const scenesEl = $('#scenes');
const pcLayer = $('#postcardLayer');
const hud = $('#hud');
const music = new Music(BASE + CONFIG.musicUrl);

// ============================================================ scene definitions
const ALT = {
  s1: 'Illustrated invitation: a vintage car decorated with flowers drives up a winding road towards a palace at sunset. A postcard floats above it, addressed "Aafiya & Muhammad", with a stamp reading 20 December 2026.',
  s2: 'Bismillah ir-Rahman ir-Rahim. In the name of Allah, the Most Beneficial, the Most Merciful. With the blessings of Late Haji M. Yaqub Patka & Late Zahida Maa Patka, Late Abdul Majid Patel & Mrs. Fehmida Patel. Mrs Uzma & Mr Farhad Patka cordially invite you to the wedding of their daughter Aafiya and Muhammad (S/O Mrs Rubina & Mr Mansoor Gani).',
  s3: 'A blossoming tree in a garden at sunset, hung with lanterns, fairy lights and little photo frames, with tables set for the celebration.',
  s4: 'In sha Allah. 20th December 2026, 9:00 PM onwards. Mini Turf Club, Mahalaxmi Racecourse.',
  s5: 'Awaiting to welcome you: Salma & Salman Patka, Fatima & Aftab Sareewala, Abdullah Patka, Ayrah Patel, Juveria & Ribaal Punjabi, Mohammed Birya, Zulekha Patka, Anabia Patka. Muhammad Jarar, Rehnuma, Muhammad, Qasim.',
  s6: "Regards, Patka's & Gani's.",
};
const cardBox = M.s2.card.cardBox; // the card itself (no shadow pad)
const SAFE = {
  s1: { x: 300, y: 230, w: 560, h: 1540 },
  s2: { x: cardBox[0], y: cardBox[1], w: cardBox[2] - cardBox[0], h: cardBox[3] - cardBox[1] },
  s3: { x: 20, y: 60, w: 752, h: 940 },
  s4: { x: 200, y: 520, w: 680, h: 720 },
  s5: { x: 150, y: 540, w: 790, h: 880 },
  s6: { x: 130, y: 700, w: 825, h: 360 },
};
const ORDER = ['s1', 's2', 's3', 's4', 's5', 's6'];

const scenes = {};
for (const id of ORDER) {
  const m = M[id];
  const sec = el(`<section class="scene" id="${id}" role="region" aria-label="${ALT[id].replace(/"/g, '&quot;')}">
      <div class="fill" aria-hidden="true"><img alt=""></div>
      <div class="cam"><div class="stage" style="width:${m.W}px;height:${m.H}px">
        <div class="base"><img class="plate" alt="${ALT[id].replace(/"/g, '&quot;')}"><canvas class="gl" aria-hidden="true"></canvas></div>
      </div></div>
    </section>`);
  scenesEl.appendChild(sec);
  const group = el(`<div class="hud-group" data-scene="${id}"></div>`);
  hud.appendChild(group);
  scenes[id] = {
    id, W: m.W, H: m.H, safe: SAFE[id], el: sec,
    cam: $('.cam', sec), stage: $('.stage', sec), plate: $('.plate', sec), canvas: $('.gl', sec),
    fillImg: $('.fill img', sec), hud: group, hudItems: [],
    ambient: [], update: null, active: false, fit: null,
  };
}

// asset picking: 720 px variant when the screen can't use more
function pick(files, W, s) {
  if (!files) return null;
  if (files.length < 2) return files[0];
  const need = W * s * Math.min(devicePixelRatio || 1, 2);
  return need <= 780 ? files[1] : files[0];
}

// ============================================================ HUD helpers
// hud items are positioned from stage coordinates on every layout
function hudAt(scene, node, sx, sy, { center = true, dy = 0 } = {}) {
  node.classList.add('hud-item');
  if (center) node.classList.add('center');
  scene.hud.appendChild(node);
  const item = { node, sx, sy, dy };
  scene.hudItems.push(item);
  return item;
}
function layoutHud(scene) {
  for (const it of scene.hudItems) {
    const p = toVP(scene.fit, typeof it.sx === 'function' ? it.sx() : it.sx, typeof it.sy === 'function' ? it.sy() : it.sy);
    it.node.style.left = p.x + 'px';
    it.node.style.top = p.y + it.dy + 'px';
  }
}
const scrollHint = (scene, label = 'Scroll down') => {
  const b = el(`<button class="scroll-hint" type="button" aria-label="${label}: next page">
    <span>${label}</span>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>`);
  b.addEventListener('click', () => go(1));
  scene.hud.appendChild(b);
  if (!reduced) scene.ambient.push(gsap.to($('svg', b), { y: 5, duration: 0.9, ease: 'sine.inOut', yoyo: true, repeat: -1, paused: true }));
  return b;
};

// Ambient loops run as CSS keyframe animations (opacity/transform only), so the compositor
// drives them with no per-frame JS or style work. Each gets a random duration / delay / curve;
// they pause while their scene is off screen (.scene:not(.on)).
function flicker(node, lo = 0.55, hi = 0.9) {
  if (reduced) { node.style.opacity = (lo + hi) / 2; return null; }
  node.classList.add('flick', 'fk' + ((Math.random() * 3) | 0));
  node.style.animationDuration = rand(1.6, 3.4).toFixed(2) + 's';
  node.style.animationDelay = (-rand(0, 3)).toFixed(2) + 's';
  return null;
}
// Static light glows are drawn by the scene's WebGL pass (exact "screen" blend, no extra
// compositor layers). These DOM glows are the fallback when WebGL is unavailable.
function glow(stage, cx, cy, r, cls = '') {
  const g = el(`<i class="glow sglow ${cls}" aria-hidden="true"></i>`);
  place(g, [cx - r, cy - r, cx + r, cy + r]);
  stage.appendChild(g);
  const sc = Object.values(scenes).find((s) => s.stage === stage);
  if (sc) (sc.glows ||= []).push({ x: cx, y: cy, r, soft: cls.includes('soft'), el: g });
  return g;
}
function lanternCut(scene, L, amp, period, phase) {
  const [x0, y0, x1, y1] = L.box;
  const node = el(`<div class="lantern abs" aria-hidden="true"><img alt="" src="${img(L.file)}"></div>`);
  place(node, L.box);
  node.style.transformOrigin = `${L.pivot[0] - x0}px ${L.pivot[1] - y0}px`;
  scene.stage.appendChild(node);
  // glow sits on the lantern body (lower 2/3) and swings with it
  const w = x1 - x0, h = y1 - y0;
  const g = el(`<i class="glow" aria-hidden="true"></i>`);
  place(g, [w * -0.35, h * 0.32, w * 1.35, h * 1.0]);
  node.appendChild(g);
  if (!reduced) {
    gsap.set(node, { rotation: -amp });
    scene.ambient.push(gsap.to(node, { rotation: amp, duration: period / 2, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: phase, paused: true }));
  }
  const f = flicker(g, 0.5, 0.85);
  if (f) scene.ambient.push(f);
  return node;
}

// ============================================================ SCENE 1
const S1 = scenes.s1;
const quad = M.s1.postcardQuad.map(([x, y]) => ({ x, y }));
const qc = { x: quad.reduce((a, p) => a + p.x, 0) / 4, y: quad.reduce((a, p) => a + p.y, 0) / 4 };
const qAngle = (Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x) * 180) / Math.PI;
const qLenW = Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y);
const qLenH = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);

// glows: palace chandelier, street lamps, road lanterns
[
  [728, 1062, 70, 'soft'], [24, 838, 34], [66, 898, 30], [190, 1138, 26], [212, 1143, 22],
  [291, 1327, 20], [866, 1386, 30], [1056, 1462, 34], [92, 1530, 34], [1056, 990, 26, 'soft'],
].forEach(([x, y, r, c]) => {
  const g = glow(S1.stage, x, y, r, c);
  const f = flicker(g);
  if (f) S1.ambient.push(f);
});
const archGlow = el('<i class="glow soft" aria-hidden="true"></i>');
place(archGlow, [548 - 70, 1262 - 70, 548 + 70, 1262 + 70]);
S1.stage.appendChild(archGlow);
gsap.set(archGlow, { opacity: 0 });

// the car
const carBox = M.s1.car.box;
const carW = carBox[2] - carBox[0], carH = carBox[3] - carBox[1];
const carEl = el(`<div class="car abs" aria-hidden="true"><img alt="" src="${img(M.s1.car.file)}"></div>`);
place(carEl, [-carW / 2, -carH, carW / 2, 0]);
carEl.style.transformOrigin = '50% 100%';
// tail lights (relative to the car box)
[[412 - carBox[0], 1640 - carBox[1]], [700 - carBox[0], 1640 - carBox[1]]].forEach(([x, y]) => {
  const t = el('<i class="tail"></i>');
  place(t, [x - 30, y - 30, x + 30, y + 30]);
  carEl.appendChild(t);
  const f = flicker(t, 0.55, 0.95);
  if (f) S1.ambient.push(f);
});
S1.stage.appendChild(carEl);

const A = { x: (carBox[0] + carBox[2]) / 2, y: carBox[3] - 3 };
const roadD = `M ${A.x + 60} 2330 C ${A.x + 38} 2080 ${A.x + 6} 1880 ${A.x} ${A.y} C ${A.x - 4} 1640 ${A.x - 9} 1540 ${A.x - 19} 1450 C ${A.x - 29} 1372 ${A.x - 52} 1338 ${A.x - 42} 1292`;
const roadPath = MotionPathPlugin.cacheRawPathMeasurements(MotionPathPlugin.getRawPath(roadD));
let pPainted = 0;
for (let i = 0, best = 1e9; i <= 600; i++) {
  const q = MotionPathPlugin.getPositionOnPath(roadPath, i / 600);
  const d = Math.hypot(q.x - A.x, q.y - A.y);
  if (d < best) { best = d; pPainted = i / 600; }
}
const car = { p: pPainted };
const HORIZON = 1180;
let carOp = '', archOp = '';
function applyCar(t = performance.now() / 1000) {
  const q = MotionPathPlugin.getPositionOnPath(roadPath, car.p, true);
  const sc = clamp((q.y - HORIZON) / (A.y - HORIZON), 0.05, 1.4);
  const fade = clamp((q.y - 1292) / (1345 - 1292), 0, 1);
  const bob = reduced ? 0 : Math.sin(t * 10) * 1.2 * sc;
  const lean = clamp((q.angle + 90) * 0.18, -4, 4);
  carEl.style.transform = `translate3d(${q.x.toFixed(2)}px, ${(q.y + bob).toFixed(2)}px, 0) rotate(${lean.toFixed(2)}deg) scale(${sc.toFixed(4)})`;
  const op = fade.toFixed(3);
  if (op !== carOp) { carEl.style.opacity = op; carOp = op; }
  const ag = ((1 - fade) * (car.p > 0.9 ? 0.9 : 0)).toFixed(2);
  if (ag !== archOp) { archGlow.style.opacity = ag; archOp = ag; }
}
applyCar();
{
  const T = 11.5, PAUSE = 1.4; // drive time up the road (s)
  const loop = gsap.timeline({ repeat: -1, paused: true });
  loop.set(car, { p: 0 }).to(car, { p: 1, duration: T, ease: 'power1.out' }).to({}, { duration: PAUSE });
  const first = gsap.timeline({ paused: true, onComplete: () => S1.active && loop.play(0) });
  first.to({}, { duration: 1.4 }).to(car, { p: 1, duration: (1 - pPainted) * T * 0.75, ease: 'power1.in' }).to({}, { duration: PAUSE });
  S1.carFirst = first;
  S1.carLoop = loop;
  S1.update = (t) => applyCar(t);
  S1.ambient.push({ play: () => (first.progress() < 1 ? first.play() : loop.play()), pause: () => { first.pause(); loop.pause(); } });
}

// top-left hanging lanterns: painted (no clean matte possible over the drape), glow only
M.s1.lanternGlows.forEach(([x, y, r]) => {
  const f = flicker(glow(S1.stage, x, y, r));
  if (f) S1.ambient.push(f);
});

// ---- the postcard layer (its own stage, above scene 2 during the hand-off)
const pcStage = el(`<div class="stage" style="width:${S1.W}px;height:${S1.H}px"></div>`);
pcLayer.appendChild(pcStage);
const pcFit = el(`<div class="pc-wrap" style="width:${S1.W}px;height:${S1.H}px"></div>`);
const pcFloat = el(`<div class="pc-wrap" style="width:${S1.W}px;height:${S1.H}px"></div>`);
const pcLift = el(`<div class="pc-wrap" style="width:${S1.W}px;height:${S1.H}px"></div>`);
const sh = M.s1.postcardShadow;
const pcShadow = el(`<img class="pc-shadow" alt="" aria-hidden="true" src="${img(sh.file)}">`);
place(pcShadow, sh.box);
const poly = quad.map((p) => `${p.x}px ${p.y}px`).join(',');
const pcBtn = el(`<button class="pc" type="button" aria-label="Open the postcard" style="width:${S1.W}px;height:${S1.H}px;clip-path:polygon(${poly});-webkit-clip-path:polygon(${poly})"><img alt="" src=""></button>`);
const pcOutline = el(`<svg class="pc-outline" width="${S1.W}" height="${S1.H}" viewBox="0 0 ${S1.W} ${S1.H}" aria-hidden="true"><polygon points="${quad.map((p) => `${p.x},${p.y}`).join(' ')}"/></svg>`);
pcLift.append(pcShadow, pcBtn, pcOutline);
pcFloat.appendChild(pcLift);
pcFit.appendChild(pcFloat);
pcStage.appendChild(pcFit);
for (const w of [pcFit, pcFloat, pcLift]) w.style.transformOrigin = `${qc.x}px ${qc.y}px`;
// hint chip rides along the postcard's top edge, tilted with it
const pcChip = el(`<div class="chip" aria-hidden="true"><span class="dot"></span>Tap the postcard</div>`);
pcFloat.appendChild(pcChip);
pcBtn.addEventListener('click', () => go(1));
if (!reduced) pcFloat.classList.add('levitate'); // ±6 px, ±0.6°, 4 s sine (CSS)

function layoutPostcard() {
  const f = S1.fit;
  pcStage.style.transform = fitTransform(f);
  // keep the whole postcard (it carries text) inside the visible area
  const v = visibleRect(f);
  const m = 12 / f.s;
  const top = v.y0 + (parseFloat(getComputedStyle(root).getPropertyValue('--sat')) || 0) / f.s + 64 / f.s;
  const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const k = Math.min(1, (v.x1 - v.x0 - 2 * m) / bw);
  const bx0 = qc.x + (Math.min(...xs) - qc.x) * k, bx1 = qc.x + (Math.max(...xs) - qc.x) * k;
  const by0 = qc.y + (Math.min(...ys) - qc.y) * k;
  let dx = 0, dy = 0;
  if (bx0 < v.x0 + m) dx = v.x0 + m - bx0;
  if (bx1 + dx > v.x1 - m) dx = v.x1 - m - bx1;
  if (by0 < top) dy = top - by0;
  S1.pc = { k, dx, dy };
  gsap.set(pcFit, { x: dx, y: dy, scale: k });
  // chip: centred on the top edge, offset outward along its normal
  const ex = (quad[0].x + quad[1].x) / 2, ey = (quad[0].y + quad[1].y) / 2;
  const fs = 14 / (f.s * k);
  const nx = Math.sin((qAngle * Math.PI) / 180), ny = -Math.cos((qAngle * Math.PI) / 180);
  const off = 26 / (f.s * k);
  Object.assign(pcChip.style, { fontSize: fs + 'px', left: ex + nx * off + 'px', top: ey + ny * off + 'px' });
  gsap.set(pcChip, { xPercent: -50, yPercent: -50, rotation: qAngle });
}

// ============================================================ SCENE 2
const S2 = scenes.s2;
const cb = M.s2.card.box;
const cardEl = el(`<div class="card abs"><img alt="" src=""><div class="sheen" aria-hidden="true"><i></i></div></div>`);
place(cardEl, cb);
const sheen = $('.sheen', cardEl);
sheen.style.webkitMaskImage = sheen.style.maskImage = `url(${img(M.s2.cardMask)})`;
// The wax seal is tucked under the stamp's corner. The cutout sits exactly on the painted
// seal; a clip wrapper (in card space, not scaled) keeps it from ever covering the stamp.
const sb = M.s2.seal.box, sc0 = M.s2.seal.stampCorner, SM = 16;
const sealWrap = el(`<div class="abs" aria-hidden="true"></div>`);
place(sealWrap, [sb[0] - cb[0] - SM, sb[1] - cb[1] - SM, sb[2] - cb[0] + SM, sb[3] - cb[1] + SM]);
{
  const w = sb[2] - sb[0] + 2 * SM, h = sb[3] - sb[1] + 2 * SM;
  const cx = sc0[0] - sb[0] + SM, cy = sc0[1] - sb[1] + SM;
  const poly = `polygon(${cx}px 0, ${w}px 0, ${w}px ${h}px, 0 ${h}px, 0 ${cy}px, ${cx}px ${cy}px)`;
  sealWrap.style.clipPath = sealWrap.style.webkitClipPath = poly;
}
const sealEl = el(`<div class="seal abs"><img alt="" src="${img(M.s2.seal.file)}"></div>`);
place(sealEl, [SM, SM, SM + sb[2] - sb[0], SM + sb[3] - sb[1]]);
sealWrap.appendChild(sealEl);
cardEl.appendChild(sealWrap);
S2.stage.appendChild(cardEl);
S2.hint = scrollHint(S2);
S2.onEnter = () => {
  gsap.fromTo($('i', sheen), { xPercent: -120 }, { xPercent: 330, duration: 1.6, ease: 'power2.inOut', delay: 0.15 });
  // "press": the seal lifts a touch, then presses down onto the paper and settles
  if (!reduced) gsap.timeline({ delay: 0.5 })
    .to(sealEl, { scale: 1.08, duration: 0.28, ease: 'power2.out' })
    .to(sealEl, { scale: 0.985, duration: 0.16, ease: 'power3.in' })
    .to(sealEl, { scale: 1, duration: 0.4, ease: 'power3.out' });
};
S2.onLayout = () => {
  // keep the hint clear of the card if there is room, compact otherwise
  const bottom = toVP(S2.fit, 0, cardBox[3]).y;
  const room = S2.fit.vh - bottom;
  S2.hint.classList.toggle('compact', room < 58);
};

// ============================================================ SCENE 3
const S3 = scenes.s3;
const frames = M.s3.frames.map(([x, y, w, h]) => ({ x, y, w, h, cx: x + w / 2, cy: y + h / 2 }));
const frameEls = frames.map((f, i) => {
  const b = el(`<button class="frame-hit abs" type="button" aria-label="Open photo frame ${i + 1} of ${frames.length}">
    <i class="ring"></i><span class="shine"><i></i></span></button>`);
  b.addEventListener('click', () => go(1, { frame: i }));
  S3.stage.appendChild(b);
  return b;
});
[
  [100, 228, 46], [184, 138, 34], [272, 532, 30], [517, 672, 30], [586, 440, 30], [648, 436, 30],
].forEach(([x, y, r]) => {
  const g = glow(S3.stage, x, y, r);
  const f = flicker(g);
  if (f) S3.ambient.push(f);
});
// fairy-light twinkles along the strings
[
  [8, 792], [38, 790], [66, 786], [98, 774], [120, 762], [178, 777], [226, 770], [418, 802], [452, 828],
  [488, 857], [520, 866], [556, 868], [590, 862], [622, 856], [652, 848], [796, 931], [826, 919],
  [858, 905], [888, 894], [915, 884], [806, 958], [850, 964], [894, 952],
].forEach(([x, y], i) => {
  const s = el('<i class="spark abs" aria-hidden="true"></i>');
  s.style.left = x + 'px';
  s.style.top = y + 'px';
  S3.stage.appendChild(s);
  if (!reduced) {
    s.classList.add('twinkle');
    s.style.animationDuration = rand(1.8, 3.6).toFixed(2) + 's';
    s.style.animationDelay = (-((i * 0.37) % 3.2)).toFixed(2) + 's';
  }
});
// frame glow rings pulse with a stagger; a shimmer sweeps across each frame
frameEls.forEach((b, i) => {
  if (reduced) { $('.ring', b).style.opacity = 0.7; return; }
  $('.ring', b).style.animationDelay = (i * 0.22).toFixed(2) + 's';
  $('.shine i', b).style.animationDelay = (0.6 + i * 0.3).toFixed(2) + 's';
});
const creamEl = el('<i class="cream abs" aria-hidden="true"></i>');
S3.stage.appendChild(creamEl);
const s3Chip = el(`<div class="chip" style="font-size:14px"><span class="dot"></span>Tap a frame ✨</div>`);
hudAt(S3, s3Chip, 400, Math.max(...frames.map((f) => f.y + f.h)) + 8, { dy: 14 });
S3.onLayout = () => {
  // hit areas: >= 56 css px, padded around each frame, and never overlapping
  const s = S3.fit.s;
  const min = 56 / s;
  const R = frames.map((f) => {
    const w = Math.max(f.w + 16, min), h = Math.max(f.h + 16, min);
    return { x: f.cx - w / 2, y: f.cy - h / 2, w, h, f };
  });
  const contain = (r) => {
    r.x = clamp(r.x, r.f.x + r.f.w - r.w, r.f.x);
    r.y = clamp(r.y, r.f.y + r.f.h - r.h, r.f.y);
  };
  for (let it = 0; it < 300; it++) {
    let moved = false;
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
      const a = R[i], b = R[j];
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox <= 0 || oy <= 0) continue;
      moved = true;
      if (ox < oy) { const d = (ox + 0.5) / 2 * Math.sign(b.f.cx - a.f.cx || 1); a.x -= d; b.x += d; }
      else { const d = (oy + 0.5) / 2 * Math.sign(b.f.cy - a.f.cy || 1); a.y -= d; b.y += d; }
      contain(a); contain(b);
    }
    if (!moved) break;
  }
  // last resort: trim whatever still overlaps
  for (let i = 0; i < R.length; i++) for (let j = 0; j < R.length; j++) {
    if (i === j) continue;
    const a = R[i], b = R[j];
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 0 && oy > 0) {
      if (ox < oy) { if (a.f.cx < b.f.cx) a.w -= ox; else { a.x += ox; a.w -= ox; } }
      else { if (a.f.cy < b.f.cy) a.h -= oy; else { a.y += oy; a.h -= oy; } }
    }
  }
  S3.hits = R;
  R.forEach((r, i) => {
    const b = frameEls[i];
    place(b, [r.x, r.y, r.x + r.w, r.y + r.h]);
    const f = r.f;
    const d = Math.hypot(f.w, f.h) * 1.05;
    place($('.ring', b), [f.cx - r.x - d / 2, f.cy - r.y - d / 2, f.cx - r.x + d / 2, f.cy - r.y + d / 2]);
    place($('.shine', b), [f.x - r.x + 3, f.y - r.y + 3, f.x - r.x + f.w - 3, f.y - r.y + f.h - 3]);
  });
};

// ============================================================ SCENE 4
const S4 = scenes.s4;
M.s4.lanterns.forEach((L, i) => lanternCut(S4, L, 3, 3.2, i * 1.6));
const D = M.s4.date;
const pad = 10;
const scratchBox = [D[0] - pad, D[1] - pad, D[2] + pad, D[3] + pad];
const scratchCanvas = el(`<canvas class="scratch abs" role="img" aria-label="Gold foil: scratch to reveal the date. The date is 20th December 2026."></canvas>`);
place(scratchCanvas, scratchBox);
S4.stage.appendChild(scratchCanvas);
const hand = el(`<svg class="hand" viewBox="0 0 48 48" aria-hidden="true">
  <path d="M19 41c-3-3-7-8-9-11-1-2 1-4 3-3l4 3V12a2.5 2.5 0 0 1 5 0v11-3a2.5 2.5 0 0 1 5 0v3-1.5a2.5 2.5 0 0 1 5 0V25a2.5 2.5 0 0 1 5 0v7c0 5-3 9-7 9z"
   fill="#fffaf0" stroke="#8a5a3e" stroke-width="1.8" stroke-linejoin="round"/></svg>`);
hudAt(S4, hand, (D[0] + D[2]) / 2 + 120, (D[1] + D[3]) / 2 + 40, { center: false });
const handAnim = reduced ? null : gsap.timeline({ repeat: -1, repeatDelay: 0.6, paused: true })
  .fromTo(hand, { x: -46, y: 6, rotation: -8 }, { x: 34, y: -8, rotation: 6, duration: 0.55, ease: 'sine.inOut' })
  .to(hand, { x: -30, y: 10, rotation: -6, duration: 0.5, ease: 'sine.inOut' })
  .to(hand, { x: 40, y: -4, rotation: 8, duration: 0.5, ease: 'sine.inOut' })
  .to(hand, { x: -46, y: 6, rotation: -8, duration: 0.6, ease: 'sine.inOut' });
if (handAnim) S4.ambient.push(handAnim);

const V = M.s4.venue;
const pin = el(`<div class="pin-wrap">
  <svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 29s9-9.2 9-16.2A9 9 0 0 0 3 12.8C3 19.8 12 29 12 29z" fill="#c98b86" stroke="#fff7ea" stroke-width="1.4"/><circle cx="12" cy="12.5" r="3.4" fill="#fff7ea"/></svg>
  <a class="micro loc-btn" href="${CONFIG.mapsUrl}" target="_blank" rel="noopener noreferrer" aria-label="Tap for location: Mini Turf Club, Mahalaxmi Racecourse. Opens Google Maps in a new tab">Tap for location</a></div>`);
// only the "Tap for location" pill opens the map; the venue name itself is not a link
const locBtn = $('.loc-btn', pin);
const pinItem = hudAt(S4, pin, (V[0] + V[2]) / 2, V[3], { center: false, dy: 6 });
gsap.set(pin, { autoAlpha: 0 });
const pinBob = reduced ? null : gsap.to($('svg', pin), { y: -4, duration: 0.8, ease: 'sine.inOut', yoyo: true, repeat: -1, paused: true });
if (pinBob) S4.ambient.push(pinBob);
let pinShown = false, pinTimer = 0;
const showPin = () => {
  if (pinShown) return;
  pinShown = true;
  gsap.fromTo(pin, { autoAlpha: 0, y: 8 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power2.out' });
};
S4.hint = scrollHint(S4);
const scratch = new Scratch(scratchCanvas, hand, {
  onStart: () => handAnim?.pause(),
  onReveal: () => {
    const c = toVP(S4.fit, (D[0] + D[2]) / 2, (D[1] + D[3]) / 2);
    petals.burst(c.x, c.y, reduced ? 6 : 14, reduced ? 10 : 28);
    setTimeout(showPin, 600);
  },
});
S4.onEnter = () => {
  clearTimeout(pinTimer);
  if (!pinShown) pinTimer = setTimeout(showPin, 4000);
};
S4.onLayout = () => {
  const s = S4.fit.s;
  const r = $('.scratch', S4.stage).getBoundingClientRect ? null : null;
  scratch.resize((scratchBox[2] - scratchBox[0]) * s, (scratchBox[3] - scratchBox[1]) * s, devicePixelRatio || 1);
  // pin + "Tap for location" sit just under the venue name
  const h = Math.max(V[3] - V[1] + 10, 44 / s);
  const top = Math.max((V[1] + V[3]) / 2 - h / 2, M.s4.time[3] + 4);
  pinItem.sy = top + h;
};

// ============================================================ SCENE 5
const S5 = scenes.s5;
const NB = M.s5.names.box;
const nW = NB[2] - NB[0], nH = NB[3] - NB[1], FADE = 140;
const namesEl = el(`<div class="names abs" aria-hidden="true"><div class="clip"><img alt="" src="${img(M.s5.names.file)}"></div></div>`);
place(namesEl, [NB[0], NB[1], NB[2], NB[3] + FADE]);
const namesClip = $('.clip', namesEl), namesImg = $('img', namesEl);
namesClip.style.height = nH + FADE + 'px';
namesImg.style.height = nH + 'px';
namesClip.style.webkitMaskImage = namesClip.style.maskImage = `linear-gradient(to bottom, #000 0, #000 ${nH}px, transparent ${nH + FADE}px)`;
S5.stage.appendChild(namesEl);
const hideNames = () => { gsap.set(namesClip, { y: -(nH + FADE) }); gsap.set(namesImg, { y: nH + FADE }); };
hideNames();
M.s5.lanternGlows.forEach(([x0, y0, x1, y1]) => {
  const r = Math.max(x1 - x0, y1 - y0) * 0.55;
  const g = glow(S5.stage, (x0 + x1) / 2, y0 + (y1 - y0) * 0.58, r);
  const f = flicker(g);
  if (f) S5.ambient.push(f);
});
S5.hint = scrollHint(S5);
let namesShown = false;
S5.onEnter = () => {
  if (namesShown) return; // coming back up from the last page: names stay
  namesShown = true;
  hideNames();
  const d = reduced ? 0.01 : 1.8;
  gsap.timeline({ delay: 0.15 })
    .to(namesClip, { y: 0, duration: d, ease: 'sine.inOut' }, 0)
    .to(namesImg, { y: 0, duration: d, ease: 'sine.inOut' }, 0);
};

// ============================================================ SCENE 6 (regards)
const S6 = scenes.s6;
M.s6.lanterns.forEach((L, i) => lanternCut(S6, L, 3, 3.4, 0.4 + i * 1.7));
const RB = M.s6.regards.box;
const rW = RB[2] - RB[0], rH = RB[3] - RB[1], RF = 160;
// written in from left to right behind a soft-edged wipe
const regardsEl = el(`<div class="regards abs" aria-hidden="true"><div class="clip"><img alt="" src="${img(M.s6.regards.file)}"></div></div>`);
place(regardsEl, [RB[0], RB[1], RB[2] + RF, RB[3]]);
const regClip = $('.clip', regardsEl), regImg = $('img', regardsEl);
regClip.style.width = rW + RF + 'px';
regImg.style.width = rW + 'px';
regClip.style.webkitMaskImage = regClip.style.maskImage = `linear-gradient(to right, #000 0, #000 ${rW}px, transparent ${rW + RF}px)`;
S6.stage.appendChild(regardsEl);
const hideRegards = () => { gsap.set(regClip, { x: -(rW + RF) }); gsap.set(regImg, { x: rW + RF }); };
hideRegards();
const replayBtn = el(`<button class="replay" type="button" aria-label="Replay the invitation from the start">↺ Replay</button>`);
replayBtn.addEventListener('click', () => replay());
S6.hud.appendChild(replayBtn);
gsap.set(replayBtn, { autoAlpha: 0 });
let regardsShown = false;
S6.onEnter = () => {
  if (regardsShown) return;
  regardsShown = true;
  hideRegards();
  gsap.set(replayBtn, { autoAlpha: 0 });
  const d = reduced ? 0.01 : 2.2;
  gsap.timeline({ delay: 0.1 })
    .to(regClip, { x: 0, duration: d, ease: 'sine.inOut' }, 0)
    .to(regImg, { x: 0, duration: d, ease: 'sine.inOut' }, 0)
    .to(replayBtn, { autoAlpha: 1, duration: 0.6, ease: 'power1.out' }, d * 0.8);
};

// ============================================================ petals
const petals = new Petals($('#petals'), { count: CONFIG.petalsMobile, reduced });
const SPAWN = {
  s1: [[0, 0, 680, 220]],
  s2: [[0, 0, 820, 260]],
  s3: [[100, 300, 820, 700], [0, 0, 600, 220]],
  s4: [[0, 0, 820, 330], [880, 600, 1080, 1000]],
  s5: [[0, 0, 1080, 320]],
  s6: [[0, 0, 780, 300], [700, 1150, 1080, 1450]],
};
function setSpawn(id) {
  const f = scenes[id]?.fit;
  if (!f) return;
  petals.zones = (SPAWN[id] || []).map(([a, b, c, d]) => {
    const p = toVP(f, a, b), q = toVP(f, c, d);
    return { x0: p.x, y0: p.y, x1: q.x, y1: q.y };
  });
}

// ============================================================ layout
let VW = 0, VH = 0;
function layout() {
  const framed = innerWidth / innerHeight > 0.68 && innerWidth >= 600;
  root.classList.toggle('framed', framed);
  VW = viewport.clientWidth;
  VH = viewport.clientHeight;
  const dpr = devicePixelRatio || 1;
  for (const id of ORDER) {
    const sc = scenes[id];
    sc.fit = computeFit(VW, VH, sc.W, sc.H, sc.safe);
    sc.stage.style.transform = fitTransform(sc.fit);
    sc.el.classList.toggle('contain', sc.fit.contain);
    sc.sway?.resize(sc.fit.s, dpr, id === 's3' ? 1.35 : 1);
    sc.onLayout?.();
    layoutHud(sc);
  }
  layoutPostcard();
  const n = framed || VW > 700 ? CONFIG.petalsDesktop : CONFIG.petalsMobile;
  petals.count = Math.max(4, Math.round(n * (reduced ? 0.3 : 1)));
  petals.resize(VW, VH, dpr);
  if (petals.items.length > petals.count) petals.items.length = petals.count;
  while (petals.items.length < petals.count) petals.items.push(petals._spawn(true));
  setSpawn(state.cur === 'intro' ? 's1' : state.cur);
}
let rq = 0;
addEventListener('resize', () => { cancelAnimationFrame(rq); rq = requestAnimationFrame(layout); });
addEventListener('orientationchange', () => setTimeout(layout, 200));

// ============================================================ scene activation
function activate(id) {
  const sc = scenes[id];
  if (!sc || sc.active) return;
  sc.active = true;
  sc.el.classList.add('on');
  if (id === 's1') pcLayer.classList.add('on');
  sc.ambient.forEach((a) => a.play());
  setBackdrop(id);
}
function deactivate(id) {
  const sc = scenes[id];
  if (!sc || !sc.active) return;
  sc.active = false;
  sc.el.classList.remove('on');
  if (id === 's1') pcLayer.classList.remove('on');
  sc.ambient.forEach((a) => a.pause());
}
function showHud(id, d = 0.45) {
  const g = scenes[id]?.hud;
  g?.classList.add('on');
  if (g) gsap.to(g, { autoAlpha: 1, duration: d, ease: 'power1.out' });
  if (id === 's1') gsap.to(pcChip, { autoAlpha: 1, duration: d });
}
function hideHud(id, d = 0.2) {
  const g = scenes[id]?.hud;
  g?.classList.remove('on');
  if (g) gsap.to(g, { autoAlpha: 0, duration: d, ease: 'power1.out' });
  if (id === 's1') gsap.to(pcChip, { autoAlpha: 0, duration: d });
}
const bd = [...document.querySelectorAll('#backdrop img')];
let bdi = 0, bdSrc = '';
function setBackdrop(id) {
  const sc = scenes[id];
  const src = sc.fillImg.getAttribute('src');
  if (!src || src === bdSrc || !root.classList.contains('framed')) { if (src) bdSrc = bdSrc || ''; }
  if (!src || src === bdSrc) return;
  bdSrc = src;
  const next = bd[bdi ^ 1];
  next.src = src;
  next.classList.add('on');
  bd[bdi].classList.remove('on');
  bdi ^= 1;
}

// ============================================================ transitions
const state = { cur: 'intro', busy: false, stack: [] };

function vis(tl, node, v, at) { tl.set(node, { autoAlpha: v ? 1 : 0 }, at); }

function crossfade(from, to, extra) {
  const tl = gsap.timeline({ paused: true });
  vis(tl, scenes[to].el, 1, 0);
  tl.set(scenes[to].el, { zIndex: 3 }, 0);
  tl.fromTo(scenes[to].el, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'power1.inOut' }, 0);
  extra?.(tl);
  vis(tl, scenes[from].el, 0, 0.8);
  return tl;
}

// s1 -> s2: postcard lifts, the stamp-edged card slides out to the right and FLIPs
// into its exact place in image 2 while image 2's background crossfades in.
function tPostcard() {
  if (reduced) return crossfade('s1', 's2', (tl) => vis(tl, pcLayer, 0, 0.8));
  const f1 = S1.fit, f2 = S2.fit, pc = S1.pc;
  const P = toVP(f1, qc.x + pc.dx, qc.y + pc.dy);
  const Pw = qLenW * pc.k * f1.s * 1.04, Ph = qLenH * pc.k * f1.s * 1.04;
  const P2 = { x: (P.x - f2.ox) / f2.s, y: (P.y - f2.oy) / f2.s };
  const E2 = { x: (cb[0] + cb[2]) / 2, y: (cb[1] + cb[3]) / 2 };
  const cw = (cardBox[2] - cardBox[0]) * f2.s, ch = (cardBox[3] - cardBox[1]) * f2.s;
  const k0 = Math.min((0.8 * Pw) / ch, (0.8 * Ph) / cw);
  const start = { x: P2.x - E2.x, y: P2.y - E2.y, rotation: -90, scale: k0 };
  const out = { x: start.x + (0.42 * Pw) / f2.s, y: start.y - (0.34 * Ph) / f2.s, rotation: -80, scale: k0 * 1.06 };
  const plate = $('.base', S2.el);
  const tl = gsap.timeline({ paused: true });
  tl.set(S2.el, { autoAlpha: 1, zIndex: 3 }, 0)
    .set(S1.el, { zIndex: 1 }, 0)
    .fromTo(plate, { opacity: 0 }, { opacity: 1, duration: 0.8, ease: 'power1.inOut', immediateRender: true }, 0.75)
    .fromTo(cardEl, start, { ...out, duration: 0.55, ease: 'power2.inOut', immediateRender: true }, 0.3)
    .to(pcChip, { autoAlpha: 0, duration: 0.2 }, 0)
    .to(pcLift, { scale: 1.04, rotation: -qAngle, y: -10, duration: 0.4, ease: 'power2.out' }, 0)
    .to(pcShadow, { opacity: 0.95, y: 16, duration: 0.4, ease: 'power2.out' }, 0)
    .to(pcLift, { y: 160, rotation: -qAngle + 4, opacity: 0, duration: 0.45, ease: 'power2.in' }, 0.8)
    .to(cardEl, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.95, ease: 'power3.inOut' }, 0.85)
    .set(pcLayer, { autoAlpha: 0 }, 1.8)
    .set(S1.el, { autoAlpha: 0 }, 1.8);
  return tl;
}

// s2 -> s3: vertical camera tilt down
function tTree() {
  if (reduced) return crossfade('s2', 's3');
  const f3 = S3.fit;
  const k = 1.35;
  const a = toVP(f3, 465, 260);
  const tl = gsap.timeline({ paused: true });
  tl.set(S3.el, { autoAlpha: 1, zIndex: 2 }, 0)
    .set(S2.el, { zIndex: 3 }, 0)
    .fromTo(S3.cam, { x: a.x * (1 - k), y: a.y * (1 - k), scale: k }, { x: 0, y: 0, scale: 1, duration: 1.6, ease: 'power2.inOut', immediateRender: true }, 0.05)
    .fromTo(S2.el, { yPercent: 0, scale: 1, filter: 'blur(0px)' }, { yPercent: -110, scale: 0.96, filter: 'blur(5px)', duration: 1.1, ease: 'power2.inOut', immediateRender: true }, 0)
    .set(S2.el, { autoAlpha: 0, yPercent: 0, scale: 1, filter: 'none' }, 1.65);
  return tl;
}

// s3 -> s4: fly into a hanging frame
function tFrame(i) {
  const f = frames[i];
  if (reduced) return crossfade('s3', 's4');
  const f3 = S3.fit;
  const k = 7;
  const Fv = toVP(f3, f.cx, f.cy);
  const C = { x: VW / 2, y: VH / 2 };
  const inner = [f.x + 3, f.y + 3, f.x + f.w - 3, f.y + f.h - 3];
  place(creamEl, inner);
  const iw = inner[2] - inner[0], ih = inner[3] - inner[1];
  const gx = (VW * 1.06) / (iw * f3.s * k), gy = (VH * 1.06) / (ih * f3.s * k);
  const startScale = (iw * f3.s * k * 0.55) / VW;
  const tl = gsap.timeline({ paused: true });
  tl.set(S4.el, { autoAlpha: 0, zIndex: 3 }, 0)
    .set(S3.el, { zIndex: 2 }, 0)
    .fromTo(S3.cam, { x: 0, y: 0, scale: 1 }, { x: C.x - Fv.x * k, y: C.y - Fv.y * k, scale: k, duration: 0.9, ease: 'power3.in', immediateRender: true }, 0)
    .fromTo(creamEl, { opacity: 0, scaleX: 1, scaleY: 1 }, { opacity: 1, duration: 0.25, ease: 'power1.out', immediateRender: true }, 0.1)
    .to(creamEl, { scaleX: gx, scaleY: gy, duration: 0.75, ease: 'power3.in' }, 0.15)
    .set(S4.el, { autoAlpha: 1 }, 0.72)
    .fromTo(S4.el, { scale: startScale, opacity: 0, transformOrigin: '50% 50%' }, { scale: 1, opacity: 1, duration: 0.88, ease: 'power3.out', immediateRender: false }, 0.72)
    .set(S3.el, { autoAlpha: 0 }, 1.6)
    .set(S3.cam, { x: 0, y: 0, scale: 1 }, 1.6)
    .set(creamEl, { opacity: 0, scaleX: 1, scaleY: 1 }, 1.6);
  return tl;
}

// s4 -> s5 -> s6: one continuous vertical scroll; the pages sit edge to edge and move in
// lockstep, so drape flows into drape like a single long sheet
// The pages overlap by SEAM and the incoming page's top edge is feathered over the outgoing
// page's bottom, so there is no hard line where one painting ends and the next begins.
const SEAM = 16; // % of the page height
const SEAM_MASK = 'linear-gradient(to bottom, transparent 0, #000 var(--seam))';
function slide(from, to) {
  if (reduced) return crossfade(from, to);
  const A = scenes[from].el, B = scenes[to].el;
  const D = 1.3;
  const tl = gsap.timeline({ paused: true });
  tl.set(B, { autoAlpha: 1, zIndex: 3, '--seam': SEAM + '%', maskImage: SEAM_MASK, webkitMaskImage: SEAM_MASK }, 0)
    .fromTo(B, { yPercent: 100 - SEAM }, { yPercent: 0, duration: D, ease: 'power2.inOut', immediateRender: true }, 0)
    .fromTo(A, { yPercent: 0 }, { yPercent: -(100 - SEAM), duration: D, ease: 'power2.inOut', immediateRender: true }, 0)
    // once the old page has scrolled away, the feather closes so the new page is whole
    .fromTo(B, { '--seam': SEAM + '%' }, { '--seam': '0%', duration: 0.45, ease: 'power1.inOut', immediateRender: false }, D - 0.45)
    .set(B, { maskImage: 'none', webkitMaskImage: 'none' }, D)
    .set(A, { autoAlpha: 0, yPercent: 0 }, D);
  return tl;
}

const FORWARD = {
  s1: () => ({ tl: tPostcard(), to: 's2' }),
  s2: () => ({ tl: tTree(), to: 's3' }),
  s3: (o) => ({ tl: tFrame(o.frame ?? defaultFrame()), to: 's4' }),
  s4: () => ({ tl: slide('s4', 's5'), to: 's5' }),
  s5: () => ({ tl: slide('s5', 's6'), to: 's6' }),
};
function defaultFrame() {
  // the frame closest to the middle of the screen
  let best = 0, bd2 = 1e9;
  frames.forEach((f, i) => {
    const p = toVP(S3.fit, f.cx, f.cy);
    const d = Math.hypot(p.x - VW / 2, p.y - VH / 2);
    if (d < bd2) { bd2 = d; best = i; }
  });
  return best;
}

let pending = null; // debug: a transition paused part-way
// promote the two scenes in a transition to their own layers only while it runs, so a camera
// zoom scales a cached raster instead of re-rasterising the whole scene every frame
const moving = (ids, on) => ids.forEach((id) => scenes[id]?.el.classList.toggle('moving', on));
function go(dir, opts = {}) {
  if (state.busy || state.cur === 'intro') return false;
  if (dir > 0) {
    const fn = FORWARD[state.cur];
    if (!fn) return false;
    const from = state.cur;
    const { tl, to } = fn(opts);
    state.busy = true;
    hideHud(from);
    moving([from, to], true);
    activate(to);
    setSpawn(to);
    if (from === 's4' || from === 's5') petals.impulse(-160);
    if (from === 's1') gsap.set(cardEl, { autoAlpha: 1 });
    tl.eventCallback('onComplete', () => {
      moving([from, to], false);
      deactivate(from);
      state.cur = to;
      state.busy = false;
      showHud(to);
      scenes[to].onEnter?.();
      announce(to);
    });
    state.stack.push({ tl, from, to });
    if (opts.pauseAt != null) { tl.progress(opts.pauseAt).pause(); pending = tl; } else tl.play(0);
    return true;
  }
  const top = state.stack[state.stack.length - 1];
  if (!top || top.to !== state.cur) return false;
  state.busy = true;
  hideHud(top.to);
  moving([top.from, top.to], true);
  activate(top.from);
  setSpawn(top.from);
  if (top.from === 's4' || top.from === 's5') petals.impulse(160);
  if (top.from === 's1') { gsap.set(pcLayer, { autoAlpha: 1 }); }
  top.tl.eventCallback('onReverseComplete', () => {
    state.stack.pop();
    moving([top.from, top.to], false);
    deactivate(top.to);
    gsap.set(scenes[top.to].el, { autoAlpha: 0 });
    state.cur = top.from;
    state.busy = false;
    showHud(top.from);
    scenes[top.from].onEnter?.();
    announce(top.from);
  });
  top.tl.reverse();
  return true;
}

function replay() {
  if (state.busy) return;
  state.busy = true;
  const fade = $('#fade');
  gsap.timeline()
    .to(fade, { autoAlpha: 1, duration: reduced ? 0.3 : 0.6, ease: 'power1.inOut' })
    .add(() => {
      hideHud(state.cur, 0);
      for (let i = state.stack.length - 1; i >= 0; i--) {
        const { tl } = state.stack[i];
        tl.eventCallback('onComplete', null).eventCallback('onReverseComplete', null);
        tl.progress(0).kill();
      }
      state.stack.length = 0;
      for (const id of ORDER) {
        deactivate(id);
        gsap.set(scenes[id].el, { autoAlpha: id === 's1' ? 1 : 0, yPercent: 0, scale: 1, opacity: 1, zIndex: 1, filter: 'none' });
        gsap.set(scenes[id].cam, { x: 0, y: 0, scale: 1 });
      }
      gsap.set(pcLayer, { autoAlpha: 1 });
      gsap.set(pcLift, { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
      gsap.set(pcShadow, { opacity: 0.55, y: 0 });
      gsap.set(cardEl, { x: 0, y: 0, rotation: 0, scale: 1 });
      gsap.set($('.base', S2.el), { opacity: 1 });
      scratch.reset();
      handAnim?.progress(0);
      pinShown = false;
      clearTimeout(pinTimer);
      gsap.set(pin, { autoAlpha: 0 });
      hideNames();
      namesShown = false;
      hideRegards();
      regardsShown = false;
      gsap.set(replayBtn, { autoAlpha: 0 });
      car.p = pPainted;
      S1.carLoop.pause(0);
      S1.carFirst.pause(0);
      applyCar();
      state.cur = 's1';
      activate('s1');
      setSpawn('s1');
      showHud('s1', 0.6);
    })
    .to(fade, { autoAlpha: 0, duration: reduced ? 0.4 : 0.9, ease: 'power1.inOut', delay: 0.15 })
    .add(() => { state.busy = false; pcBtn.focus({ preventScroll: true }); });
}

const live = el('<div class="sr-only" aria-live="polite"></div>');
document.body.appendChild(live);
const NAMES = { s1: 'The road to the palace', s2: 'The invitation card', s3: 'The garden tree', s4: 'Date and venue', s5: 'Awaiting to welcome you', s6: 'Regards' };
function announce(id) { live.textContent = NAMES[id] || ''; }

// ============================================================ input
let wheelAcc = 0, wheelT = 0, lastNav = 0;
addEventListener('wheel', (e) => {
  e.preventDefault();
  if (state.cur === 'intro' || scratch.down) return;
  const now = performance.now();
  if (now - wheelT > 220) wheelAcc = 0;
  wheelT = now;
  wheelAcc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if (Math.abs(wheelAcc) > 40 && now - lastNav > 900 && !state.busy) {
    lastNav = now;
    go(wheelAcc > 0 ? 1 : -1);
    wheelAcc = 0;
  }
}, { passive: false });

let touch = null;
addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || e.target.closest?.('.scratch')) { touch = null; return; }
  const t = e.touches[0];
  touch = { x: t.clientX, y: t.clientY, t: performance.now() };
}, { passive: true });
addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
addEventListener('touchend', (e) => {
  if (!touch || scratch.down) { touch = null; return; }
  const t = e.changedTouches[0];
  const dx = t.clientX - touch.x, dy = touch.y - t.clientY, dt = performance.now() - touch.t;
  touch = null;
  if (Math.abs(dy) > 45 && Math.abs(dy) > Math.abs(dx) * 1.2 && dt < 900) go(dy > 0 ? 1 : -1);
}, { passive: true });

addEventListener('keydown', (e) => {
  if (state.cur === 'intro') return;
  const k = e.key;
  if (k === 'ArrowDown' || k === 'PageDown' || k === 'ArrowRight') { e.preventDefault(); go(1); }
  else if (k === 'ArrowUp' || k === 'PageUp' || k === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (k === ' ' && (e.target === document.body || e.target === viewport)) { e.preventDefault(); go(1); }
});

// mute
const muteBtn = $('#mute');
muteBtn.addEventListener('click', () => {
  const m = !music.muted;
  music.setMuted(m);
  muteBtn.setAttribute('aria-pressed', String(m));
  muteBtn.setAttribute('aria-label', m ? 'Unmute music' : 'Mute music');
});

// ============================================================ render loop
const FLAGS = { sway: true, petals: true }; // test hooks
const breeze = makeBreeze();
let gust = 1, clock = 0;
gsap.ticker.add((time, deltaMs) => {
  if (document.hidden) return;
  const dt = Math.min(deltaMs / 1000, 0.05);
  clock += dt;
  gust = breeze(clock, dt);
  for (const id of ORDER) {
    const sc = scenes[id];
    if (!sc.active) continue;
    if (FLAGS.sway) sc.sway?.render(clock, gust);
    sc.update?.(time, dt);
  }
  if (FLAGS.petals) petals.frame(dt);
});

// ============================================================ boot / preload
$('#introMono').innerHTML = monogramSVG('intro', img(meta.logo.file), meta.logo.W / meta.logo.H);

function loadImg(src) {
  return new Promise((ok, fail) => {
    const i = new Image();
    i.decoding = 'async';
    i.onload = () => (i.decode ? i.decode().catch(() => {}) : Promise.resolve()).then(() => ok(i));
    i.onerror = () => fail(new Error('img ' + src));
    i.src = src;
  });
}

async function boot() {
  layout();
  const bar = $('.progress i');
  const prog = { v: 0 };
  let done = 0, total = 0;
  const tick = () => { done++; gsap.to(prog, { v: done / total, duration: 0.4, ease: 'power1.out', onUpdate: () => gsap.set(bar, { scaleX: prog.v }) }); };
  const track = (p) => { total++; return p.then((r) => { tick(); return r; }); };

  const baseFile = {
    s1: M.s1.plate, s2: M.s2.plate, s3: M.s3.image, s4: M.s4.plate, s5: M.s5.plate, s6: M.s6.plate,
  };
  const fill720 = (files) => img(files[files.length - 1]);
  const jobs = {};
  // hero first: everything scene 1 needs
  const hero = [
    track(loadImg(img(pick(baseFile.s1, S1.W, S1.fit.s)))).then((i) => (jobs.s1 = i)),
    track(loadImg(img(pick(M.s1.image, S1.W, S1.fit.s)))).then((i) => (jobs.s1full = i)),
    track(loadImg(img(M.s1.sway))).then((i) => (jobs.s1mask = i)),
    track(loadImg(img(M.s1.car.file))),
    track(loadImg(img(sh.file))),
  ];
  const fontReady = document.fonts?.load ? Promise.all([document.fonts.load('68px "Great Vibes"'), document.fonts.load('600 16px "Cormorant Garamond"')]).catch(() => {}) : Promise.resolve();
  const musicJob = track(music.preload().catch((e) => console.warn(e.message)));
  await Promise.all([...hero, fontReady]);
  const rest = [];
  for (const id of ['s2', 's3', 's4', 's5', 's6']) {
    const sc = scenes[id];
    rest.push(track(loadImg(img(pick(baseFile[id], sc.W, sc.fit.s)))).then((i) => (jobs[id] = i)));
    rest.push(track(loadImg(img(M[id].sway))).then((i) => (jobs[id + 'mask'] = i)));
  }
  rest.push(track(loadImg(img(pick([M.s2.card.file, M.s2.card.file720].filter(Boolean), S2.W, S2.fit.s)))).then((i) => (jobs.card = i)));
  [M.s2.seal.file, M.s2.cardMask, M.s5.names.file, M.s6.regards.file, ...M.s4.lanterns.map((L) => L.file), ...M.s6.lanterns.map((L) => L.file)].forEach((f) => rest.push(track(loadImg(img(f)))));
  await Promise.all([...rest, musicJob]);

  // wire images
  for (const id of ORDER) {
    const sc = scenes[id];
    sc.plate.src = jobs[id].src;
    sc.fillImg.src = fill720(baseFile[id]);
    try {
      sc.sway = new SwayLayer(sc.canvas, jobs[id], jobs[id + 'mask'], sc.W, sc.H);
      sc.sway.reduced = reduced;
      sc.sway.staticGlow = reduced;
      sc.sway.onShown = () => {
        sc.plate.style.visibility = 'hidden';
        sc.glows?.forEach((g) => { g.el.style.display = 'none'; });
      };
      if (!sc.sway.ok) sc.sway = null;
      else if (sc.glows) sc.sway.setGlows(sc.glows);
    } catch { sc.sway = null; }
  }
  $('img', pcBtn).src = jobs.s1full.src;
  $('img', cardEl).src = jobs.card.src;
  layout();

  gsap.set(scenes.s1.el, { autoAlpha: 1 });
  gsap.set(pcChip, { autoAlpha: 0 });
  const open = $('#open');
  open.disabled = false;
  gsap.to(open, { autoAlpha: 1, duration: 0.6, ease: 'power1.out', delay: 0.2, onComplete: () => !started && open.classList.add('ready') });
  open.focus({ preventScroll: true });
  open.addEventListener('click', start, { once: true });
}

let started = false;
function start() {
  started = true;
  $('#open').classList.remove('ready');
  music.start();
  activate('s1');
  setSpawn('s1');
  const intro = $('#intro');
  gsap.timeline()
    .to(intro, { autoAlpha: 0, duration: reduced ? 0.4 : 1.0, ease: 'power2.inOut', onComplete: () => { intro.style.display = 'none'; root.classList.remove('pre'); } })
    .to(muteBtn, { autoAlpha: 1, duration: 0.5 }, 0.5)
    .add(() => {
      state.cur = 's1';
      showHud('s1', 0.6);
      announce('s1');
      pcBtn.focus({ preventScroll: true });
    }, 0.6);
}

boot().catch((e) => {
  console.error(e);
  $('#open').textContent = 'Please reload';
});

// ============================================================ debug / test hooks
window.__invite = {
  gsap,
  get state() { return { cur: state.cur, busy: state.busy, depth: state.stack.length }; },
  go, replay,
  next: (o) => go(1, o || {}),
  prev: () => go(-1),
  resume: () => { pending?.play(); pending = null; },
  frames: () => (S3.hits || []).map((r) => {
    const a = toVP(S3.fit, r.x, r.y), b = toVP(S3.fit, r.x + r.w, r.y + r.h);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }),
  flags: FLAGS,
  revealDate: () => scratch.reveal(),
  scratchCleared: () => scratch.cleared(),
  fits: () => Object.fromEntries(ORDER.map((id) => [id, scenes[id].fit])),
  // viewport-space targets for automated tests
  targets: () => {
    const r = (n) => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, cx: b.x + b.width / 2, cy: b.y + b.height / 2 }; };
    const pc = toVP(S1.fit, qc.x + (S1.pc?.dx || 0), qc.y + (S1.pc?.dy || 0));
    return { postcard: { cx: pc.x, cy: pc.y }, frames: frameEls.map(r), scratch: r(scratchCanvas), venue: r(locBtn), venueText: (() => { const p = toVP(S4.fit, (V[0] + V[2]) / 2, (V[1] + V[3]) / 2); return { cx: p.x, cy: p.y }; })(), replay: r(replayBtn) };
  },
};
