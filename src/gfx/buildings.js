// Every building in the city in two draw calls. Facades are procedural: window grids by architectural
// style, interior-mapped rooms, shop fronts, balconies, LED crowns; all filtered for distance.
import * as THREE from 'three';
import { GLSL_SURF } from './surfaces.js';
import { GLSL_LIGHT, U, lightUniforms, pick } from './shared.js';

const VERT = /* glsl */`
attribute vec4 iA, iB, iC; // x y z rot | w h d style | seed lit hue flags(shop + 2*crown + 4*far)
varying vec3 vP, vN, vD; varying vec2 vF; flat varying vec4 vS, vI; varying float vTop;
void main(){
  float c = cos(iA.w), s = sin(iA.w); vec3 sz = vec3(iB.x, iB.y, iB.z);
  vec3 p = position * sz; vec3 n = normal;
  vec3 w = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z) + iA.xyz;
  vN = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z); vP = w;
  float side = abs(n.x) > 0.5 ? 1.0 : 0.0; // face coordinates in metres
  float fw = side > 0.5 ? sz.z : sz.x;
  vF = vec2((side > 0.5 ? p.z * n.x : -p.x * n.z) + fw * 0.5, p.y);
  if (n.y > 0.5) vF = p.xz;
  vec3 e = w - cameraPosition; vec3 l = vec3(c * e.x + s * e.z, e.y, -s * e.x + c * e.z); // view ray in building space
  vD = side > 0.5 ? vec3(l.z * n.x, l.y, -l.x * n.x) : vec3(-l.x * n.z, l.y, -l.z * n.z);
  vS = vec4(fw, sz.y, iB.w, n.y); vI = iC; vTop = sz.y - p.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vP, vN, vD; varying vec2 vF; flat varying vec4 vS, vI; varying float vTop;
${GLSL_LIGHT}
${GLSL_SURF}
vec3 hueCol(float h){ float k = floor(h * 8.0); return k < 1.0 ? vec3(1.0, 0.1, 0.32) : k < 2.0 ? vec3(0.08, 0.8, 1.0) : k < 3.0 ? vec3(1.0, 0.45, 0.06) : k < 4.0 ? vec3(0.2, 1.0, 0.45) : k < 5.0 ? vec3(0.7, 0.2, 1.0) : k < 6.0 ? vec3(1.0, 0.8, 0.3) : k < 7.0 ? vec3(0.15, 0.38, 1.0) : vec3(1.0, 0.93, 0.85); }
/** Look into a box-shaped room behind the glass. */
vec3 room(vec2 uv, vec2 cell, float depth, vec3 d, float h, vec3 lamp){
  vec3 r = normalize(d); r.z = abs(r.z) + 1e-3; vec2 p = uv * cell;
  vec2 tw = (step(vec2(0.0), r.xy) * cell - p) / (r.xy + sign(r.xy) * 1e-4); float tb = depth / r.z; float t = min(min(abs(tw.x), abs(tw.y)), tb);
  vec3 q = vec3(p, 0.0) + r * t; float g;
  vec3 c = mix(vec3(0.52, 0.46, 0.38), vec3(0.40, 0.45, 0.5), step(0.5, fract(h * 7.3)));
  if (t == tb) { g = 0.85; float f = step(q.y, cell.y * (0.25 + 0.4 * hash11(h * 31.0 + floor(q.x * 1.4)))) * step(0.45, fract(h * 17.0)); c *= 1.0 - 0.72 * f; }
  else if (t == abs(tw.y)) { g = r.y > 0.0 ? 1.0 : 0.45; if (r.y > 0.0) c += vec3(1.6) * step(abs(fract(q.z * 0.5) - 0.5), 0.14) * step(abs(q.x / cell.x - 0.5), 0.3); }
  else g = 0.6;
  return c * lamp * g * (1.05 - 0.72 * q.z / depth);
}
void main(){
  if (uPass > 1.5) { gl_FragColor = vec4(1.0); return; }
  vec3 V = cameraPosition - vP; float L = length(V); V /= L; vec3 N = normalize(vN);
  float st = vS.z, seed = vI.x, lit = vI.y, hue = vI.z; float fl = vI.w; float far = step(3.5, fl); fl -= 4.0 * far; float crown = step(1.5, fl); fl -= 2.0 * crown; float shop = step(0.5, fl);
  vec3 alb = vec3(0.04), em = vec3(0.0); float gloss = 0.0;
  vec4 nz = texture2D(uNoise, vP.xz * 0.03 + vP.y * 0.017);
  if (N.y > 0.5) { alb = vec3(0.022) * (0.6 + 0.7 * nz.r); }
  else if (st > 6.5 && st < 8.5) { alb = st > 7.5 ? vec3(0.055, 0.034, 0.02) * (0.7 + 0.4 * step(0.5, fract(vF.x * 2.5))) : vec3(0.035) * (0.7 + 0.5 * nz.r); }
  else {
    // Style table: floor height, bay width, glass fraction, wall colour.
    float fh = 3.6, bw = 3.0; vec2 gl = vec2(0.72, 0.56); vec3 wall = vec3(0.075, 0.072, 0.07); float floors = 0.0;
    if (st < 0.5) { fh = 3.9; bw = 1.6; gl = vec2(0.92, 0.82); wall = mix(vec3(0.010, 0.014, 0.020), vec3(0.018, 0.013, 0.012), step(0.6, seed)); floors = 1.0; gloss = 1.0; }
    else if (st < 1.5) { wall = mix(vec3(0.085, 0.082, 0.078), vec3(0.05, 0.052, 0.058), seed); gl = vec2(0.74, 0.52); floors = 0.6; }
    else if (st < 2.5) { fh = 3.15; bw = 2.9; gl = vec2(0.46, 0.56); vec2 bq = vF * vec2(4.2, 12.0); float br = step(0.08, fract(bq.x + 0.5 * mod(floor(bq.y), 2.0))) * step(0.12, fract(bq.y)); wall = mix(vec3(0.105, 0.042, 0.028), vec3(0.085, 0.060, 0.042), step(0.5, seed)) * mix(1.0, 0.72 + 0.35 * br, smoothstep(40.0, 10.0, L)); }
    else if (st < 3.5) { fh = 3.4; bw = 2.5; gl = vec2(0.80, 0.62); wall = mix(vec3(0.05, 0.048, 0.052), vec3(0.09, 0.075, 0.07), seed); }
    else if (st < 4.5) { fh = 7.0; bw = 5.0; gl = vec2(0.62, 0.2); wall = mix(vec3(0.07, 0.075, 0.08), vec3(0.08, 0.052, 0.035), step(0.5, seed)) * (0.8 + 0.25 * smoothstep(0.2, 0.8, abs(fract(vF.x * 3.2) - 0.5) * 2.0) * smoothstep(50.0, 12.0, L)); }
    else if (st < 5.5) { fh = 3.05; bw = 4.0; gl = vec2(0.68, 0.70); wall = mix(vec3(0.12, 0.112, 0.10), vec3(0.07, 0.062, 0.056), seed); }
    else if (st < 6.5) { fh = 3.7; bw = 2.3; gl = vec2(0.56, 0.66); wall = vec3(0.115, 0.10, 0.082) * (0.8 + 0.3 * seed); }
    else { fh = 4.0; bw = 3.0; gl = vec2(0.9, 0.5); wall = vec3(0.08, 0.085, 0.095); lit = 0.9; }
    bw = vS.x / max(1.0, floor(vS.x / bw)); float base = shop > 0.5 ? 7.2 : 3.2; // volumes start 2.5 m underground
    vec2 q = vec2(vF.x / bw, (vF.y - base) / fh); vec2 id = floor(q), f = fract(q); vec2 fw = fwidth(q);
    float keep = 1.0 - smoothstep(0.22, 0.75, max(fw.x, fw.y)); // fade the grid before it can shimmer
    vec2 e = abs(f - vec2(0.5, 0.54)); vec2 m = smoothstep(gl * 0.5 + fw, gl * 0.5 - fw, e); float win = m.x * m.y * step(0.0, q.y) * step(1.0, vTop);
    float h = hash12(id + floor(seed * 911.0)), hf = hash11(id.y * 1.7 + seed * 377.0), grp = hash12(vec2(floor(id.x / 4.0), id.y) + seed * 53.0);
    float on = mix(step(h, lit), step(grp, lit * (0.4 + 1.2 * step(0.45, hf))), floors); on *= 0.35 + 0.65 * step(0.12, hash11(h * 91.0));
    float warm = hash11(h * 13.0 + seed); vec3 lamp = warm < 0.55 ? vec3(1.0, 0.66, 0.34) : warm < 0.85 ? vec3(1.0, 0.86, 0.68) : vec3(0.62, 0.80, 1.0);
    if (st < 0.5 || (st > 0.5 && st < 1.5)) lamp = mix(lamp, vec3(0.86, 0.92, 1.0), 0.55);
    float a1 = hash11(h * 57.0); float amp = 0.22 + 1.25 * a1 * a1;
    if (uPass < 0.5 && L < 160.0 && st > 0.5) { // scanned brick, concrete or render, with sills and recessed frames
      float ly = st > 1.5 && st < 2.5 ? 1.0 : seed < 0.5 ? 2.0 : 4.0, k = smoothstep(160.0, 60.0, L) * (1.0 - win); vec3 sf = surf(vF * (ly == 1.0 ? 0.5 : 0.28), ly); wall *= mix(1.0, sf.z, k * 0.75);
      vec3 T = normalize(vec3(N.z, 0.0, -N.x)); vec2 o = (f - vec2(0.5, 0.54)) / gl, ring = smoothstep(0.62, 0.5, abs(o.yx)) * smoothstep(0.5, 0.53, abs(o)) * smoothstep(0.62, 0.55, abs(o)) * step(0.0, q.y) * keep;
      N = normalize(N + (T * sf.x + vec3(0.0, sf.y, 0.0)) * k * 0.8 - T * sign(o.x) * ring.x * 0.6 - vec3(0.0, sign(o.y) * ring.y * 0.8, 0.0)); wall *= 1.0 + ring.y * (o.y < 0.0 ? 0.9 : -0.45) - 0.25 * ring.x;
    }
    alb = mix(wall * (0.7 + 0.5 * nz.r), vec3(0.006, 0.007, 0.009), win * keep); alb = mix(alb, wall * 0.5, (1.0 - keep) * gl.x * gl.y);
    vec3 inside;
    if (on > 0.0 && keep > 0.0 && L < 75.0 && uPass < 0.5) { vec2 uv = (f - 0.5 + vec2(0.0, -0.04)) / gl + 0.5; inside = room(uv, vec2(bw, fh) * gl, 4.6, vD, h, lamp) * 1.15; float cur = step(0.72, hash11(h * 71.0)); inside = mix(inside, lamp * vec3(0.34, 0.28, 0.22) * (0.8 + 0.2 * sin(uv.x * 46.0)), cur * smoothstep(0.0, 0.1, abs(uv.x - 0.5) - 0.12 * hash11(h * 3.0))); inside = mix(inside, lamp * 0.42, smoothstep(45.0, 75.0, L)); }
    else inside = lamp * 0.42;
    vec2 wp = (f - vec2(0.5, 0.54)) / gl + 0.5; float mul = step(abs(wp.x - 0.5), 0.016) + step(abs(wp.y - 0.72), 0.014); inside *= 1.0 - 0.9 * min(1.0, mul) * smoothstep(70.0, 25.0, L); inside *= 0.72 + 0.28 * smoothstep(0.0, 0.25, min(min(wp.x, 1.0 - wp.x), min(wp.y, 1.0 - wp.y)));
    vec3 glow = inside * on * amp * 1.25; vec3 avg = mix(vec3(1.0, 0.76, 0.5), vec3(0.8, 0.88, 1.0), floors * 0.6) * 0.42 * lit * gl.x * gl.y * 1.5;
    em += mix(avg * step(0.0, q.y) * step(1.0, vTop), glow * win, keep);
    if (st > 4.5 && st < 5.5) { float b = step(f.y, 0.16) * step(0.0, q.y); alb = mix(alb, wall * 1.2, b * keep); em *= 1.0 - 0.9 * b * keep; }
    if (st > 5.5 && st < 6.5) { float pr = smoothstep(0.40, 0.46, abs(f.x - 0.5)); alb = mix(alb, wall * 1.25, pr * keep); }
    // Ground floor retail.
    float gy = vF.y - 2.5;
    if (shop > 0.5 && gy > 0.0 && gy < 4.7) {
      float sw = vS.x / max(1.0, floor(vS.x / 5.4)); float sx = vF.x / sw; float si = floor(sx), sf = fract(sx); float sh = hash12(vec2(si, seed * 97.0)); float fx = fwidth(sx);
      float pane = smoothstep(0.035, 0.035 + fx, sf) * smoothstep(0.965, 0.965 - fx, sf) * step(0.35, gy) * step(gy, 3.25); float open = step(0.2, sh); vec3 sc = mix(hueCol(fract(sh * 7.7)), vec3(1.0, 0.88, 0.70), 0.84);
      vec3 ins = sc * 0.30; float kind = hash11(sh * 41.0);
      if (pane * open > 0.0 && L < 80.0 && uPass < 0.5) {
        vec2 uv = vec2(sf, (gy - 0.35) / 2.9); vec3 rm = room(uv, vec2(sw, 2.9), 5.5, vD, sh + 0.1, sc); // display shelves with coloured stock against a lit back wall
        vec2 sv = vec2(vF.x * 3.1, gy * 1.7); float rack = step(0.18, fract(sv.y)) * step(0.16, fract(sv.x)); vec3 stock = mix(hueCol(hash12(floor(sv) + seed * 31.0)), sc, 0.66) * (0.10 + 0.55 * hash12(floor(sv * vec2(3.0, 1.0)) + 5.0));
        float people = smoothstep(0.16, 0.12, length(vec2(fract(vF.x * 0.37 + sh) - 0.5, (gy - 1.75) * 0.42)) ) + smoothstep(0.2, 0.17, abs(fract(vF.x * 0.37 + sh) - 0.5)) * step(gy, 1.6) * step(0.3, gy);
        float tube = smoothstep(0.05, 0.015, abs(abs(uv.y - 0.60) - 0.10 * step(0.2, fract(uv.x * 2.0)))) * step(0.12, uv.x) * step(uv.x, 0.88); vec3 hc = hueCol(fract(sh * 5.3)); float bar = step(uv.y, 0.30) * step(0.2, uv.x);
        ins = kind < 0.5 ? mix(rm * 0.8, stock * 0.75, rack * step(gy, 2.5) * 0.7) : kind < 0.8 ? rm * mix(vec3(1.0), hc, 0.22) * (0.35 + 0.55 * uv.y) * (1.0 - 0.6 * bar) : rm * 0.13 + hc * tube * 1.6 + hc * 0.045 * (1.0 - bar);
        ins *= 1.0 - 0.75 * clamp(people, 0.0, 1.0) * step(0.55, hash11(floor(vF.x * 0.37 + sh) + sh)); ins = mix(ins, sc * 0.34, smoothstep(45.0, 80.0, L));
        float mull = max(step(abs(sf - 0.5), 0.008), step(abs(gy - 2.55), 0.03)); ins *= 1.0 - 0.85 * mull;
      }
      em = ins * pane * open * 0.92; alb = mix(wall * 0.6, vec3(0.01), pane * open); if (open < 0.5 && pane > 0.5) alb = vec3(0.07) * (0.6 + 0.4 * step(0.5, fract(gy * 7.0)));
      float aw = step(3.25, gy) * step(gy, 3.75); alb = mix(alb, hueCol(fract(sh * 3.1)) * 0.10, aw); em += hueCol(fract(sh * 3.1)) * aw * 0.085 * open;
    } else if (gy < 4.7 && gy > 0.0 && shop < 0.5) { alb = wall * 0.75; }
    // Recessed light channels and raked light along structural piers.
    if (far < 0.5 && st < 6.5 && seed > 0.48 && vS.y > 12.0) {
      vec3 led = mix(vec3(0.035, 0.54, 1.0), hueCol(hue), step(0.62, seed)); float rib = abs(fract(q.x / 4.0 + 0.5) - 0.5) * 4.0 * bw;
      float line = st < 1.5 || st > 5.5 ? rib : min(abs(vTop - 0.82), abs(vF.y - base - 0.14)); float aa = max(0.08, st < 1.5 || st > 5.5 ? fw.x * bw : fw.y * fh);
      float beam = max(0.0, 1.0 - line / aa) * 0.1 / aa; em += led * (beam * 1.9 + 0.08 / (1.0 + 5.0 * line * line)) * smoothstep(0.0, 0.4, vTop) * smoothstep(base - 0.5, base, vF.y);
    }
    // LED crown and edge lighting on landmark towers.
    if (crown > 0.5) { vec3 cc = hueCol(hue); float tp = smoothstep(2.6, 0.2, vTop) * (0.75 + 0.25 * sin(uTime * 0.7 + seed * 20.0)); float ed = smoothstep(0.35 + fwidth(vF.x), 0.1, min(vF.x, vS.x - vF.x)); em += cc * (tp * 1.5 + ed * (st < 0.5 ? 1.2 : 0.0) * step(8.0, vF.y)); }
    if (st > 8.5) { float ring = smoothstep(0.6, 0.0, abs(vTop - 4.0) - 2.4); vec3 a = hueCol(fract(floor(vF.x * 0.5 + uTime * 3.0) * 0.07 + seed)); em += a * ring * 0.8; }
    em *= mix(1.0, 0.07, uDay * uDay);
    // Glass picks up the sky and the street across the road.
    float F = 0.04 + 0.16 * uDay + (0.96 - 0.16 * uDay) * pow(1.0 - sat(dot(N, V)), 5.0); vec3 R = reflect(-V, N);
    if (far < 0.5) { vec3 rr = skyFog(R) * mix(1.4, 0.95, uDay) + vec3(1.0, 0.7, 0.45) * 0.10 * uEmi * step(0.72, hash12(floor(vec2(atan(R.z, R.x) * 40.0, R.y * 60.0)))) * step(R.y, 0.35) * smoothstep(140.0, 30.0, L); em += rr * F * (win * keep + gloss * 0.5) * 0.9; }
  }
  float gy2 = max(0.0, vP.y);
  vec3 ir = mix(uAmbG, uAmb, N.y * 0.5 + 0.5) * (0.5 + 0.2 * uDay + (0.5 - 0.2 * uDay) * smoothstep(0.0, 26.0, gy2)) + headlight(vP, N) + pointLights(vP, N);
  if (far < 0.5) ir += lampFall(vP + N * 3.4, 0.085) * 0.95;
  if (uEmi > 0.0 && far < 0.5 && N.y < 0.5) { // architectural floodlights wash some frontages from the pavement or the parapet
    float up = hash11(seed * 71.3); if (up > 0.5) { float tone = hash11(seed * 13.7); vec3 wc = tone < 0.5 ? vec3(1.0, 0.70, 0.40) : tone < 0.72 ? vec3(0.62, 0.80, 1.0) : hueCol(fract(tone * 9.0)) * 0.9; float rise = up > 0.82 ? max(0.0, vTop) : max(0.0, gy2 - 2.5), reach = up > 0.82 ? 9.0 : 7.0 + vS.y * 0.16; float beam = 0.5 + 0.5 * cos(vF.x * 1.32); ir += wc * exp(-rise / reach) * (0.35 + 0.65 * beam * beam) * 1.5 * uEmi; }
  }
  vec3 col = alb * ir + em; col = applyFog(col, vP);
  gl_FragColor = vec4(col, 1.0);
}`;

