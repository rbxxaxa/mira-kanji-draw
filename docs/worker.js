importScripts('recogniser.js');
let rec, E, latest = null;
const item = (i, p) => ({ i, p, c: E[i][0], m: E[i][2], r: E[i][3] });
const ready = fetch('kanji.json').then(r => { if (!r.ok) throw new Error('kanji.json ' + r.status); return r.json(); }).then(d => { E = d; rec = new KanjiRecogniser(d); postMessage({ ready: d.length }); }).catch(e => postMessage({ error: String(e) }));
onmessage = async ({ data }) => {
  if (data.find) { await ready; postMessage({ found: data.find, i: E ? E.findIndex(e => e[0] === data.find) : -1 }); return; }
  latest = data; await ready; await new Promise(r => setTimeout(r)); // let newer drawings overtake older ones
  if (!rec || latest !== data) return;
  const r = rec.recognise(data.strokes, { order: data.order, limit: 40 });
  postMessage({ id: data.id, list: r.map(x => item(x.i, x.p)) });
};
