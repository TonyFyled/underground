// Physical and descriptive data for every playable car. Names and marques are fictional.
const base = {
  wheelR: 0.335, cg: 0.46, frontBias: 0.5, springHz: 2.05, damping: 0.62, arbF: 0.42, arbR: 0.3,
  gripF: 1.42, gripR: 1.46, slipF: 0.135, slipR: 0.125, maxSteer: 0.62, downforce: 0.7, driftGrip: 0.8,
  driveF: 0, lsd: 34, tc: 0.12, brakeG: 1.55, brakeBias: 0.6, idle: 950, redline: 7600, shiftTime: 0.14,
  torque: 'na', nosPower: 1, nosTime: 5.2, driftPush: 3.2,
};
const car = (o) => ({ ...base, ...o });

export const CARS = [
  car({
    id: 'hayate', maker: 'Hayate', name: 'R4 Spec-V', cls: 'JDM Tuner', country: 'Japan',
    blurb: 'Twin-turbo straight six and all-wheel drive. Grips like it is on rails, then bolts.',
    length: 4.6, width: 1.83, height: 1.35, wheelbase: 2.67, track: 1.55, mass: 1520, hp: 560, topKmh: 298,
    gearKmh: [72, 118, 166, 214, 262, 312], redline: 8000, torque: 'turbo', driveF: 0.34, frontBias: 0.54,
    gripF: 1.46, gripR: 1.5, driftGrip: 0.84, nosPower: 1.05, nosTime: 5.4, engine: 'i6',
  }),
  car({
    id: 'kitsune', maker: 'Kitsune', name: 'RZ Turbo', cls: 'JDM Tuner', country: 'Japan',
    blurb: 'Rear-drive drift weapon with one enormous turbo. Waits, then hits.',
    length: 4.52, width: 1.84, height: 1.27, wheelbase: 2.55, track: 1.56, mass: 1440, hp: 590, topKmh: 302,
    gearKmh: [76, 124, 172, 222, 270, 318], redline: 7800, torque: 'turbo', frontBias: 0.52,
    gripF: 1.44, gripR: 1.42, driftGrip: 0.74, maxSteer: 0.72, tc: 0.34, nosPower: 1.2, nosTime: 4.6, engine: 'i6',
  }),
  car({
    id: 'hellion', maker: 'Stroud', name: 'Hellion 440', cls: 'American Muscle', country: 'USA',
    blurb: 'Supercharged V8, two tonnes of bad intentions. Wins drag races and shoving matches.',
    length: 5.02, width: 1.98, height: 1.43, wheelbase: 2.95, track: 1.64, mass: 1860, hp: 720, topKmh: 305,
    gearKmh: [80, 130, 182, 236, 290, 330], redline: 6500, idle: 800, torque: 'v8', frontBias: 0.56, cg: 0.5,
    gripF: 1.34, gripR: 1.4, driftGrip: 0.78, springHz: 1.8, brakeG: 1.45, tc: 0.26, nosPower: 1.0, nosTime: 4.8, engine: 'sv8', shiftTime: 0.17, wheelR: 0.35,
  }),
  car({
    id: 'stallion', maker: 'Harlan', name: 'GT Bronco', cls: 'American Muscle', country: 'USA',
    blurb: 'Fastback pony car. Light nose for a V8, loves to hang the tail out.',
    length: 4.8, width: 1.92, height: 1.37, wheelbase: 2.72, track: 1.6, mass: 1690, hp: 630, topKmh: 296,
    gearKmh: [78, 126, 176, 226, 276, 318], redline: 7400, idle: 820, torque: 'v8', frontBias: 0.54, cg: 0.48,
    gripF: 1.38, gripR: 1.4, driftGrip: 0.75, springHz: 1.9, tc: 0.32, nosPower: 1.1, nosTime: 4.7, engine: 'v8', shiftTime: 0.16, wheelR: 0.345,
  }),
  car({
    id: 'kessler', maker: 'Kessler', name: '9RS', cls: 'European Performance', country: 'Germany',
    blurb: 'Rear-engined flat six. Monstrous traction, surgical brakes, zero forgiveness for lifting mid-corner.',
    length: 4.55, width: 1.88, height: 1.29, wheelbase: 2.46, track: 1.57, mass: 1400, hp: 540, topKmh: 312,
    gearKmh: [78, 126, 174, 224, 276, 326], redline: 8900, idle: 900, torque: 'high', frontBias: 0.42, cg: 0.44,
    gripF: 1.5, gripR: 1.58, driftGrip: 0.84, downforce: 1.0, brakeG: 1.75, brakeBias: 0.56, nosPower: 0.92, nosTime: 5.8, engine: 'f6', shiftTime: 0.09,
  }),
  car({
    id: 'altmark', maker: 'Altmark', name: 'CSR 4', cls: 'European Performance', country: 'Germany',
    blurb: 'Saloon-bred coupe with perfect balance. Does everything well and nothing by accident.',
    length: 4.68, width: 1.88, height: 1.38, wheelbase: 2.81, track: 1.59, mass: 1560, hp: 545, topKmh: 300,
    gearKmh: [76, 122, 170, 220, 270, 318], redline: 7600, torque: 'turbo', frontBias: 0.5,
    gripF: 1.45, gripR: 1.48, driftGrip: 0.79, brakeG: 1.62, nosPower: 1.0, nosTime: 5.4, engine: 'i6', shiftTime: 0.11,
  }),
  car({
    id: 'fulmine', maker: 'Scorza', name: 'Fulmine V10', cls: 'Supercar', country: 'Italy',
    blurb: 'Mid-engined wedge with a howling V10. Changes direction like a thrown knife.',
    length: 4.5, width: 1.95, height: 1.17, wheelbase: 2.63, track: 1.64, mass: 1430, hp: 650, topKmh: 325,
    gearKmh: [84, 132, 182, 234, 288, 340], redline: 8700, idle: 1000, torque: 'high', driveF: 0.28, frontBias: 0.43, cg: 0.42,
    gripF: 1.55, gripR: 1.6, driftGrip: 0.85, downforce: 1.2, brakeG: 1.8, brakeBias: 0.57, nosPower: 0.95, nosTime: 5.2, engine: 'v10', shiftTime: 0.08, wheelR: 0.34,
  }),
  car({
    id: 'vargr', maker: 'Nordvik', name: 'Vargr', cls: 'Supercar', country: 'Sweden',
    blurb: 'A hypercar built in a shed above the Arctic Circle. Nothing in the city is faster.',
    length: 4.56, width: 2.0, height: 1.13, wheelbase: 2.67, track: 1.66, mass: 1390, hp: 780, topKmh: 345,
    gearKmh: [92, 142, 194, 248, 304, 360], redline: 8200, idle: 1000, torque: 'turbo', frontBias: 0.43, cg: 0.41,
    gripF: 1.56, gripR: 1.64, driftGrip: 0.82, downforce: 1.4, brakeG: 1.85, brakeBias: 0.57, tc: 0.16, nosPower: 1.0, nosTime: 4.8, engine: 'v8f', shiftTime: 0.08, wheelR: 0.345,
  }),
];
export const CAR = Object.fromEntries(CARS.map((c) => [c.id, c]));

