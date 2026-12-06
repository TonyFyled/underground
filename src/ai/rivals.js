// The eight rivals. Numbers set their raw ability; think() is how they race.
// D = driver, c = what they perceive, I = the intent handed to the trajectory planner.
import { clamp, clamp01, lerp } from '../core/math.js';

const flat = (D, c) => c.straight / Math.max(D.car.speed, 15); // seconds of open road ahead
const anyone = (c) => c.left || c.right;

export const RIVALS = [
  {
    id: 'raze', name: 'RAZE', title: 'The Aggressor', car: 'hellion', number: '13',
    paint: { color: '#17181b', accent: '#d8261c', finish: 'matte', glow: '#ff2a12' },
    quote: 'Lanes are a suggestion.',
    bio: 'Learned to drive in demolition derbies and never unlearned it. If there is half a gap, half a gap is enough.',
    skill: 0.955, aggression: 1.4, margin: 0.14, trafficMargin: 0.5, late: 1.05, consistency: 0.86, agility: 1.12, reaction: 2, temper: 1.7, cuts: 0.45,
    think(D, c, I) {
      const anger = D.anger(c.ahead);
      I.nos = flat(D, c) > 1.7 && D.car.nos > 0.5;
      if (c.ahead && c.aheadT < 0.8) {
        D.setMode('ATTACK', c.ahead); I.nos = true; I.margin = 0.1;
        if (c.cornerDist < 95 && c.cornerDist > 12) { I.inside = 1; I.late = 1.14; I.pass = 1.9; D.setMode('DIVE', c.ahead); }
        else if ((anger > 0.3 || D.mood > 0.35) && c.aheadT < 0.35 && c.straight > 70) { I.hit = c.ahead; I.hitGain = 0.7 + anger; D.setMode('RAM', c.ahead); }
      }
      const s = anyone(c);
      if (s && (c.inCorner || c.cornerDist < 60)) { I.hit = s; I.hitGain = 0.5 + D.anger(s) * 0.7; D.setMode('SQUEEZE', s); }
      if (c.behind && c.behindT < 0.45) I.block = 0.55;
    },
  },
  {
    id: 'bastion', name: 'BASTION', title: 'The Defender', car: 'altmark', number: '04',
    paint: { color: '#5d7389', accent: '#e8ecef', finish: 'metallic', glow: '#9fd0ff' },
    quote: 'You can look. You cannot pass.',
    bio: 'Ex-convoy driver. Reads mirrors better than most people read the road ahead.',
    skill: 0.965, aggression: 0.55, margin: 0.42, trafficMargin: 0.8, late: 0.99, consistency: 0.95, agility: 1.15, reaction: 3, temper: 0.8, cuts: 0.05,
    think(D, c, I) {
      I.nos = flat(D, c) > 2.4 && D.car.nos > 0.6;
      if (c.behind && c.behindT < 1.5) {
        D.setMode('BLOCK', c.behind);
        I.block = lerp(1.6, 0.9, clamp01(c.behindT / 1.5)); I.line = 0.65;
        if (c.cornerDist < 140 && !c.inCorner) I.inside = 0.9; // shut the inside before they get there
        I.nos = c.behindT < 0.8 && flat(D, c) > 1.4;
        if (anyone(c)) { I.inside = 1.2; I.margin = 0.2; }
      }
    },
  },
  {
    id: 'silk', name: 'SILK', title: 'The Drifter', car: 'kitsune', number: '86',
    paint: { color: '#eef0ee', accent: '#12a594', finish: 'pearl', glow: '#19f0d0' },
    quote: 'Straight lines are for rulers.',
    bio: 'Mountain-pass royalty. Arrives at corners sideways, leaves them smiling.',
    skill: 0.985, aggression: 0.8, margin: 0.36, trafficMargin: 0.7, late: 1.0, consistency: 0.9, agility: 1.05, reaction: 3, temper: 0.6, cuts: 0.25,
    think(D, c, I) {
      I.drift = 1;
      if (D.drifting) D.setMode('DRIFT');
      I.nos = !D.drifting && flat(D, c) > 1.5 && D.car.nos > 0.3;
      if (c.ahead && c.aheadT < 0.9 && flat(D, c) > 1.2) { I.pass = 1.2; I.nos = true; D.setMode(D.drifting ? 'DRIFT' : 'ATTACK', c.ahead); }
    },
  },
  {
    id: 'vector', name: 'VECTOR', title: 'The Strategist', car: 'kessler', number: '31',
    paint: { color: '#1d4a3c', accent: '#d9b25f', finish: 'gloss', glow: '#39ffa0' },
    quote: 'I already know where you brake.',
    bio: 'Keeps a notebook on every driver in the city. You are several pages in.',
    skill: 0.965, aggression: 0.5, margin: 0.6, trafficMargin: 1.0, late: 1.0, consistency: 0.965, agility: 1.0, reaction: 2, temper: 0.5, cuts: 0.15,
    think(D, c, I) {
      const notes = (D.notes ||= new Map());
      if (c.ahead && c.aheadT < 2.6 && c.corner) { // study how the car in front handles each corner
        const ref = D.track.at(D.track.v, (D.loc.s + c.ahead.gap + D.track.length) % D.track.length);
        const key = (c.ahead.e ? c.ahead.e.name : '?') + c.corner.id;
        const q = clamp(c.ahead.vs / ref, 0.3, 1.2), p = notes.get(key);
        notes.set(key, p === undefined ? q : p * 0.93 + q * 0.07);
      }
      const late = c.last || c.frac > 0.7;
      if (c.ahead && c.aheadT < 1.3) {
        const weak = c.corner && (notes.get((c.ahead.e ? c.ahead.e.name : '?') + c.corner.id) ?? 1) < 0.8;
        if (c.vulnerable > 0.4 || weak || late) { I.pass = 1.6; I.margin = 0.35; I.late = 1.05; I.nos = c.vulnerable > 0.4 || late || D.car.nos > 0.8; D.setMode('STRIKE', c.ahead); }
        else { I.draft = 1.1; I.pass = 0.2; D.setMode('STUDY', c.ahead); }
      } else I.nos = flat(D, c) > 2.6 && (late || D.car.nos > 0.85);
      if (c.behind && c.behindT < 0.7) { I.block = 0.6; if (late) I.nos = true; }
    },
  },
  {
    id: 'jinx', name: 'JINX', title: 'The Reckless', car: 'stallion', number: '77',
    paint: { color: '#f2b705', accent: '#141414', finish: 'gloss', glow: '#ffd200' },
    quote: 'Brakes just make you late.',
    bio: 'Holds the city record for fastest lap and for most lampposts in a single evening.',
    skill: 1.015, aggression: 1.7, margin: 0.06, trafficMargin: 0.22, late: 1.1, consistency: 0.73, agility: 1.25, reaction: 1, temper: 1.1, cuts: 0.9, wild: true,
    think(D, c, I) {
      I.late = 1.06 + 0.07 * Math.sin(D.world.time * 0.6 + 2);
      I.nos = flat(D, c) > 1.0 && D.car.nos > 0.16;
      if (c.ahead && c.aheadT < 1.1) { I.pass = 2.2; I.line = 0.6; I.late += 0.05; D.setMode('SEND', c.ahead); }
      if (anyone(c)) I.margin = 0;
    },
  },
  {
    id: 'atlas', name: 'ATLAS', title: 'The Professional', car: 'fulmine', number: '01',
    paint: { color: '#c9ced2', accent: '#1f5bff', finish: 'metallic', glow: '#dfe9ff' },
    quote: 'Inputs. Nothing else matters.',
    bio: 'Three endurance titles, one quiet ban, zero wasted movements.',
    skill: 1.0, aggression: 0.85, margin: 0.46, trafficMargin: 0.9, late: 1.03, consistency: 0.985, agility: 1.05, reaction: 2, temper: 0.35, cuts: 0,
    think(D, c, I) {
      I.line = 1.45; I.nos = flat(D, c) > 2.1 && D.car.nos > 0.35;
      if (c.ahead && c.aheadT < 0.9) { I.line = 1.0; I.pass = 1.25; D.setMode('SETUP', c.ahead); if (c.closing > 1.5) I.nos = true; }
      if (c.behind && c.behindT < 0.5 && c.cornerDist < 90) I.inside = 0.4;
    },
  },
  {
    id: 'magpie', name: 'MAGPIE', title: 'The Opportunist', car: 'hayate', number: '09',
    paint: { color: '#2a2350', accent: '#c7a6ff', finish: 'pearl', glow: '#a45cff' },
    quote: 'I only need one mistake. Yours.',
    bio: 'Never the fastest car on the grid. Always the closest one when you slip.',
    skill: 0.962, aggression: 0.75, margin: 0.3, trafficMargin: 0.4, late: 1.02, consistency: 0.93, agility: 1.2, reaction: 1, temper: 0.7, cuts: 0.55,
    think(D, c, I) {
      I.nos = flat(D, c) > 2.5 && D.car.nos > 0.75;
      if (c.ahead && c.vulnerable > 0.32 && c.aheadT < 2.2) { I.pass = 2; I.nos = true; I.margin = 0.12; I.late = 1.07; I.pace = 1.02; D.setMode('POUNCE', c.ahead); }
      else if (c.ahead && c.aheadT < 1.3) { I.draft = 1.15; I.pass = 0.55; D.setMode('SHADOW', c.ahead); }
      const t = D.near.find((n) => n.kind === 'traffic' && n.gap > 10 && n.gap < 70);
      if (t && c.ahead && c.aheadT < 1) I.pass += 0.4; // use traffic as a screen
    },
  },
  {
    id: 'sovereign', name: 'SOVEREIGN', title: 'The Rival Champion', car: 'vargr', number: '00',
    paint: { color: '#5a0d18', accent: '#f1c86a', finish: 'pearl', glow: '#ff3b5c' },
    quote: 'Every crown I own used to be someone else\'s.',
    bio: 'Runs the city. Studies you, copies what works, and gets meaner the further back they fall.',
    skill: 0.995, aggression: 1.0, margin: 0.3, trafficMargin: 0.7, late: 1.04, consistency: 0.97, agility: 1.15, reaction: 1, temper: 1.0, cuts: 0.35,
    think(D, c, I) {
      const urgency = clamp01((c.pos - 1) / 4 + c.frac * 0.5 - 0.1);
      if (c.pos === 1) {
        I.nos = flat(D, c) > 2.2 && D.car.nos > 0.5;
        if (c.behind && c.behindT < 1.2) { D.setMode('CROWN', c.behind); I.block = 1.25; if (c.cornerDist < 120 && !c.inCorner) I.inside = 0.75; I.nos = c.behindT < 0.6 && flat(D, c) > 1.2; }
      } else {
        I.pass = 1 + urgency * 0.9; I.late = 1.03 + urgency * 0.08; I.margin = 0.32 - urgency * 0.2; I.pace = 1 + urgency * 0.025;
        I.nos = flat(D, c) > 1.6 && D.car.nos > 0.4 - urgency * 0.25;
        if (c.ahead && c.aheadT < 1) {
          D.setMode('HUNT', c.ahead); I.nos = true;
          // Goes for the side the car ahead has been leaving open.
          D.sideBias = (D.sideBias || 0) * 0.97 + Math.sign(c.ahead.off) * 0.03;
          if (c.cornerDist < 100 && c.cornerDist > 10) I.inside = c.corner && Math.sign(D.sideBias) === c.corner.dir ? -0.5 : 0.8;
          if (urgency > 0.65 && D.anger(c.ahead) > 0.25 && c.aheadT < 0.3) { I.hit = c.ahead; I.hitGain = 0.5; }
        }
      }
    },
  },
];
export const RIVAL = Object.fromEntries(RIVALS.map((r) => [r.id, r]));
