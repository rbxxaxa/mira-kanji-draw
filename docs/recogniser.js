// Matches drawn strokes to kanji. Stroke order and direction are ignored unless opts.order is set.
// 1. A picture-like comparison (where the ink is and which way it runs) shortlists the candidates.
// 2. Each shortlisted kanji gets its strokes paired with the drawn ones at the lowest total cost, then the pairing is
//    used to nudge the template towards the drawing and the cost is taken again. Joined, split and missing strokes are allowed.
const KanjiRecogniser = (() => {
  const N = 10, G = 8, O = 4, F = G * G * O;
  const P = { shortlist: 450, refine: 60, pos: .7, shape: 1.5, reverse: .1, miss: .45, missLen: .42, cap: 2.5, feat: 1.3, rare: .032, join: .08, order: .9, warp: .75, cnt: .013, temp: .035 };

  function resample(p, n = N) { // p: [x,y,x,y...]
    const m = p.length / 2, out = new Float32Array(n * 2); let L = 0; const cum = [0];
    for (let i = 1; i < m; i++) cum.push(L += Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
    for (let k = 0, i = 1; k < n; k++) {
      const t = L * k / (n - 1); if (L < 1e-9) { out[2 * k] = p[0]; out[2 * k + 1] = p[1]; continue; }
      while (i < m - 1 && cum[i] < t) i++;
      const d = cum[i] - cum[i - 1], u = d > 0 ? Math.min(1, Math.max(0, (t - cum[i - 1]) / d)) : 0;
      out[2 * k] = p[2 * i - 2] + u * (p[2 * i] - p[2 * i - 2]); out[2 * k + 1] = p[2 * i - 1] + u * (p[2 * i + 1] - p[2 * i - 1]);
    }
    out.len = L; return out;
  }
  const lengthOf = s => { let L = 0; for (let i = 2; i < s.length; i += 2) L += Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]); return L; };
  // Centre on the ink and scale by its spread, keeping some of the original aspect ratio so that 一 stays flat.
  function normalise(strokes) {
    let W = 0, mx = 0, my = 0; const w = strokes.map(s => (s.len ?? lengthOf(s)) + 1e-3), tot = w.reduce((a, b) => a + b, 0);
    strokes.forEach((s, i) => { const k = (w[i] / tot + .15 / strokes.length) / N; for (let j = 0; j < s.length; j += 2) { mx += k * s[j]; my += k * s[j + 1]; W += k; } });
    mx /= W; my /= W; let vx = 0, vy = 0;
    strokes.forEach((s, i) => { const k = (w[i] / tot + .15 / strokes.length) / N; for (let j = 0; j < s.length; j += 2) { vx += k * (s[j] - mx) ** 2; vy += k * (s[j + 1] - my) ** 2; } });
    const sx = Math.sqrt(vx / W) + 1e-6, sy = Math.sqrt(vy / W) + 1e-6, r = Math.min(sx, sy) / Math.max(sx, sy), r2 = Math.sqrt(Math.sin(Math.PI / 2 * r));
    const kx = (sx >= sy ? 1 : r2) / sx, ky = (sy >= sx ? 1 : r2) / sy;
    return strokes.map(s => { const o = new Float32Array(s.length); for (let j = 0; j < s.length; j += 2) { o[j] = (s[j] - mx) * kx; o[j + 1] = (s[j + 1] - my) * ky; } o.len = lengthOf(o); return o; });
  }
  function features(strokes, out, at) {
    const f = new Float32Array(F);
    for (const s of strokes) for (let j = 0; j < s.length - 2; j += 2) {
      const dx = s[j + 2] - s[j], dy = s[j + 3] - s[j + 1], L = Math.hypot(dx, dy) + 1e-3;
      const a = (Math.atan2(dy, dx) / Math.PI * O + 2 * O) % O, a0 = Math.floor(a) % O, a1 = (a0 + 1) % O, fa = a - Math.floor(a);
      const gx = ((s[j] + s[j + 2]) / 2 + 2) / 4 * G - .5, gy = ((s[j + 1] + s[j + 3]) / 2 + 2) / 4 * G - .5, w = L + .04;
      for (let y = Math.floor(gy) - 1; y <= Math.floor(gy) + 2; y++) for (let x = Math.floor(gx) - 1; x <= Math.floor(gx) + 2; x++) {
        const cx = Math.max(0, Math.min(G - 1, x)), cy = Math.max(0, Math.min(G - 1, y)), g = w * Math.exp(-((x - gx) ** 2 + (y - gy) ** 2) / 1.6);
        f[(cy * G + cx) * O + a0] += g * (1 - fa); f[(cy * G + cx) * O + a1] += g * fa;
      }
    }
    let n = 0; for (let i = 0; i < F; i++) { f[i] = Math.sqrt(f[i]); n += f[i] * f[i]; } n = Math.sqrt(n) || 1;
    for (let i = 0; i < F; i++) out[at + i] = f[i] / n;
  }
  const centre = s => { let x = 0, y = 0; for (let j = 0; j < s.length; j += 2) { x += s[j]; y += s[j + 1]; } return [x / N, y / N]; };
  // Cost of calling drawn stroke a and template stroke b the same stroke.
  function pair(a, b, ca, cb, order) {
    const px = ca[0] - cb[0], py = ca[1] - cb[1]; let f = 0, r = 0;
    for (let j = 0; j < 2 * N; j += 2) {
      const ax = a[j] - ca[0], ay = a[j + 1] - ca[1], k = 2 * N - 2 - j;
      f += Math.hypot(ax - b[j] + cb[0], ay - b[j + 1] + cb[1]); r += Math.hypot(ax - b[k] + cb[0], ay - b[k + 1] + cb[1]);
    }
    r = r / N + P.reverse * (order ? 4 : 1) * Math.min(1, a.len); f /= N;
    return Math.min(P.cap, P.pos * Math.hypot(px, py) + P.shape * Math.min(f, r));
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
  function match(A, B, order) { // returns { cost, pairs: [a, b] } with a, b stroke indexes
    const n = A.length, m = B.length, cA = A.map(centre), cB = B.map(centre), gA = A.map(missCost), gB = B.map(missCost), pc = [];
    for (let i = 0; i < n; i++) { pc.push([]); for (let j = 0; j < m; j++) pc[i][j] = pair(A[i], B[j], cA[i], cB[j], order); }
    // Leaving a stroke unpaired is allowed at its own cost. With every longer-side stroke charged up front, a pairing
    // refunds that charge, so a plain rectangular assignment is enough.
    const swap = n > m, h = swap ? m : n, w = swap ? n : m, gs = swap ? gB : gA, gl = swap ? gA : gB, c = new Float64Array(h * w);
    for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) c[i * w + j] = Math.min((swap ? pc[j][i] : pc[i][j]) - gl[j], gs[i]);
    const r = assign(c, h, w), toB = new Int32Array(n).fill(-1), toA = new Int32Array(m).fill(-1); let cost = 0; for (const g of gl) cost += g;
    for (let i = 0; i < h; i++) { const j = r[i], v = c[i * w + j]; cost += v; if (v < gs[i]) { if (swap) { toB[j] = i; toA[i] = j; } else { toB[i] = j; toA[j] = i; } } }
    // One drawn stroke may cover two template strokes written in a row, and the other way round.
    const merge = (S, i, j) => { const x = []; for (let k = i; k <= j; k++) x.push(...S[k]); const q = resample(x); q.len = lengthOf(q); return q; };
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
            const v = flip ? pair(Y[y], q, cy, cq, order) : pair(q, Y[y], cq, cy, order), d = v + P.join - now.get(y) - missCost(X[k]);
            if (d < best) { best = d; by = y; bc = v; }
          }
          if (by >= 0) { cost += best; toY[k] = by; now.set(by, bc); lo.set(by, Math.min(lo.get(by), k)); hi.set(by, Math.max(hi.get(by), k)); changed = true; }
        }
      }
    };
    if (m > n || toA.includes(-1)) tryJoin(B, A, toA, toB, true);
    if (n > m || toB.includes(-1)) tryJoin(A, B, toB, toA, false);
    const pairs = []; for (let i = 0; i < n; i++) if (toB[i] >= 0) pairs.push([i, toB[i]]);
    if (order && pairs.length > 1) { let inv = 0; for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) if (pairs[i][1] > pairs[j][1]) inv++; cost += P.order * inv / (pairs.length - 1) * 2; }
    return { cost: cost / Math.max(n, m) ** .85 / Math.min(n, m) ** .15, pairs };
  }
  // Least-squares affine map of the template onto the drawing, over paired strokes, held back towards "no change".
  function fit(A, B, pairs) {
    if (pairs.length < 3) return B;
    let s = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0, tx = 0, ty = 0, txx = 0, txy = 0, tyx = 0, tyy = 0;
    for (const [i, j] of pairs) { const a = centre(A[i]), b = centre(B[j]), w = 1; s += w; sx += b[0]; sy += b[1]; tx += a[0]; ty += a[1]; sxx += b[0] * b[0]; sxy += b[0] * b[1]; syy += b[1] * b[1]; txx += b[0] * a[0]; txy += b[1] * a[0]; tyx += b[0] * a[1]; tyy += b[1] * a[1]; }
    const R = 2, mbx = sx / s, mby = sy / s, max = tx / s, may = ty / s, a = sxx - s * mbx * mbx + R, b = sxy - s * mbx * mby, d = syy - s * mby * mby + R, D = a * d - b * b;
    const e = txx - s * mbx * max + R, f = txy - s * mby * max, g = tyx - s * mbx * may, h = tyy - s * mby * may + R;
    const m00 = (e * d - f * b) / D, m01 = (f * a - e * b) / D, m10 = (g * d - h * b) / D, m11 = (h * a - g * b) / D, k = P.warp;
    const x0 = max - m00 * mbx - m01 * mby, y0 = may - m10 * mbx - m11 * mby;
    return B.map(q => { const o = new Float32Array(q.length); for (let i = 0; i < q.length; i += 2) { o[i] = q[i] + k * (m00 * q[i] + m01 * q[i + 1] + x0 - q[i]); o[i + 1] = q[i + 1] + k * (m10 * q[i] + m11 * q[i + 1] + y0 - q[i + 1]); } o.len = lengthOf(o); return o; });
  }

  return class {
    constructor(entries) { // entries: [char, encoded strokes, meaning, reading, rank]
      this.entries = entries; const T = entries.length; this.feat = new Float32Array(T * F); this.strokes = new Array(T);
      entries.forEach((e, t) => {
        const s = normalise(e[1].split(' ').map(q => { const p = new Float32Array(q.length); for (let i = 0; i < q.length; i++) p[i] = q.charCodeAt(i) - 35; return resample(p); }));
        this.strokes[t] = s; features(s, this.feat, t * F);
      });
    }
    // strokes: array of [x,y,x,y,...]. Returns [{ i, cost, p }], best first.
    recognise(strokes, { order = false, limit = 24 } = {}) {
      const A = normalise(strokes.map(s => resample(s))), n = A.length, q = new Float32Array(F); features(A, q, 0);
      const T = this.entries.length, coarse = [];
      for (let t = 0; t < T; t++) {
        const m = this.strokes[t].length; if (m > n * 2 + 2 || n > m * 2 + 2) continue;
        let d = 0; for (let i = 0, o = t * F; i < F; i++) { const x = q[i] - this.feat[o + i]; d += x * x; }
        coarse.push([d + P.cnt * Math.abs(m - n), t, d]);
      }
      coarse.sort((a, b) => a[0] - b[0]);
      const prior = t => P.rare * Math.log2(1 + this.entries[t][4] / 400);
      let list = coarse.slice(0, P.shortlist).map(([, t, d]) => { const r = match(A, this.strokes[t], order); return { i: t, d, r, cost: r.cost + P.feat * d + prior(t) }; });
      list.sort((a, b) => a.cost - b.cost);
      list = list.slice(0, P.refine).map(e => { const r = match(A, fit(A, this.strokes[e.i], e.r.pairs), order); return { ...e, cost: Math.min(r.cost + .05, e.r.cost) * .7 + e.r.cost * .3 + P.feat * e.d + prior(e.i) }; });
      list.sort((a, b) => a.cost - b.cost);
      // p: how likely each one is, from how far its cost sits above the best. P.temp is set so that p matches the test results.
      let sum = 0; for (const e of list) sum += e.p = Math.exp((list[0].cost - e.cost) / P.temp);
      return list.slice(0, limit).map(e => ({ i: e.i, cost: e.cost, p: e.p / sum }));
    }
    static P = P; static debug = { resample, normalise, features, F };
  };
})();
if (typeof module !== 'undefined') module.exports = KanjiRecogniser;
