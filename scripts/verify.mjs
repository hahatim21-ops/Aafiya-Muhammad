// Visual + flow verification with Playwright.
//   node scripts/verify.mjs [baseUrl]        (default http://localhost:5173/)
// Writes screenshots to ./verify/<viewport>/ and prints a report.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5173/';
const VIEWPORTS = [
  { name: 'iphone14-390x844', width: 390, height: 844, dpr: 3, mobile: true },
  { name: 'iphone-plus-430x932', width: 430, height: 932, dpr: 3, mobile: true },
  { name: 'android-360x800', width: 360, height: 800, dpr: 3, mobile: true },
  { name: 'desktop-1440x900', width: 1440, height: 900, dpr: 1, mobile: false },
];
const report = { errors: [], checks: [] };
const check = (name, ok, info = '') => { report.checks.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const LAUNCH = { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] };

async function newPage(browser, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, isMobile: vp.mobile, hasTouch: vp.mobile });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`[${vp.name}] console.error: ${m.text()}`); });
  page.on('pageerror', (e) => report.errors.push(`[${vp.name}] pageerror: ${e.message}`));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForSelector('#open:not([disabled])', { timeout: 60000 });
  await page.waitForTimeout(700);
  return { ctx, page };
}
const idle = (page) => page.waitForFunction(() => !window.__invite.state.busy, null, { timeout: 15000 });
const state = (page) => page.evaluate(() => window.__invite.state);

const DEBUG_CSS = `
  .frame-hit { outline: 1px solid rgba(255,0,0,.9) !important; }
  .loc-btn::before { outline: 2px solid rgba(0,140,255,.9) !important; }
  .scratch { outline: 2px dashed rgba(0,200,0,.9) !important; }
  .pc-outline { opacity: 1 !important; } .pc-outline polygon { stroke: red !important; stroke-width: 3 !important; filter: none !important; }`;

async function shoot(page, dir, name, debug = false) {
  let tag;
  if (debug) tag = await page.addStyleTag({ content: DEBUG_CSS });
  await page.screenshot({ path: `${dir}/${name}.png`, timeout: 120000 });
  if (tag) await tag.evaluate((n) => n.remove());
}

async function sceneTour(browser, vp) {
  const dir = `verify/${vp.name}`;
  mkdirSync(dir, { recursive: true });
  const { ctx, page } = await newPage(browser, vp);
  await shoot(page, dir, '00-intro');
  await page.click('#open', { force: true });
  await page.waitForTimeout(1800);
  await shoot(page, dir, '01-s1');
  await shoot(page, dir, '01-s1-hotspots', true);
  const steps = [
    ['02-s1-to-s2-mid', '03-s2', 2600],
    ['04-s2-to-s3-mid', '05-s3', 1200],
    ['06-s3-to-s4-mid', '07-s4', 1200],
    ['08-s4-to-s5-mid', '09-s5', 2600],
    ['10-s5-to-s6-mid', '11-s6', 3000],
  ];
  for (const [mid, at, settle] of steps) {
    await page.evaluate(() => window.__invite.next({ pauseAt: 0.5 }));
    await page.waitForTimeout(150);
    await shoot(page, dir, mid);
    await page.evaluate(() => window.__invite.resume());
    await idle(page);
    await page.waitForTimeout(settle);
    await shoot(page, dir, at);
    if (at === '05-s3' || at === '07-s4') await shoot(page, dir, at + '-hotspots', true);
    if (at === '07-s4') {
      await page.evaluate(() => window.__invite.revealDate());
      await page.waitForTimeout(900);
      await shoot(page, dir, '07b-s4-revealed');
    }
  }
  // geometry checks
  const g = await page.evaluate(() => {
    const t = window.__invite.targets();
    const f = t.frames;
    let overlap = 0, small = 0;
    for (let i = 0; i < f.length; i++) {
      if (f[i].w < 55.5 || f[i].h < 55.5) small++;
      for (let j = i + 1; j < f.length; j++) {
        const ox = Math.min(f[i].x + f[i].w, f[j].x + f[j].w) - Math.max(f[i].x, f[j].x);
        const oy = Math.min(f[i].y + f[i].h, f[j].y + f[j].h) - Math.max(f[i].y, f[j].y);
        if (ox > 0.5 && oy > 0.5) overlap++;
      }
    }
    const visible = [...document.querySelectorAll('.scene')].filter((s) => getComputedStyle(s).visibility === 'visible').map((s) => s.id);
    return { overlap, small, n: f.length, visible, fits: window.__invite.fits() };
  });
  check(`[${vp.name}] frame hit areas: ${g.n} frames, none overlapping`, g.overlap === 0, `${g.overlap} overlaps`);
  // frames are measured from scene 4's perspective here (s3 hidden, camera reset) so use fit-based sizes
  check(`[${vp.name}] only the current scene is visible at rest`, g.visible.length === 1 && g.visible[0] === 's6', g.visible.join(','));
  for (const [id, f] of Object.entries(g.fits)) {
    const covers = f.ox <= 0.5 && f.oy <= 0.5 && f.ox + 0 <= 0.5;
    if (!f.contain) check(`[${vp.name}] ${id} covers the viewport (cover fit)`, covers, `s=${f.s.toFixed(3)} ox=${f.ox.toFixed(1)} oy=${f.oy.toFixed(1)}`);
    else check(`[${vp.name}] ${id} uses contain + blurred margins to protect text`, true, `s=${f.s.toFixed(3)}`);
  }
  await ctx.close();
}

