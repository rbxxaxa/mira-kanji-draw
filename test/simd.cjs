// Checks src/simd.js against plain versions of the same loops on random points, and times it. node test/simd.cjs
const fast = require('../src/simd.js')(); if (!fast) { console.log('WebAssembly is not available'); process.exit(1); }
const points = n => { const p = new Float32Array(4 * n); for (let j = 0; j < n; j++) { const a = Math.random() * 7; p.set([Math.random() * 4 - 2, Math.random() * 4 - 2, Math.cos(a), Math.sin(a)], 4 * j); } return p; };
let gap = 0, bent = 0, other = 0, total = 0;
for (let t = 0; t < 400; t++) {
  const n = 1 + (Math.random() * 90 | 0), m = 1 + (Math.random() * 90 | 0), A = points(n), B = points(m), L = t % 2 ? .35 : 0, minB = Array(m).fill(1e9), toA = Array(m).fill(0); if (t % 3 === 0) fast.keep(B); fast.near(A, B, L, .26);
  for (let i = 0; i < n; i++) { let best = 1e9, to = 0; for (let j = 0, k = 0; j < m; j++, k += 4) { const x = A[4 * i] - B[k], y = A[4 * i + 1] - B[k + 1], c = A[4 * i + 2], s = A[4 * i + 3], d = x * x + y * y - L / 4 * (2 * (x * x + y * y) + (x * x - y * y) * (c + B[k + 2]) + 2 * x * y * (s + B[k + 3])) + .26 * (1 - c * B[k + 2] - s * B[k + 3]); if (d < best) { best = d; to = j; } if (d < minB[j]) { minB[j] = d; toA[j] = i; } } gap = Math.max(gap, Math.abs(best - fast.view.minA[i])); other += to !== fast.view.toB[i]; total++; }
  for (let j = 0; j < m; j++) { gap = Math.max(gap, Math.abs(minB[j] - fast.view.minB[j])); other += toA[j] !== fast.view.toA[j]; total++; }
  const x = Float32Array.from({ length: m }, Math.random), y = Float32Array.from({ length: m }, Math.random), w = Float32Array.from({ length: m }, () => 1 + Math.random() * 3), k = -1 / 1.125, o = fast.bend(B, x, y, w, k);
  for (let j = 0; j < m; j++) for (const [v, at] of [[x, 0], [y, 1]]) { let a = 0, b = 0; for (let l = 0; l < m; l++) { const g = Math.exp(k * ((B[4 * j] - B[4 * l]) ** 2 + (B[4 * j + 1] - B[4 * l + 1]) ** 2)); a += g * v[l]; b += g * w[l]; } bent = Math.max(bent, Math.abs(B[4 * j + at] + a / b - o[4 * j + at])); }
}
const A = points(72), B = fast.keep(points(72)), v = new Float32Array(72).fill(1), time = f => { const t = performance.now(); for (let k = 0; k < 20000; k++) f(); return ((performance.now() - t) / 20).toFixed(2); };
console.log('largest gap difference', gap.toExponential(1), '| largest bend difference', bent.toExponential(1), '| different partners', other, 'of', total, '| microseconds: near', time(() => fast.near(A, B, .35, .26)), 'bend', time(() => fast.bend(B, v, v, v, -1)));
if (gap > 1e-4 || bent > 5e-3 || other > total / 1000) process.exit(1);
