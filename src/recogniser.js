// Matches drawn strokes to kanji, in one of three modes.
// "strokes" (default) and "order" compare stroke by stroke; only "order" cares which stroke came when:
// 1. A picture-like comparison (where the ink is and which way it runs) shortlists the candidates.
// 2. Each shortlisted kanji gets its strokes paired with the drawn ones at the lowest total cost, then the pairing is
//    used to nudge the template towards the drawing and the cost is taken again. Joined, split and missing strokes are allowed.
// "shape" forgets the strokes and compares the ink itself: every point of the drawing looks for nearby kanji ink running the
// same way, and every point of the kanji looks for nearby drawn ink. How the drawing was split into strokes has no effect.
// recognise() gives those quick results. deepen() then takes the closest kanji and redraws each one onto the drawing, letting
// every stroke move, turn and change size, and scores both what still doesn't line up and how far the strokes had to go.
const KanjiRecogniser = (() => {
  const fast = (typeof KanjiSimd !== 'undefined' ? KanjiSimd : typeof require !== 'undefined' ? require('./simd.js') : () => null)(); // null: plain loops
  const hypot = (x, y) => Math.sqrt(x * x + y * y); // several times faster than Math.hypot
  const N = 10, G = 8, O = 4, F = G * G * O;
  const P = { shortlist: 450, refine: 60, pos: .7, shape: 1.5, reverse: .1, miss: .45, missLen: .42, cap: 2.5, feat: 1.3, rare: .032, join: .08, order: .9, warp: .75, cnt: .013, temp: .05, ink: 4, inkTop: 60, widen: [.2, .5] };

  function resample(p, n = N) { // p: [x,y,x,y...]
    const m = p.length / 2, out = new Float32Array(n * 2); let L = 0; const cum = [0];
    for (let i = 1; i < m; i++) cum.push(L += hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]));
    for (let k = 0, i = 1; k < n; k++) {
      const t = L * k / (n - 1); if (L < 1e-9) { out[2 * k] = p[0]; out[2 * k + 1] = p[1]; continue; }
      while (i < m - 1 && cum[i] < t) i++;
      const d = cum[i] - cum[i - 1], u = d > 0 ? Math.min(1, Math.max(0, (t - cum[i - 1]) / d)) : 0;
      out[2 * k] = p[2 * i - 2] + u * (p[2 * i] - p[2 * i - 2]); out[2 * k + 1] = p[2 * i - 1] + u * (p[2 * i + 1] - p[2 * i - 1]);
    }
    out.len = L; return out;
  }
  const lengthOf = s => { let L = 0; for (let i = 2; i < s.length; i += 2) L += hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]); return L; };
  // How much to scale a drawing with this spread across and down. The narrow side is widened a bit, except
  // in very narrow drawings: there, the slight tilt of a straight line would grow into a clear slant and not look like 丨 any
  // more. P.widen is how narrow a drawing has to be (narrow side / wide side) for no widening and for all of it.
  function scales(sx, sy) { const r = Math.min(sx, sy) / Math.max(sx, sy), [lo, hi] = P.widen, u = Math.max(0, Math.min(1, (r - lo) / (hi - lo))), r2 = r + u * u * (3 - 2 * u) * (Math.sqrt(Math.sin(Math.PI / 2 * r)) - r); return [(sx >= sy ? 1 : r2) / sx, (sy >= sx ? 1 : r2) / sy]; }
  // Centre on the ink and scale by its spread, keeping some of the original aspect ratio so that 一 stays flat.
  function normalise(strokes) {
    let W = 0, mx = 0, my = 0; const w = strokes.map(s => (s.len ?? lengthOf(s)) + 1e-3), tot = w.reduce((a, b) => a + b, 0);
    strokes.forEach((s, i) => { const k = (w[i] / tot + .15 / strokes.length) / N; for (let j = 0; j < s.length; j += 2) { mx += k * s[j]; my += k * s[j + 1]; W += k; } });
    mx /= W; my /= W; let vx = 0, vy = 0;
    strokes.forEach((s, i) => { const k = (w[i] / tot + .15 / strokes.length) / N; for (let j = 0; j < s.length; j += 2) { vx += k * (s[j] - mx) ** 2; vy += k * (s[j + 1] - my) ** 2; } });
    const [kx, ky] = scales(Math.sqrt(vx / W) + 1e-6, Math.sqrt(vy / W) + 1e-6);
    return strokes.map(s => { const o = new Float32Array(s.length); for (let j = 0; j < s.length; j += 2) { o[j] = (s[j] - mx) * kx; o[j + 1] = (s[j + 1] - my) * ky; } o.len = lengthOf(o); return o; });
  }
  function features(strokes, out, at) {
    const f = new Float32Array(F);
    for (const s of strokes) for (let j = 0; j < s.length - 2; j += 2) {
      const dx = s[j + 2] - s[j], dy = s[j + 3] - s[j + 1], L = hypot(dx, dy) + 1e-3;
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
      f += hypot(ax - b[j] + cb[0], ay - b[j + 1] + cb[1]); r += hypot(ax - b[k] + cb[0], ay - b[k + 1] + cb[1]);
    }
    r = r / N + P.reverse * (order ? 4 : 1) * Math.min(1, a.len); f /= N;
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
  const decode = e => e.split(' ').map(q => { const p = new Float32Array(q.length); for (let i = 0; i < q.length; i++) p[i] = q.charCodeAt(i) - 35; return p; });
  // The roof stroke at the top left of 斤, 氏, 后 and the right side of 派 is short and steep when written by hand, which is how
  // KanjiVG has it, but long and almost level in print, and many people draw it that way. This gives a kanji's print form, or
  // null if it has no such stroke: a short one that falls to the left, where the next one starts and goes down. The top of a
  // box, as in 白, stays steep in print too, so it doesn't count.
  const ROOF = { angle: [.38, .98], length: [9, 32], touch: 8, box: 6, down: 8, level: .25, longer: 1.4 };
  function printForm(enc) {
    const S = decode(enc), near = (a, b, d) => hypot(a[0] - b[0], a[1] - b[1]) <= d; let found = false;
    const out = S.map((s, k) => {
      const next = S[k + 1], then = S[k + 2], m = s.length; if (!next) return s;
      const end = [s[m - 2], s[m - 1]], dx = s[0] - end[0], dy = end[1] - s[1], L = hypot(dx, dy), a = Math.atan2(dy, dx); if (a < ROOF.angle[0] || a > ROOF.angle[1] || L < ROOF.length[0] || L > ROOF.length[1] || !near(next, end, ROOF.touch)) return s;
      let low = 0; for (let j = 2; j < next.length; j += 2) if (next[j + 1] > next[low + 1]) low = j; if (next[low + 1] - next[1] < ROOF.down || next[low] - next[0] > 6) return s;
      if (then && near(then, next, ROOF.box) && Math.max(...then.filter((_, j) => !(j % 2))) - then[0] > 10) return s;
      found = true; return [end[0] + L * ROOF.longer * Math.cos(ROOF.level), end[1] - L * ROOF.longer * Math.sin(ROOF.level), ...end];
    });
    return found ? out.map(s => Array.from(s, v => String.fromCharCode(35 + Math.max(0, Math.min(90, Math.round(v))))).join('')).join(' ') : null;
  }
  // Best first, and only the better form of each kanji. of[i] is the kanji that form i belongs to.
  // p: how likely each one is, from how far its cost sits above the best. temp is set so that p matches the test results.
  const once = (list, of) => { const seen = new Set(); return list.filter(e => !seen.has(of[e.i]) && seen.add(of[e.i])); };
  const ranked = (list, temp, limit, of) => { list = once(list, of); let sum = 0; for (const e of list) sum += e.p = Math.exp((list[0].cost - e.cost) / temp); return list.slice(0, limit).map(e => ({ i: e.i, cost: e.cost, p: e.p / sum })); };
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

  // ---------- Shape mode ----------
  const Q = { points: 72, ori: .26, cap: 1.2, worst: .5, feat: .65, rare: .008, temp: .01, mix: .5, shortlist: 350, refine: 80, rounds: 2, hold: 5, bend: 3, soft: .75, along: .35, avg: .1, rms: 1.2, stiff: .1, grid: .03, free: .4, flat: .35 };
  // Evenly spaced ink points as [x, y, cos 2a, sin 2a], centred and scaled like normalise() but by ink length alone.
  function ink(strokes) {
    const lens = strokes.map(lengthOf), tot = lens.reduce((a, b) => a + b, 0) || 1, out = [];
    strokes.forEach((s, i) => {
      const n = Math.max(2, Math.round(Q.points * lens[i] / tot)), p = resample(s, n + 1);
      for (let j = 0; j < n; j++) { const dx = p[2 * j + 2] - p[2 * j], dy = p[2 * j + 3] - p[2 * j + 1], a = 2 * Math.atan2(dy, dx); out.push((p[2 * j] + p[2 * j + 2]) / 2, (p[2 * j + 1] + p[2 * j + 3]) / 2, Math.cos(a), Math.sin(a)); }
    });
    const n = out.length / 4; let mx = 0, my = 0, vx = 0, vy = 0; for (let j = 0; j < out.length; j += 4) { mx += out[j] / n; my += out[j + 1] / n; } for (let j = 0; j < out.length; j += 4) { vx += (out[j] - mx) ** 2 / n; vy += (out[j + 1] - my) ** 2 / n; }
    const [kx, ky] = scales(Math.sqrt(vx) + 1e-6, Math.sqrt(vy) + 1e-6), o = new Float32Array(out.length);
    for (let j = 0; j < out.length; j += 4) { o[j] = (out[j] - mx) * kx; o[j + 1] = (out[j + 1] - my) * ky; const c = out[j + 2], a = Math.atan2(out[j + 3], c) / 2, t = 2 * Math.atan2(Math.sin(a) * ky, Math.cos(a) * kx); o[j + 2] = Math.cos(t); o[j + 3] = Math.sin(t); }
    return o;
  }
  function inkFeatures(p, out, at) {
    const f = new Float32Array(F);
    for (let j = 0; j < p.length; j += 4) {
      const a = (Math.atan2(p[j + 3], p[j + 2]) / 2 / Math.PI * O + 2 * O) % O, a0 = Math.floor(a) % O, a1 = (a0 + 1) % O, fa = a - Math.floor(a), gx = (p[j] + 2) / 4 * G - .5, gy = (p[j + 1] + 2) / 4 * G - .5;
      for (let y = Math.floor(gy) - 1; y <= Math.floor(gy) + 2; y++) for (let x = Math.floor(gx) - 1; x <= Math.floor(gx) + 2; x++) { const g = Math.exp(-((x - gx) ** 2 + (y - gy) ** 2) / 1.6), k = (Math.max(0, Math.min(G - 1, y)) * G + Math.max(0, Math.min(G - 1, x))) * O; f[k + a0] += g * (1 - fa); f[k + a1] += g * fa; }
    }
    let n = 0; for (let i = 0; i < F; i++) { f[i] = Math.sqrt(f[i]); n += f[i] * f[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < F; i++) out[at + i] = f[i] / n;
  }
  // toB and toA receive each point's nearest partner. A gap along the ink's own direction counts less by the share `along`,
  // so a line drawn too long or too short still finds its own line. gaps() leaves it at 0 and returns [mean, root mean square].
  const gaps = (A, B, toB, toA) => { inkCost(A, B, toB, toA, 0); return last; }; let last;
  function inkCost(A, B, toB, toA, along = Q.along) {
    const n = A.length / 4, m = B.length / 4, cap = Q.cap * Q.cap, L = along / 4; let sa = 0, sb = 0, ra = 0, rb = 0;
    const total = () => { sa /= n; sb /= m; last = [(sa + sb) / 2, (Math.sqrt(ra / n) + Math.sqrt(rb / m)) / 2]; return (1 - Q.worst) * (sa + sb) / 2 + Q.worst * Math.max(sa, sb); };
    if (fast && n <= fast.MAX && m <= fast.MAX) {
      fast.near(A, B, along, Q.ori); const v = fast.view;
      for (let i = 0; i < n; i++) { const b = Math.max(0, Math.min(v.minA[i], cap)); ra += b; sa += Math.sqrt(b); toB[i] = v.toB[i]; }
      for (let j = 0; j < m; j++) { const b = Math.max(0, Math.min(v.minB[j], cap)); rb += b; sb += Math.sqrt(b); toA[j] = v.toA[j]; }
      return total();
    }
    const bestB = new Float32Array(m).fill(1e9);
    for (let i = 0; i < n; i++) {
      const x = A[4 * i], y = A[4 * i + 1], c = A[4 * i + 2], s = A[4 * i + 3]; let b = 1e9, bj = 0;
      for (let j = 0, k = 0; j < m; j++, k += 4) { const dx = x - B[k], dy = y - B[k + 1], u = dx * dx - dy * dy, v = 2 * dx * dy, r = dx * dx + dy * dy, d = r - L * (2 * r + u * (c + B[k + 2]) + v * (s + B[k + 3])) + Q.ori * (1 - c * B[k + 2] - s * B[k + 3]); if (d < b) { b = d; bj = j; } if (d < bestB[j]) { bestB[j] = d; toA[j] = i; } }
      toB[i] = bj; b = Math.max(0, Math.min(b, cap)); ra += b; sa += Math.sqrt(b);
    }
    for (let j = 0; j < m; j++) { const b = Math.max(0, Math.min(bestB[j], cap)); rb += b; sb += Math.sqrt(b); }
    return total();
  }
  // Every third point, for a quick first look at all the kanji.
  const thin = p => { const o = new Float32Array(Math.ceil(p.length / 12) * 4); for (let j = 0, k = 0; j < p.length; j += 12, k += 4) o.set(p.subarray(j, j + 4), k); return o; };
  function inkFit(A, B, toB, toA) { // affine map of B onto A over the nearest partners, held back towards "no change"
    const n = A.length / 4, m = B.length / 4; let s = 0, sx = 0, sy = 0, tx = 0, ty = 0, xx = 0, xy = 0, yy = 0, ux = 0, uy = 0, vx = 0, vy = 0;
    const add = (i, j, w) => { const bx = B[4 * j], by = B[4 * j + 1], ax = A[4 * i], ay = A[4 * i + 1]; if ((ax - bx) ** 2 + (ay - by) ** 2 > 1) return; s += w; sx += w * bx; sy += w * by; tx += w * ax; ty += w * ay; xx += w * bx * bx; xy += w * bx * by; yy += w * by * by; ux += w * bx * ax; uy += w * by * ax; vx += w * bx * ay; vy += w * by * ay; };
    for (let i = 0; i < n; i++) add(i, toB[i], 50 / n); for (let j = 0; j < m; j++) add(toA[j], j, 50 / m); if (s < 5) return B;
    const R = Q.hold, bx = sx / s, by = sy / s, ax = tx / s, ay = ty / s, a = xx - s * bx * bx + R, b = xy - s * bx * by, d = yy - s * by * by + R, D = a * d - b * b, e = ux - s * bx * ax + R, f = uy - s * by * ax, g = vx - s * bx * ay, h = vy - s * by * ay + R;
    const m00 = (e * d - f * b) / D, m01 = (f * a - e * b) / D, m10 = (g * d - h * b) / D, m11 = (h * a - g * b) / D, o = new Float32Array(B.length);
    for (let j = 0; j < B.length; j += 4) { const x = B[j] - bx, y = B[j + 1] - by, t = Math.atan2(B[j + 3], B[j + 2]) / 2, c = Math.cos(t), q = Math.sin(t), u = 2 * Math.atan2(m10 * c + m11 * q, m00 * c + m01 * q); o[j] = ax + m00 * x + m01 * y; o[j + 1] = ay + m10 * x + m11 * y; o[j + 2] = Math.cos(u); o[j + 3] = Math.sin(u); }
    return o;
  }
  // How much flatter than normal the kanji P became, in its worst direction, when it was fitted as B. Any kanji fits a straight
  // line once it's flattened onto it.
  function squash(P, B) {
    const m = P.length / 4; let px = 0, py = 0, bx = 0, by = 0; for (let j = 0; j < P.length; j += 4) { px += P[j] / m; py += P[j + 1] / m; bx += B[j] / m; by += B[j + 1] / m; }
    let xx = .05, xy = 0, yy = .05, ux = .05, uy = 0, vx = 0, vy = .05; // the .05s hold it towards "no change" for a kanji that was flat to begin with
    for (let j = 0; j < P.length; j += 4) { const x = P[j] - px, y = P[j + 1] - py, u = B[j] - bx, v = B[j + 1] - by; xx += x * x / m; xy += x * y / m; yy += y * y / m; ux += u * x / m; uy += u * y / m; vx += v * x / m; vy += v * y / m; }
    const D = xx * yy - xy * xy, a = (ux * yy - uy * xy) / D, b = (uy * xx - ux * xy) / D, c = (vx * yy - vy * xy) / D, d = (vy * xx - vx * xy) / D;
    return Math.max(0, -Math.log(Math.abs(hypot(a + d, b - c) - hypot(a - d, b + c)) / 2 + .02) - Q.free);
  }

  // Bend B smoothly towards its partners. A kanji with the drawing's structure then fits almost exactly, while one that only
  // has ink in similar places keeps its gaps and stray ends.
  function inkBend(A, B, toB, toA, soft) {
    const n = A.length / 4, m = B.length / 4, vx = new Float32Array(m), vy = new Float32Array(m), w = new Float32Array(m);
    for (let j = 0; j < m; j++) { vx[j] = A[4 * toA[j]] - B[4 * j]; vy[j] = A[4 * toA[j] + 1] - B[4 * j + 1]; w[j] = 1; }
    for (let i = 0; i < n; i++) { const j = toB[i]; vx[j] += A[4 * i] - B[4 * j]; vy[j] += A[4 * i + 1] - B[4 * j + 1]; w[j]++; }
    const k = -1 / (2 * soft * soft); if (fast && m <= fast.MAX) return fast.bend(B, vx, vy, w, k);
    const o = new Float32Array(B);
    for (let j = 0; j < m; j++) { let x = 0, y = 0, s = 0; for (let l = 0; l < m; l++) { const g = Math.exp(k * ((B[4 * j] - B[4 * l]) ** 2 + (B[4 * j + 1] - B[4 * l + 1]) ** 2)); x += g * vx[l]; y += g * vy[l]; s += g * w[l]; } o[4 * j] += x / s; o[4 * j + 1] += y / s; }
    return o;
  }

  // ---------- Deeper search ----------
  // Redrawing more than the `redraw` most likely kanji made no difference to the results.
  const D = { wide: 2.5, redraw: 80, iters: 8, hold: [20, 4], stiff: [12, 2], soft: .45, dense: 3, mix: .5 };
  // What each measure adds to the (negative log) odds. A and B are the mean gaps seen from the drawing and from the kanji, after
  // the strokes moved (1) and after a last gentle bend (2); rms2A is a root mean square; worst is the gap of the worst strokes.
  const W = {
    strokes: { cost: 10, rare: .2, cnt: .6, A1: 4.5, B1: 13.9, A2: 23.8, B2: 17.9, rms2A: 12.2, worstB: 0, worstA: 3.5, move: 3.8, turn: 8.9, size: 6.7 },
    shape: { cost: 50, rare: .3, cnt: .3, A1: 14.4, B1: 17.9, A2: 22.9, B2: 11.4, rms2A: 14.8, worstB: .8, worstA: 4.2, move: 21.7, turn: 14.5, size: 10.6 },
  };
  const NAMES = Object.keys(W.strokes), FIT = NAMES.slice(3);
  // Which stroke each point of ink(strokes) came from.
  const owners = strokes => { const l = strokes.map(lengthOf), tot = l.reduce((a, b) => a + b, 0) || 1; return Int32Array.from(strokes.flatMap((s, k) => Array(Math.max(2, Math.round(Q.points * l[k] / tot))).fill(k))); };
  function thicken(P, id) { // D.dense times as many points, so that the gaps between points stop mattering
    const m = id.length, o = new Float32Array(m * D.dense * 4), own = new Int32Array(m * D.dense); let n = 0;
    for (let j = 0; j < m; j++) { const q = 4 * j, more = j + 1 < m && id[j + 1] === id[j];
      for (let t = 0; t < (more ? D.dense : 1); t++) { const u = t / D.dense, v = more ? q + 4 : q, c = P[q + 2] * (1 - u) + P[v + 2] * u, s = P[q + 3] * (1 - u) + P[v + 3] * u, r = hypot(c, s) || 1; o[4 * n] = P[q] + u * (P[v] - P[q]); o[4 * n + 1] = P[q + 1] + u * (P[v + 1] - P[q + 1]); o[4 * n + 2] = c / r; o[4 * n + 3] = s / r; own[n++] = id[j]; } }
    return { p: o.slice(0, 4 * n), id: own.slice(0, n) };
  }
  // Turn the points of each stroke k by T[k] = [p, q, x, y, ox, oy]: scale and rotate by p + qi around (ox, oy), then move by (x, y).
  function place(G, id, T) {
    const o = new Float32Array(G);
    for (let j = 0; j < id.length; j++) { const t = T[id[j]]; if (!t) continue; const [p, q, tx, ty, ox, oy] = t, i = 4 * j, x = G[i] - ox, y = G[i + 1] - oy, r = p * p + q * q || 1, c = (p * p - q * q) / r, s = 2 * p * q / r, u = G[i + 2], v = G[i + 3]; o[i] = ox + tx + p * x - q * y; o[i + 1] = oy + ty + q * x + p * y; o[i + 2] = u * c - v * s; o[i + 3] = u * s + v * c; }
    return o;
  }
  // The best move, turn and size for each stroke of G, given every point's partner, held back towards "no change".
  function strokeFit(A, G, id, S, toB, toA, hold, stiff) {
    const M = Array.from({ length: S }, () => new Float64Array(11)), n = A.length / 4, m = id.length;
    for (let j = 0; j < m; j++) { const a = M[id[j]]; a[0] += G[4 * j]; a[1] += G[4 * j + 1]; a[2]++; } for (const a of M) { a[0] /= a[2]; a[1] /= a[2]; }
    const add = (i, j) => { const a = M[id[j]], x = G[4 * j] - a[0], y = G[4 * j + 1] - a[1], u = A[4 * i] - a[0], v = A[4 * i + 1] - a[1]; if ((u - x) ** 2 + (v - y) ** 2 > 1) return; a[3]++; a[4] += x; a[5] += y; a[6] += u; a[7] += v; a[8] += x * x + y * y; a[9] += x * u + y * v; a[10] += x * v - y * u; };
    for (let i = 0; i < n; i++) add(i, toB[i]); for (let j = 0; j < m; j++) add(toA[j], j);
    return M.map(a => { const w = a[3] + hold, x = a[4] / w, y = a[5] / w, u = a[6] / w, v = a[7] / w, V = a[8] - w * (x * x + y * y) + stiff, p = (a[9] - w * (x * u + y * v) + stiff) / V, q = (a[10] - w * (x * v - y * u)) / V; return [p, q, u - p * x + q * y, v - q * x - p * y, a[0], a[1]]; });
  }
  // Another place to start from: pair up the strokes and put each kanji stroke on its own drawn stroke.
  const polylines = (P, id, S) => { const o = Array.from({ length: S }, () => []); id.forEach((k, j) => o[k].push(P[4 * j], P[4 * j + 1])); return o.map(p => resample(p)); };
  function onPairs(drawn, G, id, S) {
    const b = polylines(G, id, S), T = Array(S), n = 2 * N;
    for (const [i, k] of match(drawn, b, false).pairs) {
      const q = b[k], p = drawn[i]; let f = 0, r = 0; for (let j = 0; j < n; j += 2) { f += hypot(p[j] - q[j], p[j + 1] - q[j + 1]); r += hypot(p[n - 2 - j] - q[j], p[n - 1 - j] - q[j + 1]); }
      const a = r < f ? [p[n - 2], p[n - 1], p[0], p[1]] : [p[0], p[1], p[n - 2], p[n - 1]], dx = q[n - 2] - q[0], dy = q[n - 1] - q[1], ex = a[2] - a[0], ey = a[3] - a[1], L = dx * dx + dy * dy + .02, ox = (q[0] + q[n - 2]) / 2, oy = (q[1] + q[n - 1]) / 2;
      T[k] = [(dx * ex + dy * ey + .02) / L, (dx * ey - dy * ex) / L, (a[0] + a[2]) / 2 - ox, (a[1] + a[3]) / 2 - oy, ox, oy];
    }
    return place(G, id, T);
  }
  function misfit(a, b, drawn, S) { // gaps between two thickened drawings: [mean A, mean B, rms A, worst strokes of B, worst of A]
    const A = a.p, B = b.p, n = a.id.length, m = b.id.length; let seenA, seenB;
    if (fast && n <= fast.MAX && m <= fast.MAX) { fast.near(A, B, 0, Q.ori); seenA = fast.view.minA; seenB = fast.view.minB; }
    else { seenA = new Float32Array(n); seenB = new Float32Array(m).fill(9); for (let i = 0; i < n; i++) { const x = A[4 * i], y = A[4 * i + 1], c = A[4 * i + 2], s = A[4 * i + 3]; let best = 9; for (let j = 0, k = 0; j < m; j++, k += 4) { const dx = x - B[k], dy = y - B[k + 1], d = dx * dx + dy * dy + Q.ori * (1 - c * B[k + 2] - s * B[k + 3]); if (d < best) best = d; if (d < seenB[j]) seenB[j] = d; } seenA[i] = best; } }
    const sum = (r, id, N) => { let t = 0, t2 = 0; const w = new Float64Array(N), c = new Float64Array(N); for (let i = 0; i < id.length; i++) { const x = Math.max(0, Math.min(r[i], 1.44)); t += Math.sqrt(x); t2 += x; w[id[i]] += x; c[id[i]]++; } return [t / id.length, Math.sqrt(t2 / id.length), Array.from(w, (x, k) => c[k] ? Math.sqrt(x / c[k]) : 0).sort((x, y) => y - x)]; };
    const [mA, rA, wA] = sum(seenA, a.id, drawn), [mB, , wB] = sum(seenB, b.id, S); return [mA, mB, rA, (wB[0] + (wB[1] ?? 0)) / 2, wA[0]];
  }
  // Redraw one kanji (ink P, point owners id, S strokes) onto the drawing. Returns the FIT measures from the better start.
  function redraw(d, P, id, S, w, starts) {
    const { A, toA, toB } = d; let G = P, best, low = Infinity; inkCost(A, G, toB, toA); for (let k = 0; k < Q.rounds; k++) { G = inkFit(A, G, toB, toA); inkCost(A, G, toB, toA); }
    for (let start = 0; start < starts; start++) {
      let B = G, T; if (start) inkCost(A, onPairs(d.lines, G, id, S), toB, toA);
      for (let t = start ? D.iters >> 1 : 0; t < D.iters; t++) { const u = t / (D.iters - 1), at = ([a, b]) => a * (b / a) ** u; T = strokeFit(A, G, id, S, toB, toA, at(D.hold), at(D.stiff)); B = place(G, id, T); inkCost(A, B, toB, toA); }
      const one = misfit(d.thick, thicken(B, id), d.n, S); for (let k = 0; k < 2; k++) { B = inkBend(A, B, toB, toA, D.soft * .8 ** k); if (!k) inkCost(A, B, toB, toA); }
      const two = misfit(d.thick, thicken(B, id), d.n, S); let move = 0, turn = 0, size = 0;
      for (const [p, q, x, y] of T) { move += hypot(x, y); turn += Math.atan2(q, p) ** 2; size += Math.log(hypot(p, q) + 1e-3) ** 2; }
      const f = [one[0], one[1], two[0], two[1], two[2], one[3], one[4], move / S, Math.sqrt(turn / S), Math.sqrt(size / S)], c = f.reduce((s, v, i) => s + v * w[FIT[i]], 0); if (c < low) { low = c; best = f; }
    }
    return best;
  }

  const run = g => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
  return class {
    // entries: [char, encoded strokes, meaning, reading, rank]. The print forms are added at the end, as kanji of their own that
    // share their meaning and so on, and `of` says which kanji each one belongs to.
    constructor(entries) {
      this.entries = [...entries]; this.of = entries.map((_, i) => i); entries.forEach((e, i) => { const f = printForm(e[1]); if (f) { this.entries.push([e[0], f, ...e.slice(2)]); this.of.push(i); } });
      entries = this.entries; const T = entries.length; this.feat = new Float32Array(T * F); this.strokes = new Array(T);
      entries.forEach((e, t) => {
        const s = normalise(decode(e[1]).map(p => resample(p)));
        this.strokes[t] = s; features(s, this.feat, t * F);
      });
    }
    // Work out every kanji's ink, which takes a moment the first time. Also a generator.
    *prepare() {
      if (this.ink) return; const T = this.entries.length, all = [], feat = new Float32Array(T * F);
      for (let t = 0; t < T; t++) { const p = ink(decode(this.entries[t][1])); inkFeatures(p, feat, t * F); all.push(p); if (!(t % 50)) yield; }
      if (this.ink) return; this.thin = all.map(thin); if (fast) { all.forEach(fast.keep); this.thin.forEach(fast.keep); } this.inkFeat = feat; this.ink = all;
    }
    // Both searches are generators that pause between kanji. `wide` looks at more kanji, for deepen(). `state` starts as {} and
    // collects what was worked out for this drawing and mode, so that the deeper search doesn't repeat the quick one.
    *shapes(strokes, limit, wide, state) {
      const T = this.entries.length;
      yield* this.prepare();
      const known = state.shapes ??= { A: ink(strokes), coarse: [], first: new Map(), bent: new Map() }, { A, coarse, first, bent } = known, toB = new Int32Array(A.length / 4), toA = new Int32Array(Q.points * 2 + 80);
      if (!coarse.length) { const a = thin(A), q = new Float32Array(F); inkFeatures(A, q, 0); for (let t = 0; t < T; t++) { let d = 0; for (let i = 0, o = t * F; i < F; i++) { const x = q[i] - this.inkFeat[o + i]; d += x * x; } coarse.push([Q.mix * d + inkCost(a, this.thin[t], toB, toA), t, d]); }
      coarse.sort((a, b) => a[0] - b[0]); }
      const prior = t => Q.rare * Math.log2(1 + this.entries[t][4] / 400);
      yield; const k = wide ? D.wide : 1; let list = coarse.slice(0, Q.shortlist * k).map(([, t, d]) => { if (!first.has(t)) first.set(t, inkCost(A, this.ink[t], toB, toA) + Q.feat * .1 * d + prior(t)); return { i: t, d, cost: first.get(t) }; }).sort((a, b) => a.cost - b.cost).slice(0, Q.refine * k);
      // The score is what still doesn't line up after bending. The root mean square makes one missing line count for more than
      // the same gap spread thinly over the whole kanji.
      for (const e of list) {
        if (bent.has(e.i)) { e.cost = bent.get(e.i); continue; }
        yield; let B = this.ink[e.i]; inkCost(A, B, toB, toA); for (let k = 0; k < Q.rounds; k++) { B = inkFit(A, B, toB, toA); inkCost(A, B, toB, toA); }
        const C = B; for (let k = 0; k < Q.bend; k++) { B = inkBend(A, B, toB, toA, Q.soft * .8 ** k); if (k < Q.bend - 1) inkCost(A, B, toB, toA); }
        const [avg, rms] = gaps(A, B, toB, toA); e.cost = Q.avg * avg + Q.rms * rms + Q.stiff * gaps(A, C, toB, toA)[1] + Q.grid * e.d + Q.flat * squash(this.ink[e.i], B) + prior(e.i); bent.set(e.i, e.cost);
      }
      return ranked(list.sort((a, b) => a.cost - b.cost), Q.temp, limit, this.of);
    }
    // strokes: array of [x,y,x,y,...]. mode: "strokes", "order" or "shape". Returns [{ i, cost, p }], best first.
    recognise(strokes, o) { return run(this.search(strokes, o)).map(e => ({ ...e, i: this.of[e.i] })); }
    // Like recognise(), but i may be a print form.
    *search(strokes, { mode = 'strokes', limit = 24, wide, state = {} } = {}) {
      if (mode === 'shape') return yield* this.shapes(strokes, limit, wide, state);
      const k = wide ? D.wide : 1;
      const order = mode === 'order';
      const { A, coarse, first, again } = state.lines ??= { A: normalise(strokes.map(s => resample(s))), coarse: [], first: new Map(), again: new Map() }, n = A.length, T = this.entries.length;
      if (!coarse.length) { const q = new Float32Array(F); features(A, q, 0); for (let t = 0; t < T; t++) {
        const m = this.strokes[t].length; if (m > n * 2 + 2 || n > m * 2 + 2) continue;
        let d = 0; for (let i = 0, o = t * F; i < F; i++) { const x = q[i] - this.feat[o + i]; d += x * x; }
        coarse.push([d + P.cnt * Math.abs(m - n), t, d]);
      } coarse.sort((a, b) => a[0] - b[0]); }
      const prior = t => P.rare * Math.log2(1 + this.entries[t][4] / 400);
      // The best shape matches join the shortlist, and every candidate's shape cost counts a little towards its place.
      const byInk = new Map((yield* this.shapes(strokes, P.inkTop * k, wide, state)).map(e => [this.of[e.i], e.cost])), inkMax = Math.max(0, ...byInk.values()), inkCostOf = t => P.ink * ((byInk.get(this.of[t]) ?? inkMax) - inkMax);
      const short = coarse.slice(0, P.shortlist * k), have = new Set(short.map(e => e[1])); for (const e of coarse.slice(P.shortlist * k)) if (byInk.has(this.of[e[1]]) && !have.has(e[1])) short.push(e);
      let list = []; for (const [, t, d] of short) { if (!first.has(t)) first.set(t, match(A, this.strokes[t], order)); const r = first.get(t); list.push({ i: t, d, r, cost: r.cost + P.feat * d + prior(t) + inkCostOf(t) }); if (!(list.length % 8)) yield; }
      list.sort((a, b) => a.cost - b.cost);
      list = list.slice(0, P.refine * k); for (const e of list) { if (!again.has(e.i)) { yield; again.set(e.i, match(A, fit(A, this.strokes[e.i], e.r.pairs), order)); } const r = again.get(e.i); e.cost = Math.min(r.cost + .05, e.r.cost) * .7 + e.r.cost * .3 + P.feat * e.d + prior(e.i) + inkCostOf(e.i); }
      list.sort((a, b) => a.cost - b.cost);
      return ranked(list, P.temp, limit, this.of);
    }
    // The slow, careful search: look at more kanji, redraw each one onto the drawing, and judge again. `list` is everything
    // search() gave for the same drawing, mode and state. Returns the same kind of list. worker.js runs the same three steps,
    // but shares the second one out.
    *deepen(strokes, { mode = 'strokes', limit = 24, list, state = {}, measures } = {}) {
      const first = list ?? (yield* this.search(strokes, { mode, limit: 999, state })), all = yield* this.search(strokes, { mode, limit: 999, wide: true, state });
      return this.judge(strokes, { mode, limit, first, all, found: new Map(yield* this.redraws(strokes, { mode, list: all.slice(0, D.redraw).map(e => e.i), state })), measures });
    }
    // Redraws the kanji with these numbers and returns [[number, FIT measures]]. Only needs their own entries.
    *redraws(strokes, { mode, list, state }) {
      const id = owners(strokes), n = strokes.length, A = state.shapes?.A ?? state.d?.A ?? ink(strokes), d = state.d ??= { A, n, toB: new Int32Array(A.length / 4), toA: new Int32Array(Q.points * 2 + 80), thick: thicken(A, id), lines: polylines(A, id, n) }, out = []; this.own ??= []; this.some ??= [];
      for (const i of list) {
        const own = this.own[i] ??= owners(decode(this.entries[i][1])), P = this.ink?.[i] ?? (this.some[i] ??= ink(decode(this.entries[i][1])));
        out.push([i, redraw(d, P, own, own.at(-1) + 1, W[mode === 'shape' ? 'shape' : 'strokes'], mode === 'shape' ? 1 : 2)]); yield;
      }
      return out;
    }
    // The final order, from the quick search (`first`), the wider one (`all`) and the redrawn kanji (`found`). Here i is the kanji.
    judge(strokes, { mode, limit, first, all, found, measures }) {
      const w = W[mode === 'shape' ? 'shape' : 'strokes'], quick = new Map(first.map(e => [this.of[e.i], e.p])), out = [];
      for (const e of all) if (found.has(e.i)) {
        const f = [e.cost, Math.log2(1 + this.entries[e.i][4] / 400), Math.abs(this.strokes[e.i].length - strokes.length), ...found.get(e.i)]; measures?.push([e.i, f]);
        out.push({ i: e.i, cost: f.reduce((s, v, i) => s + v * w[NAMES[i]], 0) });
      }
      // A kanji can earn its place through either search. The ones that weren't redrawn only have the quick one.
      const rest = all.filter(e => !found.has(e.i)).map(e => ({ i: e.i, cost: Infinity, p: 0 }));
      return once([...ranked(out.sort((a, b) => a.cost - b.cost), 1, out.length, this.of), ...rest], this.of).map(({ i, cost, p }) => ({ i: this.of[i], cost, p: (1 - D.mix) * p + D.mix * (quick.get(this.of[i]) ?? 0) })).sort((a, b) => b.p - a.p).slice(0, limit);
    }
    deep(strokes, o) { return run(this.deepen(strokes, o)); }
    static P = P; static Q = Q; static D = D; static W = W; static NAMES = NAMES; static debug = { resample, normalise, features, F };
  };
})();
if (typeof module !== 'undefined') module.exports = KanjiRecogniser;
