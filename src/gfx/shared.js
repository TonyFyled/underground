// Uniforms and GLSL shared by every material: street lighting, headlights, strobes, fog.
import * as THREE from 'three';

const tex1 = (r, g, b, a = 255) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1); t.needsUpdate = true; return t; };

const emptyShadow = () => { const t = new THREE.DepthTexture(1, 1); t.compareFunction = THREE.LessEqualCompare; t.needsUpdate = true; return t; };
export const U = {
  uDay: { value: 0 }, uEmi: { value: 1 }, uSunD: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() }, uSunC: { value: new THREE.Color(0, 0, 0) }, uZen: { value: new THREE.Color(0.0102, 0.0126, 0.0211) },
  uSh: { value: emptyShadow() }, uShF: { value: emptyShadow() }, uShM: { value: new THREE.Matrix4() }, uShFM: { value: new THREE.Matrix4() }, uShOn: { value: 0 },
  uAmbCar: { value: new THREE.Color(0.044, 0.056, 0.088) }, uAmbGCar: { value: new THREE.Color(0.03, 0.024, 0.026) },
  uTime: { value: 0 }, uWet: { value: 0.55 }, uRain: { value: 0 },
  uLampTex: { value: tex1(60, 50, 40, 0) }, uDeckTex: { value: tex1(0, 0, 0, 0) }, uLampXf: { value: new THREE.Vector4(0, 0, 1, 1) },
  uAmb: { value: new THREE.Color(0.044, 0.056, 0.088) }, uAmbG: { value: new THREE.Color(0.030, 0.024, 0.026) },
  uFogCol: { value: new THREE.Color(0.030, 0.037, 0.062) }, uGlow: { value: new THREE.Color(0.11, 0.062, 0.075) }, uFogD: { value: 0.00105 },
  uHLp: { value: new THREE.Vector4(0, -100, 0, 0) }, uHLd: { value: new THREE.Vector3(1, 0, 0) }, uHLr: { value: new THREE.Vector3(0, 0, 1) }, uHLc: { value: new THREE.Color(1, 0.96, 0.88) },
  uPL: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, -500, 0, 1)) }, uPLc: { value: [0, 1, 2, 3].map(() => new THREE.Color(0, 0, 0)) },
  uNoise: { value: tex1(128, 128, 128) }, uMat: { value: (() => { const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 100, 255]), 1, 1, 1); t.needsUpdate = true; return t; })() },
  uRefl: { value: tex1(0, 0, 0) }, uReflM: { value: new THREE.Matrix4() }, uReflP: { value: new THREE.Vector4(0, 1, 0, 0) }, uReflOn: { value: 0 },
  uEnv: { value: null }, uEnvI: { value: 1 },
  uPass: { value: 0 }, // 0 main, 1 reflection / environment capture
};
export const pick = (...names) => Object.fromEntries(names.map((n) => [n, U[n]]));
export const LIGHT_U = ['uTime', 'uWet', 'uRain', 'uLampTex', 'uDeckTex', 'uLampXf', 'uAmb', 'uAmbG', 'uFogCol', 'uGlow', 'uFogD', 'uHLp', 'uHLd', 'uHLr', 'uHLc', 'uPL', 'uPLc', 'uNoise', 'uPass', 'uDay', 'uEmi', 'uSunD', 'uSunC', 'uZen', 'uSh', 'uShF', 'uShM', 'uShFM', 'uShOn'];
export const lightUniforms = () => pick(...LIGHT_U);