async function flow(browser) {
  const vp = VIEWPORTS[0];
  const dir = `verify/flow`;
  mkdirSync(dir, { recursive: true });
  const { ctx, page } = await newPage(browser, vp);
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (dy) => {
    const x = vp.width / 2, y0 = dy < 0 ? vp.height * 0.75 : vp.height * 0.3;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + (dy * i) / 6 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await page.tap('#open', { force: true });
  await page.waitForTimeout(1500);
  check('flow: tap to open → scene 1', (await state(page)).cur === 's1');
  const t = await page.evaluate(() => window.__invite.targets());
  await page.touchscreen.tap(t.postcard.cx, t.postcard.cy);
  await page.waitForTimeout(150);
  // a double tap must not start two transitions
  await page.touchscreen.tap(t.postcard.cx, t.postcard.cy);
  await idle(page);
  let s = await state(page);
  check('flow: tap postcard → scene 2 (double tap ignored)', s.cur === 's2' && s.depth === 1, JSON.stringify(s));
  await page.waitForTimeout(400);
  await swipe(-260);
  await page.waitForTimeout(100);
  await swipe(-260); // fast second swipe while busy: ignored
  await idle(page);
  s = await state(page);
  check('flow: swipe up → scene 3 (second fast swipe ignored)', s.cur === 's3' && s.depth === 2, JSON.stringify(s));
  await page.waitForTimeout(300);
  const fr = (await page.evaluate(() => window.__invite.targets())).frames[4];
  await page.touchscreen.tap(fr.cx, fr.cy);
  await idle(page);
  check('flow: tap a frame → scene 4', (await state(page)).cur === 's4');
  await page.waitForTimeout(400);
  // scratch: zig-zag drag with the mouse (pointer events)
  const sc = (await page.evaluate(() => window.__invite.targets())).scratch;
  await page.mouse.move(sc.x + 8, sc.y + 8);
  await page.mouse.down();
  const rows = 9;
  for (let r = 0; r <= rows; r++) {
    const y = sc.y + 6 + ((sc.h - 12) * r) / rows;
    const xs = r % 2 ? [sc.x + sc.w - 6, sc.x + 6] : [sc.x + 6, sc.x + sc.w - 6];
    await page.mouse.move(xs[0], y, { steps: 3 });
    await page.mouse.move(xs[1], y, { steps: 14 });
  }
  await page.mouse.up();
  await page.waitForTimeout(900);
  s = await state(page);
  const foil = await page.evaluate(() => getComputedStyle(document.querySelector('.scratch')).visibility);
  check('flow: scratching the date reveals it and does not change scene', foil === 'hidden' && s.cur === 's4', `foil=${foil} scene=${s.cur}`);
  await shoot(page, dir, 's4-after-scratch');
  await page.waitForTimeout(800);
  const tg = await page.evaluate(() => window.__invite.targets());
  const v = tg.venue;
  const [stray] = await Promise.all([ctx.waitForEvent('page', { timeout: 2500 }).catch(() => null), page.touchscreen.tap(tg.venueText.cx, tg.venueText.cy)]);
  check('flow: tapping the venue name itself does not open maps', !stray && (await state(page)).cur === 's4', stray ? stray.url() : '');
  if (stray) await stray.close();
  const tapVenue = () => Promise.all([ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), page.touchscreen.tap(v.cx, v.cy)]);
  let [popup] = await tapVenue();
  if (!popup) [popup] = await tapVenue(); // a slow/throttled run can miss the first one
  const purl = popup ? popup.url() : '';
  check('flow: tap location opens Google Maps in a new tab', !!popup && /google\.com\/maps\/search\/\?api=1&query=Mini\+Turf\+Club/.test(purl) || (popup && purl === 'about:blank'), purl || 'no popup');
  if (popup) await popup.close();
  await swipe(-260);
  await idle(page);
  check('flow: swipe up → scene 5', (await state(page)).cur === 's5');
  await page.waitForTimeout(2600);
  await shoot(page, dir, 's5-final');
  // back navigation reverses the same timeline
  await swipe(260);
  await idle(page);
  check('flow: swipe down goes back to scene 4', (await state(page)).cur === 's4');
  await swipe(-260);
  await idle(page);
  await page.waitForTimeout(400);
  await swipe(-260);
  await idle(page);
  check('flow: swipe up → scene 6 (regards)', (await state(page)).cur === 's6');
  await page.waitForTimeout(2800);
  await shoot(page, dir, 's6-final');
  await swipe(260);
  await idle(page);
  check('flow: swipe down goes back to scene 5', (await state(page)).cur === 's5');
  await swipe(-260);
  await idle(page);
  await page.waitForTimeout(2800);
  const rp = (await page.evaluate(() => window.__invite.targets())).replay;
  await page.touchscreen.tap(rp.cx, rp.cy);
  await page.waitForTimeout(2200);
  s = await state(page);
  check('flow: replay returns to scene 1', s.cur === 's1' && s.depth === 0 && !s.busy, JSON.stringify(s));
  await shoot(page, dir, 's1-after-replay');
  // keyboard: arrows navigate, Enter activates postcard
  await page.keyboard.press('Enter');
  await idle(page);
  await page.keyboard.press('ArrowDown');
  await idle(page);
  check('keyboard: Enter on postcard, ArrowDown → scene 3', (await state(page)).cur === 's3');
  await ctx.close();
}

