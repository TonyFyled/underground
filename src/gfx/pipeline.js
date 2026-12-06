// Frame graph: reflection -> environment face -> HDR scene -> bloom -> motion blur + grade.
import * as THREE from 'three';
import { U } from './shared.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (frag, uniforms, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: 'precision highp float; varying vec2 vUv;\n' + frag, uniforms, defines, depthTest: false, depthWrite: false });
export const L_REFL = 1, L_ENV = 2, L_SHADOW = 3;
const SH = 2048;

export const QUALITY = {
  low: { name: 'Low', scale: 0.62, samples: 0, refl: 0.3, env: 64, bloom: 4, blur: 6, reflEvery: 2 },
  medium: { name: 'Medium', scale: 0.82, samples: 2, refl: 0.36, env: 64, bloom: 5, blur: 7, reflEvery: 2 },
  high: { name: 'High', scale: 1.0, samples: 2, refl: 0.42, env: 96, bloom: 5, blur: 8, reflEvery: 2 },
  ultra: { name: 'Ultra', scale: 1.35, samples: 4, refl: 0.65, env: 192, bloom: 6, blur: 14, reflEvery: 1 },
};

export class Pipeline {
  constructor(canvas, quality = 'high') {
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(1); r.autoClear = false; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.info.autoReset = false; r.sortObjects = true;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.qs = new THREE.Scene(); this.qs.add(this.quad); this.qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.vcam = new THREE.PerspectiveCamera(); this.vcam.layers.set(L_REFL); this.plane = new THREE.Vector4(0, 1, 0, 0); this.reflPoint = new THREE.Vector3(); this.reflNormal = new THREE.Vector3(0, 1, 0);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.inv = new THREE.Matrix4(); this.first = true; this.frame = 0; this.dyn = 1; this.envPos = new THREE.Vector3(); this.envHide = null; this._ra = new THREE.Vector3(); this._ro = new THREE.Vector3(); this._rh = new THREE.Vector3(); this._rl = new THREE.Matrix4(); this._rc = new THREE.Plane(); this._ru = new THREE.Vector4(); this._rf = new THREE.Vector4();
    this.fx = { blur: 1, boost: 0, nos: 0, shake: 0, vignette: 1, exposure: 1.3, sat: 1.0, flash: 0, fade: 0, drops: 0, aberr: 0, grade: new THREE.Vector3(1, 1, 1), bloom: 0.55 };
    this.makeShadows(); this.setQuality(quality);
  }
  setQuality(q) { this.qName = q; this.q = QUALITY[q]; this.w = 0; this.makeEnv(); this.resize(true); }