export function buildBuildings(city) {
  const box = new THREE.BoxGeometry(1, 1, 1); box.translate(0, 0.5, 0);
  { // no bottom faces
    const idx = box.index.array, n = box.attributes.normal, keep = []; for (let i = 0; i < idx.length; i += 3) if (n.getY(idx[i]) > -0.5) keep.push(idx[i], idx[i + 1], idx[i + 2]); box.setIndex(keep);
  }
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...lightUniforms(), uMat: U.uMat } });
  /** Only the volumes ahead of the camera, or close enough to matter for shadows and reflections, are submitted. */
  const make = (list) => {
    const n = list.length, g = new THREE.InstancedBufferGeometry(); g.index = box.index; g.setAttribute('position', box.attributes.position); g.setAttribute('normal', box.attributes.normal); const S = [0, 1, 2].map(() => new Float32Array(n * 4)), at = ['iA', 'iB', 'iC'].map((k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; });
    list.forEach((b, i) => { S[0].set([b.x, b.y, b.z, b.rot], i * 4); S[1].set([b.w, b.h, b.d, b.style], i * 4); S[2].set([b.seed, b.lit, b.hue, (b.shop ? 1 : 0) + (b.crown > 0.3 ? 2 : 0) + (b.far ? 4 : 0)], i * 4); });
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; const last = new THREE.Vector3(1e9, 0, 0), lf = new THREE.Vector3();
    m.userData.update = (cam, f) => {
      if (last.distanceToSquared(cam) < 400 && lf.dot(f) > 0.94) return; last.copy(cam); lf.copy(f); let k = 0; const A = S[0], fl = Math.hypot(f.x, f.z) || 1, fx = f.x / fl, fz = f.z / fl, high = cam.y > 60;
      for (let i = 0; i < n; i++) { const o = i * 4, dx = A[o] - cam.x, dz = A[o + 2] - cam.z, d2 = dx * dx + dz * dz; if (d2 > 67600 && !high) { const p = dx * fx + dz * fz; if (p < 0 || p * p < d2 * 0.16) continue; if (d2 > 1.7e6 && S[1][o + 1] < 22 && cam.y < 14) continue; } for (let q = 0; q < 3; q++) { const D = at[q].array, s = S[q], t = k * 4; D[t] = s[o]; D[t + 1] = s[o + 1]; D[t + 2] = s[o + 2]; D[t + 3] = s[o + 3]; } k++; }
      g.instanceCount = k; for (const a of at) { a.needsUpdate = true; a.clearUpdateRanges(); a.addUpdateRange(0, k * 4); }
    };
    return m;
  };
  const small = (b) => b.style === 7 || b.style === 8;
  return { main: make(city.buildings.filter((b) => !small(b))), clutter: city.buildings.filter(small), material: mat, box };
}

