// Matches a drawing to kanji by its shape. Stroke order and direction make no difference.
// 1. A small neural network (network.js) looks at the drawing as a picture and picks the most likely kanji out of all of them.
// 2. Each of those is compared with the drawing: every point of the drawing looks for nearby kanji ink running the same way, and
//    the other way round. That gives the quick results.
// 3. Each one is redrawn onto the drawing, letting every stroke move, turn and change size, and scored on what still doesn't line
//    up and on how far the strokes had to go.
// What the network said counts in both lists.
const KanjiRecogniser = (() => {
  const fast = (typeof KanjiSimd !== 'undefined' ? KanjiSimd : typeof require !== 'undefined' ? require('./simd.js') : () => null)(); // null: plain loops
  const hypot = (x, y) => Math.sqrt(x * x + y * y); // several times faster than Math.hypot
  function resample(p, n) { // p: [x,y,x,y...]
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
  // more. WIDEN is how narrow a drawing has to be (narrow side / wide side) for no widening and for all of it.
  const WIDEN = [.2, .5];
  function scales(sx, sy) { const r = Math.min(sx, sy) / Math.max(sx, sy), [lo, hi] = WIDEN, u = Math.max(0, Math.min(1, (r - lo) / (hi - lo))), r2 = r + u * u * (3 - 2 * u) * (Math.sqrt(Math.sin(Math.PI / 2 * r)) - r); return [(sx >= sy ? 1 : r2) / sx, (sy >= sx ? 1 : r2) / sy]; }
  const decode = e => e.split(' ').map(q => { const p = new Float32Array(q.length); for (let i = 0; i < q.length; i++) p[i] = q.charCodeAt(i) - 35; return p; });

  // ---------- Comparing the ink ----------
  const Q = { points: 72, ori: .26, cap: 1.2, worst: .5, rounds: 2, hold: 5, bend: 3, soft: .75, along: .35, avg: .1, rms: 1.2, stiff: .1, free: .4, flat: .35 };
  // Evenly spaced ink points as [x, y, cos 2a, sin 2a], centred on the ink and scaled by its spread, keeping some of the original
  // aspect ratio so that 一 stays flat.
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
  // What still doesn't line up after fitting and bending the kanji's ink onto the drawing's. The root mean square makes one missing
  // line count for more than the same gap spread thinly over the whole kanji.
  function inkGap({ A, toB, toA }, P) {
    let B = P; inkCost(A, B, toB, toA); for (let k = 0; k < Q.rounds; k++) { B = inkFit(A, B, toB, toA); inkCost(A, B, toB, toA); }
    const C = B; for (let k = 0; k < Q.bend; k++) { B = inkBend(A, B, toB, toA, Q.soft * .8 ** k); if (k < Q.bend - 1) inkCost(A, B, toB, toA); }
    const [avg, rms] = gaps(A, B, toB, toA); return Q.avg * avg + Q.rms * rms + Q.stiff * gaps(A, C, toB, toA)[1] + Q.flat * squash(P, B);
  }

  // ---------- Redrawing ----------
  const D = { redraw: 80, iters: 8, hold: [20, 4], stiff: [12, 2], soft: .45, dense: 3 }; // redraw: how many kanji the network picks
  // What each measure adds to the (negative log) odds, fitted on distorted drawings (training/). net is what the network said, rare
  // how uncommon the kanji is, cnt the difference in stroke count, gap the result of the quick comparison. A and B are
  // the mean gaps seen from the drawing and from the kanji, after the strokes moved (1) and after a last gentle bend (2); rms2A is a
  // root mean square; worst is the gap of the worst strokes.
  const QUICK = { net: .95, rare: .32, cnt: .06, gap: 27.32 };
  const W = { net: .93, rare: .33, cnt: .06, gap: 16.17, A1: 0, B1: 0, A2: 10.05, B2: 0, rms2A: 0, worstB: 4.02, worstA: .74, move: 2.66, turn: 3.41, size: 6.64 };
  const NAMES = Object.keys(W);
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
  function misfit(a, b, drawn, S) { // gaps between two thickened drawings: [mean A, mean B, rms A, worst strokes of B, worst of A]
    const A = a.p, B = b.p, n = a.id.length, m = b.id.length; let seenA, seenB;
    if (fast && n <= fast.MAX && m <= fast.MAX) { fast.near(A, B, 0, Q.ori); seenA = fast.view.minA; seenB = fast.view.minB; }
    else { seenA = new Float32Array(n); seenB = new Float32Array(m).fill(9); for (let i = 0; i < n; i++) { const x = A[4 * i], y = A[4 * i + 1], c = A[4 * i + 2], s = A[4 * i + 3]; let best = 9; for (let j = 0, k = 0; j < m; j++, k += 4) { const dx = x - B[k], dy = y - B[k + 1], d = dx * dx + dy * dy + Q.ori * (1 - c * B[k + 2] - s * B[k + 3]); if (d < best) best = d; if (d < seenB[j]) seenB[j] = d; } seenA[i] = best; } }
    const sum = (r, id, N) => { let t = 0, t2 = 0; const w = new Float64Array(N), c = new Float64Array(N); for (let i = 0; i < id.length; i++) { const x = Math.max(0, Math.min(r[i], 1.44)); t += Math.sqrt(x); t2 += x; w[id[i]] += x; c[id[i]]++; } return [t / id.length, Math.sqrt(t2 / id.length), Array.from(w, (x, k) => c[k] ? Math.sqrt(x / c[k]) : 0).sort((x, y) => y - x)]; };
    const [mA, rA, wA] = sum(seenA, a.id, drawn), [mB, , wB] = sum(seenB, b.id, S); return [mA, mB, rA, (wB[0] + (wB[1] ?? 0)) / 2, wA[0]];
  }
  // Redraw one kanji (ink P, point owners id, S strokes) onto the drawing. Returns its measures from A1 on.
  function redraw(d, P, id, S) {
    const { A, toA, toB } = d; let G = P, B, T; inkCost(A, G, toB, toA); for (let k = 0; k < Q.rounds; k++) { G = inkFit(A, G, toB, toA); inkCost(A, G, toB, toA); }
    for (let t = 0; t < D.iters; t++) { const u = t / (D.iters - 1), at = ([a, b]) => a * (b / a) ** u; T = strokeFit(A, G, id, S, toB, toA, at(D.hold), at(D.stiff)); B = place(G, id, T); inkCost(A, B, toB, toA); }
    const one = misfit(d.thick, thicken(B, id), d.n, S); for (let k = 0; k < 2; k++) { B = inkBend(A, B, toB, toA, D.soft * .8 ** k); if (!k) inkCost(A, B, toB, toA); }
    const two = misfit(d.thick, thicken(B, id), d.n, S); let move = 0, turn = 0, size = 0;
    for (const [p, q, x, y] of T) { move += hypot(x, y); turn += Math.atan2(q, p) ** 2; size += Math.log(hypot(p, q) + 1e-3) ** 2; }
    return [one[0], one[1], two[0], two[1], two[2], one[3], one[4], move / S, Math.sqrt(turn / S), Math.sqrt(size / S)];
  }

  const run = g => { for (;;) { const r = g.next(); if (r.done) return r.value; } };
  // Turns [{ i, f }], the measures of some kanji, into [{ i, cost, p }], best first. p is how likely each one is.
  function ranked(list, w) {
    const out = list.map(({ i, f }) => ({ i, cost: f.reduce((s, v, k) => s + v * w[NAMES[k]], 0) })).sort((a, b) => a.cost - b.cost); let sum = 0;
    for (const e of out) sum += e.p = Math.exp(out[0].cost - e.cost); for (const e of out) e.p /= sum; return out;
  }
  return class {
    // entries: [char, encoded strokes, meaning, reading, rank]. likely: the network (network.js), which helpers do without.
    constructor(entries, likely) { this.entries = entries; this.likely = likely; this.known = []; }
    // A kanji's ink and which stroke each point came from, worked out the first time it's needed.
    kanji(i) {
      if (this.known[i]) return this.known[i]; const s = decode(this.entries[i][1]), P = ink(s); fast?.keep(P);
      return this.known[i] = { ink: P, id: owners(s), n: s.length };
    }
    drawing(strokes) { const A = ink(strokes), n = strokes.length, id = owners(strokes); return { n, A, toB: new Int32Array(A.length / 4), toA: new Int32Array(Q.points * 2 + 80), thick: thicken(A, id) }; }
    // The quick search: the network's most likely kanji, compared with the drawing. A generator that pauses between
    // kanji. Returns [{ i, cost, p, f }], best first. many: look only at the first so many entries.
    *search(strokes, many = this.entries.length) {
      const d = this.drawing(strokes), all = this.likely(strokes), list = Array.from(all.subarray(0, many), (v, i) => i).sort((a, b) => all[b] - all[a]).slice(0, D.redraw), out = []; yield;
      for (const i of list) {
        const k = this.kanji(i); out.push({ i, f: [-all[i], Math.log2(1 + this.entries[i][4] / 400), Math.abs(k.n - d.n), inkGap(d, k.ink)] }); yield;
      }
      const f = new Map(out.map(e => [e.i, e.f])); return ranked(out, QUICK).map(e => ({ ...e, f: f.get(e.i) }));
    }
    // Redraws the kanji with these numbers and returns [[number, measures]]. Only needs their own entries.
    *redraws(strokes, { list, state = {} }) {
      const d = state.d ??= this.drawing(strokes), out = [];
      for (const i of list) { const k = this.kanji(i); out.push([i, redraw(d, k.ink, k.id, k.n)]); yield; }
      return out;
    }
    // The final order, from the quick search and the redrawn kanji (a map from number to measures). The rest come after them.
    judge(first, found) { return [...ranked(first.filter(e => found.has(e.i)).map(e => ({ i: e.i, f: [...e.f, ...found.get(e.i)] })), W), ...first.filter(e => !found.has(e.i)).map(e => ({ i: e.i, cost: Infinity, p: 0 }))]; }
    // All of it at once. worker.js takes the same steps, but shares the redrawing out.
    quick(strokes) { return run(this.search(strokes)); }
    deep(strokes) { const first = this.quick(strokes); return this.judge(first, new Map(run(this.redraws(strokes, { list: first.map(e => e.i) })))); }
    static D = D; static W = W; static QUICK = QUICK; static NAMES = NAMES; static fast = fast; static debug = { resample, lengthOf, decode, ink, owners, thicken, strokeFit, place, inkCost, inkFit, inkBend, misfit }; // for training/
  };
})();
if (typeof module !== 'undefined') module.exports = KanjiRecogniser;
