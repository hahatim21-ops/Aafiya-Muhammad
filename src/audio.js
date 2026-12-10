// Web Audio music: fade in on the unlocking tap, gapless-ish loop with a short
// crossfade at the loop point, mute toggle and pause on tab hide.
import { CONFIG } from './config.js';

export class Music {
  constructor(url) {
    this.url = url;
    this.data = null;
    this.ctx = null;
    this.muted = false;
    this.started = false;
    this._timer = 0;
  }

  async preload() {
    const res = await fetch(this.url);
    if (!res.ok) throw new Error('music ' + res.status);
    this.data = await res.arrayBuffer();
  }

  // Must be called from inside a user gesture (the "Tap to open" tap).
  async start() {
    if (this.started) return;
    this.started = true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !this.data) return;
    this.ctx = new AC();
    this.ctx.resume?.();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);
    try {
      this.buffer = await new Promise((ok, fail) =>
        this.ctx.decodeAudioData(this.data.slice(0), ok, fail),
      );
    } catch (e) {
      console.warn('music decode failed', e);
      return;
    }
    const now = this.ctx.currentTime;
    this.master.gain.setValueAtTime(0, now);
    this.master.gain.linearRampToValueAtTime(this.muted ? 0 : CONFIG.musicVolume, now + CONFIG.musicFadeIn);
    this._next = now + 0.05;
    this._schedule(true);
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else this.ctx.resume();
    });
  }

  _schedule(first = false) {
    const ctx = this.ctx;
    const xf = CONFIG.loopCrossfade;
    const dur = this.buffer.duration;
    const at = this._next;
    if (!first && at - ctx.currentTime > 4) {
      // context was suspended (tab hidden): don't stack sources, just check again later
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this._schedule(), 1000);
      return;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = ctx.createGain();
    src.connect(g).connect(this.master);
    g.gain.setValueAtTime(first ? 1 : 0, at);
    if (!first) g.gain.linearRampToValueAtTime(1, at + xf);
    g.gain.setValueAtTime(1, at + dur - xf);
    g.gain.linearRampToValueAtTime(0, at + dur);
    src.start(at);
    src.stop(at + dur + 0.05);
    this._next = at + dur - xf;
    // schedule the next one ~2 s before it is needed (timer pauses with the tab, ctx too)
    const wait = Math.max(0.2, this._next - ctx.currentTime - 2);
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this._schedule(), wait * 1000);
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(m ? 0 : CONFIG.musicVolume, t + 0.35);
  }
}