// ---------------------------------------------------------------------- signs
const WORDS_H = ['RAMEN 24H', 'KARAOKE', 'TURBO BAR', 'HOTEL AURORA', 'NIGHT MARKET', 'ARCADE', 'PAWN & LOAN', 'TYRES OPEN', 'CLUB MERCURY', 'NOODLE KING', 'BLUE ROOM', 'DISCOTECA', 'PHARMACY', 'SUSHI GO', 'TATTOO', 'VINYL', 'CAFE LUNA', 'CINEMA RIO', 'BILLIARDS', 'RADIO 88', 'DRAGON GATE', 'MOTEL', 'BOXING GYM', 'LAUNDRETTE'];
const WORDS_V = ['居酒屋', '麻雀', 'ホテル', '薬局', '火鍋城', 'カラオケ', '金龍', '夜市', 'サウナ', '射的場', '喫茶', '酒場', '대박', '노래방', 'ゲーム', '拉麺'];
const ADS = [['VOLTA', 'energy that bites'], ['HAYATE R4', 'born after midnight'], ['Meridian Air', 'anywhere by morning'], ['KOMA watches', 'lose track of time'], ['Nocturne FM', '98.4'], ['Stroud Motors', 'louder than law'], ['Aurelia', 'the new fragrance'], ['HALDEN BANK', 'sleep well']];

