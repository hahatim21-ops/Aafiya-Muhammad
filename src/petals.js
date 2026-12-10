// One shared Canvas 2D particle layer: procedurally drawn bezier petals in 3 depth
// layers (size / speed / blur), sine drift, 3D-ish flip (scaleX oscillation), rotation.
// Also used for the gold sparkle + petal burst when the date is revealed.

const COLORS = [
  ['#fde9ec', '#f2a9b8'], // blush
  ['#fbd5dd', '#e98aa2'], // pink
  ['#fff6ea', '#f1d2bf'], // cream
  ['#fbdfe2', '#e7a1ad'], // rose
];
const LAYERS = [
  { size: 9, speed: 26, blur: 1.6, alpha: 0.55, share: 0.35 }, // far
  { size: 14, speed: 42, blur: 0.5, alpha: 0.85, share: 0.4 }, // mid
  { size: 21, speed: 64, blur: 0, alpha: 0.95, share: 0.25 }, // near
];

function petalSprite(c0, c1, size, blur, dpr) {
  const pad = 4 + blur * 3;
  const S = Math.ceil((size + pad * 2) * dpr);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.translate(S / dpr / 2, S / dpr / 2);
  if (blur && 'filter' in g) g.filter = `blur(${blur}px)`;
  const h = size, w = size * 0.62;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.bezierCurveTo(-w * 0.95, h * 0.18, -w * 0.62, -h * 0.5, -w * 0.12, -h * 0.46);
  g.quadraticCurveTo(0, -h * 0.36, w * 0.12, -h * 0.46); // notch at the tip
  g.bezierCurveTo(w * 0.62, -h * 0.5, w * 0.95, h * 0.18, 0, h / 2);
  g.closePath();
  const gr = g.createRadialGradient(-w * 0.15, -h * 0.1, 1, 0, 0, h * 0.62);
  gr.addColorStop(0, c0);
  gr.addColorStop(1, c1);
  g.fillStyle = gr;
  g.fill();
  // subtle shading + vein
  g.globalAlpha = 0.25;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 0.6;
  g.beginPath();
  g.moveTo(0, h * 0.42);
  g.quadraticCurveTo(w * 0.05, 0, 0, -h * 0.3);
  g.stroke();
  return cv;
}

function sparkSprite(dpr) {
  const S = Math.ceil(24 * dpr);
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.scale(dpr, dpr);
  g.translate(12, 12);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 12);
  gr.addColorStop(0, 'rgba(255,248,220,1)');
  gr.addColorStop(0.25, 'rgba(244,206,120,0.85)');
  gr.addColorStop(1, 'rgba(230,180,90,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 12, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,252,240,0.95)';
  g.beginPath(); // 4-point star
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 1.3 : 7;
    const a = (i * Math.PI) / 4;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.fill();
  return cv;
}

const rand = (a, b) => a + Math.random() * (b - a);

