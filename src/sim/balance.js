// Rivals turn up with cars tuned to the class of the event, so races are decided by driving.
import { lerp, clamp, damp } from '../core/math.js';

export const CLASS_REF = { pw: 0.42, grip: 1.5, top: 308 };
export const classOf = (s) => ({ pw: s.hp / s.mass, grip: (s.gripF + s.gripR) / 2, top: s.topKmh });

/** Pull a car's power-to-weight, grip and top speed towards a reference. k = 1 removes the gap. */
export function tuneTo(v, ref = CLASS_REF, k = 0.82, edge = 1) {
  const s = v.spec, me = classOf(s);
  v.powerMul = lerp(1, ref.pw / me.pw, k) * edge;
  v.gripMul = lerp(1, ref.grip / me.grip, k) * (1 + (edge - 1) * 0.35);
  const top = lerp(s.topKmh, ref.top, k) / 3.6, P = s.hp * v.powerMul * 745.7 * 0.86;
  v.dragC = Math.max(0.28, (P - v.rollRes * top) / (top * top * top));
}

/** Difficulty: car edge, driver skill, how much rivals behind you can find, and how much those far ahead ease off. */
export const DIFF = [
  { edge: 0.765, skill: 0.715, band: 0.18, ease: 0.34 },
  { edge: 0.862, skill: 0.835, band: 0.15, ease: 0.28 },
  { edge: 0.91, skill: 0.89, band: 0.13, ease: 0.17 },
  { edge: 0.945, skill: 0.93, band: 0.09, ease: 0.12 },
];
/** Recent results shift the field a little: form runs from -1 (losing streak) to 1 (winning streak). */
export const fieldFor = (diff, form = 0) => { const D = DIFF[clamp(Math.round(+diff) || 0, 0, DIFF.length - 1)]; return { ...D, edge: D.edge * (1 + 0.045 * form), skill: D.skill * (1 + 0.07 * form), ease: D.ease * (1 - 0.3 * form) }; };
export const newForm = (form, place, field) => clamp(form + clamp((field + 1) / 2 - place, -4, 4) * 0.075, -1, 1);

/** Keep the race together: rivals behind you find a little more, rivals far ahead settle down. Runs every 0.4 s. */
export function adaptPace(rivals, me, player, D) {
  for (const q of rivals) {
    if (q.e.finished) continue;
    const g = (me.prog - q.e.prog) / clamp(player.speed, 22, 60), boss = q.id === 'sovereign';
    const up = clamp((g - 1) * 0.02, 0, D.band), down = clamp((-g - 1.6) * 0.02, 0, D.ease * (boss ? 0.6 : 1.1)), push = boss && g > 0 ? 0.012 : 0;
    q.d.effort = damp(q.d.effort, 1 + up * 0.7 - down * 0.85 + push, 2, 0.4); q.v.powerMul = damp(q.v.powerMul, q.v.base.p * (1 + up * 1.1 - down * 0.9), 2, 0.4);
  }
}