export function makeSignAtlas() {
  const S = 2048, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.textAlign = 'center'; g.textBaseline = 'middle';
  const neon = (txt, x, y, font, maxW) => { g.font = font; g.lineJoin = 'round'; g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 12; g.strokeText(txt, x, y, maxW); g.fillStyle = '#fff'; g.fillText(txt, x, y, maxW); };
  // 24 horizontal strips: 4 columns x 6 rows, 512 x 128 each.
  WORDS_H.forEach((w, i) => {
    const x = (i % 4) * 512, y = Math.floor(i / 4) * 128, st = i % 3;
    g.save(); g.beginPath(); g.rect(x, y, 512, 128); g.clip();
    if (st === 0) { g.fillStyle = '#5a5a5a'; g.fillRect(x + 6, y + 8, 500, 112); g.fillStyle = '#000'; g.font = '900 78px "Arial Black", Impact, sans-serif'; g.fillText(w, x + 256, y + 68, 470); }
    else if (st === 1) { g.strokeStyle = '#bbb'; g.lineWidth = 7; g.strokeRect(x + 12, y + 12, 488, 104); neon(w, x + 256, y + 68, 'italic 700 74px "Brush Script MT", "Segoe Script", cursive', 450); }
    else neon(w, x + 256, y + 68, '700 82px "Arial Narrow", "Helvetica Neue", sans-serif', 470);
    g.restore();
  });
  // 16 vertical blades: 128 x 512 from y = 768.
  WORDS_V.forEach((w, i) => {
    const x = i * 128, y = 768; g.save(); g.beginPath(); g.rect(x, y, 128, 512); g.clip();
    if (i % 2) { g.fillStyle = '#606060'; g.fillRect(x + 8, y + 8, 112, 496); } else { g.strokeStyle = '#ccc'; g.lineWidth = 6; g.strokeRect(x + 9, y + 9, 110, 494); }
    const ch = [...w], sz = Math.min(100, 470 / ch.length); g.font = `700 ${sz}px "Hiragino Sans", "Yu Gothic", "Noto Sans CJK JP", "Microsoft YaHei", sans-serif`; g.fillStyle = i % 2 ? '#000' : '#fff';
    ch.forEach((k, j) => g.fillText(k, x + 64, y + 256 + (j - (ch.length - 1) / 2) * sz * 1.06)); g.restore();
  });
  // 8 billboards: 512 x 256 from y = 1280 (full colour).
  const pal = [['#101418', '#39ff88'], ['#0c1a4a', '#fff'], ['#e8ecef', '#c01f2e'], ['#1a1208', '#f0c36a'], ['#2a0b3a', '#ff4fa0'], ['#b3140f', '#fff'], ['#f3d9d2', '#5a1f3a'], ['#08332c', '#f2efe2']];
  ADS.forEach(([a, b], i) => {
    const x = (i % 4) * 512, y = 1280 + Math.floor(i / 4) * 256, [bg, fg] = pal[i]; g.save(); g.beginPath(); g.rect(x, y, 512, 256); g.clip(); g.fillStyle = bg; g.fillRect(x, y, 512, 256);
    g.globalAlpha = 0.35; g.fillStyle = fg; for (let k = 0; k < 5; k++) { g.beginPath(); if (i % 2) g.arc(x + 400 + k * 14, y + 190 - k * 22, 90 - k * 14, 0, 7); else { g.moveTo(x + 300 + k * 40, y + 256); g.lineTo(x + 430 + k * 40, y); g.lineTo(x + 446 + k * 40, y); g.lineTo(x + 316 + k * 40, y + 256); } g.fill(); } g.globalAlpha = 1;
    g.fillStyle = fg; g.textAlign = 'left'; g.font = '900 76px "Arial Black", Impact, sans-serif'; g.fillText(a, x + 26, y + 104, 460); g.font = '400 34px Georgia, serif'; g.fillText(b, x + 30, y + 176, 440); g.restore(); g.textAlign = 'center';
  });
  g.fillStyle = '#fff'; g.fillRect(0, 1792, 256, 256); // solid white for floodlights
  // Back-lit poster boxes: a strip of eight designs beside the floodlight white.
  ['NOVA', '98.4', 'R4', 'RIO', 'SLIK', 'KOMA', 'BPM', '24H'].forEach((name, j) => {
    const glow = ['#55e9fa', '#fa357e', '#ff5126', '#ffb747', '#cef83b', '#9e91ff', '#2bf9d0', '#fc6170'][j], dark = '#10142b', paper = '#fff6db';
    const rect = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); }, label = (v, y, h, c) => { g.font = '900 ' + h + 'px sans-serif'; g.fillStyle = c; g.fillText(v, 48, y, 78); };
    g.save(); g.translate(258 + 100 * j, 1794); g.textAlign = 'center'; g.textBaseline = 'middle'; rect(0, 0, 96, 252, dark); g.strokeStyle = glow; g.lineWidth = 2; g.strokeRect(4, 4, 88, 244);
    label(['CINEMA', 'NOCTURNE', 'HAYATE', 'DISCO', 'TYRES', 'WATCHES', 'CLUB', 'RAMEN'][j], 19, 15, paper);
    g.save(); g.beginPath(); g.rect(8, 34, 80, 129); g.clip(); rect(8, 34, 80, 129, glow); g.translate(48, 96); g.rotate(-0.34); g.strokeStyle = dark;
    for (let k = 1; k <= 10; k++) { g.beginPath(); g.lineWidth = 4; if (j % 3 === 0) g.ellipse(0, k * 4 - 21, 34, 27, 0, 0, Math.PI * 2); else if (j % 3 === 1) g.arc(-25, 12, k * 9, 0, 7); else { g.moveTo(-70, k * 15 - 44); g.lineTo(0, k * 15 - 98); g.lineTo(70, k * 15 - 44); } g.stroke(); }
    g.fillStyle = paper; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, r = k % 2 ? 8 : 32; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); g.restore();
    label(name, 193, 58, paper); rect(8, 219, 80, 24, glow); label(['FILMS', 'FM', 'TURBO', 'DANCE', 'GARAGE', 'TIME', 'LIVE', 'OPEN'][j], 232, 17, dark); g.restore();
  });
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.flipY = false; return t;
}
const HUES = [[1, 0.06, 0.3], [0.05, 0.75, 1], [1, 0.42, 0.04], [0.16, 1, 0.42], [0.66, 0.16, 1], [1, 0.78, 0.25], [0.14, 0.34, 1], [1, 0.93, 0.84]];

