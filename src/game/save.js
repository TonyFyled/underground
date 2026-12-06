// Persistent profile. Storage can be missing or throw (private windows), so every access is guarded.
const KEY = 'underground.v1';
const base = {
  car: 'kitsune', looks: {}, records: {}, rivals: {}, stats: { races: 0, wins: 0, escapes: 0, busts: 0, drift: 0, km: 0 },
  settings: { time: 'night', quality: 'high', adaptive: true, blur: 1, shake: 1, units: 'kmh', difficulty: 1, master: 0.8, engine: 0.8, sfx: 0.9, music: 0.45, mouse: false, assist: 1, touch: 'auto', hints: true },
};
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), num = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
/** Copy saved values over the defaults without letting a wrong type replace a whole section. */
const merge = (a, b) => { if (!isObj(b)) return a; for (const k in b) { const v = b[k]; if (isObj(v)) a[k] = merge(isObj(a[k]) ? a[k] : {}, v); else if (!isObj(a[k])) a[k] = v; } return a; };
/** An edited or half-written profile must never stop the game from starting. */
function clean(d) {
  if (!STOCK[d.car]) d.car = base.car;
  for (const k of ['looks', 'records', 'rivals', 'stats', 'settings']) if (!isObj(d[k])) d[k] = JSON.parse(JSON.stringify(base[k]));
  for (const k of ['races', 'wins', 'escapes', 'busts', 'drift', 'km']) d.stats[k] = num(d.stats[k], 0, 1e12, 0);
  d.form = num(d.form, -1, 1, 0);
  const st = d.settings; if (!['night', 'dusk', 'day'].includes(st.time)) st.time = 'night'; if (!['low', 'medium', 'high', 'ultra'].includes(st.quality)) st.quality = 'high'; st.units = st.units === 'mph' ? 'mph' : 'kmh'; st.difficulty = Math.round(num(st.difficulty, 0, 3, 1));
  for (const k of ['blur', 'shake', 'master', 'engine', 'sfx', 'music']) st[k] = num(st[k], 0, 1, base.settings[k]);
  if (st.dyn !== undefined) st.dyn = num(st.dyn, 0.58, 1, 0.85); for (const k of ['adaptive', 'mouse', 'hints', 'assist']) st[k] = Boolean(st[k]);
  for (const k of Object.keys(d.looks)) if (!isObj(d.looks[k])) delete d.looks[k];
  for (const k of Object.keys(d.records)) { const r = d.records[k]; if (!isObj(r)) { delete d.records[k]; continue; } if (r.ghost != null && !Array.isArray(r.ghost)) r.ghost = null; }
  for (const k of Object.keys(d.rivals)) if (!isObj(d.rivals[k])) delete d.rivals[k];
  return d;
}
function load() { const d = JSON.parse(JSON.stringify(base)); try { const s = globalThis.localStorage?.getItem(KEY); if (s) merge(d, JSON.parse(s)); } catch { /* start fresh */ } return clean(d); }
let timer = 0;
const write = () => { timer = 0; try { globalThis.localStorage?.setItem(KEY, JSON.stringify(save)); } catch { /* storage unavailable */ } };
export function persist() { clearTimeout(timer); timer = setTimeout(write, 250); }
/** Closing the tab inside the save delay would otherwise lose the last race. */
function flush() { if (timer) { clearTimeout(timer); write(); } }
if (typeof addEventListener === 'function') { addEventListener('pagehide', flush); addEventListener('beforeunload', flush); }

/** Factory colours; the garage edits a copy stored in the profile. */
export const STOCK = {
  hayate: { color: '#1d3f94', accent: '#0d1226', finish: 'metallic', wheel: 'six', rim: '#8d9095', glow: '#2a7bff' }, kitsune: { color: '#d4410c', accent: '#2a0d05', finish: 'pearl', wheel: 'split5', rim: '#b8bcc2', glow: '#17c3ff' },
  hellion: { color: '#7d0f12', accent: '#0e0e10', finish: 'metallic', wheel: 'five', rim: '#26282b', glow: '' }, stallion: { color: '#c78a00', accent: '#101010', finish: 'gloss', wheel: 'ten', rim: '#17181a', glow: '' },
  kessler: { color: '#cfd3d6', accent: '#b3121a', finish: 'gloss', wheel: 'ten', rim: '#a88a45', glow: '' }, altmark: { color: '#24476b', accent: '#0c1420', finish: 'metallic', wheel: 'mesh', rim: '#777c83', glow: '' },
  fulmine: { color: '#8fb800', accent: '#0f1400', finish: 'pearl', wheel: 'split5', rim: '#1b1c1e', glow: '#b6ff2a' }, vargr: { color: '#d9dde0', accent: '#1c1f24', finish: 'pearl', wheel: 'turbine', rim: '#1d1e20', glow: '#ff8a1e' },
};
const FINISHES = ['gloss', 'metallic', 'pearl', 'matte', 'chrome'], WHEEL_IDS = ['six', 'split5', 'ten', 'turbine', 'five', 'mesh'];
export const lookOf = (id) => {
  const b = STOCK[id] || STOCK.kitsune, o = { ...b, spoiler: 'stock', plate: 'UG 0451', ...(isObj(save.looks[id]) ? save.looks[id] : {}) };
  for (const k of ['color', 'accent', 'rim', 'glow']) if (typeof o[k] !== 'string') o[k] = b[k];
  if (!FINISHES.includes(o.finish)) o.finish = b.finish; if (!WHEEL_IDS.includes(o.wheel)) o.wheel = b.wheel; o.plate = typeof o.plate === 'string' && o.plate.trim() ? o.plate.slice(0, 8) : 'UG 0451'; if (o.spoiler !== 'none') o.spoiler = 'stock';
  return o;
};
// STOCK is declared after load() would need it, so the profile is read here.
export const save = load();
