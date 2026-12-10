// A&M monogram in the gold/rose script style of the artwork (SVG).
export const monogramSVG = (id = 'mg') => `
<svg class="monogram" viewBox="0 0 200 200" role="img" aria-label="A and M monogram">
  <defs>
    <linearGradient id="${id}-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#e9c987"/>
      <stop offset="0.45" stop-color="#b98a46"/>
      <stop offset="1" stop-color="#d9b06b"/>
    </linearGradient>
    <linearGradient id="${id}-rose" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#c98b86"/>
      <stop offset="1" stop-color="#9c5a5c"/>
    </linearGradient>
  </defs>
  <circle class="mg-ring" cx="100" cy="100" r="86" fill="none" stroke="url(#${id}-gold)" stroke-width="1.4"/>
  <circle class="mg-ring2" cx="100" cy="100" r="80" fill="none" stroke="url(#${id}-gold)" stroke-width="0.6" stroke-dasharray="1.5 3.5"/>
  <g class="mg-sprig" fill="none" stroke="url(#${id}-gold)" stroke-width="1" stroke-linecap="round">
    <path d="M60 168 C 80 178, 120 178, 140 168"/>
    <path d="M75 172 q -6 -8 -14 -6 M88 175 q -4 -9 -12 -9 M112 175 q 4 -9 12 -9 M125 172 q 6 -8 14 -6"/>
  </g>
  <g class="mg-flowers">
    <circle cx="100" cy="176" r="3.2" fill="#e8a5ae"/>
    <circle cx="94" cy="178" r="2.2" fill="#f2c6cb"/>
    <circle cx="106" cy="178" r="2.2" fill="#f2c6cb"/>
  </g>
  <g class="mg-letters">
  <text x="70" y="118" text-anchor="middle" font-family="'Great Vibes', cursive" font-size="68" fill="url(#${id}-rose)">A</text>
  <text x="101" y="116" text-anchor="middle" font-family="'Great Vibes', cursive" font-size="34" fill="url(#${id}-gold)">&amp;</text>
  <text x="134" y="122" text-anchor="middle" font-family="'Great Vibes', cursive" font-size="68" fill="url(#${id}-rose)">M</text>
  </g>
</svg>`;

// Great Vibes has long swashes, so the nominal x positions are not the visual
// centre. Once the font is in, measure the real ink box and move/scale the
// letters so they sit centred inside the inner ring (and never touch it).
export async function centerMonogram(svg) {
  const g = svg.querySelector('.mg-letters');
  if (!g) return;
  try { await document.fonts.load('68px "Great Vibes"'); await document.fonts.ready; } catch {}
  g.removeAttribute('transform');
  const b = g.getBBox();
  if (!b.width) return;
  const k = Math.min(1, 116 / b.width, 84 / b.height); // fits well inside r=80
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  g.setAttribute('transform', `translate(100 96) scale(${k.toFixed(4)}) translate(${(-cx).toFixed(2)} ${(-cy).toFixed(2)})`);
}