/** Pursuit units and crashed traffic reuse the same physics with different numbers. */
export const POLICE = {
  cruiser: car({ id: 'cruiser', maker: 'MCPD', name: 'Interceptor', cls: 'Police', length: 4.95, width: 1.93, height: 1.46, wheelbase: 2.9, track: 1.62, mass: 1820, hp: 520, topKmh: 265, gearKmh: [72, 118, 166, 214, 262, 296], torque: 'v8', driveF: 0.3, redline: 6600, engine: 'v8', gripF: 1.45, gripR: 1.52, nosPower: 0.8 }),
  heavy: car({ id: 'heavy', maker: 'MCPD', name: 'Rhino', cls: 'Police', length: 5.1, width: 2.08, height: 1.86, wheelbase: 3.0, track: 1.74, mass: 2750, hp: 620, topKmh: 235, gearKmh: [66, 108, 152, 198, 240, 270], torque: 'v8', driveF: 0.4, redline: 6000, engine: 'v8', cg: 0.62, wheelR: 0.39, gripF: 1.38, gripR: 1.46, nosPower: 0.8 }),
  pursuit: car({ id: 'pursuit', maker: 'MCPD', name: 'Pursuit 9', cls: 'Police', length: 4.55, width: 1.9, height: 1.3, wheelbase: 2.5, track: 1.6, mass: 1520, hp: 690, topKmh: 318, gearKmh: [84, 132, 182, 234, 288, 334], torque: 'turbo', driveF: 0.3, redline: 8000, engine: 'f6', gripF: 1.54, gripR: 1.62, downforce: 1.1, nosPower: 0.9 }),
};