export class Petals {
  constructor(canvas, { count, reduced }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.count = Math.max(4, Math.round(count * (reduced ? 0.3 : 1)));
    this.reduced = reduced;
    this.items = [];
    this.fx = [];
    this.zones = []; // spawn zones in viewport px: {x0,y0,x1,y1}
    this.push = 0; // vertical impulse (parallax during slides)
    this.paused = false;
    this.t = 0;
    document.addEventListener('visibilitychange', () => (this.paused = document.hidden));
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = Math.min(dpr, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    if (!this.sprites) {
      this.sprites = LAYERS.map((L) => COLORS.map(([a, b]) => petalSprite(a, b, L.size, L.blur, this.dpr)));
      this.spark = sparkSprite(this.dpr);
    }
    if (!this.items.length) for (let i = 0; i < this.count; i++) this.items.push(this._spawn(true));
  }

  _spawn(initial = false, fromZone = Math.random() < 0.45) {
    const r = Math.random();
    const li = r < LAYERS[0].share ? 0 : r < LAYERS[0].share + LAYERS[1].share ? 1 : 2;
    const L = LAYERS[li];
    let x = rand(-20, this.w + 20), y = initial ? rand(-this.h * 0.1, this.h) : rand(-60, -20);
    if (!initial && fromZone && this.zones.length) {
      const z = this.zones[(Math.random() * this.zones.length) | 0];
      x = rand(z.x0, z.x1);
      y = rand(z.y0, z.y1);
    }
    return {
      li, x, y,
      sprite: this.sprites[li][(Math.random() * COLORS.length) | 0],
      vy: L.speed * rand(0.75, 1.25),
      drift: rand(10, 28) * (li + 1) * 0.5,
      f: rand(0.35, 0.8),
      ph: rand(0, 6.28),
      rot: rand(0, 6.28),
      vr: rand(-1.2, 1.2),
      ff: rand(0.8, 2.2),
      fph: rand(0, 6.28),
      alpha: L.alpha,
      born: this.t,
    };
  }

  impulse(v) { this.push = v; }

  burst(x, y, n = 14, sparks = 26) {
    for (let i = 0; i < n; i++) {
      const p = this._spawn(false, false);
      const a = rand(-Math.PI, 0), sp = rand(80, 260);
      Object.assign(p, { x, y, bx: Math.cos(a) * sp, by: Math.sin(a) * sp, burst: true });
      this.fx.push(p);
    }
    for (let i = 0; i < sparks; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(40, 220);
      this.fx.push({ spark: true, x: x + rand(-60, 60), y: y + rand(-20, 20), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, life: rand(0.7, 1.4), age: 0, s: rand(0.5, 1.2) });
    }
  }

  frame(dt) {
    if (this.paused || !this.w) return;
    this.t += dt;
    const g = this.ctx;
    const d = this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.push *= Math.pow(0.12, dt);
    const draw = (p, sc = 1) => {
      const flip = Math.cos(this.t * p.ff + p.fph);
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const sx = (0.25 + 0.75 * Math.abs(flip)) * sc;
      g.setTransform(c * sx * d, s * sx * d, -s * sc * d, c * sc * d, p.x * d, p.y * d);
      g.globalAlpha = p.alpha * (p.fade ?? 1);
      const S = p.sprite.width / d;
      g.drawImage(p.sprite, -S / 2, -S / 2, S, S);
    };
    for (let i = 0; i < this.items.length; i++) {
      const p = this.items[i];
      p.y += (p.vy + this.push * (p.li + 1) * 0.6) * dt;
      p.x += Math.sin(this.t * p.f + p.ph) * p.drift * dt + 8 * dt;
      p.rot += p.vr * dt;
      p.fade = Math.min(1, (this.t - p.born) / 0.8);
      if (p.y > this.h + 30 || p.y < -this.h * 0.6 || p.x > this.w + 40) this.items[i] = this._spawn();
      else draw(p);
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const p = this.fx[i];
      if (p.spark) {
        p.age += dt;
        if (p.age > p.life) { this.fx.splice(i, 1); continue; }
        p.vx *= Math.pow(0.3, dt); p.vy = p.vy * Math.pow(0.3, dt) + 30 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        const k = 1 - p.age / p.life;
        g.setTransform(d * p.s, 0, 0, d * p.s, p.x * d, p.y * d);
        g.globalAlpha = k * (0.6 + 0.4 * Math.sin(p.age * 30));
        g.drawImage(this.spark, -12, -12, 24, 24);
      } else {
        p.bx *= Math.pow(0.25, dt); p.by = p.by * Math.pow(0.25, dt) + 60 * dt;
        p.x += p.bx * dt + Math.sin(this.t * p.f + p.ph) * p.drift * dt;
        p.y += (p.by + p.vy * 0.5) * dt;
        p.rot += p.vr * dt * 2;
        if (p.y > this.h + 30) { this.fx.splice(i, 1); continue; }
        draw(p, 1.1);
      }
    }
    g.globalAlpha = 1;
  }
}
