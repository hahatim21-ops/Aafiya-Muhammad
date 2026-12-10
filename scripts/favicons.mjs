// Renders the A&M monogram to favicon PNGs (uses the real Great Vibes font via the dev page).
import { chromium } from 'playwright';
const url = process.argv[2] || 'http://localhost:5173/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 600, height: 600 } });
await page.goto(url);
await page.waitForFunction(() => document.fonts.status === 'loaded');
await page.waitForFunction(() => { const i = document.querySelector('#introMono .mg-logo'); return i && i.getBBox().width > 0; });
await page.waitForTimeout(500);
await page.evaluate(async () => {
  await document.fonts.load('68px "Great Vibes"');
  const svg = document.querySelector('#introMono svg').cloneNode(true);
  document.body.innerHTML = '';
  Object.assign(document.body.style, { margin: 0, background: 'transparent' });
  const wrap = document.createElement('div');
  Object.assign(wrap.style, { width: '512px', height: '512px', borderRadius: '50%', background: '#fbf3ea', display: 'grid', placeItems: 'center' });
  svg.style.width = '470px';
  svg.style.height = '470px';
  wrap.appendChild(svg);
  document.body.appendChild(wrap);
});
const el = await page.$('div');
for (const [name, size] of [['favicon-32.png', 32], ['apple-touch-icon.png', 180], ['icon-512.png', 512]]) {
  await page.setViewportSize({ width: 600, height: 600 });
  const buf = await el.screenshot({ omitBackground: true });
  const p2 = await browser.newPage();
  await p2.setContent(`<img id=i src="data:image/png;base64,${buf.toString('base64')}" style="width:${size}px;height:${size}px;display:block">`);
  await (await p2.$('#i')).screenshot({ path: `public/${name}`, omitBackground: true });
  await p2.close();
}
await browser.close();
console.log('favicons written');
