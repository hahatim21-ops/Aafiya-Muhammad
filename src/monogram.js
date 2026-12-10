// A&M monogram: the couple's calligraphic logo (tinted rose, transparent) inside the gold ring.
// The logo is a diagonal flourish, so its box can be wider than the ring's inner circle
// without the strokes touching it; it sits a touch above centre to clear the sprig.
export const monogramSVG = (id = 'mg', href = '', aspect = 1.4) => {
  const w = 134, h = w / aspect;
  const logo = href ? `  <image class="mg-logo" href="${href}" x="${(100 - w / 2).toFixed(2)}" y="${(96 - h / 2).toFixed(2)}" width="${w}" height="${h.toFixed(2)}" preserveAspectRatio="xMidYMid meet"/>` : '';
  return `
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
${logo}
</svg>`;
};
