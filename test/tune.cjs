// Random search over the recogniser's weights. node test/tune.cjs <worker> <rounds>
const { distort, LEVELS, rec, E } = require('./bench.cjs'); const R = require('../src/recogniser.js'); const P = R.P;
const common = E.map((e, i) => i).filter(i => E[i][4] <= 2600), all = E.map((e, i) => i);
const set = []; for (let k = 0; k < 60; k++) for (const l of ['messy', 'sloppy', 'sloppy', 'awful']) { const pool = k % 3 ? common : all, i = pool[Math.random() * pool.length | 0]; set.push([i, distort(E[i][1], LEVELS[l])]); }
const score = () => { let s = 0; for (const [i, S] of set) { const at = rec.recognise(S, { limit: 60 }).findIndex(x => x.i === i); s += at < 0 ? 0 : 1 / (1 + at) + (at < 12 ? .3 : 0); } return s / set.length / 1.3; };
const keys = ['pos', 'shape', 'reverse', 'miss', 'missLen', 'cap', 'feat', 'rare', 'join', 'warp', 'cnt']; let best = score(); const base = best;
for (let r = 0; r < +process.argv[3]; r++) { const old = { ...P }; for (const k of keys) if (Math.random() < .35) P[k] *= Math.exp((Math.random() - .5) * .9); P.warp = Math.min(1, P.warp); const s = score(); if (s > best) best = s; else Object.assign(P, old); }
console.log(JSON.stringify({ base: +base.toFixed(3), best: +best.toFixed(3), ...Object.fromEntries(keys.map(k => [k, +P[k].toFixed(3)])) }));