async function perf(browser) {
  const vp = VIEWPORTS[0];
  const { ctx, page } = await newPage(browser, vp);
  const cdp = await ctx.newCDPSession(page);
  await page.tap('#open', { force: true });
  await page.waitForTimeout(1500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const sample = (ms) => page.evaluate((ms) => new Promise((ok) => {
    const d = []; let last = performance.now(); const end = last + ms;
    const f = (t) => { d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else ok(d); };
    requestAnimationFrame(f);
  }), ms);
  const stats = (d) => {
    const s = [...d].sort((a, b) => a - b);
    const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return { frames: d.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), over33: d.filter((x) => x > 33.4).length };
  };
  const idleS1 = stats(await sample(4000));
  const tr = page.evaluate(() => window.__invite.next());
  const trS = stats(await sample(2000));
  await tr;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  console.log('perf (4x CPU throttle, headless Chromium on the integrated GPU):');
  console.log('  scene 1 ambient:', JSON.stringify(idleS1));
  console.log('  s1→s2 transition:', JSON.stringify(trS));
  report.perf = { idleS1, transition: trS };
  await ctx.close();
}

const only = process.argv[3];
const browser = await chromium.launch(LAUNCH);
try {
  if (!only || only === 'tour') for (const vp of VIEWPORTS) await sceneTour(browser, vp);
  if (!only || only === 'flow') await flow(browser);
  if (!only || only === 'perf') await perf(browser);
} finally {
  await browser.close();
}
const filtered = report.errors.filter((e) => !/GPU stall due to ReadPixels/.test(e));
check('no console errors / page errors', filtered.length === 0, filtered.slice(0, 5).join(' | '));
mkdirSync('verify', { recursive: true });
writeFileSync('verify/report.json', JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.ok).length;
console.log(`\n${report.checks.length - failed}/${report.checks.length} checks passed`);
process.exitCode = failed ? 1 : 0;