  /** Two sun shadow maps: one follows the player every frame, one covers the skyline and refreshes as you travel. */
  makeShadows() {
    const mk = () => { const d = new THREE.DepthTexture(SH, SH, THREE.UnsignedIntType); d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter; const t = new THREE.WebGLRenderTarget(SH, SH, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); t.depthTexture = d; return t; };
    this.mkSh = mk; this.scam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 2000); this.scam.layers.set(L_SHADOW); this.farAt = new THREE.Vector3(1e9, 0, 0); this.farSun = new THREE.Vector3(); this.sf = new THREE.Vector3(); this.shFocus = new THREE.Vector3();
  }
  castShadows(scene, cam) {
    if (U.uSunC.value.r <= 0.001) { U.uShOn.value = 0; return; }
    if (!this.shN) { this.noSh = U.uSh.value; this.shN = this.mkSh(); this.shW = this.mkSh(); }
    U.uSh.value = U.uShF.value = this.noSh; // never sample a map while drawing into it
    const D = U.uSunD.value, c = this.scam, r = this.r, st = r.state.buffers.color, draw = (rt, center, half, depth, M) => {
      c.left = c.bottom = -half; c.right = c.top = half; c.near = 1; c.far = depth * 2; c.up.set(0, 1, 0); c.position.copy(center).addScaledVector(D, depth); c.lookAt(center); c.updateMatrixWorld();
      // Snap to whole texels so edges do not crawl while driving.
      const t = (half * 2) / SH, e = c.matrixWorld.elements, ox = (center.x * e[0] + center.y * e[1] + center.z * e[2]) % t, oy = (center.x * e[4] + center.y * e[5] + center.z * e[6]) % t; c.position.x -= e[0] * ox + e[4] * oy; c.position.y -= e[1] * ox + e[5] * oy; c.position.z -= e[2] * ox + e[6] * oy; c.updateMatrixWorld(); c.updateProjectionMatrix();
      M.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
      U.uShOn.value = 0; U.uPass.value = 2; r.setRenderTarget(rt); st.setMask(false); st.setLocked(true); r.clear(false, true, false); r.render(scene, c); st.setLocked(false); st.setMask(true); U.uPass.value = 0;
    };
    cam.getWorldDirection(this.sf); this.sf.y = 0; this.sf.normalize(); const f = this.shFocus.copy(cam.position).addScaledVector(this.sf, 52); f.y = this.reflPoint.y;
    draw(this.shN, f, 88, 330, U.uShM.value); if (this.farAt.distanceToSquared(f) > 5200 || this.farSun.distanceToSquared(D) > 1e-5) { this.farAt.copy(f); this.farSun.copy(D); draw(this.shW, f, 640, 900, U.uShFM.value); } U.uSh.value = this.shN.depthTexture; U.uShF.value = this.shW.depthTexture; U.uShOn.value = 1;
  }

  makeEnv() {
    this.env?.dispose(); const t = (this.env = new THREE.WebGLCubeRenderTarget(this.q.env, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    const D = [[1, 0, 0, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, 1, 0, 0, 0, -1], [0, -1, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0], [0, 0, -1, 0, 1, 0]];
    this.ecams = D.map(([x, y, z, a, b, c]) => { const k = new THREE.PerspectiveCamera(-90, 1, 0.5, 420); k.up.set(a, b, c); k.lookAt(x, y, z); k.layers.set(L_ENV); return k; });
    U.uEnv.value = t.texture; this.envFace = 0; this.envInit = 0;
  }

  resize(force = false) {
    const c = this.r.domElement, cw = c.clientWidth || innerWidth, ch = c.clientHeight || innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    // The scene renders at a dynamic fraction of the output; a sharpening pass scales it to the canvas.
    // Small windows spend the pixels they save on sharpness, up to the display's own density.
    const budget = matchMedia('(pointer: coarse)').matches ? 0.75e6 : 1.3e6, full = Math.min(dpr, this.q.scale * Math.max(1, Math.sqrt(budget / Math.max(cw * ch, 1)))), s = full * this.dyn, w = Math.max(320, Math.round((cw * s) / 8) * 8), h = Math.max(180, Math.round((ch * s) / 8) * 8), ow = Math.max(320, Math.round(cw * full)), oh = Math.max(180, Math.round(ch * full));
    if (ow !== this.ow || oh !== this.oh) { this.ow = ow; this.oh = oh; this.r.setSize(ow, oh, false); }
    if (!force && w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.main, this.refl, this.half, ...(this.mips || []), ...(this.ups || []), this.ldr]) t?.dispose();
    const HF = { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F', depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.q.samples }); this.main.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    const rw = Math.round(w * this.q.refl), rh = Math.round(h * this.q.refl); this.refl = new THREE.WebGLRenderTarget(rw, rh, { type: THREE.HalfFloatType, format: THREE.RGBFormat, internalFormat: 'R11F_G11F_B10F', generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); U.uRefl.value = this.refl.texture;
    this.mips = []; this.ups = []; let a = w >> 1, b = h >> 1; for (let i = 0; i < this.q.bloom; i++) { this.mips.push(new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), HF)); this.ups.push(new THREE.WebGLRenderTarget(Math.max(2, a), Math.max(2, b), HF)); a >>= 1; b >>= 1; }
    this.ldr = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    if (!this.mDown) this.makePasses();
    this.first = true;
  }

  makePasses() {
    this.mDown = pass(`uniform sampler2D t; uniform vec2 px; uniform float first, thr; vec3 s(vec2 o){ return min(texture2D(t, vUv + o * px).rgb, vec3(60.0)); } float k(vec3 c){ return 1.0 / (1.0 + max(c.r, max(c.g, c.b)) * 0.25); }
      void main(){ vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2)), d = s(vec2(-2, 0)), e = s(vec2(0)), f = s(vec2(2, 0)), g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2)), j = s(vec2(-1, 1)), l = s(vec2(1, 1)), m = s(vec2(-1, -1)), n = s(vec2(1, -1)); vec3 r;
        if (first > 0.5) { vec3 q0 = (j + l + m + n) * 0.25, q1 = (a + b + d + e) * 0.25, q2 = (b + c + e + f) * 0.25, q3 = (d + e + g + h) * 0.25, q4 = (e + f + h + i) * 0.25; float w0 = k(q0) * 0.5, w1 = k(q1) * 0.125, w2 = k(q2) * 0.125, w3 = k(q3) * 0.125, w4 = k(q4) * 0.125; r = (q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4); float l2 = max(r.r, max(r.g, r.b)); r *= smoothstep(thr, thr * 3.4, l2); }
        else r = (j + l + m + n) * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + e * 0.125; gl_FragColor = vec4(r, 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 }, thr: { value: 0.55 } });
    this.mUp = pass(`uniform sampler2D t, u; uniform vec2 px; uniform float w; void main(){ vec3 r = texture2D(t, vUv).rgb * 4.0; r += (texture2D(t, vUv + vec2(px.x, 0)).rgb + texture2D(t, vUv - vec2(px.x, 0)).rgb + texture2D(t, vUv + vec2(0, px.y)).rgb + texture2D(t, vUv - vec2(0, px.y)).rgb) * 2.0; r += texture2D(t, vUv + px).rgb + texture2D(t, vUv - px).rgb + texture2D(t, vUv + vec2(px.x, -px.y)).rgb + texture2D(t, vUv + vec2(-px.x, px.y)).rgb; gl_FragColor = vec4(texture2D(u, vUv).rgb + r / 16.0 * w, 1.0); }`, { t: { value: null }, u: { value: null }, px: { value: new THREE.Vector2() }, w: { value: 1 } });
    this.mFinal = pass(`uniform sampler2D t, d, bl, bl2, nz; uniform mat4 inv, prev; uniform vec2 px; uniform float blur, boost, nos, vig, expo, sat_, flash, fade, drops, aberr, time, first; uniform vec3 grade;
      float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 aces(vec3 v){ v = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * (a / b), 0.0, 1.0); }
      void main(){ vec2 uv = vUv; vec2 c = uv - 0.5; float asp = px.y / px.x;
        if (drops > 0.0) { for (int k = 0; k < 2; k++) { float sc = k == 0 ? 7.0 : 15.0; vec2 q = uv * vec2(asp, 1.0) * sc + vec2(0.0, float(k) * 3.7); vec2 id = floor(q); float h = hash(id + float(k) * 9.0); float life = fract(time * (0.10 + 0.12 * h) + h * 7.0); vec2 p = fract(q) - 0.5 - (vec2(hash(id + 3.0), hash(id + 5.0)) - 0.5) * 0.6; p.y += life * life * 0.3; float r = 0.05 + 0.16 * h * h; float m = smoothstep(r, r * 0.55, length(p * vec2(1.0, 0.82))) * step(0.72, h) * smoothstep(1.0, 0.7, life) * smoothstep(0.08, 0.35, length(c)); uv += p * m * 0.16 * drops; } }
        float z = texture2D(d, uv).r; vec4 base = texture2D(t, uv); vec3 col = base.rgb; vec2 vel = vec2(0.0);
        if (first < 0.5) { vec4 w = inv * vec4(vec3(uv, z) * 2.0 - 1.0, 1.0); w /= w.w; vec4 p = prev * w; vel = (uv - (p.xy / p.w * 0.5 + 0.5)) * blur; }
        vel += c * (boost * 0.068 + nos * 0.042) * dot(c, c) * 4.0; float len = length(vel * vec2(asp, 1.0)); vel *= min(1.0, 0.072 / max(len, 1e-5)); len = min(len, 0.072);
        if (len > 0.0012 && base.a > 0.05) { float j = hash(gl_FragCoord.xy + fract(time) * 61.0) - 0.5; vec3 a = vec3(0.0); float ws = 0.0; for (int i = 0; i < BLUR; i++) { vec2 q = uv + vel * ((float(i) + 0.5 + j) / float(BLUR) - 0.5); vec4 s = texture2D(t, q); float wt = 0.02 + s.a; a += min(s.rgb, vec3(40.0)) * wt; ws += wt; } col = mix(col, a / ws, base.a); }
        float ab = aberr * dot(c, c); if (ab > 0.0003) { float q = 0.72 * smoothstep(0.12, 0.55, length(c)); col.r += (texture2D(t, uv - c * ab).r - base.r) * q; col.b += (texture2D(t, uv + c * ab).b - base.b) * q; col = max(col, 0.0); }
        vec3 b = texture2D(bl, uv).rgb; col += b * 0.088; vec3 st = vec3(0.0); for (int i = -3; i <= 3; i++) { float f = float(i); st += texture2D(bl2, uv + vec2(f * 0.032, 0.0)).rgb * exp(-f * f * 0.32) * 1.9; } col += st * vec3(0.5, 0.75, 1.1) * 0.0085; col += b * (0.02 + 0.05 * texture2D(nz, uv * vec2(asp, 1.0) * 0.9).b * smoothstep(0.2, 0.75, length(c)));
        // Nitrous: light streaks rushing out from the centre of the screen.
        float strkK = clamp(nos * 0.8, 0.0, 0.9); // only nitrous gets streaks: plain speed stays photographic
        if (strkK > 0.02) { vec2 cn = c * vec2(asp, 1.0); float rad = length(cn); float ang = atan(cn.y, cn.x); float ring = smoothstep(0.25, 0.74, rad);
          float s1 = floor(ang * 38.0); float f1 = abs(fract(ang * 38.0) - 0.5) * 2.0; float h1 = hash(vec2(s1, 11.7)); float w1 = fract(rad * 1.55 - time * (3.1 + h1 * 2.7) + h1 * 7.0); float d1 = smoothstep(0.0, 0.22, w1) * smoothstep(0.85, 0.32, w1); float t1 = smoothstep(0.28, 0.0, f1) * step(0.42, h1);
          float s2 = floor(ang * 66.0 + 17.3); float f2 = abs(fract(ang * 66.0 + 17.3) - 0.5) * 2.0; float h2 = hash(vec2(s2, 29.3)); float w2 = fract(rad * 2.2 - time * (4.2 + h2 * 3.1) + h2 * 13.0); float d2 = smoothstep(0.0, 0.18, w2) * smoothstep(0.75, 0.26, w2); float t2 = smoothstep(0.24, 0.0, f2) * step(0.52, h2);
          float str = (t1 * d1 * 0.88 + t2 * d2 * 0.56) * ring * strkK; vec3 sc = mix(vec3(0.92, 0.96, 1.0), vec3(0.26, 0.86, 1.5), clamp(nos * 1.15, 0.0, 1.0));
          col += sc * str * 0.54 + vec3(0.025, 0.11, 0.22) * nos * ring * 0.24; }
        col *= expo * grade; col += flash * vec3(0.65, 0.85, 1.05); float l = dot(col, vec3(0.2126, 0.7152, 0.0722)); col = max(mix(vec3(l), col, sat_ + nos * 0.12), 0.0);
        col = aces(col); col = mix(col, col * vec3(0.94, 1.0, 1.07), smoothstep(0.35, 0.0, l) * 0.7); col = pow(col, vec3(1.0 / 2.2)); col = mix(col, smoothstep(0.0, 1.0, col), 0.22);
        col *= 1.0 - (vig + nos * 0.18) * smoothstep(0.32, 0.98, length(c * vec2(1.0, 0.92)) * 1.25) * 0.62; col += (hash(gl_FragCoord.xy + time * 37.0) - 0.5) * 0.022; col *= 1.0 - fade; gl_FragColor = vec4(col, 1.0); }`,
      { t: { value: null }, d: { value: null }, bl: { value: null }, bl2: { value: null }, nz: U.uNoise, inv: { value: new THREE.Matrix4() }, prev: { value: new THREE.Matrix4() }, px: { value: new THREE.Vector2() }, blur: { value: 1 }, boost: { value: 0 }, nos: { value: 0 }, vig: { value: 1 }, expo: { value: 1 }, sat_: { value: 1 }, flash: { value: 0 }, fade: { value: 0 }, drops: { value: 0 }, aberr: { value: 0 }, time: { value: 0 }, first: { value: 1 }, grade: { value: new THREE.Vector3(1, 1, 1) } }, { BLUR: 10 });
    // Output: optional FXAA, then contrast-adaptive sharpening while upscaling.
    this.mOut = pass(`uniform sampler2D t; uniform vec2 px; uniform float fx, sharp; vec3 s(vec2 o){ return texture2D(t, vUv + o * px).rgb; }
      void main(){ vec3 m = s(vec2(0.0)); if (fx > 0.5) { vec3 W = vec3(0.299, 0.587, 0.114); float a = dot(s(vec2(-1, -1)), W), b = dot(s(vec2(1, -1)), W), c = dot(s(vec2(-1, 1)), W), d = dot(s(vec2(1, 1)), W), e = dot(m, W); float mn = min(e, min(min(a, b), min(c, d))), mx = max(e, max(max(a, b), max(c, d))); if (mx - mn > 0.04) { vec2 dir = vec2(-((a + b) - (c + d)), (a + c) - (b + d)); float r = max((a + b + c + d) * 0.03125, 0.0078125); dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + r), -8.0, 8.0); vec3 A = 0.5 * (s(dir * (1.0 / 3.0 - 0.5)) + s(dir * (2.0 / 3.0 - 0.5))), B = A * 0.5 + 0.25 * (s(-dir * 0.5) + s(dir * 0.5)); float l = dot(B, W); m = l < mn || l > mx ? A : B; } }
        vec3 n = s(vec2(0, 1)), w = s(vec2(-1, 0)), e2 = s(vec2(1, 0)), z = s(vec2(0, -1)); vec3 lo = min(m, min(min(n, w), min(e2, z))), hi = max(m, max(max(n, w), max(e2, z))); vec3 amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, 1e-3), 0.0, 1.0)); vec3 k = -amp * sharp; gl_FragColor = vec4(clamp((m + (n + w + e2 + z) * k) / (1.0 + 4.0 * k), 0.0, 1.0), 1.0); }`, { t: { value: null }, px: { value: new THREE.Vector2() }, fx: { value: 0 }, sharp: { value: 0.12 } });
  }
  blit(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.qs, this.qc); }

  /** Mirror the camera across the local road plane, clipping geometry below it. */
  reflection(scene, cam) {
    const n = this.reflNormal, p = this.reflPoint, v = this.vcam, a = this._ra, b = this._ro, rot = this._rl;
    U.uReflP.value.set(n.x, n.y, n.z, -n.dot(p));
    a.subVectors(p, cam.position); if (a.dot(n) > 0) { U.uReflOn.value = 0; return; }
    U.uReflOn.value = 1; a.reflect(n).negate().add(p); rot.extractRotation(cam.matrixWorld);
    b.set(0, 0, -1).applyMatrix4(rot).add(cam.position); const t = this._rh.subVectors(p, b).reflect(n).negate().add(p);
    v.position.copy(a); v.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); v.lookAt(t); v.near = cam.near; v.far = cam.far; v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix);
    U.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const pl = this._rc.setFromNormalAndCoplanarPoint(n, p); pl.applyMatrix4(v.matrixWorldInverse); const c = this._ru.set(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), q = this._rf, e = v.projectionMatrix.elements;
    q.x = (Math.sign(c.x) + e[8]) / e[0]; q.y = (Math.sign(c.y) + e[9]) / e[5]; q.z = -1; q.w = (1 + e[10]) / e[14]; c.multiplyScalar(2 / c.dot(q)); e[2] = c.x; e[6] = c.y; e[10] = c.z + 1 - 0.003; e[14] = c.w;
    U.uPass.value = 1; this.r.setRenderTarget(this.refl); this.r.clear(); this.r.render(scene, v); U.uPass.value = 0;
  }
  environment(scene) {
    U.uPass.value = 1; const n = this.envInit < 6 ? 6 : 1;
    for (let i = 0; i < n; i++) { const c = this.ecams[this.envFace]; c.position.copy(this.envPos); c.updateMatrixWorld(); this.r.setRenderTarget(this.env, this.envFace); this.r.clear(); this.r.render(scene, c); this.envFace = (this.envFace + 1) % 6; this.envInit++; }
    U.uPass.value = 0;
  }

  render(scene, cam, time) {
    const r = this.r, f = this.fx; r.info.reset(); this.resize(); cam.aspect = this.w / this.h; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); this.frame++;
    r.shadowMap.autoUpdate = false;
    this.castShadows(scene, cam);
    // Reflections and the paint environment take turns; both stay locked to the world in between.
    const turn = this.frame % this.q.reflEvery === 0; if (turn || this.first) this.reflection(scene, cam); if (!turn || this.q.reflEvery === 1 || this.envInit < 6) this.environment(scene);
    r.setRenderTarget(this.main); r.clear(); r.render(scene, cam);
    // Bloom pyramid.
    this.mDown.uniforms.thr.value = f.bloom;
    let src = this.main.texture, sw = this.w, sh = this.h;
    this.mips.forEach((m, i) => { const u = this.mDown.uniforms; u.t.value = src; u.px.value.set(1 / sw, 1 / sh); u.first.value = i === 0 ? 1 : 0; this.blit(this.mDown, m); src = m.texture; sw = m.width; sh = m.height; });
    for (let i = this.mips.length - 2; i >= 0; i--) { const u = this.mUp.uniforms, lo = i === this.mips.length - 2 ? this.mips[i + 1] : this.ups[i + 1]; u.t.value = lo.texture; u.u.value = this.mips[i].texture; u.px.value.set(1 / lo.width, 1 / lo.height); u.w.value = 0.95; this.blit(this.mUp, this.ups[i]); }
    const u = this.mFinal.uniforms; this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.inv.copy(this.vp).invert(); if (this.cut) { this.first = true; this.cut = false; }
    u.t.value = this.main.texture; u.d.value = this.main.depthTexture; u.bl.value = this.ups[0].texture; u.bl2.value = this.mips[2].texture; u.inv.value.copy(this.inv); u.prev.value.copy(this.prevVP); u.px.value.set(1 / this.w, 1 / this.h); u.first.value = this.first ? 1 : 0; u.time.value = time % 1000;
    u.blur.value = f.blur; u.boost.value = f.boost; u.nos.value = f.nos || 0; u.vig.value = f.vignette; u.expo.value = f.exposure; u.sat_.value = f.sat; u.flash.value = f.flash; u.fade.value = f.fade; u.drops.value = f.drops; u.aberr.value = f.aberr; u.grade.value.copy(f.grade);
    if (this.mFinal.defines.BLUR !== this.q.blur) { this.mFinal.defines.BLUR = this.q.blur; this.mFinal.needsUpdate = true; }
    this.blit(this.mFinal, this.ldr); const o = this.mOut.uniforms; o.t.value = this.ldr.texture; o.px.value.set(1 / this.w, 1 / this.h); o.fx.value = this.q.samples ? 0 : 1; o.sharp.value = 0.09 + 0.1 * (1 - this.dyn); this.blit(this.mOut, null);
    r.setRenderTarget(null); this.prevVP.copy(this.vp); this.first = false;
  }
}