export const GLSL_LIGHT = /* glsl */`
#ifndef SUN_K
#define SUN_K 2.7
#endif
uniform float uTime, uWet, uRain, uFogD, uPass, uDay, uEmi, uShOn;
uniform vec3 uSunD, uSunC, uZen;
uniform highp sampler2DShadow uSh, uShF;
uniform mat4 uShM, uShFM;
uniform sampler2D uLampTex, uDeckTex, uNoise;
uniform vec4 uLampXf, uHLp;
uniform vec3 uAmb, uAmbG, uFogCol, uGlow, uHLd, uHLr, uHLc;
uniform vec4 uPL[4];
uniform vec3 uPLc[4];

float sat(float x){ return clamp(x, 0.0, 1.0); }
float hash11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

/** Street lighting is baked top-down in two layers: ground level and raised decks (alpha = surface height / 40). */
vec3 lampFall(vec3 p, float fall){
  vec2 uv = (p.xz - uLampXf.xy) * uLampXf.zw;
  vec4 g = texture2D(uLampTex, uv), d = texture2D(uDeckTex, uv);
  float hg = p.y - g.a * 40.0, hd = p.y - d.a * 40.0;
  float kd = d.a > 0.01 ? smoothstep(-1.6, -0.4, hd) : 0.0;
  vec3 c = g.rgb * g.rgb * 4.0 * exp(-max(0.0, hg - 6.0) * fall) * (1.0 - kd);
  return (c + d.rgb * d.rgb * 4.0 * exp(-max(0.0, hd - 6.0) * fall) * kd) * uEmi;
}
vec3 lampAt(vec3 p){ return lampFall(p, 0.30); }
/** Sun visibility: a crisp map around the player backed by a wide one for the skyline's long shadows. */
float sunShadow(vec3 p, vec3 n){
  if (uShOn < 0.5) return 1.0;
  vec3 c = (uShM * vec4(p + n * 0.09, 1.0)).xyz; vec2 e = abs(c.xy - 0.5); float m = max(e.x, e.y);
  if (m < 0.49) { const float r = 1.15 / 2048.0; c.z -= 0.0004; float a = texture(uSh, c) * 2.0 + texture(uSh, c + vec3(r, r, 0.0)) + texture(uSh, c + vec3(-r, r, 0.0)) + texture(uSh, c + vec3(r, -r, 0.0)) + texture(uSh, c + vec3(-r, -r, 0.0)); a /= 6.0; if (m < 0.44) return a; vec3 f = (uShFM * vec4(p + n * 0.8, 1.0)).xyz; f.z -= 0.0012; return mix(a, texture(uShF, f), smoothstep(0.44, 0.49, m)); }
  vec3 f = (uShFM * vec4(p + n * 0.8, 1.0)).xyz; if (max(abs(f.x - 0.5), abs(f.y - 0.5)) > 0.495) return 1.0; f.z -= 0.0012; return texture(uShF, f);
}
vec3 sunLight(vec3 p, vec3 n){ float k = dot(n, uSunD); return k <= 0.0 || uSunC.r <= 0.0 ? vec3(0.0) : uSunC * k * sunShadow(p, n); }
vec3 lampLit(vec3 p, vec3 n){ return lampAt(p + vec3(n.x, 0.0, n.z) * 2.4) * (0.34 + 0.66 * sat(n.y)) * 4.1; }

/** Player headlights: two overlapping lobes with a sharp dipped cut-off. */
vec3 headlight(vec3 p, vec3 n){
  if (uHLp.w <= 0.0) return vec3(0.0);
  vec3 d = p - uHLp.xyz; float f = dot(d, uHLd);
  if (f < 0.2 || f > 95.0) return vec3(0.0);
  float s = dot(d, uHLr) / f, v = d.y / f - uHLd.y;
  float q = (abs(s) - 0.05) * 3.4; float lobe = exp(-q * q) + 0.35 * exp(-s * s * 3.0);
  float cut = smoothstep(0.055, -0.012, v + s * 0.02);
  float low = exp(-max(0.0, -v - 0.05) * 2.2);
  float fall = 88.0 / (9.0 + f * 0.8 + f * f * 0.02) * smoothstep(2.0, 9.0, f) * smoothstep(95.0, 45.0, f);
  float nl = sat(dot(n, -normalize(d)) * 0.8 + 0.34 * step(0.6, n.y) + 0.1);
  return uHLc * (lobe * (cut * low + 0.035) * fall * nl * uHLp.w);
}
vec3 pointLights(vec3 p, vec3 n){
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 d = uPL[i].xyz - p; float r2 = dot(d, d), R = uPL[i].w;
    if (r2 < R * R) { float k = 1.0 - r2 / (R * R); c += uPLc[i] * (k * k / (1.0 + r2 * 0.06)) * sat(dot(n, d) / sqrt(r2 + 0.01) * 0.75 + 0.25); }
  }
  return c + sunLight(p, n) * SUN_K;
}
/** Night air: thins with height, glows towards the horizon and around busy streets. */
vec3 skyFog(vec3 dir){ float h = max(dir.y, 0.0), s = max(dot(dir, uSunD), 0.0); return mix(uFogCol + (uGlow + (1.0 - uDay) * mix(vec3(.004, .048, .092), vec3(.093, .009, .052), .5 + .5 * dir.x)) * exp(-h * 4.3), uZen, smoothstep(0.0, 0.55 + 0.25 * uDay, h)) + uSunC * (0.05 * pow(s, 6.0) + 0.16 * pow(s, 60.0)); }
vec3 applyFog(vec3 col, vec3 p){
  vec3 d = p - cameraPosition; float L = length(d);
  float h = exp(-max(0.0, min(p.y, cameraPosition.y)) * 0.006);
  float a = 1.0 - exp(-pow(L * uFogD * h, 1.25));
  return mix(col, skyFog(d / L) * (0.9 + 0.5 * uRain), a * 0.97);
}
`;

