// One shader draws an entire car body: paint (solid, metallic, pearl, matte), plastics, chrome, carbon,
// grille mesh, lamps and damage, selected per vertex by a surface id.
import * as THREE from 'three';
import { GLSL_LIGHT, U, lightUniforms, pick } from './shared.js';

const VERT = /* glsl */`
attribute float aTag;
varying vec3 vP, vN, vL; varying vec2 vUv; flat varying float vTag;
uniform vec4 uHit[6]; uniform vec3 uHitN[6]; uniform float uHits;
#ifdef INSTANCED
attribute vec4 iA; varying vec4 vI; attribute vec3 iLamp; varying vec3 vILamp;
#endif
void main(){
  vec3 p = position, n = normal;
  #ifdef DEFORM
  // Crumple: each stored impact pushes nearby panels in with a ragged falloff.
  if (uHits > 0.0) for (int i = 0; i < 6; i++) { float w = uHit[i].w; if (w > 0.0) {
    vec3 d = p - uHit[i].xyz; float r = length(d * vec3(1.0, 1.4, 1.0)); float k = exp(-r * r * 5.5) * w;
    float j = sin(p.x * 31.0 + float(i)) * sin(p.y * 37.0) * sin(p.z * 29.0 + 2.0 * float(i));
    p += uHitN[i] * k * (0.15 + 0.07 * j); n = normalize(n + vec3(j, sin(p.y * 43.0 + p.z * 19.0), j * -0.7) * k * 0.55);
  } }
  #endif
  vL = p; vUv = uv; vTag = aTag;
  #ifdef INSTANCED
  vI = iA; vILamp = iLamp; mat4 M = modelMatrix * instanceMatrix;
  #else
  mat4 M = modelMatrix;
  #endif
  vec4 w = M * vec4(p, 1.0); vP = w.xyz; vN = normalize(mat3(M) * n);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */`
precision highp float; precision highp int;
varying vec3 vP, vN, vL; varying vec2 vUv; flat varying float vTag;
uniform vec3 uPaint, uAccent, uCarLamp; uniform vec4 uFinish; // metallic, roughness, flake, pearl
uniform vec4 uLights; // head, tail, brake, reverse
uniform vec4 uBroken; // front-left, front-right, rear-left, rear-right
uniform vec4 uDmg; // front, rear, left, right
uniform vec4 uRim, uArch; uniform vec2 uInd; uniform float uDirt, uEnvI, uSiren, uFade;
uniform samplerCube uEnv; uniform sampler2D uPlate;
#define SUN_K 1.0
${GLSL_LIGHT}
#ifdef INSTANCED
varying vec4 vI; varying vec3 vILamp;
#endif

