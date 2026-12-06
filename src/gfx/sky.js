import * as THREE from 'three';
import { GLSL_LIGHT, lightUniforms, pick } from './shared.js';

export function buildSky() {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: lightUniforms(),
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
    fragmentShader: /* glsl */`precision highp float; varying vec3 vD; ${GLSL_LIGHT}
      void main(){ vec3 d = normalize(vD); vec3 col = skyFog(d); float h = max(d.y, 0.0);
        if (h > 0.01) { vec2 q = d.xz / (h + 0.12); vec2 w = vec2(uTime * 0.0011, uTime * 0.0006); float c = texture2D(uNoise, q * 0.05 + w).r * 0.6 + texture2D(uNoise, q * 0.13 - w * 1.7).b * 0.4; float cov = smoothstep(0.50 - 0.22 * uRain, 0.74, c) * smoothstep(0.0, 0.22, h);
          vec3 lit = mix(vec3(0.060, 0.034, 0.046), vec3(0.020, 0.022, 0.036), smoothstep(0.0, 0.7, h)); float sd = max(dot(d, uSunD), 0.0); vec3 dl = (uSunC * (0.20 + 0.42 * pow(sd, 5.0)) + uFogCol * 0.55) * (1.15 - 0.62 * smoothstep(0.55, 0.8, c)) * (1.0 - 0.45 * uRain); lit = mix(lit * (0.5 + 0.9 * c), dl, min(1.0, uDay * 1.6)); col = mix(col, lit, cov * 0.85);
          vec2 sq = d.xz / (h + 0.25) * 90.0; vec2 si = floor(sq); vec2 sh = hash22(si); float st = step(0.985, sh.x) * exp(-dot(fract(sq) - 0.3 - 0.4 * sh, fract(sq) - 0.3 - 0.4 * sh) * 160.0); col += vec3(0.6, 0.66, 0.85) * (1.0 - min(1.0, uDay * 2.0)) * st * (1.0 - cov) * smoothstep(0.2, 0.6, h) * (1.0 - uRain);
          vec3 md = normalize(vec3(-0.45, 0.42, -0.79)); float mo = dot(d, md); col += (vec3(1.0, 0.95, 0.85) * smoothstep(0.99955, 0.9997, mo) * 1.5 * (0.75 + 0.25 * texture2D(uNoise, d.xy * 9.0).r) + vec3(0.12, 0.13, 0.17) * pow(max(mo, 0.0), 90.0)) * (1.0 - cov * 0.85) * (1.0 - uRain) * (1.0 - min(1.0, uDay * 2.0)); col += uSunC * smoothstep(0.99955, 0.9998, sd) * 22.0 * (1.0 - cov * 0.9) * (1.0 - uRain); }
        gl_FragColor = vec4(col, 1.0); }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10; return m;
}

export function buildWater() {
  const g = new THREE.PlaneGeometry(6400, 5200, 1, 1); g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...lightUniforms(), ...pick('uRefl', 'uReflM', 'uReflP', 'uReflOn') },
    vertexShader: 'varying vec3 vP; varying vec4 vRef; uniform mat4 uReflM; uniform vec4 uReflP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */`precision highp float; varying vec3 vP; uniform sampler2D uRefl; uniform mat4 uReflM; uniform vec4 uReflP; uniform float uReflOn; ${GLSL_LIGHT}
      void main(){ vec3 V = cameraPosition - vP; float L = length(V); V /= L; vec2 t = vec2(uTime * 0.03, uTime * 0.021);
        vec2 n = (texture2D(uNoise, vP.xz * 0.045 + t).rg - 0.5) + (texture2D(uNoise, vP.xz * 0.17 - t * 1.8).gr - 0.5) * 0.6; vec3 N = normalize(vec3(n.x * 0.22, 1.0, n.y * 0.22)); float F = 0.02 + 0.98 * pow(1.0 - sat(dot(N, V)), 5.0);
        vec3 col = vec3(0.004, 0.009, 0.013) * (1.0 + 2.0 * lampAt(vP) + uAmb * 5.0); vec3 R = reflect(-V, N); R.y = abs(R.y); vec3 r = skyFog(R) * 1.3;
        if (uPass < 0.5) { vec4 q = uReflM * vec4(vP.x, -(uReflP.x * vP.x + uReflP.z * vP.z + uReflP.w) / uReflP.y, vP.z, 1.0); vec2 uv = q.xy / q.w + n * vec2(0.02, 0.07); vec3 a = vec3(0.0); for (int i = -2; i <= 2; i++) a += textureLod(uRefl, uv + vec2(0.0, float(i) * 0.016), 2.5).rgb; r = mix(r, a / 5.0, 0.8 * uReflOn); }
        col = mix(col, r, F) + r * 0.03; gl_FragColor = vec4(applyFog(col, vP), 1.0); }`,
  }));
  m.position.set(0, -4.6, 0); m.frustumCulled = false; return m;
}
