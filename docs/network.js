// A small neural network that looks at a drawing as a picture and says how likely each kanji is. It learned from millions of
// distorted copies of every kanji, in the shapes of several fonts (see training/), so it knows print and handwritten forms alike.
// KanjiNetwork(the bytes of network.bin, KanjiSimd()) gives a function from strokes to one natural-log likelihood per kanji.
const KanjiNetwork = (() => {
  const WAYS = 4, REACH = 2.2, PIECES = 256, INK = 1.2, B = 16; // the same numbers as in training/common.py
  const hypot = (x, y) => Math.sqrt(x * x + y * y);
  // Cut the strokes into PIECES short lines, about equally long. Returns [x1, y1, x2, y2] for each, in a box about 2 wide.
  function cut(strokes) {
    let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const s of strokes) for (let j = 0; j < s.length; j++) { const k = j & 1; lo[k] = Math.min(lo[k], s[j]); hi[k] = Math.max(hi[k], s[j]); }
    const z = 2 / (Math.max(hi[0] - lo[0], hi[1] - lo[1]) || 1), S = strokes.map(s => { const o = Array.from(s, (v, j) => (v - lo[j & 1]) * z - 1); return o.length < 4 ? [...o, o[0] + .011, o[1] + .011] : o; });
    const L = S.map(s => { let l = .011; for (let j = 2; j < s.length; j += 2) l += hypot(s[j] - s[j - 2], s[j + 1] - s[j - 1]); return l; }), all = L.reduce((a, b) => a + b, 0), n = L.map(l => Math.max(1, Math.round(PIECES * l / all)));
    const best = f => { let b = 0; for (let k = 1; k < n.length; k++) if (f(k) > f(b)) b = k; return b; }; let sum = n.reduce((a, b) => a + b, 0);
    for (; sum > PIECES && sum > n.length; sum--) n[best(k => n[k])]--; for (; sum < PIECES; sum++) n[best(k => L[k] / n[k])]++;
    const out = new Float32Array(sum * 4); let at = 0;
    S.forEach((s, k) => {
      const len = L[k] - .011; let i = 2, gone = 0, d = hypot(s[2] - s[0], s[3] - s[1]), x = s[0], y = s[1];
      for (let j = 1; j <= n[k]; j++) {
        const t = len * j / n[k]; while (gone + d < t && i + 2 < s.length) { gone += d; i += 2; d = hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]); }
        const u = d > 0 ? Math.min(1, (t - gone) / d) : 0, X = s[i - 2] + u * (s[i] - s[i - 2]), Y = s[i - 1] + u * (s[i + 1] - s[i - 1]); out[at++] = x; out[at++] = y; out[at++] = x = X; out[at++] = y = Y;
      }
    });
    return out;
  }
  // How much line runs through each cell of a SIZE x SIZE grid, in each of WAYS directions.
  function picture(strokes, SIZE) {
    const p = cut(strokes), m = p.length, f = new Float32Array(SIZE * SIZE * WAYS); let W = 0, cx = 0, cy = 0, vx = 0, vy = 0;
    const len = j => hypot(p[j + 2] - p[j], p[j + 3] - p[j + 1]);
    for (let j = 0; j < m; j += 4) { const l = len(j) + 1e-4; W += l; cx += l * (p[j] + p[j + 2]) / 2; cy += l * (p[j + 1] + p[j + 3]) / 2; } cx /= W; cy /= W;
    for (let j = 0; j < m; j += 4) { const l = len(j) + 1e-4; vx += l * (((p[j] + p[j + 2]) / 2 - cx) ** 2 + (p[j + 2] - p[j]) ** 2 / 12); vy += l * (((p[j + 1] + p[j + 3]) / 2 - cy) ** 2 + (p[j + 3] - p[j + 1]) ** 2 / 12); }
    // The narrow side is widened a bit, except in very narrow drawings, as in recogniser.js.
    const sx = Math.sqrt(vx / W) + 1e-3, sy = Math.sqrt(vy / W) + 1e-3, big = Math.max(sx, sy), r = Math.min(sx, sy) / big, u = Math.max(0, Math.min(1, (r - .2) / .3)), r2 = r + u * u * (3 - 2 * u) * (Math.sqrt(Math.sin(Math.PI / 2 * r)) - r), kx = (sx === big ? 1 : r2) / sx, ky = (sy === big ? 1 : r2) / sy;
    const G = SIZE / (2 * REACH), clamp = v => Math.max(0, Math.min(SIZE - 1.001, (v + REACH) * G - .5));
    for (let j = 0; j < m; j += 4) {
      const ax = (p[j] - cx) * kx, ay = (p[j + 1] - cy) * ky, dx = (p[j + 2] - p[j]) * kx, dy = (p[j + 3] - p[j + 1]) * ky, l = hypot(dx, dy) * G / 2, t = ((Math.atan2(dy, dx) / Math.PI * WAYS) % WAYS + WAYS) % WAYS, t0 = Math.floor(t) % WAYS, t1 = (t0 + 1) % WAYS, ft = t - Math.floor(t);
      for (const q of [.25, .75]) {
        const x = clamp(ax + q * dx), y = clamp(ay + q * dy), i = x | 0, k = y | 0, ex = x - i, ey = y - k;
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { const g = l * (a ? ex : 1 - ex) * (b ? ey : 1 - ey), c = ((k + b) * SIZE + i + a) * WAYS; f[c + t0] += g * (1 - ft); f[c + t1] += g * ft; }
      }
    }
    for (let c = 0; c < f.length; c++) f[c] = 1 - Math.exp(-INK * f[c]); return f;
  }
  // Plain loops, where there is no WebAssembly. Offsets are in bytes, as in simd.js.
  function plain() {
    let f = new Float32Array(1 << 20), end = 0;
    return { numbers: () => f, room(n) { const at = end; end += n + 3 & ~3; if (end > f.length) { const g = new Float32Array(end * 1.5 | 0); g.set(f); f = g; } return at * 4; },
      sums(x, stride, n, rows, w, out) { x /= 4; stride /= 4; n /= 4; w /= 4; out /= 4; for (let r = 0; r < rows; r++, x += stride) for (let j = 0; j < n; j++, w += B) { const v = f[x + j]; if (v) for (let k = 0; k < B; k++) f[out + k] += v * f[w + k]; } } };
  }
  // network.bin: the length of a description, the description (JSON), and for every layer a size and a bias for each output
  // and then the weights as whole numbers from -127 to 127, sixteen outputs at a time.
  return (buffer, fast) => {
    const { numbers, room, sums } = fast?.sums ? fast : plain(), head = new DataView(buffer).getUint32(0, true), { size: SIZE, layers } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, head))); let at = 4 + head + 3 & ~3, size = SIZE;
    for (const l of layers) {
      l.size = l.side ? size : 1; l.to = l.side ? Math.floor((size - 1) / l.stride) + 1 : 1; const each = l.side ? 9 * l.in : l.in;
      l.w = room(l.out * each); l.x = room(l.side ? (size + 2) ** 2 * l.in : l.in); size = l.to;
      const scale = new Float32Array(buffer, at, l.out), q = new Int8Array(buffer, at + 8 * l.out, l.out * each), f = numbers(), w = l.w / 4; l.bias = new Float32Array(buffer, at + 4 * l.out, l.out); at += 8 * l.out + q.length + 3 & ~3;
      for (let b = 0, j = 0; b < l.out; b += B) for (let i = 0; i < each; i++) for (let k = 0; k < B; k++, j++) f[w + j] = q[j] * scale[b + k];
    }
    const last = layers.at(-1), y = room(Math.max(...layers.map(l => l.out)));
    return strokes => {
      let v = picture(strokes, SIZE); const f = numbers(), Y = y / 4;
      for (const l of layers) {
        const x = l.x / 4, n = l.size, o = new Float32Array(l.to * l.to * l.out);
        if (l.side) for (let r = 0; r < n; r++) f.set(v.subarray(r * n * l.in, (r + 1) * n * l.in), x + ((r + 1) * (n + 2) + 1) * l.in); else f.set(v, x);
        for (let r = 0; r < l.to; r++) for (let c = 0; c < l.to; c++) {
          f.set(l.bias, Y); const from = l.x + (r * (n + 2) + c) * l.stride * l.in * 4;
          if (l.side) for (let b = 0; b < l.out; b += B) sums(from, (n + 2) * l.in * 4, 12 * l.in, 3, l.w + b * 36 * l.in, y + 4 * b); else for (let b = 0; b < l.out; b += B) sums(l.x, 0, 4 * l.in, 1, l.w + b * 4 * l.in, y + 4 * b);
          o.set(f.subarray(Y, Y + l.out), (r * l.to + c) * l.out);
        }
        if (l.skip) for (let i = 0; i < o.length; i++) o[i] += v[i]; if (l !== last) for (let i = 0; i < o.length; i++) if (o[i] < 0) o[i] = 0; v = o;
      }
      v = v.subarray(0, last.kanji); let top = -1e9, sum = 0; for (const a of v) if (a > top) top = a; for (const a of v) sum += Math.exp(a - top); sum = top + Math.log(sum); for (let i = 0; i < v.length; i++) v[i] -= sum; return v;
    };
  };
})();
if (typeof module !== 'undefined') module.exports = KanjiNetwork;
