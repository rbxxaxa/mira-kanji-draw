importScripts('simd.js', 'network.js', 'recogniser.js');
// LIMIT: milliseconds after a stroke when the deeper search stops and ranks what it has, though it always redraws the LEAST most
// likely kanji. PART: how many kanji are handed out at a time. SLICE: milliseconds of work between looks at the messages.
const LIMIT = 150, LEAST = 24, PART = 6, SLICE = 4;
let rec, E, latest = null; const helpers = [], now = () => performance.timeOrigin + performance.now();
const item = e => ({ i: e.i, p: e.p, c: E[e.i][0], m: E[e.i][2], r: E[e.i][3] });
let kanji; const load = (name, as) => fetch(name).then(r => { if (!r.ok) throw new Error(name + ' ' + r.status); return r[as](); });
// The network knows the kanji of kanji.json and then the kana of kana.json, in that order. Only the dictionary wants the kana.
const ready = Promise.all([load('kanji.json', 'json'), load('kana.json', 'json'), load('network.bin', 'arrayBuffer')]).then(([d, kana, net]) => { kanji = d.length; E = [...d, ...kana]; rec = new KanjiRecogniser(E, KanjiNetwork(net, KanjiRecogniser.fast)); postMessage({ ready: kanji }); warm(); }).catch(e => postMessage({ error: String(e) }));
// Let waiting messages in. A message channel does that without setTimeout's built-in delay.
const channel = new MessageChannel(), waiting = []; channel.port1.onmessage = () => waiting.shift()();
const breathe = () => new Promise(r => { waiting.push(r); channel.port2.postMessage(0); });
// Runs a search in short slices. Gives null as soon as the drawing has changed.
async function run(search, data) {
  for (let t = now(); ;) { const r = search.next(); if (r.done) return r.value; if (now() - t > SLICE) { await breathe(); if (latest !== data) return null; t = now(); } }
}
// A helper (helper.js) joins in once it says it's ready.
function addHelper(port) {
  let answer; const h = { last: Promise.resolve(), ask: m => h.last = new Promise(r => { answer = r; port.postMessage(m); }) };
  port.onmessage = ({ data }) => { if (data === 'ready') helpers.push(h); else answer(data); };
}
// The redrawing, shared with the helpers: everyone takes the next few most likely kanji until all are done or the time is up.
async function deeper(data, list) {
  const { id, strokes, at } = data, until = at + LIMIT, found = new Map(), queue = list.map(e => e.i), state = {}; let asked = 0;
  const next = () => { const part = latest === data && (now() < until || asked < LEAST) ? queue.splice(0, PART) : []; asked += part.length; return part; }, keep = all => { for (const [i, f] of all) found.set(i, f); };
  const feed = async h => { await h.last; for (let part; (part = next()).length;) keep(await h.ask({ id, strokes, list: part.map(i => [i, E[i][1]]) })); };
  const own = async () => { for (let part; (part = next()).length; await breathe()) { const work = rec.redraws(strokes, { list: part, state }); let r; do r = work.next(); while (!r.done); keep(r.value); } };
  await Promise.race([Promise.all([own(), ...helpers.map(feed)]), new Promise(r => setTimeout(r, Math.max(0, until - now()) + 100))]); // a helper that never answers can't hold up the list
  return latest === data ? { list: rec.judge(list, found), redrawn: found.size / list.length } : null;
}
// Practise on a made-up drawing while nothing is drawn yet, so that the first stroke is as quick as the rest.
async function warm() {
  await breathe(); let mine = null; const strokes = [[10, 10, 10, 90], [10, 10, 90, 10, 90, 90], [10, 50, 90, 50], [10, 90, 90, 90]];
  for (let i = 0; i < 8; i++) {
    if (latest !== mine) return; latest = mine = { id: `practice ${i}`, strokes, at: now() + 1000 }; const list = await run(rec.search(strokes), mine); if (!list || !await deeper(mine, list)) return;
  }
}
onmessage = async ({ data }) => {
  if (data.helper) { addHelper(data.helper); return; }
  if (data.find) { await ready; const i = E ? E.findIndex(e => e[0] === data.find) : -1; postMessage({ found: data.find, i: i < kanji ? i : -1 }); return; }
  latest = data; await ready; await breathe(); if (!rec || latest !== data) return;
  const { id, strokes, kana } = data, list = await run(rec.search(strokes, kana ? E.length : kanji), data); if (!list) return;
  postMessage({ id, list: list.slice(0, 40).map(item) });
  const better = await deeper(data, list); if (better) postMessage({ id, list: better.list.slice(0, 40).map(item), done: true, redrawn: better.redrawn });
};
