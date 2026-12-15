// How often the right kanji survives the shortlist, for different picture-feature settings.
const { distort, LEVELS, E } = require('./bench.cjs'); const R = require('../src/recogniser.js'); const { resample, normalise } = R.debug;
const set = []; for (const l of ['messy', 'sloppy', 'sloppy', 'awful']) for (let k = 0; k < 60; k++) { const i = (k * 101 + l.length * 13) % 4500; set.push([i, normalise(distort(E[i][1], LEVELS[l]).map(s => resample(s))), l]); }
const T = E.map(e => normalise(e[1].split(' ').map(q => { const p = []; for (let i = 0; i < q.length; i++) p.push(q.charCodeAt(i) - 35); return resample(p); })));
function feats(strokes, G, O, blur, pow, span) {
  const F = G * G * O, f = new Float32Array(F), rad = Math.ceil(Math.sqrt(blur) * 1.8);
  for (const s of strokes) for (let j = 0; j < s.length - 2; j += 2) {
    const dx = s[j + 2] - s[j], dy = s[j + 3] - s[j + 1], L = Math.hypot(dx, dy) + 1e-3, a = (Math.atan2(dy, dx) / Math.PI * O + 2 * O) % O, a0 = Math.floor(a) % O, a1 = (a0 + 1) % O, fa = a - Math.floor(a);
    const gx = ((s[j] + s[j + 2]) / 2 + span) / 2 / span * G - .5, gy = ((s[j + 1] + s[j + 3]) / 2 + span) / 2 / span * G - .5, w = L + .04;
    for (let y = Math.floor(gy) - rad + 1; y <= Math.floor(gy) + rad; y++) for (let x = Math.floor(gx) - rad + 1; x <= Math.floor(gx) + rad; x++) { const cx = Math.max(0, Math.min(G - 1, x)), cy = Math.max(0, Math.min(G - 1, y)), g = w * Math.exp(-((x - gx) ** 2 + (y - gy) ** 2) / 2 / blur); f[(cy * G + cx) * O + a0] += g * (1 - fa); f[(cy * G + cx) * O + a1] += g * fa; }
  }
  let n = 0; for (let i = 0; i < F; i++) { f[i] = f[i] ** pow; n += f[i] * f[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < F; i++) f[i] /= n; return f;
}
for (const [G, O, blur, pow, span, cnt] of [[8,4,.8,.5,2,.02],[8,4,.8,.5,2,0],[8,4,.8,.5,2,.01],[8,4,1.4,.5,2,.01],[8,4,2.4,.5,2,.01],[8,4,1.4,.7,2,.01],[8,4,1.4,1,2,.01],[6,4,.8,.5,2,.01],[6,4,.8,.7,2,.01],[10,4,2.4,.5,2,.01],[8,6,1.4,.5,2,.01],[8,4,1.4,.35,2,.01],[8,4,1.4,.5,2.3,.01]]) {
  const fs = T.map(s => feats(s, G, O, blur, pow, span)), hit = {}; 
  for (const [i, A, l] of set) { const q = feats(A, G, O, blur, pow, span); const d = fs.map((f, t) => { let d = cnt * Math.abs(T[t].length - A.length); for (let k = 0; k < f.length; k++) d += (f[k] - q[k]) ** 2; return d; }); const r = d.filter(x => x < d[i]).length; const h = hit[l] ??= { n: 0, r200: 0, r400: 0, r800: 0 }; h.n++; h.r200 += r < 200; h.r400 += r < 400; h.r800 += r < 800; }
  console.log(JSON.stringify([G, O, blur, pow, span, cnt]), Object.entries(hit).map(([l, h]) => l + ' ' + [h.r200, h.r400, h.r800].map(x => (100 * x / h.n).toFixed(0)).join('/')).join('  '));
}
