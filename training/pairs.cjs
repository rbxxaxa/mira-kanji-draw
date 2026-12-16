// Pairs up the strokes of two drawings of one kanji at the lowest total cost, allowing joined, split and missing strokes. For
// strokes.cjs; the app itself doesn't look at strokes.
const { resample, lengthOf, place } = require('../src/recogniser.js').debug, hypot = (x, y) => Math.sqrt(x * x + y * y), N = 10;
const P = { pos: .7, shape: 1.5, reverse: .1, miss: .45, missLen: .42, cap: 2.5, join: .08 };
const centre = s => { let x = 0, y = 0; for (let j = 0; j < s.length; j += 2) { x += s[j]; y += s[j + 1]; } return [x / N, y / N]; };
// Cost of calling drawn stroke a and template stroke b the same stroke.
function pair(a, b, ca, cb) {
  const px = ca[0] - cb[0], py = ca[1] - cb[1]; let f = 0, r = 0;
  for (let j = 0; j < 2 * N; j += 2) {
    const ax = a[j] - ca[0], ay = a[j + 1] - ca[1], k = 2 * N - 2 - j;
    f += hypot(ax - b[j] + cb[0], ay - b[j + 1] + cb[1]); r += hypot(ax - b[k] + cb[0], ay - b[k + 1] + cb[1]);
  }
  r = r / N + P.reverse * Math.min(1, a.len); f /= N;
  return Math.min(P.cap, P.pos * hypot(px, py) + P.shape * Math.min(f, r));
}
// Hungarian algorithm on an n x m cost matrix, n <= m. Returns the column for each row.
function assign(c, n, m) {
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1), p = new Int32Array(m + 1), way = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i; let j0 = 0; const minv = new Float64Array(m + 1).fill(1e9), used = new Uint8Array(m + 1);
    do {
      used[j0] = 1; const i0 = p[j0]; let d = 1e9, j1 = 0;
      for (let j = 1; j <= m; j++) if (!used[j]) { const cur = c[(i0 - 1) * m + j - 1] - u[i0] - v[j]; if (cur < minv[j]) { minv[j] = cur; way[j] = j0; } if (minv[j] < d) { d = minv[j]; j1 = j; } }
      for (let j = 0; j <= m; j++) if (used[j]) { u[p[j]] += d; v[j] -= d; } else minv[j] -= d;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const r = new Int32Array(n).fill(-1); for (let j = 1; j <= m; j++) if (p[j]) r[p[j] - 1] = j - 1; return r;
}
const missCost = s => P.miss + P.missLen * Math.min(2.5, s.len);
function match(A, B) { // returns pairs [a, b] of stroke indexes
  const n = A.length, m = B.length, cA = A.map(centre), cB = B.map(centre), gA = A.map(missCost), gB = B.map(missCost), pc = [];
  for (let i = 0; i < n; i++) { pc.push([]); for (let j = 0; j < m; j++) pc[i][j] = pair(A[i], B[j], cA[i], cB[j]); }
  // Leaving a stroke unpaired is allowed at its own cost. With every longer-side stroke charged up front, a pairing
  // refunds that charge, so a plain rectangular assignment is enough.
  const swap = n > m, h = swap ? m : n, w = swap ? n : m, gs = swap ? gB : gA, gl = swap ? gA : gB, c = new Float64Array(h * w);
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) c[i * w + j] = Math.min((swap ? pc[j][i] : pc[i][j]) - gl[j], gs[i]);
  const r = assign(c, h, w), toB = new Int32Array(n).fill(-1), toA = new Int32Array(m).fill(-1);
  for (let i = 0; i < h; i++) { const j = r[i], v = c[i * w + j]; if (v < gs[i]) { if (swap) { toB[j] = i; toA[i] = j; } else { toB[i] = j; toA[j] = i; } } }
  // One drawn stroke may cover two template strokes written in a row, and the other way round.
  const merge = (S, i, j) => { const x = []; for (let k = i; k <= j; k++) x.push(...S[k]); const q = resample(x, N); q.len = lengthOf(q); return q; };
  const tryJoin = (X, Y, toY, toX, flip) => { // grow each paired stroke over unpaired neighbours while that lowers the cost
    const now = new Map(), lo = new Map(), hi = new Map();
    for (let k = 0; k < X.length; k++) if (toY[k] >= 0) { const y = toY[k]; now.set(y, flip ? pc[y][k] : pc[k][y]); lo.set(y, k); hi.set(y, k); }
    for (let round = 0, changed = true; changed && round < 4; round++) {
      changed = false;
      for (let k = 0; k < X.length; k++) if (toY[k] < 0) {
        let best = 0, by = -1, bc = 0;
        for (const o of [k - 1, k + 1]) {
          if (o < 0 || o >= X.length || toY[o] < 0) continue;
          const y = toY[o], q = merge(X, Math.min(lo.get(y), k), Math.max(hi.get(y), k)), cq = centre(q), cy = flip ? cA[y] : cB[y];
          const v = flip ? pair(Y[y], q, cy, cq) : pair(q, Y[y], cq, cy), d = v + P.join - now.get(y) - missCost(X[k]);
          if (d < best) { best = d; by = y; bc = v; }
        }
        if (by >= 0) { toY[k] = by; now.set(by, bc); lo.set(by, Math.min(lo.get(by), k)); hi.set(by, Math.max(hi.get(by), k)); changed = true; }
      }
    }
  };
  if (m > n || toA.includes(-1)) tryJoin(B, A, toA, toB, true);
  if (n > m || toB.includes(-1)) tryJoin(A, B, toB, toA, false);
  const pairs = []; for (let i = 0; i < n; i++) if (toB[i] >= 0) pairs.push([i, toB[i]]);
  return pairs;
}
// Another place to start from: pair up the strokes and put each kanji stroke on its own drawn stroke.
const polylines = (P, id, S) => { const o = Array.from({ length: S }, () => []); id.forEach((k, j) => o[k].push(P[4 * j], P[4 * j + 1])); return o.map(p => resample(p, N)); };
function onPairs(drawn, G, id, S) {
  const b = polylines(G, id, S), T = Array(S), n = 2 * N;
  for (const [i, k] of match(drawn, b)) {
    const q = b[k], p = drawn[i]; let f = 0, r = 0; for (let j = 0; j < n; j += 2) { f += hypot(p[j] - q[j], p[j + 1] - q[j + 1]); r += hypot(p[n - 2 - j] - q[j], p[n - 1 - j] - q[j + 1]); }
    const a = r < f ? [p[n - 2], p[n - 1], p[0], p[1]] : [p[0], p[1], p[n - 2], p[n - 1]], dx = q[n - 2] - q[0], dy = q[n - 1] - q[1], ex = a[2] - a[0], ey = a[3] - a[1], L = dx * dx + dy * dy + .02, ox = (q[0] + q[n - 2]) / 2, oy = (q[1] + q[n - 1]) / 2;
    T[k] = [(dx * ex + dy * ey + .02) / L, (dx * ey - dy * ex) / L, (a[0] + a[2]) / 2 - ox, (a[1] + a[3]) / 2 - oy, ox, oy];
  }
  return place(G, id, T);
}
module.exports = { polylines, onPairs };
