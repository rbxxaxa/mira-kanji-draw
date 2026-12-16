// Runs the hand-drawn samples and a few simple drawings through the whole search, and checks the network's WebAssembly against plain
// loops. node test/samples.cjs
const fs = require('fs'), path = require('path'), R = require('../src/recogniser.js'), N = require('../src/network.js'), E = require('../docs/kanji.json');
const file = fs.readFileSync(path.join(__dirname, '../docs/network.bin')), bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length); let t = performance.now(); const net = N(bytes, R.fast), rec = new R(E, net); console.log('loaded in', Math.round(performance.now() - t), 'ms');
// The kanji, the lowest place it may take, and the drawing.
const of = (name, place) => { const s = JSON.parse(fs.readFileSync(path.join(__dirname, `sample-${name}.json`))); return [s.char, place, s.strokes]; };
const drawings = [of('nayamu', 1), of('takara', 1), of('ha', 1), of('ha2', 1), of('line', 1), of('onna', 2), of('kinoko', 8), // 女 in two strokes, and a 茸 that looks like 苜
  ['丿', 3, [[300, 100, 170, 360]]], ['一', 1, [[80, 230, 390, 215]]], ['十', 1, [[80, 230, 390, 215], [230, 60, 235, 400]]], ['二', 1, [[130, 100, 310, 95], [60, 330, 400, 325]]], ['人', 1, [[230, 60, 200, 200, 60, 380], [220, 180, 280, 290, 390, 380]]]];
let bad = 0, ms = 0;
for (const [c, place, strokes] of drawings) {
  const t = performance.now(), l = rec.deep(strokes); ms += performance.now() - t; const at = l.findIndex(e => E[e.i][0] === c) + 1, ok = at && at <= place; if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', c, at + ':', l.slice(0, 6).map(e => E[e.i][0] + Math.round(100 * e.p)).join(' '));
}
const plain = N(bytes, null); let gap = 0; for (const [, , strokes] of drawings) { const a = net(strokes), b = plain(strokes); for (let i = 0; i < a.length; i++) gap = Math.max(gap, Math.abs(a[i] - b[i])); }
t = performance.now(); for (let k = 0; k < 200; k++) net(drawings[0][2]); const fast = (performance.now() - t) / 200; t = performance.now(); for (let k = 0; k < 10; k++) plain(drawings[0][2]);
console.log('network:', fast.toFixed(1), 'ms with WebAssembly,', ((performance.now() - t) / 10).toFixed(0), 'ms without, largest difference', gap.toExponential(1), '| a whole search takes', Math.round(ms / drawings.length), 'ms on one thread');
if (gap > 1e-2) bad++; process.exit(bad ? 1 : 0);
