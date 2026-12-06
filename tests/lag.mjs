// The keyboard bot with extra latency it does not know about: does the car weave? node tests/lag.mjs
process.argv[2] = ''; const { drive } = await import('./human.mjs');
for (const [lag, know] of [[0.17, 0.17], [0.24, 0.17], [0.3, 0.2]]) for (const c of ['hellion', 'kitsune', 'fulmine']) console.log(lag, JSON.stringify(drive(c, 'kanto', { delay: lag, know })));
