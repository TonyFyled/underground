// Hand-authored city plan. x = east, z = south, metres. Everything else (geometry, lanes,
// collision, minimap, racing lines, buildings) is derived from this description.
import { smoothstep, lerp } from '../core/math.js';

/** hw: half width curb-to-curb, walk: sidewalk width, median: physical/painted median width. */
export const ROAD_TYPES = {
  street:   { hw: 8.0,  lanes: 2, laneW: 3.55, median: 0,   walk: 4.2, limit: 15, lampGap: 34 },
  avenue:   { hw: 11.6, lanes: 3, laneW: 3.55, median: 0,   walk: 5.0, limit: 17, lampGap: 36 },
  underway: { hw: 13.4, lanes: 3, laneW: 3.5,  median: 2.8, walk: 4.6, limit: 17, lampGap: 40 },
  express:  { hw: 14.4, lanes: 3, laneW: 3.75, median: 1.4, walk: 0.5, limit: 31, lampGap: 44 },
  deck:     { hw: 10.6, lanes: 2, laneW: 3.75, median: 1.2, walk: 0.5, limit: 28, lampGap: 40 },
  alley:    { hw: 4.8,  lanes: 1, laneW: 3.6,  median: 0,   walk: 1.0, limit: 9,  lampGap: 30 },
};

export const CITY_HEIGHT = (x, z) =>
  22 * smoothstep(-330, -900, z) * (0.62 + 0.38 * Math.cos((x + 60) / 1250 * Math.PI * 0.5));

