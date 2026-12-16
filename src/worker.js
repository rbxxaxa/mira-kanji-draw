importScripts('simd.js', 'recogniser.js');
// LIMIT: milliseconds after a stroke when the deeper search stops and ranks what it has, though it always redraws the LEAST most
// likely kanji. PART: how many kanji are handed out at a time. SLICE: milliseconds of work between looks at the messages.
const LIMIT = 150, LEAST = 24, PART = 6, SLICE = 4;
let rec, E, latest = null; const helpers = [], now = () => performance.timeOrigin + performance.now();
const item = e => { const i = rec.of[e.i]; return { i, p: e.p, c: E[i][0], m: E[i][2], r: E[i][3] }; };
const ready = fetch('kanji.json').then(r => { if (!r.ok) throw new Error('kanji.json ' + r.status); return r.json(); }).then(d => { E = d; rec = new KanjiRecogniser(d); postMessage({ ready: d.length }); warm(); }).catch(e => postMessage({ error: String(e) }));
// Let waiting messages in. A message channel does that without setTimeout's built-in delay.
const channel = new MessageChannel(), waiting = []; channel.port1.onmessage = () => waiting.shift()();
const breathe = () => new Promise(r => { waiting.push(r); channel.port2.postMessage(0); });
// Runs a search in short slices. Gives null as soon as the drawing has changed, and undefined when the time is up.
async function run(search, data, until = Infinity) {
  for (let t = now(); ;) { const r = search.next(); if (r.done) return r.value; if (now() - t > SLICE) { await breathe(); if (latest !== data) return null; t = now(); if (t > until) return; } }
}
// A helper (helper.js) joins in once it says it's ready.
function addHelper(port) {
  let answer; const h = { last: Promise.resolve(), ask: m => h.last = new Promise(r => { answer = r; port.postMessage(m); }) };
  port.onmessage = ({ data }) => { if (data === 'ready') helpers.push(h); else answer(data); };
}
// The deeper search, shared with the helpers. They start on the quick matches while this worker looks for more kanji, then
// everyone takes the next few most likely kanji until all are done or the time is up.
async function deeper(data, list, state) {
  const { id, strokes, mode, at } = data, until = at + LIMIT, found = new Map(), asked = new Set(); let queue = list.map(e => e.i);
  const next = () => { const part = []; if (latest === data && (now() < until || asked.size < LEAST)) while (queue.length && part.length < PART) { const i = queue.shift(); if (!asked.has(i)) { asked.add(i); part.push(i); } } return part; };
  const keep = all => { for (const [i, f] of all) found.set(i, f); };
  const feed = async h => { await h.last; for (let part; (part = next()).length;) keep(await h.ask({ id, strokes, mode, list: part.map(i => [i, rec.entries[i][1]]) })); };
  const own = async () => { for (let part; (part = next()).length; await breathe()) { const work = rec.redraws(strokes, { mode, list: part, state }); let r; do r = work.next(); while (!r.done); keep(r.value); } };
  const early = helpers.map(h => [h, feed(h)]), wide = await run(rec.search(strokes, { mode, limit: 999, wide: true, state }), data, until); if (wide === null) return null;
  const all = wide ?? list; queue = all.slice(0, KanjiRecogniser.D.redraw).map(e => e.i); const wanted = [...queue];
  await Promise.race([Promise.all([own(), ...early.map(([h, done]) => done.then(() => feed(h)))]), new Promise(r => setTimeout(r, Math.max(0, until - now()) + 100))]); // a helper that never answers can't hold up the list
  return latest === data ? { list: rec.judge(strokes, { mode, limit: 40, first: list, all, found }), redrawn: wanted.filter(i => found.has(i)).length / wanted.length } : null;
}
// Get everything ready while nothing is drawn yet, and practise on a made-up drawing, so that the first stroke is as quick as the rest.
async function warm() {
  await breathe(); if (latest) return; let mine = null; const preparing = rec.prepare(); for (let t = now(); !preparing.next().done;) if (now() - t > SLICE) { await breathe(); t = now(); }
  const strokes = [[10, 10, 10, 90], [10, 10, 90, 10, 90, 90], [10, 50, 90, 50], [10, 90, 90, 90]];
  for (let i = 0; i < 8; i++) for (const mode of ['strokes', 'shape']) {
    if (latest !== mine) return; latest = mine = { id: `practice ${i} ${mode}`, strokes, mode, at: now() + 1000 }; const state = {}, list = await run(rec.search(strokes, { mode, limit: 999, state }), mine); if (!list || !await deeper(mine, list, state)) return;
  }
}
onmessage = async ({ data }) => {
  if (data.helper) { addHelper(data.helper); return; }
  if (data.find) { await ready; postMessage({ found: data.find, i: E ? E.findIndex(e => e[0] === data.find) : -1 }); return; }
  latest = data; await ready; await breathe(); if (!rec || latest !== data) return;
  const { id, strokes, mode } = data, state = {}, list = await run(rec.search(strokes, { mode, limit: 999, state }), data); if (!list) return;
  postMessage({ id, list: list.slice(0, 40).map(item) });
  const better = await deeper(data, list, state); if (better) postMessage({ id, list: better.list.map(item), done: true, redrawn: better.redrawn });
};
