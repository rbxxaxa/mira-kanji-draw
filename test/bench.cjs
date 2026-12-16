// Accuracy on distorted copies of the templates, plus the hand-drawn samples. node test/bench.cjs [per level] [seed]
const fs = require('fs'), path = require('path'); const R = require('../src/recogniser.js');
const E = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/kanji.json'), 'utf8')); let t0 = performance.now(); const rec = new R(E); const load = performance.now() - t0;
let seed = +(process.argv[3] || 1); const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; let t = seed ^ (seed >>> 15); t = Math.imul(t, 0x2c1b3c6d); t ^= t >>> 12; return (t >>> 0) / 4294967296; };
const gs = s => s * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const LEVELS = { neat: { warp: 3, asp: .08, rot: .03, pos: 2, scale: .08, srot: .06, jit: .6, straight: .1, join: 0, split: 0, drop: 0 }, messy: { warp: 7, asp: .18, rot: .06, pos: 4.5, scale: .18, srot: .13, jit: 1.2, straight: .3, join: .12, split: .02, drop: .01 }, sloppy: { warp: 5, asp: .16, rot: .05, pos: 3.5, scale: .16, srot: .12, jit: .4, straight: .4, join: .4, split: .05, drop: .04 }, awful: { warp: 10, asp: .28, rot: .09, pos: 7, scale: .28, srot: .2, jit: 1.8, straight: .45, join: .25, split: .04, drop: .03 } };
// Lengthen (over 0) or shorten each end of a stroke by a share of its length.
function ends(s, a, b) {
  const one = (p, k) => { const n = p.length, len = k * Math.min(60, lenOf(p)); if (k >= 0) { const dx = p[n - 2] - p[n - 4], dy = p[n - 1] - p[n - 3], d = Math.hypot(dx, dy) || 1; return [...p, p[n - 2] + dx / d * len, p[n - 1] + dy / d * len]; }
    let left = -len, q = [...p]; while (q.length > 4) { const m = q.length, d = Math.hypot(q[m - 2] - q[m - 4], q[m - 1] - q[m - 3]); if (d > left) { const t = left / (d || 1); q[m - 2] += (q[m - 4] - q[m - 2]) * t; q[m - 1] += (q[m - 3] - q[m - 1]) * t; break; } left -= d; q.length = m - 2; } return q; };
  const lenOf = p => { let l = 0; for (let i = 2; i < p.length; i += 2) l += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; }, flip = p => { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); return q; };
  return flip(one(flip(one(Array.from(s), Math.max(-.4, Math.min(.5, a)))), Math.max(-.4, Math.min(.5, b))));
}
function distort(enc, L) {
  let S = enc.split(' ').map(q => { const p = []; for (let i = 0; i < q.length; i++) p.push((q.charCodeAt(i) - 35) * 109 / 90); return Array.from(R.debug.resample(p, 16)); });
  const grid = Array.from({ length: 16 }, () => [gs(L.warp), gs(L.warp)]), ax = Math.exp(gs(L.asp)), ro = gs(L.rot), sh = gs(L.rot);
  const field = (x, y) => { const u = Math.max(0, Math.min(2.999, x / 36.4)), v = Math.max(0, Math.min(2.999, y / 36.4)), i = u | 0, j = v | 0, a = u - i, b = v - j, g = (p, q, k) => grid[q * 4 + p][k]; return [0, 1].map(k => (1 - a) * (1 - b) * g(i, j, k) + a * (1 - b) * g(i + 1, j, k) + (1 - a) * b * g(i, j + 1, k) + a * b * g(i + 1, j + 1, k)); };
  const joined = []; for (const s of S) { const p = joined[joined.length - 1]; if (p && rnd() < L.join && Math.hypot(p[p.length - 2] - s[0], p[p.length - 1] - s[1]) < 45) p.push(...s); else joined.push(s); }
  S = joined.flatMap(s => rnd() < L.split && s.length >= 32 ? [s.slice(0, 16), s.slice(14)] : [s]); if (S.length > 4) S = S.filter(() => rnd() >= L.drop);
  S = S.map(s => {
    if (rnd() < L.straight) { const c = [s[0], s[1]]; const mid = (s.length / 4 | 0) * 2; const a = s[mid] - (s[0] + s[s.length - 2]) / 2, b = s[mid + 1] - (s[1] + s[s.length - 1]) / 2; if (Math.hypot(a, b) < 12) s = [...c, s[s.length - 2], s[s.length - 1]]; }
    if (L.ends) s = ends(s, gs(L.ends), gs(L.ends));
    let mx = 0, my = 0; for (let i = 0; i < s.length; i += 2) { mx += s[i]; my += s[i + 1]; } mx /= s.length / 2; my /= s.length / 2;
    const px = gs(L.pos), py = gs(L.pos), k = Math.exp(gs(L.scale)), r = gs(L.srot), c = Math.cos(r) * k, d = Math.sin(r) * k, o = [];
    for (let i = 0; i < s.length; i += 2) { const x = s[i] - mx, y = s[i + 1] - my; let X = mx + px + c * x - d * y + gs(L.jit), Y = my + py + d * x + c * y + gs(L.jit); const f = field(X, Y); X += f[0]; Y += f[1]; const Z = (X - 54) * ax; o.push(54 + Z * Math.cos(ro) - (Y - 54) * Math.sin(ro + sh), 54 + Z * Math.sin(ro) + (Y - 54) * Math.cos(ro)); }
    if (rnd() < .12) { const q = []; for (let i = o.length - 2; i >= 0; i -= 2) q.push(o[i], o[i + 1]); return q; } return o;
  });
  for (let i = S.length - 1; i > 0; i--) { const j = rnd() * (i + 1) | 0; [S[i], S[j]] = [S[j], S[i]]; } return S;
}
// The same ink cut up differently: strokes that touch are often joined, strokes are often split where they turn or cross.
function resplit(enc, L) {
  let S = enc.split(' ').map(q => { const p = []; for (let i = 0; i < q.length; i++) p.push(q.charCodeAt(i) - 35); return p; }); const rev = s => { const q = []; for (let i = s.length - 2; i >= 0; i -= 2) q.push(s[i], s[i + 1]); return q; };
  S = S.flatMap(s => { if (s.length > 4 && rnd() < .35) { const k = 2 * (1 + (rnd() * (s.length / 2 - 2) | 0)); return [s.slice(0, k + 2), s.slice(k)]; } return [s]; });
  for (let t = 0; t < 30 && S.length > 1; t++) {
    const i = rnd() * S.length | 0, j = rnd() * S.length | 0; if (i === j) continue;
    const m = [S[i], rev(S[i])].flatMap(a => [S[j], rev(S[j])].filter(b => Math.hypot(a[a.length - 2] - b[0], a[a.length - 1] - b[1]) < 9).map(b => [...a, ...b]))[0];
    if (m) { S = S.filter((_, k) => k !== i && k !== j); S.push(m); }
  }
  const en = v => String.fromCharCode(35 + Math.max(0, Math.min(90, Math.round(v)))); return distort(S.map(s => s.map(en).join('')).join(' '), L);
}
LEVELS.resplit = { warp: 4, asp: .14, rot: .05, pos: 2, scale: .1, srot: .07, jit: .3, straight: .1, join: 0, split: 0, drop: 0 };
// Wrong proportions: lines drawn too long or too short, with parts spaced badly.
LEVELS.uneven = { warp: 6, asp: .16, rot: .04, pos: 3.5, scale: .15, srot: .07, jit: .4, straight: .4, join: .15, split: .03, drop: 0, ends: .2 };
module.exports = { resplit, distort, LEVELS, rec, E };
if (require.main === module) {
  const n = +(process.argv[2] || 400); console.log('load', load.toFixed(0), 'ms');
  for (const f of fs.readdirSync(__dirname).filter(f => /^sample-.*json$/.test(f))) { const s = JSON.parse(fs.readFileSync(path.join(__dirname, f))); for (const mode of ['strokes', 'order', 'shape']) for (const how of ['recognise', 'deep']) { const r = rec[how](s.strokes, { mode }); console.log(s.char, mode, how === 'deep' ? 'deeper' : 'quick', 'rank', r.findIndex(x => E[x.i][0] === s.char) + 1, r.slice(0, 12).map(x => E[x.i][0] + x.cost.toFixed(2)).join(' ')); } }
  const common = E.map((e, i) => i).filter(i => E[i][4] <= 2600), rare = E.map((e, i) => i).filter(i => E[i][4] > 2600);
  for (const [name, L] of Object.entries(LEVELS)) for (const [set, pool] of [['common', common], ['rare', rare]]) for (const mode of ['strokes', 'shape']) for (const how of ['recognise', 'deep']) {
    const top = [0, 0, 0, 0]; let ms = 0; for (let k = 0; k < n; k++) { const i = pool[rnd() * pool.length | 0]; const S = (name === 'resplit' ? resplit : distort)(E[i][1], L); const t = performance.now(); const r = rec[how](S, { mode, limit: 60 }); ms += performance.now() - t; const at = r.findIndex(x => x.i === i); if (at === 0) top[0]++; if (at >= 0 && at < 5) top[1]++; if (at >= 0 && at < 12) top[2]++; if (at >= 0) top[3]++; }
    console.log(name.padEnd(6), set.padEnd(6), mode.padEnd(7), how === 'deep' ? 'deeper' : 'quick ', 'top1', (100 * top[0] / n).toFixed(1), 'top5', (100 * top[1] / n).toFixed(1), 'top12', (100 * top[2] / n).toFixed(1), 'top60', (100 * top[3] / n).toFixed(1), (ms / n).toFixed(1) + ' ms');
  }
}