class MapBuilder {
  constructor() { this.nodes = new Map(); this.edges = []; this.marks = []; }
  node(id, x, z, h = null, opts = {}) {
    this.nodes.set(id, { id, x, z, h: h === null ? CITY_HEIGHT(x, z) : h, ...opts });
    return id;
  }
  edge(a, b, type, opts = {}) {
    this.edges.push({ a, b, type, ctrl: null, arch: 0, level: 0, name: '', ...opts });
  }
  chain(ids, type, opts) { for (let i = 0; i + 1 < ids.length; i++) this.edge(ids[i], ids[i + 1], type, opts); }
  /** Insert a new node at fraction t of an existing straight edge. */
  split(a, b, t, id) {
    const i = this.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    if (i < 0) throw new Error(`no edge ${a}-${b}`);
    const e = this.edges[i];
    const A = this.nodes.get(a), B = this.nodes.get(b);
    const x = lerp(A.x, B.x, t), z = lerp(A.z, B.z, t);
    this.node(id, x, z, lerp(A.h, B.h, t));
    this.edges.splice(i, 1);
    this.edge(a, id, e.type, { ...e, a, b: id });
    this.edge(id, b, e.type, { ...e, a: id, b });
    return id;
  }
  remove(a, b) {
    const i = this.edges.findIndex((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
    if (i < 0) throw new Error(`no edge ${a}-${b}`);
    this.edges.splice(i, 1);
  }
  mark(x, z, kind, name = '') { this.marks.push({ x, z, kind, name }); }
}

export const COLS = [-1100, -840, -590, -340, -70, 200, 460, 720, 990];
export const ROWS = [-850, -620, -385, -150, 85, 320, 450, 710, 950];

const COL_NAMES = ['Western Way', 'Foundry St', 'Lantern St', 'Orchid St', 'Meridian Blvd', 'Exchange St', 'Cobalt St', 'Quarry St', 'Eastgate'];
const ROW_NAMES = ['Summit Dr', 'Terrace Ave', 'Garrison St', 'Skyline Ave', 'Kanto St', 'North Quay', 'South Quay', 'Cooper St', 'Dockside'];

export function buildMap() {
  const m = new MapBuilder();
  const warp = (x, z) => [x + 24 * Math.sin(z * 0.0037 + 0.7), z + 20 * Math.sin(x * 0.0033 + 1.9)];
  const id = (c, r) => `c${c}r${r}`;

  for (let r = 0; r < ROWS.length; r++)
    for (let c = 0; c < COLS.length; c++) {
      const [x, z] = warp(COLS[c], ROWS[r]);
      m.node(id(c, r), x, z);
    }

  // East-west streets.
  for (let r = 0; r < ROWS.length; r++)
    for (let c = 0; c + 1 < COLS.length; c++) {
      const type = r === 3 ? 'underway' : r === 1 ? 'avenue' : 'street';
      m.edge(id(c, r), id(c + 1, r), type, { name: ROW_NAMES[r] });
    }
  // North-south streets. Between rows 5 and 6 they are canal bridges.
  for (let c = 0; c < COLS.length; c++)
    for (let r = 0; r + 1 < ROWS.length; r++) {
      const type = c === 4 || c === 7 ? 'avenue' : 'street';
      const canal = r === 5;
      if (canal && (c === 2 || c === 5)) continue;
      m.edge(id(c, r), id(c, r + 1), type, { name: COL_NAMES[c], bridge: canal, arch: canal ? 2.6 : 0 });
    }

  // Break the grid up: superblocks, missing links, T-junctions.
  m.remove('c0r0', 'c0r1'); m.remove('c0r0', 'c1r0'); m.nodes.delete('c0r0');
  m.remove('c2r1', 'c2r2');
  m.remove('c6r2', 'c6r3');
  m.remove('c3r7', 'c3r8');
  m.remove('c5r7', 'c5r8');
  m.remove('c7r1', 'c8r1');
  m.remove('c0r7', 'c1r7');
  m.remove('c5r0', 'c6r0');
  m.remove('c3r1', 'c4r1');
  m.remove('c7r6', 'c7r7');

  // Diagonals.
  m.split('c5r1', 'c5r2', 0.5, 'X1');
  m.edge('c4r2', 'X1', 'avenue', { name: 'Broadway' });
  m.edge('X1', 'c6r1', 'avenue', { name: 'Broadway' });
  m.split('c6r4', 'c6r5', 0.5, 'X2');
  m.edge('c5r4', 'X2', 'street', { name: 'Harrow Cut' });
  m.edge('X2', 'c7r5', 'street', { name: 'Harrow Cut' });
  m.split('c2r6', 'c2r7', 0.5, 'X3');
  m.edge('c1r7', 'X3', 'street', { name: 'Slipway' });
  m.edge('X3', 'c3r6', 'street', { name: 'Slipway' });

  // Hill roads: a serpentine through the Heights.
  const top = m.nodes.get('c3r0');
  m.edge('c3r0', 'c4r1', 'street', {
    name: 'Serpentine Dr',
    ctrl: [[26, 27], [56, 57], [108, 74], [166, 80], [193, 110], [166, 141], [118, 148], [96, 181], [124, 214], [186, 226]]
      .map(([x, z]) => [top.x + x, top.z + z]),
  });

  // Alleys used as racing shortcuts.
  const alley = (a, b, c, d, n, t1 = 0.5, t2 = 0.5) => {
    m.split(a, b, t1, n + 'a'); m.split(c, d, t2, n + 'b');
    m.edge(n + 'a', n + 'b', 'alley', { name: 'Alley' });
  };
  alley('c2r3', 'c2r4', 'c3r3', 'c3r4', 'A1');
  alley('c1r4', 'c2r4', 'c1r5', 'c2r5', 'A2');
  alley('c7r3', 'c7r4', 'c8r3', 'c8r4', 'A4');
  alley('c4r6', 'c4r7', 'c5r6', 'c5r7', 'A5');
  // Diagonal corner cuts: shorter, narrower, riskier.
  alley('c3r4', 'c4r4', 'c4r4', 'c4r5', 'S1', 0.64, 0.4);
  alley('c7r1', 'c7r2', 'c6r1', 'c7r1', 'S2', 0.4, 0.62);
  alley('c3r4', 'S1a', 'c3r4', 'c3r5', 'S3', 0.5, 0.38);

  // The Loop: expressway around the whole city.
  const R = 'express';
  m.node('RW1', -1420, -640, 5); m.node('RW2', -1424, -150, 0); m.node('RW3', -1420, 330, 0);
  m.node('RN1', -860, -1150, 5); m.node('T1', -610, -1168, 3, { joint: true });
  m.node('T2', -40, -1168, 3, { joint: true }); m.node('RN2', 215, -1150, 5); m.node('RN3', 985, -1120, 4);
  m.node('RE1', 1340, -630, 2); m.node('RE2', 1346, -150, 0); m.node('RE3', 1340, 335, 0);
  m.node('RS1', -880, 1262, 2); m.node('RS2', 800, 1268, 2);
  const L = { name: 'The Loop' };
  m.edge('RW3', 'RW2', R, L); m.edge('RW2', 'RW1', R, L);
  m.edge('RW1', 'RN1', R, { ...L, ctrl: [[-1410, -800], [-1330, -1010], [-1170, -1110], [-1010, -1146]] });
  m.edge('RN1', 'T1', R, L);
  m.edge('T1', 'T2', R, { ...L, tunnel: true, ctrl: [[-420, -1192], [-230, -1192]] });
  m.edge('T2', 'RN2', R, L);
  m.edge('RN2', 'RN3', R, { ...L, ctrl: [[380, -1146], [600, -1180], [820, -1150]] });
  m.edge('RN3', 'RE1', R, { ...L, ctrl: [[1110, -1096], [1250, -1010], [1325, -870], [1342, -740]] });
  m.edge('RE1', 'RE2', R, L);
  m.edge('RE2', 'RE3', R, { ...L, elevated: true, arch: 10 });
  m.edge('RE3', 'RS2', R, { ...L, ctrl: [[1338, 480], [1330, 820], [1290, 1080], [1150, 1230], [960, 1270]] });
  m.edge('RS1', 'RS2', R, { ...L, name: 'Harbor Bridge', bridge: true, arch: 24, ctrl: [[-700, 1264], [-40, 1270], [620, 1268]] });
  m.edge('RS1', 'RW3', R, { ...L, ctrl: [[-1040, 1258], [-1230, 1210], [-1370, 1060], [-1418, 820], [-1422, 470]] });
  // City links.
  m.edge('RW1', 'c0r1', 'avenue', { name: 'Terrace Ave' });
  m.edge('RW3', 'c0r5', 'avenue', { name: 'North Quay' });
  m.edge('RN1', 'c1r0', 'avenue', { name: 'Foundry St' });
  m.edge('RN2', 'c5r0', 'avenue', { name: 'Exchange St' });
  m.edge('RN3', 'c8r0', 'avenue', { name: 'Eastgate' });
  m.edge('RE1', 'c8r1', 'avenue', { name: 'Terrace Ave' });
  m.edge('RE3', 'c8r5', 'avenue', { name: 'North Quay' });
  m.edge('RS1', 'c1r8', 'avenue', { name: 'Foundry St' });
  m.edge('RS2', 'c7r8', 'avenue', { name: 'Quarry St' });

  // The Skyway: an elevated expressway stacked above Skyline Ave.
  const deckH = 10.5;
  const row3 = COLS.map((_, c) => m.nodes.get(id(c, 3)));
  const w = row3[0], e = row3[8];
  m.node('SW1', w.x - 44, w.z + 3, 7.2, { joint: true });
  m.node('SE1', e.x + 46, e.z - 3, 7.2, { joint: true });
  m.node('SW2', row3[1].x, row3[1].z, deckH, { joint: true, level: 1 });
  m.node('SE2', row3[7].x, row3[7].z, deckH, { joint: true, level: 1 });
  const S = { name: 'The Skyway' };
  m.edge('RW2', 'SW1', 'deck', { ...S, elevated: true });
  m.edge('SE1', 'RE2', 'deck', { ...S, elevated: true });
  const ctrl = row3.map((n) => [n.x, n.z]);
  m.edge('SW1', 'SW2', 'deck', { ...S, level: 1, ctrl: [ctrl[0]] });
  m.edge('SW2', 'SE2', 'deck', { ...S, level: 1, ctrl: ctrl.slice(2, 7) });
  m.edge('SE2', 'SE1', 'deck', { ...S, level: 1, ctrl: [ctrl[8]] });

  // What fills each city block (matched by point-in-polygon against generated faces).
  for (let c = 0; c + 1 < COLS.length; c++) m.mark((COLS[c] + COLS[c + 1]) / 2, 386, 'water', 'Canal');
  m.mark(-100, 1110, 'water', 'Harbor');
  m.mark(-200, -740, 'park', 'Signal Hill Park');
  m.mark(330, 200, 'plaza', 'Exchange Plaza');
  m.mark(-715, -505, 'park', 'Garrison Green');
  m.mark(590, -270, 'stadium', 'Garrison Field');
  return m;
}