export function buildSigns(city) {
  const boards = city.signs.concat(city.lightBoxes || []), n = boards.length, g = new THREE.InstancedBufferGeometry(), b = new THREE.BoxGeometry(1, 1, 0.16); g.index = b.index; for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, b.attributes[k]);
  const A = new Float32Array(n * 4), B = new Float32Array(n * 4), C = new Float32Array(n * 4), D = new Float32Array(n * 4), S = 2048;
  boards.forEach((s, i) => {
    A.set([s.x, s.y, s.z, s.rot], i * 4);
    let r = s.kind === 'art' ? [258 + 100 * s.id, 1794, 96, 252] : s.kind === 'h' ? [(s.id % 4) * 512, Math.floor(s.id / 4) * 128, 512, 128] : s.kind === 'v' ? [s.id * 128, 768, 128, 512] : s.kind === 'f' ? [32, 1824, 160, 160] : [(s.id % 4) * 512, 1280 + Math.floor(s.id / 4) * 256, 512, 256];
    B.set([s.w, s.h, s.kind === 'art' ? 1.25 : s.kind === 'b' ? 1 : s.kind === 'f' ? 2 : 0, s.k ? 1 + (i % 7) : 0], i * 4); C.set(r.map((v) => v / S), i * 4); D.set([...HUES[s.c], (i * 0.37) % 1], i * 4);
  });
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); g.setAttribute('iD', new THREE.InstancedBufferAttribute(D, 4)); g.instanceCount = n;
  const m = new THREE.ShaderMaterial({
    uniforms: { ...lightUniforms(), uAtlas: { value: makeSignAtlas() } },
    vertexShader: /* glsl */`attribute vec4 iA, iB, iC, iD; varying vec3 vP, vN; varying vec2 vUv; flat varying vec4 vR, vC; flat varying vec2 vK; varying float vFace;
      void main(){ float c = cos(iA.w), s = sin(iA.w); vec3 p = vec3(position.x * iB.x, position.y * iB.y, position.z * (iB.z == 1.25 ? 2.6 : 1.0)); // local z faces along rot; poster boxes are deeper
        vec3 w = vec3(c * p.z + s * p.x, p.y, s * p.z - c * p.x) + iA.xyz; vN = vec3(c * normal.z + s * normal.x, normal.y, s * normal.z - c * normal.x); vP = w; vUv = uv; vR = iC; vC = iD; vK = iB.zw; vFace = abs(normal.z); gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: /* glsl */`precision highp float; varying vec3 vP, vN; varying vec2 vUv; flat varying vec4 vR, vC; flat varying vec2 vK; varying float vFace; uniform sampler2D uAtlas; ${GLSL_LIGHT}
      void main(){ if (uPass > 1.5) { gl_FragColor = vec4(1.0); return; } vec3 col = vec3(0.02) * (uAmb + lampAt(vP)); if (vFace > 0.5) { vec2 uv = vec2(vUv.x, 1.0 - vUv.y); vec3 t = texture2D(uAtlas, vR.xy + uv * vR.zw).rgb; float L = length(cameraPosition - vP);
          if (vK.x > 1.5) col = vec3(1.0, 0.98, 0.92) * mix(26.0, 0.55, smoothstep(0.5, 1.0, uDay)); else if (vK.x > 0.5) { float px = smoothstep(26.0, 8.0, L) * 0.35 * smoothstep(0.25, 0.5, max(abs(fract(vP.y * 18.0) - 0.5), 0.0)); col = t * t * (vK.x > 1.1 ? 2.95 : 2.1) * (1.0 - px); }
          else { float f = vK.y > 0.5 ? step(0.18, hash11(floor(uTime * 11.0) + vC.w * 91.0 + vK.y)) * (0.5 + 0.5 * step(0.5, fract(uTime * 0.21 * vK.y))) : 1.0; float q = t.r; vec3 tube = mix(vC.rgb, vec3(1.0), 0.28 * smoothstep(0.7, 1.0, q)); col = tube * q * q * 3.8 * f + vC.rgb * 0.03; } }
        if (uDay > 0.0 && vFace > 0.5 && vK.x < 1.5) { vec3 t = texture2D(uAtlas, vR.xy + vec2(vUv.x, 1.0 - vUv.y) * vR.zw).rgb; vec3 base = vK.x > 0.5 ? t * t : mix(vec3(0.05), vC.rgb * 0.7 + 0.1, t.r); col = mix(col, base * (uAmb * 0.3 + sunLight(vP, normalize(vN)) * 0.8), uDay * 0.85); }
        gl_FragColor = vec4(applyFog(col, vP), 1.0); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; return mesh;
}
