// Runs the dictionary (dictionary.js) away from the page. It loads the words when the dictionary is first opened.
importScripts('dictionary.js');
const FIRST = 20, MORE = 200; // how many words of each section to send at first, and each time more are wanted
let words, latest = null, sections = [], due = false;
const load = async name => { const r = await fetch(name); if (!r.ok) throw new Error(name + ' ' + r.status); return r; };
const ready = (async () => {
  const { parts, flags, names } = await (await load('tags.json')).json(); let n = 0;
  const texts = await Promise.all(Array.from({ length: parts }, async (_, k) => { const r = await load(`words-${String(k).padStart(2, '0')}.bin`), t = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).text(); postMessage({ loaded: ++n / parts }); return t; }));
  words = new Dictionary(texts, flags); postMessage({ ready: names });
})().catch(e => postMessage({ error: String(e) }));
const rows = (s, from, to) => { const o = []; for (let k = 2 * from; k < Math.min(2 * to, s.list.length); k += 2) o.push(words.row(s.list[k], s.list[k + 1], s.text.length)); return o; };
function search() { // only the latest question gets an answer
  due = false; const { search: id, text, drawn } = latest; sections = words.search(text, drawn);
  postMessage({ id, sections: sections.map(s => ({ kind: s.kind, text: s.text, count: s.list.length / 2, rows: rows(s, 0, FIRST) })) });
}
onmessage = async ({ data }) => {
  if (data.search) latest = data; await ready; if (!words) return;
  if (data.search) { if (!due) { due = true; setTimeout(search); } }
  else if (data.more) { if (data.more === latest?.search && sections[data.section]) postMessage({ id: data.more, section: data.section, rows: rows(sections[data.section], data.from, data.from + MORE) }); }
  else if (data.entry !== undefined) postMessage({ asked: data.asked, entry: words.entry(data.entry, data.place) });
};
