// Scratch-to-reveal gold foil over the date block (Canvas 2D, destination-out strokes).
import gsap from 'gsap';
import { CONFIG } from './config.js';

export class Scratch {
  constructor(canvas, hand, { onReveal, onStart }) {
    this.canvas = canvas;
    this.hand = hand;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });
    this.onReveal = onReveal;
    this.onStart = onStart;
    this.revealed = false;
    this.started = false;
    this.strokes = 0;
    this.down = false;
    this._bind();
  }

  // cssW/cssH: on-screen size of the canvas in css px
  resize(cssW, cssH, dpr) {
    const k = Math.min(dpr, 2);
    const w = Math.max(2, Math.round(cssW * k)), h = Math.max(2, Math.round(cssH * k));
    if (w === this.canvas.width && h === this.canvas.height) return;
    let old = null;
    if (this.painted && !this.revealed) {
      old = document.createElement('canvas');
      old.width = this.canvas.width; old.height = this.canvas.height;
      old.getContext('2d').drawImage(this.canvas, 0, 0);
    }
    this.canvas.width = w;
    this.canvas.height = h;
    this.k = k;
    this.radius = Math.max(6, CONFIG.scratchBrush * k);
    if (old) {
      this.ctx.drawImage(old, 0, 0, w, h);
    } else if (!this.revealed) this.paint();
  }

  _round(g, w, h, r) {
    g.beginPath();
    g.moveTo(r, 0); g.arcTo(w, 0, w, h, r); g.arcTo(w, h, 0, h, r); g.arcTo(0, h, 0, 0, r); g.arcTo(0, 0, w, 0, r);
    g.closePath();
  }

  paint() {
    const g = this.ctx, w = this.canvas.width, h = this.canvas.height, k = this.k;
    g.save();
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    this._round(g, w, h, Math.min(h * 0.18, 22 * k));
    g.clip();
    // base foil
    const base = g.createLinearGradient(0, 0, w, h);
    base.addColorStop(0, '#c9a25a');
    base.addColorStop(0.28, '#f1dca2');
    base.addColorStop(0.5, '#d4ad62');
    base.addColorStop(0.72, '#f6e6b6');
    base.addColorStop(1, '#b98b44');
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    // brushed noise
    const n = Math.round((w * h) / (60 * k));
    for (let i = 0; i < n; i++) {
      const v = Math.random();
      g.fillStyle = v > 0.5 ? `rgba(255,248,220,${0.08 + Math.random() * 0.14})` : `rgba(120,80,30,${0.05 + Math.random() * 0.1})`;
      g.fillRect(Math.random() * w, Math.random() * h, (1 + Math.random() * 5) * k, 0.8 * k);
    }
    // sheen band
    const sh = g.createLinearGradient(w * 0.15, 0, w * 0.6, h);
    sh.addColorStop(0, 'rgba(255,255,255,0)');
    sh.addColorStop(0.5, 'rgba(255,253,240,0.45)');
    sh.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sh;
    g.fillRect(0, 0, w, h);
    // inner border
    g.strokeStyle = 'rgba(255,246,214,0.75)';
    g.lineWidth = 1.5 * k;
    this._round(g, w, h, Math.min(h * 0.18, 22 * k));
    g.save(); g.translate(w * 0.03, h * 0.06); g.scale(0.94, 0.88);
    this._round(g, w, h, Math.min(h * 0.18, 22 * k)); g.restore();
    g.stroke();
    // label
    const fs = Math.min(h * 0.2, w * 0.075);
    g.font = `600 ${fs}px "Cormorant Garamond", Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,250,235,0.65)';
    g.fillText('Scratch to reveal ✨', w / 2, h * 0.42 + 1.2 * k);
    g.fillStyle = '#6e4b1c';
    g.fillText('Scratch to reveal ✨', w / 2, h * 0.42);
    g.font = `italic 500 ${fs * 0.62}px "Cormorant Garamond", Georgia, serif`;
    g.fillStyle = 'rgba(94,62,22,0.85)';
    g.fillText('the date', w / 2, h * 0.64);
    g.restore();
    this.painted = true;
  }

  _pt(e) {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * this.canvas.width, ((e.clientY - r.top) / r.height) * this.canvas.height];
  }

  _stroke(a, b) {
    const g = this.ctx;
    g.globalCompositeOperation = 'destination-out';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = this.radius * 2;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0] + 0.01, b[1]);
    g.stroke();
    g.globalCompositeOperation = 'source-over';
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      if (this.revealed) return;
      e.preventDefault();
      c.setPointerCapture?.(e.pointerId);
      this.down = true;
      this.last = this._pt(e);
      this._stroke(this.last, this.last);
      if (!this.started) {
        this.started = true;
        this.onStart?.();
        gsap.to(this.hand, { autoAlpha: 0, duration: 0.3 });
      }
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.down || this.revealed) return;
      e.preventDefault();
      // use coalesced samples where available so fast strokes have no gaps
      const evs = e.getCoalescedEvents?.() || [e];
      for (const ev of evs.length ? evs : [e]) {
        const p = this._pt(ev);
        this._stroke(this.last, p);
        this.last = p;
      }
      if (++this.strokes % 6 === 0) this._measure();
    });
    const up = () => {
      if (!this.down) return;
      this.down = false;
      this._measure();
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', up);
  }

  cleared() {
    const { width: w, height: h } = this.canvas;
    const d = this.ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(3, Math.round(6 * this.k));
    let tot = 0, clr = 0;
    const m = Math.min(h * 0.18, 22 * this.k);
    for (let y = Math.round(m / 2); y < h - m / 2; y += step) {
      for (let x = Math.round(m / 2); x < w - m / 2; x += step) {
        tot++;
        if (d[(y * w + x) * 4 + 3] < 40) clr++;
      }
    }
    return tot ? clr / tot : 0;
  }

  _measure() {
    if (this.revealed) return;
    if (this.cleared() >= CONFIG.scratchThreshold) this.reveal();
  }

  reveal() {
    if (this.revealed) return;
    this.revealed = true;
    this.down = false;
    gsap.to(this.canvas, { autoAlpha: 0, duration: 0.5, ease: 'power1.out' });
    gsap.to(this.hand, { autoAlpha: 0, duration: 0.2 });
    try { navigator.vibrate?.(30); } catch { /* not supported */ }
    this.onReveal?.();
  }

  reset() {
    this.revealed = false;
    this.started = false;
    this.strokes = 0;
    gsap.set(this.canvas, { autoAlpha: 1 });
    gsap.set(this.hand, { autoAlpha: 1 });
    if (this.k) this.paint();
  }
}