vec3 envBRDF(vec3 f0, float r, float nv){ vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04); vec4 q = r * c0 + c1; float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; vec2 ab = vec2(-1.04, 1.04) * a + q.zw; return f0 * ab.x + ab.y; }
vec3 envAt(vec3 r, float rough){ return textureLod(uEnv, r, sqrt(rough) * 6.0).rgb * uEnvI; }
/** Street lamps slide across the bodywork: intersect the reflection with the lamp plane. */
vec3 lampGlint(vec3 p, vec3 r, float tight){
  if (r.y < 0.05) return vec3(0.0);
  float t = 8.2 / r.y; if (t > 70.0) return vec3(0.0);
  vec3 c = lampAt(vec3(p.x + r.x * t, p.y, p.z + r.z * t)); float l = dot(c, vec3(0.33));
  return c * pow(sat(l * 0.75), tight) * smoothstep(70.0, 20.0, t);
}
void main(){
  if (uPass > 1.5) { gl_FragColor = vec4(1.0); return; }
  int tag = int(vTag + 0.5);
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
  if (!gl_FrontFacing) N = -N;
  float L = length(cameraPosition - vP);
  vec3 paint = uPaint, accent = uAccent; vec4 fin = uFinish; vec4 lights = uLights; vec3 lamp = uCarLamp;
  #ifdef INSTANCED
  paint = vI.rgb; accent = vI.rgb * 0.4; lights = vec4(0.8 * uEmi, 0.45 * uEmi, vI.a > 1.5 ? 1.0 : 0.0, 0.0); float hz = vI.a > 2.5 ? step(0.5, fract(uTime * 1.4)) : 0.0; lamp = vILamp; fin = vec4(0.3, 0.35, 0.0, 0.0);
  #endif
  vec3 Nf = N, alb = vec3(0.02), em = vec3(0.0); float metal = 0.0, rough = 0.5, coat = 0.0, refl = 1.0;

  // Damage mask, strongest at the end or side that was hit.
  float zone = uDmg.x * smoothstep(0.5, 1.9, vL.x) + uDmg.y * smoothstep(-0.6, -1.9, vL.x) + uDmg.z * smoothstep(0.35, 0.85, -vL.z) + uDmg.w * smoothstep(0.35, 0.85, vL.z);
  float scr = 0.0, deep = 0.0;
  if (zone > 0.01) {
    vec2 q = abs(N.y) > 0.6 ? vL.xz : vec2(vL.x + vL.z, vL.y);
    float lines = texture2D(uNoise, vec2(q.x * 0.16 + q.y * 0.05, q.y * 4.6)).g, fine = texture2D(uNoise, vec2(q.x * 0.42, q.y * 11.0 + q.x * 0.6)).g, area = texture2D(uNoise, q * 0.31).r;
    float where = smoothstep(0.62 - zone * 0.34, 0.80 - zone * 0.22, area); scr = where * max(smoothstep(0.80, 0.90, lines), smoothstep(0.84, 0.93, fine) * 0.8) * min(1.0, zone * 1.6); deep = smoothstep(0.72, 0.86, area) * smoothstep(0.55, 1.0, zone) * 0.55;
  }
  if (tag == 0 || tag == 1 || tag == 22) {
    vec3 c = tag == 0 ? paint : accent; metal = fin.x; rough = fin.y; coat = 1.0;
    float nv = sat(dot(N, V));
    if (fin.w > 0.0) c = mix(c, accent * 0.55 + c * 0.45, pow(max(1.0 - nv, 0.0), 2.6) * fin.w * 0.8);
    if (fin.z > 0.0 && L < 14.0) { vec2 fq = floor((abs(N.y) > 0.6 ? vL.xz : vec2(vL.x + vL.z, vL.y)) * 420.0); vec3 h = vec3(hash22(fq), hash12(fq + 7.0)) - 0.5; Nf = normalize(N + h * 0.07 * fin.z * smoothstep(14.0, 2.5, L)); }
    coat = fin.y > 0.55 ? 0.06 : 1.0;
    c = mix(c, vec3(0.16, 0.165, 0.17), scr * 0.8); c = mix(c, vec3(0.05, 0.045, 0.04), deep); rough = mix(rough, 0.6, scr); coat *= 1.0 - scr * 0.9;
    float grime = uDirt * smoothstep(0.62, 0.12, vL.y) * (0.4 + 0.6 * texture2D(uNoise, vL.xy * 0.7 + vL.z).r);
    c = mix(c, vec3(0.05, 0.045, 0.04), grime * 0.7); coat *= 1.0 - grime * 0.7; rough = mix(rough, 0.8, grime);
    alb = c;
  }
  else if (tag == 2) { alb = vec3(0.006); rough = 0.12; coat = 0.7; }
  else if (tag == 3) { alb = vec3(0.022); rough = 0.55; }
  else if (tag == 4) { alb = vec3(0.012); rough = 0.85; refl = 0.35;
    float r = length(vL.xy), R = uArch.z; if (r < R * 1.08 && uArch.z > 0.0) { // tyre: tread blocks and grooves, a lettered sidewall
      float ang = atan(vL.y, vL.x), az = abs(vL.z), near = smoothstep(9.0, 2.5, L);
      if (r > R * 0.95) { float groove = step(abs(az - 0.035), 0.009) + step(abs(az - 0.085), 0.008), sipe = step(0.86, fract(ang * 9.55 + step(0.06, az) * 0.5)); alb = vec3(0.014 + 0.006 * (1.0 - groove)) * (1.0 - 0.45 * max(groove, sipe * 0.6) * near); rough = 0.92; }
      else { float ring = smoothstep(R * 0.79, R * 0.8, r) * smoothstep(R * 0.9, R * 0.89, r), txt = step(0.5, hash12(vec2(floor(ang * 30.0), floor(r * 90.0)))) * step(fract(ang * 4.0), 0.42); alb = vec3(0.017) + vec3(0.028) * ring * txt * near; rough = 0.78; coat = 0.08; }
    } }
  else if (tag == 5) { alb = vec3(0.72, 0.73, 0.75); metal = 1.0; rough = 0.12; }
  else if (tag == 6) { // honeycomb / slat grille
    vec2 q = vec2(abs(vL.z), vL.y) * 46.0; float m = max(abs(fract(q.x + 0.5 * mod(floor(q.y), 2.0)) - 0.5), abs(fract(q.y) - 0.5)); float f = smoothstep(0.36, 0.44, m) * smoothstep(16.0, 6.0, L);
    alb = vec3(0.004 + 0.014 * f); rough = 0.5; refl = 0.25 + 0.5 * f; }
  else if (tag == 7) { alb = vec3(0.10, 0.10, 0.11); metal = 0.85; rough = 0.22; refl = 0.8; }
  else if (tag == 15) { alb = vec3(0.016, 0.015, 0.016); rough = 0.75; refl = 0.3; em = vec3(0.008, 0.005, 0.003) * smoothstep(0.9, 0.5, vL.y); }
  else if (tag == 16) { vec2 q = (abs(N.y) > 0.6 ? vL.xz : vec2(vL.x + vL.z, vL.y)) * 130.0; float w = mod(floor(q.x) + floor(q.y), 2.0); alb = vec3(0.010 + 0.016 * w * smoothstep(9.0, 2.5, L)); rough = 0.3; coat = 0.8; }
  else if (tag == 17) { float r = length(vL.xy); alb = vec3(0.30 + 0.06 * sin(r * 700.0)); metal = 1.0; rough = 0.35; }
  else if (tag == 19) { alb = uRim.rgb; metal = 0.9; rough = uRim.a; coat = 0.25; }
  else if (tag == 18) { alb = vec3(0.45, 0.012, 0.01); rough = 0.35; coat = 0.4; }
  else if (tag == 14) { vec3 t = texture2D(uPlate, vUv).rgb; alb = t * 0.6; em = t * 0.10 * lights.y; rough = 0.5; }
  else {
    // Lamps. A broken lamp keeps a dead, cracked reflector.
    float side = vL.z < 0.0 ? 0.0 : 1.0;
    float ok = vL.x > 0.0 ? 1.0 - mix(uBroken.x, uBroken.y, side) : 1.0 - mix(uBroken.z, uBroken.w, side);
    vec3 c = vec3(0.0); float on = 0.0; metal = 0.0; rough = 0.2; coat = 0.6;
    if (tag == 8) { c = vec3(1.0, 0.96, 0.88); on = lights.x * 15.0; alb = vec3(0.5); }
    else if (tag == 9) { c = vec3(0.86, 0.94, 1.0); on = max(lights.x, 0.4) * 6.5; alb = vec3(0.5); }
    else if (tag == 10) { c = vec3(1.0, 0.035, 0.012); on = lights.y * 2.4 + lights.z * 7.5; alb = vec3(0.16, 0.004, 0.003); }
    else if (tag == 11) { c = vec3(1.0, 0.04, 0.015); on = lights.z * 12.0 + lights.y * 0.35; alb = vec3(0.14, 0.004, 0.003); }
    else if (tag == 12) { c = vec3(0.95, 0.97, 1.0); on = lights.w * 5.0; alb = vec3(0.35); }
    else if (tag == 13) { c = vec3(1.0, 0.38, 0.02); 
      #ifdef INSTANCED
      on = hz * 6.0;
      #else
      on = mix(uInd.x, uInd.y, side) * 6.0;
      #endif
      alb = vec3(0.3, 0.09, 0.005); }
    else if (tag == 20 || tag == 21) { float f = uTime * 2.6 + (tag == 21 ? 0.5 : 0.0); float k = step(0.5, fract(f)) * step(0.35, fract(f * 4.0)); c = tag == 20 ? vec3(1.0, 0.03, 0.02) : vec3(0.05, 0.18, 1.0); on = uSiren * k * 22.0; alb = c * 0.1; }
    em = c * on * ok;
    if (tag == 10 || tag == 11 || tag == 9) { // LED lenses read as rows of dots up close
      vec2 lens = vec2(vL.z, vL.y) * vec2(44.0, 65.0); float aa = 1.0 - smoothstep(0.24, 0.64, max(fwidth(lens.x), fwidth(lens.y))); vec2 dotUV = fract(lens) - 0.5;
      em *= mix(0.93, 0.46 + 1.65 * max(0.0, 1.0 - dot(dotUV, dotUV) * 5.0), aa); }
  }
  if (uRain > 0.0 && L < 12.0 && coat > 0.3) { // beads of water on lacquered panels
    vec2 q = (abs(N.y) > 0.55 ? vL.xz : vec2(vL.x + vL.z, vL.y + uTime * 0.02)) * 55.0; vec2 id = floor(q), f = fract(q) - 0.5; vec2 h = hash22(id) - 0.5; vec2 d = f - h * 0.6; float r = 0.12 + 0.22 * hash12(id + 3.0), m = smoothstep(r, r * 0.5, length(d)) * smoothstep(12.0, 5.0, L) * uRain;
    N = normalize(N + vec3(d.x, 0.0, d.y) * m * 2.2);
  }
  float nv = sat(dot(N, V)) + 1e-3; vec3 R = reflect(-V, N);
  // Ambient + street light + dynamic lights.
  vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) + lamp * (0.42 + 0.70 * sat(N.y)) + headlight(vP, N) + pointLights(vP, N);
  ir += vec3(0.13, 0.14, 0.17) * uEmi * (0.2 + 0.8 * nv * nv); // city glow from behind the camera keeps shapes readable between lamps
  vec3 f0 = mix(vec3(0.04), alb, metal);
  vec3 col = alb * (1.0 - metal * 0.9) * ir;
  vec3 e = envAt(reflect(-V, Nf), rough);
  col += (e + lampGlint(vP, R, 2.0 + 2.0 * (1.0 - rough)) * 1.2 * (1.0 - rough)) * envBRDF(f0, rough, nv) * refl;
  col += alb * metal * ir * 0.35;
  if (coat > 0.0) { float F = (0.084 + 0.916 * pow(max(1.0 - nv, 0.0), 4.4)) * coat * smoothstep(0.0, 0.09, nv); col = col * (1.0 - F) + min(envAt(R, 0.0) + lampGlint(vP, R, 4.0) * 3.2, vec3(2.6)) * F; }
  // Cool skyline on upward-facing lacquer, with a warm opposing rim.
  vec3 rimLight = mix(vec3(0.10, 0.52, 1.0), vec3(1.0, 0.24, 0.16), smoothstep(-0.4, 0.6, R.x)); float gap = R.y - 0.26;
  col += rimLight * (0.055 + 0.20 * (1.0 - nv)) * (coat + 0.34 * metal) * (1.0 - uDay) / (1.0 + 90.0 * gap * gap);
  if (uSunC.r > 0.0) { float sh = sunShadow(vP, N), g = max(dot(R, uSunD), 0.0); col += uSunC * sh * ((pow(g, 900.0) * 26.0 + pow(g, 60.0) * 0.22) * coat * (0.06 + pow(max(1.0 - nv, 0.0), 4.0)) + pow(g, mix(90.0, 8.0, rough)) * 0.35 * f0 * (1.0 - rough)); }
  if (tag <= 1 || tag == 22) { // paint depth: panels roll off as they turn away, and the car's own flanks shade the sills
    col *= mix(0.62, 1.06, smoothstep(-0.35, 0.75, N.y + 0.35 * nv)); }
  // Contact darkening towards the road.
  col *= 0.45 + 0.55 * smoothstep(0.0, 0.55, vL.y + max(N.y, 0.0) * 0.3);
  if (uArch.x > 0.0 && tag != 4 && tag < 8) { // wheel wells: the tyre fills them, so they sit in deep shadow
    float d = min(length(vL.xy - vec2(uArch.x, uArch.z)), length(vL.xy - vec2(-uArch.x, uArch.z))); col *= 1.0 - 0.62 * smoothstep(uArch.w * 1.1, uArch.w * 0.9, d) * smoothstep(0.35, 0.75, abs(vL.z) / max(0.5, uArch.y)); }
  col += em;
  col = applyFog(col, vP);
  gl_FragColor = vec4(col, uFade);
  #ifdef REFLECT_ALPHA
  gl_FragColor.a = 1.0;
  #endif
}`;

const GLASS_FRAG = /* glsl */`
precision highp float;
varying vec3 vP, vN, vL; varying vec2 vUv; flat varying float vTag;
uniform vec3 uCarLamp; uniform float uTint, uEnvI; uniform samplerCube uEnv; uniform vec4 uDmg;
#define SUN_K 1.0
${GLSL_LIGHT}
vec3 envAt(vec3 r, float rough){ return textureLod(uEnv, r, rough * 6.0).rgb * uEnvI; }
vec3 lampGlint(vec3 p, vec3 r){ if (r.y < 0.05) return vec3(0.0); float t = 8.2 / r.y; if (t > 70.0) return vec3(0.0); vec3 c = lampAt(vec3(p.x + r.x * t, p.y, p.z + r.z * t)); return c * pow(sat(dot(c, vec3(0.33)) * 0.75), 4.0) * smoothstep(70.0, 20.0, t); }
void main(){
  vec3 N = normalize(vN), V = normalize(cameraPosition - vP); if (!gl_FrontFacing) N = -N;
  float nv = sat(dot(N, V)); vec3 R = reflect(-V, N); float F = 0.05 + 0.95 * pow(1.0 - nv, 5.0); if (!gl_FrontFacing) F *= 0.12;
  vec3 col = envAt(R, 0.0) * F + lampGlint(vP, R) * F * 3.0; float a = vTag < 0.5 ? (gl_FrontFacing ? mix(uTint, 1.0, F) : 0.15) : mix(0.10, 1.0, F);
  if (vTag < 0.5) {
    if (gl_FrontFacing) { col += F * vec3(0.024, 0.105, 0.18) * (1.0 - uDay) * smoothstep(-0.05, 0.2, R.y); float wire = vL.y * 31.0, aa = max(0.045, fwidth(wire)); col += vec3(0.054, 0.025, 0.014) * smoothstep(0.6, 1.0, -vL.x) * smoothstep(0.35, 0.65, N.y) * max(0.0, 1.0 - abs(fract(wire) - 0.5) / aa) * 0.045 / aa; } // demister wires on the rear screen
    col += vec3(0.004, 0.005, 0.006) * uTint + uCarLamp * 0.004;
    float z = max(uDmg.x * smoothstep(0.0, 1.0, vL.x), uDmg.y * smoothstep(-0.6, -1.4, vL.x));
    if (z > 0.35) { vec2 q = vL.zy * 6.0; vec2 id = floor(q), f = fract(q); float d1 = 9.0, d2 = 9.0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(i, j), r = o + hash22(id + o) - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; } float c = smoothstep(0.05, 0.0, sqrt(d2) - sqrt(d1)) * smoothstep(0.35, 0.9, z); col += c * (0.10 + uCarLamp * 0.2); a = max(a, c * 0.8); }
  }
  gl_FragColor = vec4(applyFog(col, vP), a);
}`;

const hits = () => ({ uHits: { value: 0 }, uHit: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, 0, 0)) }, uHitN: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) } });

export function makeCarMaterials(opts = {}) {
  const shared = { ...lightUniforms(), ...pick('uEnv', 'uEnvI'), uAmb: U.uAmbCar, uAmbG: U.uAmbGCar };
  const own = {
    ...hits(),
    uPaint: { value: new THREE.Color(opts.color || '#2b4fa8') }, uAccent: { value: new THREE.Color(opts.accent || '#111111') },
    uFinish: { value: new THREE.Vector4(0.5, 0.35, 0.6, 0) }, uLights: { value: new THREE.Vector4(1, 1, 0, 0) }, uBroken: { value: new THREE.Vector4(0, 0, 0, 0) }, uDmg: { value: new THREE.Vector4(0, 0, 0, 0) },
    uInd: { value: new THREE.Vector2() }, uArch: { value: new THREE.Vector4(0, 1, 0, 0) }, uDirt: { value: 0.15 }, uCarLamp: { value: new THREE.Color(0.4, 0.35, 0.3) }, uSiren: { value: 0 }, uFade: { value: 1 }, uRim: { value: new THREE.Vector4(0.42, 0.43, 0.45, 0.24) }, uTint: { value: 0.72 }, uPlate: { value: opts.plate || null },
  };
  const body = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, ...own }, defines: opts.deform ? { DEFORM: 1 } : {}, side: THREE.FrontSide });
  const glass = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: GLASS_FRAG, uniforms: { ...shared, ...own }, defines: opts.deform ? { DEFORM: 1 } : {}, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  glass.blending = THREE.CustomBlending; glass.blendSrc = THREE.OneFactor; glass.blendDst = THREE.OneMinusSrcAlphaFactor; glass.blendSrcAlpha = THREE.ZeroFactor; glass.blendDstAlpha = THREE.OneFactor;
  return { body, glass, u: own };
}
export const FINISH = { gloss: [0.0, 0.32, 0, 0], metallic: [0.62, 0.34, 0.8, 0], pearl: [0.45, 0.3, 0.5, 0.85], matte: [0.25, 0.62, 0, 0], chrome: [1, 0.06, 0, 0] };

export function makePlateTexture(text = 'UNDRGND') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#e9e6da'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#1c2a4a'; g.lineWidth = 6; g.strokeRect(6, 6, 244, 116);
  g.fillStyle = '#1c2a4a'; g.textAlign = 'center'; g.font = '600 18px sans-serif'; g.fillText('HALDEN BAY', 128, 30); g.font = '700 58px "Arial Narrow", sans-serif'; g.fillText(text, 128, 92, 220);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
