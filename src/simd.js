// The busiest loops of the recogniser as WebAssembly that works on four numbers at a time: finding every point's nearest
// partner, bending, and the sums of the neural network. The module is put together here, at load time, so there is no binary file to build. Where the browser
// can't run it, KanjiSimd() gives null and the recogniser uses its own plain versions of the same loops.
const KanjiSimd = () => {
  const MAX = 2048, SLOT = MAX * 4, PAGE = 65536; // points per shape, bytes per list of numbers
  const MIN_A = SLOT, IDX_A = 2 * SLOT, MIN_B = 3 * SLOT, IDX_B = 4 * SLOT, VX = 5 * SLOT, VY = 6 * SLOT, VW = 7 * SLOT, OX = 8 * SLOT, OY = 9 * SLOT, SHAPES = 10 * SLOT, STORE = SHAPES + 5 * 4 * SLOT;

  // ---------- A small assembler: every helper returns bytes ----------
  const u = n => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; }, s = n => { const o = []; for (;;) { const b = n & 127; n >>= 7; if ((n === 0 && !(b & 64)) || (n === -1 && (b & 64))) { o.push(b); return o; } o.push(b | 128); } };
  const floats = (...v) => [...new Uint8Array(Float32Array.from(v).buffer)], ints = (...v) => [...new Uint8Array(Int32Array.from(v).buffer)];
  const op = (...code) => (...args) => [...args.flat(), ...code], simd = n => op(0xfd, ...u(n));
  const get = v => [0x20, ...u(v)], set = (v, x) => [...x, 0x21, ...u(v)], int = n => [0x41, ...s(n)], num = n => [0x43, ...floats(n)];
  const iadd = op(0x6a), imul = op(0x6c), iless = op(0x48), fless = op(0x5d), fadd = op(0x92), fdiv = op(0x95);
  const add = simd(0xe4), sub = simd(0xe5), mul = simd(0xe6), max = simd(0xe9), less = simd(0x43), pick = simd(0x52), splat = simd(0x13), isplat = simd(0x11), count = simd(0xae);
  const load = (p, at = 0) => [...p, 0xfd, 0, 2, ...u(at)], store = (p, x, at = 0) => [...p, ...x, 0xfd, 11, 2, ...u(at)], load1 = (p, at = 0) => [...p, 0x2a, 2, ...u(at)], spread = p => [...p, 0xfd, 9, 2, 0], fstore = (p, x, at) => [...p, ...x, 0x38, 2, ...u(at)], istore = (p, x, at) => [...p, ...x, 0x36, 2, ...u(at)];
  const all = n => [0xfd, 12, ...floats(n, n, n, n)], four = (...v) => [0xfd, 12, ...ints(...v)], lane = (x, i) => [...x, 0xfd, 31, i], ilane = (x, i) => [...x, 0xfd, 27, i];
  const repeat = (v, step, end, body) => [...set(v, int(0)), 3, 0x40, ...body, ...set(v, iadd(get(v), int(step))), ...iless(get(v), end), 13, 0, 11], when = (c, body) => [...c, 4, 0x40, ...body, 11];
  const I = 0x7f, N = 0x7d, V = 0x7b, vec = (...x) => [...u(x.length), ...x.flat()], section = (id, x) => [id, ...u(x.length), ...x];
  // A function from its parameter types, its other variables' types and a body that gets one number per variable.
  const func = (params, vars, body) => { const code = [...vec(...vars.map(t => [1, t])), ...body(...[...params, ...vars].map((_, i) => i)), 11]; return { params, code: [...u(code.length), ...code] }; };

  // Nearest partners between n points at a and the points at b. A shape is four lists (x, y, cos 2a, sin 2a), each `as` or `bs`
  // bytes long. Fills MIN and IDX for both sides. With `along`, gaps along the ink's own direction count less by the share 4L.
  const near = along => func([I, I, I, I, I, N, N], [I, I, I, I, I, I, I, N, N, ...Array(21).fill(V)], (a, as, n, b, bs, L, ori, i, j, b1, b2, b3, k, p, low, x, X, Y, C, S, best, bi, jv, dx, dy, xx, yy, d, c, q, m, old, iv, L4, O4, sum, ones) => [
    ...set(b1, iadd(get(b), get(bs))), ...set(b2, iadd(get(b1), get(bs))), ...set(b3, iadd(get(b2), get(bs))), ...set(L4, splat(get(L))), ...set(O4, splat(get(ori))), ...set(ones, all(1)), ...set(iv, four(0, 0, 0, 0)),
    ...repeat(j, 16, get(bs), store(get(j), all(1e9), MIN_B)),
    ...repeat(i, 4, imul(get(n), int(4)), [
      ...set(p, iadd(get(a), get(i))), ...set(X, spread(get(p))), ...set(p, iadd(get(p), get(as))), ...set(Y, spread(get(p))), ...set(p, iadd(get(p), get(as))), ...set(C, spread(get(p))), ...set(p, iadd(get(p), get(as))), ...set(S, spread(get(p))),
      ...set(best, all(1e9)), ...set(bi, four(0, 0, 0, 0)), ...set(jv, four(0, 1, 2, 3)),
      ...repeat(j, 16, get(bs), [
        ...set(dx, sub(get(X), load(iadd(get(b), get(j))))), ...set(dy, sub(get(Y), load(iadd(get(b1), get(j))))), ...set(c, load(iadd(get(b2), get(j)))), ...set(q, load(iadd(get(b3), get(j)))),
        ...set(xx, mul(get(dx), get(dx))), ...set(yy, mul(get(dy), get(dy))), ...set(sum, add(get(xx), get(yy))),
        ...set(d, add(get(sum), mul(get(O4), sub(sub(get(ones), mul(get(C), get(c))), mul(get(S), get(q)))))),
        ...(along ? set(d, sub(get(d), mul(get(L4), add(add(add(get(sum), get(sum)), mul(sub(get(xx), get(yy)), add(get(C), get(c)))), mul(mul(add(get(dx), get(dx)), get(dy)), add(get(S), get(q))))))) : []),
        ...set(m, less(get(d), get(best))), ...set(best, pick(get(d), get(best), get(m))), ...set(bi, pick(get(jv), get(bi), get(m))), ...set(jv, count(get(jv), four(4, 4, 4, 4))),
        ...set(old, load(get(j), MIN_B)), ...set(m, less(get(d), get(old))), ...store(get(j), pick(get(d), get(old), get(m)), MIN_B), ...store(get(j), pick(get(iv), load(get(j), IDX_B), get(m)), IDX_B),
      ]),
      ...set(low, lane(get(best), 0)), ...set(k, ilane(get(bi), 0)), ...[1, 2, 3].flatMap(l => [...set(x, lane(get(best), l)), ...when(fless(get(x), get(low)), [...set(low, get(x)), ...set(k, ilane(get(bi), l))])]),
      ...fstore(get(i), get(low), MIN_A), ...istore(get(i), get(k), IDX_A), ...set(iv, count(get(iv), four(1, 1, 1, 1))),
    ]),
  ]);
  // Move each point of b by the average of VX and VY over its neighbours, weighted by VW and by exp(256 K distance^2).
  const bend = func([I, I, N], [I, I, I, N, ...Array(8).fill(V)], (b, bs, K, j, l, b1, w, X, Y, W, x, y, t, d, K4) => [
    ...set(b1, iadd(get(b), get(bs))), ...set(K4, splat(get(K))),
    ...repeat(j, 4, get(bs), [
      ...set(x, spread(iadd(get(b), get(j)))), ...set(y, spread(iadd(get(b1), get(j)))), ...set(X, all(0)), ...set(Y, all(0)), ...set(W, all(0)),
      ...repeat(l, 16, get(bs), [
        ...set(d, sub(get(x), load(iadd(get(b), get(l))))), ...set(t, mul(get(d), get(d))), ...set(d, sub(get(y), load(iadd(get(b1), get(l))))), ...set(t, add(get(t), mul(get(d), get(d)))),
        ...set(t, max(all(0), add(all(1), mul(get(K4), get(t))))), ...Array(8).fill(set(t, mul(get(t), get(t)))).flat(), // (1 + z/256)^256 is close to exp(z)
        ...set(X, add(get(X), mul(get(t), load(get(l), VX)))), ...set(Y, add(get(Y), mul(get(t), load(get(l), VY)))), ...set(W, add(get(W), mul(get(t), load(get(l), VW)))),
      ]),
      ...[[X, OX, b], [Y, OY, b1]].flatMap(([v, out, from]) => [...set(w, fadd(fadd(lane(get(W), 0), lane(get(W), 1)), fadd(lane(get(W), 2), lane(get(W), 3)))), ...fstore(get(j), fadd(load1(iadd(get(from), get(j))), fdiv(fadd(fadd(lane(get(v), 0), lane(get(v), 1)), fadd(lane(get(v), 2), lane(get(v), 3))), get(w))), out)]),
    ]),
  ]);

  // Sixteen sums at once for the network (network.js): out[k] += x[j] * w[16 j + k], over `rows` runs of n bytes of x, `stride` apart.
  const sums = func([I, I, I, I, I, I], [I, I, V, V, V, V, V], (x, stride, n, rows, w, out, j, r, v, ...acc) => [
    ...acc.flatMap((a, k) => set(a, load(get(out), 16 * k))),
    ...repeat(r, 1, get(rows), [
      ...repeat(j, 4, get(n), [...set(v, spread(iadd(get(x), get(j)))), ...acc.flatMap((a, k) => set(a, add(get(a), mul(get(v), load(get(w), 16 * k))))), ...set(w, iadd(get(w), int(64)))]),
      ...set(x, iadd(get(x), get(stride))),
    ]),
    ...acc.flatMap((a, k) => store(get(out), get(a), 16 * k)),
  ]);

  try {
    const fns = { near: near(true), plain: near(false), bend, sums }, list = Object.values(fns), name = t => vec(...[...t].map(c => c.charCodeAt(0)));
    const bytes = [0, 97, 115, 109, 1, 0, 0, 0, ...section(1, vec(...list.map(f => [0x60, ...vec(...f.params), 0]))), ...section(2, vec([...name('e'), ...name('m'), 2, 0, 1])), ...section(3, vec(...list.map((_, i) => i))), ...section(7, vec(...Object.keys(fns).map((k, i) => [...name(k), 0, i]))), ...section(10, vec(...list.map(f => f.code)))];
    const memory = new WebAssembly.Memory({ initial: 64 }), run = new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(bytes)), { e: { m: memory } }).exports;
    let f32, end = STORE, turn = 0; const view = {}, slots = [null, null, null, null], refresh = () => { f32 = new Float32Array(memory.buffer); view.minA = new Float32Array(memory.buffer, MIN_A, MAX); view.minB = new Float32Array(memory.buffer, MIN_B, MAX); view.toB = new Int32Array(memory.buffer, IDX_A, MAX); view.toA = new Int32Array(memory.buffer, IDX_B, MAX); }; refresh();
    const room = size => { const at = end; if (end + size > memory.buffer.byteLength) { memory.grow(Math.ceil(Math.max(size, 4 << 20) / PAGE)); refresh(); } end += size; return at; };
    const width = P => (P.length / 4 + 3 & ~3) * 4; // bytes per list, padded to whole groups of four
    const put = (P, at) => { const n = P.length / 4, w = width(P) / 4; at /= 4; for (let j = 0; j < n; j++) { f32[at + j] = P[4 * j]; f32[at + w + j] = P[4 * j + 1]; f32[at + 2 * w + j] = P[4 * j + 2]; f32[at + 3 * w + j] = P[4 * j + 3]; } for (let j = n; j < w; j++) { f32[at + j] = f32[at + w + j] = 1e6; f32[at + 2 * w + j] = f32[at + 3 * w + j] = 0; } };
    const drawn = A => { let i = slots.indexOf(A); if (i < 0) { i = turn; turn = (turn + 1) % slots.length; slots[i] = A; put(A, SHAPES + (i + 1) * 4 * SLOT); } return SHAPES + (i + 1) * 4 * SLOT; }; // the last few drawings stay loaded
    const shape = B => { if (B.home) return B.home; put(B, SHAPES); return SHAPES; };
    return {
      MAX, view,
      // Keep a kanji's points loaded for good.
      keep(P) { const at = room(width(P) * 4); put(P, at); P.home = at; return P; },
      // Room for n numbers: where it starts, in bytes. numbers() is the whole memory, and is only good until the next room() or keep().
      room: n => room(n * 4 + 15 & ~15), numbers: () => f32, sums: run.sums,
      near(A, B, along, ori) { const a = drawn(A), b = shape(B); if (along) run.near(a, width(A), A.length / 4, b, width(B), along / 4, ori); else run.plain(a, width(A), A.length / 4, b, width(B), 0, ori); },
      bend(B, vx, vy, vw, k) { const b = shape(B), w = width(B) / 4, o = new Float32Array(B); f32.fill(0, VX / 4, VX / 4 + w); f32.fill(0, VY / 4, VY / 4 + w); f32.fill(0, VW / 4, VW / 4 + w); f32.set(vx, VX / 4); f32.set(vy, VY / 4); f32.set(vw, VW / 4); run.bend(b, w * 4, k / 256); for (let j = 0; j < vx.length; j++) { o[4 * j] = f32[OX / 4 + j]; o[4 * j + 1] = f32[OY / 4 + j]; } return o; },
    };
  } catch { return null; }
};
if (typeof module !== 'undefined') module.exports = KanjiSimd;
