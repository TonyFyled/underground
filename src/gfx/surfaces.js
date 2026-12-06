// Scanned surfaces packed into one texture array: xy = normal, z = brightness relative to the surface average.
import * as THREE from 'three';
import { image } from '../core/assets.js';
import { U } from './shared.js';

export const LAYERS = ['asphalt', 'bricks', 'concrete', 'pavingstones', 'paintedplaster'];
const S = 512;
export async function loadSurfaces() {
  const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d', { willReadFrequently: true }), out = new Uint8Array(S * S * 4 * LAYERS.length), px = async (f) => { g.drawImage(await image(`tex/${f}.jpg`), 0, 0, S, S); return g.getImageData(0, 0, S, S).data; };
  for (let l = 0; l < LAYERS.length; l++) {
    const col = await px(LAYERS[l] + '-c'), nor = await px(LAYERS[l] + '-n'), o = l * S * S * 4; let m = 0; for (let i = 0; i < col.length; i += 4) m += (col[i] + col[i + 1] + col[i + 2]) ** 2; m = Math.sqrt(m / (S * S));
    for (let i = 0; i < col.length; i += 4) { out[o + i] = nor[i]; out[o + i + 1] = nor[i + 1]; out[o + i + 2] = Math.min(255, (((col[i] + col[i + 1] + col[i + 2]) / m) ** 2) * 100); out[o + i + 3] = 255; }
  }
  const t = new THREE.DataArrayTexture(out, S, S, LAYERS.length); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true; U.uMat.value = t;
}
export const GLSL_SURF = /* glsl */`
uniform sampler2DArray uMat;
/** xy = tangent-space slope, z = brightness around 1. */
vec3 surf(vec2 uv, float layer){ vec3 t = texture(uMat, vec3(uv, layer)).xyz; return vec3(t.xy * 2.0 - 1.0, t.z * 2.55); }
`;
