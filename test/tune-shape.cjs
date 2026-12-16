// Random search over the shape mode's weights. node test/tune-shape.cjs <worker> <rounds>
const fs = require('fs'), path = require('path'), { distort, resplit, LEVELS, rec, E } = require('./bench.cjs'), Q = require('../src/recogniser.js').Q;
const common = E.map((e, i) => i).filter(i => E[i][4] <= 2600), all = E.map((e, i) => i), set = [];
for (let k = 0; k < 70; k++) for (const l of ['resplit', 'sloppy', 'messy', 'uneven']) { const pool = k % 3 ? common : all, i = pool[Math.random() * pool.length | 0]; set.push([i, l === 'resplit' ? resplit(E[i][1], LEVELS[l]) : distort(E[i][1], LEVELS[l]), 1]); }
for (const f of ['onna', 'takara', 'nayamu']) { const s = JSON.parse(fs.readFileSync(path.join(__dirname, `sample-${f}.json`))); set.push([E.findIndex(e => e[0] === s.char), s.strokes, 6]); }
const W = set.reduce((a, b) => a + b[2], 0), score = () => { let s = 0; for (const [i, S, w] of set) { const at = rec.recognise(S, { mode: 'shape', limit: 60 }).findIndex(x => x.i === i); s += w * (at < 0 ? 0 : 1 / (1 + at) + (at < 12 ? .3 : 0)); } return s / W / 1.3; };
const keys = ['ori', 'cap', 'worst', 'feat', 'rare', 'hold', 'soft', 'along', 'avg', 'rms', 'stiff', 'grid']; let best = score(); const base = best;
for (let r = 0; r < +process.argv[3]; r++) { const old = { ...Q }; for (const k of keys) if (Math.random() < .5) Q[k] *= Math.exp((Math.random() - .5) * 1.4); Q.worst = Math.min(1, Q.worst); Q.along = Math.min(1, Q.along); const s = score(); if (s > best) best = s; else Object.assign(Q, old); }
console.log(JSON.stringify({ base: +base.toFixed(3), best: +best.toFixed(3), onna: rec.recognise(set[set.length - 3][1], { mode: 'shape' }).findIndex(x => E[x.i][0] === '女') + 1, ...Object.fromEntries(keys.map(k => [k, +Q[k].toFixed(3)])) }));
