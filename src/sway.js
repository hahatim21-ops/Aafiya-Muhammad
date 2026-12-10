// "Flowers moving": a tiny WebGL pass that renders a scene's base plate with
// UV displacement = low-frequency animated noise x the scene's sway mask.
// Text, faces of buildings and the scratch zone are black in the mask, so they never move.

const VS = `
attribute vec2 p;
varying vec2 v;
void main(){
  v = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
uniform sampler2D uImg;
uniform sampler2D uMask;
uniform float uT;
uniform float uAmp;   // displacement in stage px
uniform vec2 uPx;     // 1 / stage size
uniform vec2 uSize;   // stage size
uniform vec4 uGlow[MAXG];   // x, y, r (stage px), soft (0/1)
uniform float uGlowI[MAXG]; // flicker intensity (0 = off)
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main(){
  float m = texture2D(uMask, v).r;
  vec2 d = vec2(0.0);
  if (m > 0.004) {
    float w = uT * 1.2566;               // ~5 s breeze period
    vec2 q = v * vec2(4.0, 7.0);
    d.x = sin(w + q.y * 1.7 + n(q + uT * 0.15) * 3.0);
    d.y = cos(w * 0.8 + q.x * 1.3 + n(q * 1.7 - uT * 0.1) * 3.0) * 0.55;
    d += (vec2(n(q * 2.3 + uT * 0.4), n(q * 2.3 - uT * 0.37)) - 0.5) * 0.9;
    d *= m * uAmp;
  }
  vec3 c = texture2D(uImg, clamp(v + d * uPx, 0.0, 1.0)).rgb;
  // lantern / lamp glows, blended exactly like CSS mix-blend-mode: screen
  vec2 sp = v * uSize;
  vec3 g = vec3(0.0);
  for (int i = 0; i < MAXG; i++) {
    float I = uGlowI[i];
    if (I <= 0.0) continue;
    vec4 G = uGlow[i];
    float r = length(sp - G.xy) / G.z;
    if (r >= 1.0) continue;
    float a = r < 0.45 ? mix(0.95, 0.45, r / 0.45) : mix(0.45, 0.0, (r - 0.45) / 0.55);
    vec3 col = mix(vec3(1.0, 0.925, 0.706), vec3(1.0, 0.77, 0.47), smoothstep(0.0, 0.6, r));
    if (G.w > 0.5) { a *= 0.75; col = vec3(1.0, 0.89, 0.67); }
    g = 1.0 - (1.0 - g) * (1.0 - col * a * I);
  }
  c = 1.0 - (1.0 - c) * (1.0 - g);
  gl_FragColor = vec4(c, 1.0);
}`;
const MAXG = 12;

export class SwayLayer {
  constructor(canvas, img, mask, W, H) {
    this.canvas = canvas;
    this.img = img;
    this.mask = mask;
    this.W = W;
    this.H = H;
    this.ok = false;
    this.amp = 2.2; // stage px; updated on layout
    this.gust = 1;
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'low-power' });
    if (!gl) return;
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ok = false; canvas.style.opacity = 0; });
    canvas.addEventListener('webglcontextrestored', () => this._init());
    this._init();
  }

  _init() {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    try {
      const pr = gl.createProgram();
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `#define MAXG ${MAXG}
` + FS));
      gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link');
      gl.useProgram(pr);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(pr, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = (unit, source, fmt) => {
        const t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, fmt, fmt, gl.UNSIGNED_BYTE, source);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      };
      tex(0, this.img, gl.RGB);
      tex(1, this.mask, gl.LUMINANCE);
      gl.uniform1i(gl.getUniformLocation(pr, 'uImg'), 0);
      gl.uniform1i(gl.getUniformLocation(pr, 'uMask'), 1);
      this.uT = gl.getUniformLocation(pr, 'uT');
      this.uAmp = gl.getUniformLocation(pr, 'uAmp');
      gl.uniform2f(gl.getUniformLocation(pr, 'uPx'), 1 / this.W, 1 / this.H);
      gl.uniform2f(gl.getUniformLocation(pr, 'uSize'), this.W, this.H);
      this.uGlow = gl.getUniformLocation(pr, 'uGlow');
      this.uGlowI = gl.getUniformLocation(pr, 'uGlowI');
      this.glowI = new Float32Array(MAXG);
      if (this.glows) this.setGlows(this.glows);
      this.ok = true;
    } catch (e) {
      console.warn('sway layer disabled:', e.message);
      this.ok = false;
    }
  }

  // glows: [{x, y, r, soft}] in stage px; flicker computed per frame on the CPU (cheap uniforms)
  setGlows(list) {
    this.glows = list.slice(0, MAXG);
    if (!this.ok) return;
    const a = new Float32Array(MAXG * 4);
    this.glows.forEach((g, i) => a.set([g.x, g.y, g.r, g.soft ? 1 : 0], i * 4));
    this.gl.uniform4fv(this.uGlow, a);
    this.seeds = this.glows.map(() => [Math.random() * 6.28, 0.6 + Math.random() * 1.2, Math.random() * 6.28, 1.7 + Math.random() * 2.3]);
  }

  // device-pixel size: never more pixels than the source texture, nor than the screen needs
  resize(cssScale, dpr, zoom = 1) {
    if (!this.ok) return;
    const k = Math.min(1, (cssScale * Math.min(dpr, 2) * zoom * this.W) / this.img.naturalWidth);
    const w = Math.round(this.img.naturalWidth * k);
    const h = Math.round((w * this.H) / this.W);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }
    // amplitude ~2.2 css px, expressed in stage px
    this.amp = Math.min(7, 2.2 / cssScale) * (this.reduced ? 0.4 : 1);
  }

  render(t, gust) {
    if (!this.ok) return false;
    const gl = this.gl;
    gl.uniform1f(this.uT, t % 3600);
    gl.uniform1f(this.uAmp, this.amp * gust);
    if (this.glows?.length) {
      const I = this.glowI;
      for (let i = 0; i < this.glows.length; i++) {
        const [p1, f1, p2, f2] = this.seeds[i];
        // soft, irregular candle flicker in 0.55..0.9
        const n = 0.5 + 0.3 * Math.sin(t * f1 + p1) + 0.2 * Math.sin(t * f2 + p2);
        I[i] = this.staticGlow ? 0.72 : 0.55 + 0.35 * n;
      }
      gl.uniform1fv(this.uGlowI, I);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!this.shown) {
      this.shown = true;
      this.canvas.style.opacity = 1;
      this.onShown?.();
    }
    return true;
  }
}

// Shared breeze: slow base with occasional gusts
export function makeBreeze() {
  let gust = 1, target = 1, next = 4;
  return (t, dt) => {
    if (t > next) {
      target = Math.random() < 0.35 ? 1.6 + Math.random() * 0.6 : 0.8 + Math.random() * 0.35;
      next = t + 2.5 + Math.random() * 4;
    }
    gust += (target - gust) * Math.min(1, dt * 0.8);
    return gust;
  };
}
