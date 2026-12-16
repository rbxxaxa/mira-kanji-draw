// Shares the slowest part of the search with worker.js: redrawing kanji onto the drawing. It is sent the kanji it needs, so it
// loads no data of its own.
importScripts('simd.js', 'recogniser.js');
const rec = new KanjiRecogniser([]); let id, state;
onmessage = ({ data: port }) => {
  port.onmessage = ({ data }) => {
    if (data.id !== id) { id = data.id; state = {}; }
    for (const [i, lines] of data.list) rec.entries[i] ??= ['', lines];
    const work = rec.redraws(data.strokes, { mode: data.mode, list: data.list.map(e => e[0]), state }); for (;;) { const r = work.next(); if (r.done) { port.postMessage(r.value); return; } }
  };
  port.postMessage('ready');
};
