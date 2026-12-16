importScripts('recogniser.js');
let rec, E, latest = null;
const item = ({ i, p }) => ({ i, p, c: E[i][0], m: E[i][2], r: E[i][3] });
const ready = fetch('kanji.json').then(r => { if (!r.ok) throw new Error('kanji.json ' + r.status); return r.json(); }).then(d => { E = d; rec = new KanjiRecogniser(d); postMessage({ ready: d.length }); }).catch(e => postMessage({ error: String(e) }));
// Let waiting messages in. A message channel does that without setTimeout's built-in delay.
const channel = new MessageChannel(), waiting = []; channel.port1.onmessage = () => waiting.shift()();
const breathe = () => new Promise(r => { waiting.push(r); channel.port2.postMessage(0); });
// Runs a search in short slices and drops it (null) as soon as the drawing has changed.
async function run(search, data) {
  for (let t = performance.now(); ;) { const r = search.next(); if (r.done) return r.value; if (performance.now() - t > 12) { await breathe(); if (latest !== data) return null; t = performance.now(); } }
}
onmessage = async ({ data }) => {
  if (data.find) { await ready; postMessage({ found: data.find, i: E ? E.findIndex(e => e[0] === data.find) : -1 }); return; }
  latest = data; await ready; await breathe(); if (!rec || latest !== data) return;
  const { id, strokes, mode } = data, list = await run(rec.search(strokes, { mode, limit: 999 }), data); if (!list) return;
  postMessage({ id, list: list.slice(0, 40).map(item) });
  const better = await run(rec.deepen(strokes, { mode, limit: 40, list }), data); if (better) postMessage({ id, list: better.map(item), done: true });
};