/** Tileable multi-channel noise: r = fbm, g = fine grain, b = cellular-ish blotches, a = streaks. */
export function makeNoiseTexture(size = 256) {
  const d = new Uint8Array(size * size * 4);
  const lat = (period, seed) => { const a = new Float32Array(period * period); let s = seed; for (let i = 0; i < a.length; i++) { s = (s * 16807) % 2147483647; a[i] = s / 2147483647; } return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), g = (i, j) => a[((j % period) + period) % period * period + ((i % period) + period) % period]; return (g(xi, yi) * (1 - u) + g(xi + 1, yi) * u) * (1 - v) + (g(xi, yi + 1) * (1 - u) + g(xi + 1, yi + 1) * u) * v; }; };
  const L = [8, 16, 32, 64, 128].map((p, i) => [p, lat(p, 1337 + i * 71)]), B = [6, 12, 24].map((p, i) => [p, lat(p, 911 + i * 37)]), G = lat(size, 77), S = lat(64, 4242);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let f = 0, a = 0.5, n = 0; for (const [p, l] of L) { f += a * l((x / size) * p, (y / size) * p); n += a; a *= 0.55; }
    let b = 0, c = 0.5, m = 0; for (const [p, l] of B) { b += c * l((x / size) * p, (y / size) * p); m += c; c *= 0.5; }
    const i = (y * size + x) * 4;
    d[i] = (f / n) * 255; d[i + 1] = G(x, y) * 255; d[i + 2] = (b / m) * 255; d[i + 3] = S((x / size) * 64, (y / size) * 8) * 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Everything that changes between night, sunset and day. World albedos are authored for night, so SUN_K lifts them. */
export const TIMES = {
  night: { name: 'Night', day: 0, emi: 1, sun: [0.4, 0.8, 0.4], sunC: [0, 0, 0], amb: [0.075, 0.088, 0.14], ambG: [0.055, 0.042, 0.048], car: 1, fog: [0.034, 0.041, 0.07], glow: [0.15, 0.08, 0.095], zen: [0.0102, 0.0126, 0.0211], dens: 1, exp: 1.42, bloom: 0.55, vig: 0.72, sat: 1.04 },
  dusk: { name: 'Sunset', day: 0.55, emi: 0.62, sun: [-0.74, 0.27, 0.42], sunC: [2.5, 1.02, 0.36], amb: [0.36, 0.33, 0.52], ambG: [0.26, 0.17, 0.15], car: 0.5, fog: [0.46, 0.27, 0.24], glow: [0.62, 0.27, 0.08], zen: [0.085, 0.105, 0.25], dens: 1.05, exp: 0.94, bloom: 1.0, vig: 0.65, sat: 1.08 },
  day: { name: 'Day', day: 1, emi: 0, sun: [0.42, 0.76, 0.5], sunC: [3.5, 3.15, 2.6], amb: [1.65, 1.95, 2.55], ambG: [1.1, 1.0, 0.9], car: 0.36, fog: [0.66, 0.79, 0.96], glow: [0.16, 0.12, 0.06], zen: [0.13, 0.36, 1.0], dens: 0.62, exp: 0.95, bloom: 1.9, vig: 0.4, sat: 1.14 },
};
export function setTime(id) {
  const t = TIMES[id] || TIMES.night, c = (k, v, m = 1) => U[k].value.setRGB(v[0] * m, v[1] * m, v[2] * m);
  U.uDay.value = t.day; U.uEmi.value = t.emi; U.uSunD.value.set(...t.sun).normalize(); c('uSunC', t.sunC); c('uAmb', t.amb); c('uAmbG', t.ambG); c('uAmbCar', t.amb, t.car); c('uAmbGCar', t.ambG, t.car); c('uFogCol', t.fog); c('uGlow', t.glow); c('uZen', t.zen); return t;
}
