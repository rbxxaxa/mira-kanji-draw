{
const $ = id => document.getElementById(id), store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pad = $('pad'), ctx = pad.getContext('2d'), list = $('list'), detail = $('detail'), wide = matchMedia('(min-width: 860px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
const CHUNK = 200;
let strokes = [], live = null, request = 0, matches = [], current = null, dictionary = false; // dictionary: which of the two tabs is open

// ---------- No zooming ----------
// The pad swallows touches, so a zoomed-in page could not be zoomed back out. Safari ignores the viewport limits, hence the events.
for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
for (const t of ['touchstart', 'touchmove']) document.addEventListener(t, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
const viewport = document.querySelector('meta[name=viewport]'), unzoom = () => { if (visualViewport.scale > 1.01) { const c = viewport.content; viewport.content = c + ', minimum-scale=1'; setTimeout(() => viewport.content = c, 100); } };
if (window.visualViewport) { visualViewport.addEventListener('resize', unzoom); addEventListener('pageshow', unzoom); }

// ---------- Settings ----------
const mirror = on => { document.documentElement.classList.toggle('mirrored', on); $('mirror').checked = on; };
$('mirror').onchange = e => { store.set('mirror', e.target.checked ? 'on' : 'off'); mirror(e.target.checked); };
mirror(store.get('mirror') === 'on');

// ---------- Recogniser ----------
const worker = new Worker('worker.js'), finds = new Map();
worker.onmessage = ({ data }) => {
  if (data.error) $('status').textContent = 'The kanji data could not be loaded. Check your connection and reopen the app.';
  if (data.found) { finds.get(data.found)?.(data.i); finds.delete(data.found); }
  if (data.id === request && strokes.length && dictionary) { if (data.done) { matches = data.list; showStrip(); lookUp(); } }
  else if (data.id === request && strokes.length) { if (data.done) better(data.list); else { matches = data.list; showList(); shown = performance.now(); } for (const m of data.list.slice(0, 3)) info(m.i).catch(() => {}); }
};
// Helpers take a share of the deeper search. Each gets its own line to the worker.
for (let n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2)); n--;) { const line = new MessageChannel(); worker.postMessage({ helper: line.port1 }, [line.port1]); new Worker('helper.js').postMessage(line.port2, [line.port2]); }
const find = c => new Promise(r => { finds.set(c, r); worker.postMessage({ find: c }); });
function recognise() {
  request++; settled = null; buttons(); keep();
  try { sessionStorage.setItem('strokes', JSON.stringify(strokes)); sessionStorage.setItem('started', started); } catch {}
  if (strokes.length) worker.postMessage({ id: request, strokes, kana: dictionary, at: performance.timeOrigin + performance.now() }); else { matches = []; showAll(); }
}
// The quick matches show first. A moment later the deeper search may reorder them. Unless that's almost at once, cards slide to
// their new places. Nothing moves under a finger, and a tap that lands just after a change still opens the card that was there before it.
let shown = 0, holding = false, held = null, before = null, changed = -1e9, aimed = null;
function better(next) {
  if (holding) { held = { next, id: request }; return; }
  const top = $('results').scrollTop, focus = document.activeElement?.dataset?.c, at = () => new Map([...list.children].map(li => [li.firstChild.dataset.c, li])), box = li => [li.offsetLeft, li.offsetTop], was = new Map([...at()].map(([c, li]) => [c, box(li)]));
  if (next.some((m, i) => m.c !== matches[i]?.c)) { before = matches; changed = performance.now(); } matches = next; showList(); $('results').scrollTop = top;
  for (const [c, li] of at()) { if (c === focus) li.firstChild.focus({ preventScroll: true }); if (still.matches || performance.now() - shown < 200) continue; const a = was.get(c), b = box(li); if (!a) li.animate([{ opacity: 0 }, { opacity: 1 }], 160); else if (a[0] !== b[0] || a[1] !== b[1]) li.animate([{ transform: `translate(${a[0] - b[0]}px,${a[1] - b[1]}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' }); }
  settled = state();
}
list.onpointerdown = e => { const li = e.target.closest('li'); holding = true; aimed = li && performance.now() - changed < 250 ? before[[...list.children].indexOf(li)]?.c : null; };
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { if (holding) setTimeout(() => { holding = false; if (held?.id === request) better(held.next); held = null; }); });
function hint() { $('hint').hidden = dictionary ? !!(text.value || strokes.length) : !!matches.length; showPast(); }
function showList() {
  hint();
  list.innerHTML = matches.map(m => `<li><button data-c="${esc(m.c)}" style="--p:${m.p.toFixed(3)}" aria-current="${m.c === current}"><b>${esc(m.c)}</b><span><i>${esc(m.r.replaceAll('.', ''))}</i><i>${esc(m.m)}</i></span></button></li>`).join('');
  $('results').scrollTop = 0;
}
list.onclick = e => { const b = e.target.closest('button'); if (b) open((e.detail && aimed) || b.dataset.c); aimed = null; };

// ---------- Dictionary ----------
// A word is put together in the search box, by typing and by drawing one character at a time. Tapping a match adds it to the box and
// empties the pad for the next one. Until then the words go by everything the drawing may be, so the last one needs no tap.
const text = $('text'), strip = $('strip'), words = $('words'), names = {}, asked = new Map(), HEADS = { is: () => '', starts: t => `starting with ${t}`, ends: t => `ending with ${t}`, has: t => `containing ${t}`, means: t => `meaning ${t}` };
let lookup = null, loaded = false, question = 0, asks = 0, sections = [], added = []; // added: the drawings behind the last characters in the box
function openDictionary() { // loads the words the first time
  if (lookup) return; lookup = new Worker('lookup.js');
  lookup.onmessage = ({ data }) => {
    if (data.ready) { loaded = true; Object.assign(names, data.ready); loading(''); }
    else if (data.error) { lookup.terminate(); lookup = null; loading('The dictionary could not be loaded. Connect once so the app can finish saving its data.'); for (const f of asked.values()) f(null); asked.clear(); }
    else if (data.loaded) { if (performance.now() - since > 400) loading(`Loading the dictionary: ${Math.round(100 * data.loaded)}%`); }
    else if (data.asked) { asked.get(data.asked)?.(data.entry); asked.delete(data.asked); }
    else if (data.id !== question) return;
    else if (data.sections) { if (dictionary) { sections = data.sections; showWords(); settled = asking; } }
    else { const s = sections[data.section]; s.rows.push(...data.rows); words.querySelectorAll('ul')[data.section].insertAdjacentHTML('beforeend', data.rows.map(row).join('')); s.waiting = false; more(); }
  };
  const since = performance.now();
}
const note = t => { $('note').textContent = t; $('note').hidden = !t; }, loading = t => { note(t); if ($('loading')) $('loading').textContent = t; }; // a word's page says it too
const ask = m => new Promise(r => { openDictionary(); asked.set(++asks, r); lookup.postMessage({ ...m, asked: asks }); });
function lookUp() {
  try { sessionStorage.setItem('text', text.value); } catch {}
  if (!dictionary) return; question++; settled = null; asking = state(); $('wipe').hidden = !text.value && !strokes.length;
  if (text.value.trim() || matches.length) { openDictionary(); lookup.postMessage({ search: question, text: text.value, drawn: matches.map(m => [m.c, m.p]) }); } else { sections = []; showWords(); settled = asking; }
}
// A word with the parts that were looked for marked.
const marked = (t, parts) => { let out = '', end = 0; for (const [a, b] of parts) { out += `${esc(t.slice(end, a))}<mark>${esc(t.slice(a, b))}</mark>`; end = b; } return out + esc(t.slice(end)); };
const row = r => `<li><button data-w="${r.w}" data-place="${r.place}" aria-current="${r.w === current}"><span lang="ja"><b>${marked(r.word, r.mark)}</b> ${marked(r.reading, r.heard)}</span><p>${r.means.map((m, i) => (r.means.length > 1 ? `<i>${i + 1}</i> ` : '') + esc(m)).join(' ')}</p></button></li>`;
function showWords() {
  const wanted = text.value.trim() || strokes.length, only = sections.length === 1 && sections[0].kind === 'means'; hint(); $('results').scrollTop = 0; if (loaded) note(wanted && !sections.length ? 'No words found' : '');
  words.innerHTML = wanted ? sections.map((s, i) => `${only || s.kind === 'is' ? '' : `<h2>${esc(HEADS[s.kind](s.text))}</h2>`}<ul class="words">${s.rows.map(row).join('')}</ul>${s.count > s.rows.length ? `<button class="all" data-section="${i}">Show all ${s.count.toLocaleString('en')}</button>` : ''}`).join('') : '';
}
words.onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.section) { const s = sections[b.dataset.section]; s.all = true; b.remove(); more(); return; }
  const w = await ask({ entry: +b.dataset.w, place: +b.dataset.place }); if (w) { entries.set(w.key, w); current = +b.dataset.w; go('w-' + encodeURIComponent(w.key)); }
};
// An opened section gets its next words when its end comes near.
function more() { if (dictionary) sections.forEach((s, i) => { if (!s.all || s.waiting || s.rows.length >= s.count) return; const end = words.querySelectorAll('ul')[i].getBoundingClientRect().bottom; if (end < $('results').getBoundingClientRect().bottom + 1500) { s.waiting = true; lookup.postMessage({ more: question, section: i, from: s.rows.length }); } }); }
$('results').addEventListener('scroll', more, { passive: true });
function showStrip() { strip.innerHTML = matches.map(m => `<li><button data-c="${esc(m.c)}" style="--p:${m.p.toFixed(3)}"><span>${esc(m.c)}</span></button></li>`).join(''); strip.scrollLeft = 0; }
strip.onclick = e => { const b = e.target.closest('button'); if (!b) return; added.push({ strokes, started, c: b.dataset.c }); text.value += b.dataset.c; strokes = []; started = 0; paint(); recognise(); };
text.oninput = () => { added = []; buttons(); lookUp(); $('results').scrollTop = 0; };
text.onkeydown = e => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if (wide.matches) words.querySelector('button[data-w]')?.click(); else text.blur(); };
$('wipe').onclick = () => { text.value = ''; added = []; strokes = []; started = 0; paint(); recognise(); if (wide.matches) text.focus(); };
function buttons() { $('undo').disabled = $('clear').disabled = !strokes.length && !(dictionary && text.value); }
function showAll() { if (dictionary) { showStrip(); lookUp(); } else { showList(); settled = state(); } $('results').scrollTop = 0; }

// ---------- Tabs ----------
// Each tab keeps its results while the other one is open. Coming back shows them as they were, unless the drawing or the text has changed.
// settled is what the results on the screen are for, once they're all in.
let settled = null, asking = null; const kept = [{}, {}], state = () => JSON.stringify([strokes, dictionary && text.value]);
function tab(on) {
  kept[+dictionary] = { settled, matches, scroll: $('results').scrollTop }; dictionary = on; document.documentElement.classList.toggle('dictionary', on); $('title').textContent = on ? 'look up a word!' : 'draw a kanji!'; for (const b of $('tabs').children) b.setAttribute('aria-selected', (b.dataset.mode === 'dictionary') === on);
  try { sessionStorage.setItem('tab', on ? 'dictionary' : 'kanji'); } catch {} if (on) openDictionary();
  const was = kept[+on]; if (was.settled === state()) { request++; ({ settled, matches } = was); hint(); buttons(); $('results').scrollTop = was.scroll; more(); return; }
  matches = []; if (on) note(''); if (strokes.length) { for (const l of on ? [words, strip] : [list]) l.innerHTML = ''; $('hint').hidden = true; showPast(); } recognise();
}
// In a wide window the page beside a tab goes with it: a kanji's with kanji, a word's with the dictionary. So a tab brings back its own
// last page, and a page that's opened brings its tab (see show). On a phone a page covers the tabs, which stay as they were for later.
const pages = ['', ''];
$('tabs').onclick = e => {
  const b = e.target.closest('button'), on = !dictionary; if (!b || (b.dataset.mode === 'dictionary') !== on) return; const type = () => { if (on && wide.matches) text.focus(); };
  if (wide.matches && pages[+on]) { if (history.state?.from === pages[+on]) { addEventListener('popstate', type, { once: true }); history.back(); return; } } // where this page was opened from
  if (wide.matches) history.replaceState(null, '', pages[+on] || location.pathname); tab(on); show(); type();
};

// ---------- History ----------
// Every drawing is kept, its strokes and nothing else, each under its own key. Tapping one puts it back on the pad and searches
// again. Changing it then starts a new drawing, so what's in the history stays as it was.
const KEEP = 500, KEY = 'drawing-', pictures = new Map(); let started = 0; // when the drawing on the pad was begun, 0 if it's empty or from the history
const drawings = () => { try { return Object.keys(localStorage).filter(k => k.startsWith(KEY)).sort().reverse(); } catch { return []; } }; // newest first
function keep() {
  if (!started) return; const key = KEY + started; pictures.delete(key);
  try {
    if (!strokes.length) { started = 0; localStorage.removeItem(key); return; } // all undone
    for (let spare = 20; spare--;) { try { localStorage.setItem(key, JSON.stringify(strokes)); break; } catch { const old = drawings().pop(); if (!old || old === key) break; localStorage.removeItem(old); } } // full: make room
    for (const k of drawings().slice(KEEP)) localStorage.removeItem(k);
  } catch {}
}
// A drawing as one small SVG, filling its box.
function picture(key) {
  if (!pictures.has(key)) {
    let s = []; try { s = JSON.parse(store.get(key)) || []; } catch {}
    const x = s.flatMap(q => q.filter((_, i) => i % 2 === 0)), y = s.flatMap(q => q.filter((_, i) => i % 2)), [l, r, t, b] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)], k = 88 / Math.max(r - l, b - t, 25);
    const path = s.map(q => { let d = '', u, v; for (let i = 0; i < q.length; i += 2) { const a = Math.round(50 + (q[i] - (l + r) / 2) * k), c = Math.round(50 + (q[i + 1] - (t + b) / 2) * k); if (!i || i === q.length - 2 || Math.hypot(a - u, c - v) > 4) { d += `${i ? 'L' : 'M'}${a} ${c}`; u = a; v = c; } } return q.length > 2 ? d : d + 'h.1'; }).join('');
    pictures.set(key, `<li><button data-key="${esc(key)}" aria-label="Drawing with ${s.length} stroke${s.length === 1 ? '' : 's'}, ${esc(new Date(+key.slice(KEY.length)).toLocaleString())}"><svg viewBox="0 0 100 100"><path d="${path}"/></svg></button></li>`);
  }
  return pictures.get(key);
}
function showPast() { const all = $('hint').hidden ? [] : drawings(); $('past').hidden = !all.length; $('drawings').innerHTML = all.map(picture).join(''); }
$('drawings').onclick = e => { const b = e.target.closest('button'); if (!b) return; try { strokes = JSON.parse(store.get(b.dataset.key)) || []; } catch { return; } started = 0; paint(); recognise(); };
$('forget').onclick = () => { if (confirm('Clear the history?')) { try { for (const k of drawings()) localStorage.removeItem(k); } catch {} showPast(); } };

// ---------- Stroke numbers ----------
// Where to put each stroke's number: beside its first point, clear of the ink and of the other numbers. Strokes are [x,y,...] in
// a box of the given size. With upTo, number n only avoids strokes up to n, so numbers already on a drawing stay put.
function numberSpots(strokes, size, r, upTo) {
  const spots = [];
  strokes.forEach((s, n) => {
    const k = Math.min(s.length - 2, Math.max(2, (s.length >> 3) * 2)), back = Math.atan2(s[1] - (s[k + 1] ?? s[1]), s[0] - (s[k] ?? s[0])); let best = Infinity, spot;
    for (const d of [1.25, 1.7]) for (let i = 0; i < 12; i++) {
      const a = back + i * Math.PI / 6, x = s[0] + Math.cos(a) * r * d, y = s[1] + Math.sin(a) * r * d; let c = (1 - Math.cos(a - back)) * .5 + (d - 1.25) * 1.5 + (1 - Math.cos(a + Math.PI * .75)) * .2;
      if (x < r * .8 || y < r * .8 || x > size - r * .8 || y > size - r * .8) c += 20;
      for (const o of spots) c += Math.max(0, 1.9 - Math.hypot(o[0] - x, o[1] - y) / r) * 6;
      const ink = upTo ? strokes.slice(0, n + 1) : strokes; let near = 9;
      for (const q of ink) for (let j = 0; j < q.length; j += 2) near = Math.min(near, Math.hypot(q[j] - x, q[j + 1] - y) / r);
      c += Math.max(0, 1.15 - near) * 4; if (c < best) { best = c; spot = [x, y]; }
    }
    spots.push(spot);
  });
  return spots;
}

// ---------- Drawing ----------
function paint() {
  const w = pad.width, k = w / 100; ctx.clearRect(0, 0, w, w); ctx.strokeStyle = ctx.fillStyle = getComputedStyle(pad).color; ctx.lineWidth = 2.6 * k; ctx.lineCap = ctx.lineJoin = 'round';
  const all = live ? [...strokes, live] : strokes;
  for (const s of all) {
    ctx.beginPath(); ctx.moveTo(s[0] * k, s[1] * k);
    for (let i = 2; i < s.length - 2; i += 2) ctx.quadraticCurveTo(s[i] * k, s[i + 1] * k, (s[i] + s[i + 2]) / 2 * k, (s[i + 1] + s[i + 3]) / 2 * k);
    ctx.lineTo(s[s.length - 2] * k + .01, s[s.length - 1] * k); ctx.stroke();
  }
  ctx.font = `600 ${4.6 * k}px -apple-system, "Segoe UI", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1.1 * k;
  ctx.fillStyle = getComputedStyle(pad).outlineColor; ctx.strokeStyle = getComputedStyle(document.body).backgroundColor;
  numberSpots(all, 100, 2.7, true).forEach(([x, y], n) => { ctx.strokeText(n + 1, x * k, y * k); ctx.fillText(n + 1, x * k, y * k); });
}
let pointer = null;
const at = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map(v => Math.round(v * 1e4) / 100); };
pad.onpointerdown = e => { if (pointer !== null || e.button) return; pointer = e.pointerId; try { pad.setPointerCapture(pointer); } catch {} live = at(e); paint(); e.preventDefault(); };
pad.onpointermove = e => {
  if (e.pointerId !== pointer) return; const all = e.getCoalescedEvents?.() ?? []; // older Safari has none
  for (const p of all.length ? all : [e]) { const [x, y] = at(p), n = live.length; if (Math.hypot(x - live[n - 2], y - live[n - 1]) > .6) live.push(x, y); } paint();
};
pad.onpointerup = e => { if (e.pointerId !== pointer) return; pointer = null; strokes.push(live); started ||= Date.now(); live = null; paint(); recognise(); };
pad.onpointercancel = e => { if (e.pointerId === pointer) { pointer = null; live = null; paint(); } };
for (const t of ['touchstart', 'touchmove']) pad.addEventListener(t, e => e.preventDefault(), { passive: false }); // stops iOS scrolling and the magnifier
new ResizeObserver(() => { const s = Math.round(pad.clientWidth * (devicePixelRatio || 1)); if (s && pad.width !== s) { pad.width = pad.height = s; } paint(); }).observe(pad);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => paint());
// With an empty pad, undo in the dictionary takes the last character out of the box and gives its drawing back.
const undo = () => {
  if (strokes.length) { strokes.pop(); started ||= Date.now(); }
  else if (dictionary && text.value) { const last = added.pop(); if (last) ({ strokes, started } = last); text.value = last ? text.value.slice(0, -last.c.length) : [...text.value].slice(0, -1).join(''); } else return;
  paint(); recognise();
}, clear = () => { if (!strokes.length) { text.value = ''; added = []; } strokes = []; started = 0; paint(); recognise(); };
$('undo').onclick = undo; $('clear').onclick = clear;
addEventListener('keydown', e => {
  const typing = e.target === text; if (typing && e.key !== 'Escape' && !(e.key === 'Backspace' && !text.value && strokes.length)) return;
  if (dictionary && !typing && e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) { text.focus(); return; } // typing works without clicking the box first
  if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) || e.key === 'Backspace') { e.preventDefault(); undo(); } else if (e.key === 'Escape') { if ($('settings').matches(':popover-open')) return; if (!wide.matches && !detail.hidden) close(); else clear(); }
});

// ---------- Details ----------
const chunks = new Map();
const info = async i => { const n = Math.floor(i / CHUNK); if (!chunks.has(n)) chunks.set(n, fetch(`info-${String(n).padStart(2, '0')}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { chunks.delete(n); throw e; })); return (await chunks.get(n))[i % CHUNK]; };
// The address says what is open: #k-7d4c is a kanji, #w-経済/けいざい a word.
const fromHash = () => { const m = location.hash.match(/^#(?:k-([0-9a-f]{4,6})|w-(.+))$/); try { return m && (m[1] ? { kanji: String.fromCodePoint(parseInt(m[1], 16)) } : { word: decodeURIComponent(m[2]) }); } catch { return null; } };
// Each page opened over another one is a step in the browser's history, which counts them. In a wide window the details have
// their own place, so only what's opened from there is a step.
const steps = () => history.state?.steps ?? 0, entries = new Map();
function go(hash, inside = false) { if (location.hash === '#' + hash) return; if (wide.matches && !inside) history.replaceState(null, '', '#' + hash); else history.pushState({ steps: steps() + 1, from: location.hash }, '', '#' + hash); show(); }
const open = (c, inside) => go('k-' + c.codePointAt(0).toString(16), inside);
function close() { if (steps()) history.back(); else { history.replaceState(null, '', location.pathname); show(); } }
addEventListener('popstate', show);
const bar = copy => `<nav><button id="back"${steps() ? '' : ' class="first"'}>Back</button>${copy ? `<button id="copy">Copy ${esc(copy)}</button>` : ''}</nav>`;
function page(html, copy) {
  detail.innerHTML = bar(copy) + html; detail.hidden = false; detail.scrollTop = 0; $('back').onclick = close;
  if (copy) $('copy').onclick = e => navigator.clipboard.writeText(copy).then(() => e.target.textContent = 'Copied', () => e.target.textContent = 'Copy failed');
}
const outside = (q, jisho = q) => `<p class="links"><a href="https://jisho.org/search/${jisho}" target="_blank" rel="noopener">Jisho</a><a href="https://takoboto.jp/?q=${q}" target="_blank" rel="noopener">Takoboto</a></p>`;
const EDRDG = 'property of the <a href="https://www.edrdg.org/">Electronic Dictionary Research and Development Group</a>, used under its <a href="https://www.edrdg.org/edrdg/licence.html">licence</a>.', JMDICT = '<a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project">JMdict</a>';
const guide = '<path class="guide" d="M54.5 0V109M0 54.5H109"/>';
function mark() { for (const b of list.querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.c === current); for (const b of words.querySelectorAll('button[data-w]')) b.setAttribute('aria-current', +b.dataset.w === current); }
async function show() {
  const here = fromHash(), c = here?.kanji, on = here ? !!here.word : dictionary; pages[+on] = here ? location.hash : ''; if (wide.matches && on !== dictionary) tab(on);
  if (!here?.word) current = c; mark();
  if (!here) { detail.hidden = true; detail.innerHTML = ''; return; }
  if (here.word) { showWord(here.word); return; }
  let k; try { const i = matches.find(m => m.c === c)?.i ?? await find(c); if (i < 0) throw 0; k = await info(i); } catch { if (fromHash()?.kanji === c) page('<p>This kanji\'s details could not be loaded. Connect once so the app can finish saving its data.</p>'); return; }
  if (fromHash()?.kanji !== c) return;
  const q = encodeURIComponent(c), facts = [`${k.p.length} strokes`, k.j && `JLPT N${k.j}`, k.g && (k.g <= 6 ? `school grade ${k.g}` : k.g === 8 ? 'taught in secondary school' : 'used in names'), k.f && `number ${k.f} by newspaper use`].filter(Boolean);
  const reading = r => { const [a, b] = r.split('.'); return `<span>${esc(a)}${b ? `<small>${esc(b)}</small>` : ''}</span>`; };
  const common = k.w.some(w => w[3]);
  page(`<div class="top"><button id="anim" aria-label="Play the stroke order again"></button><div><h2>${esc(k.m.slice(0, 6).join(', ') || 'No English meaning listed')}</h2><p class="facts">${facts.join(', ')}</p>
${outside(q, q + '%20%23kanji')}</div></div>
<ol class="frames" aria-label="Stroke order, step by step">${k.p.map((_, n) => `<li><svg viewBox="0 0 109 109">${k.p.slice(0, n + 1).map((d, j) => `<path d="${d}"${j === n ? ' class="now"' : ''}/>`).join('')}</svg></li>`).join('')}</ol>
<dl>${k.on.length ? `<dt>On</dt><dd lang="ja">${k.on.map(reading).join('')}</dd>` : ''}${k.kun.length ? `<dt>Kun</dt><dd lang="ja">${k.kun.map(reading).join('')}</dd>` : ''}</dl>
<h3>${common ? 'Common words' : 'Words'}</h3>${k.w.length ? `<p class="more">${[['starting with', `${q}*`], ['ending with', `*${q}`], ['containing', `*${q}*`]].map(([s, x]) => `<a href="https://jisho.org/search/${x}" target="_blank" rel="noopener"><span>Words ${s} <b lang="ja">${esc(c)}</b></span></a>`).join('')}</p><ul class="words">${k.w.map(w => `<li><a href="#w-${encodeURIComponent(`${w[0]}/${w[1]}/=${w[2].split('; ')[0]}`)}"><span lang="ja"><b>${esc(w[0]).replaceAll(c, `<mark>${c}</mark>`)}</b> ${esc(w[1])}</span>${common && !w[3] ? '<em> (less common)</em>' : ''}<p>${esc(w[2])}</p></a></li>`).join('')}</ul>` : '<p class="facts">No dictionary words use this kanji.</p>'}
<footer>Stroke order from <a href="https://kanjivg.tagaini.net">KanjiVG</a> by Ulrich Apel, CC BY-SA 3.0. Meanings, readings and words from <a href="https://www.edrdg.org/wiki/index.php/KANJIDIC_Project">KANJIDIC2</a> and ${JMDICT}, ${EDRDG} JLPT levels from <a href="https://www.tanos.co.uk/jlpt/">Jonathan Waller's lists</a>.</footer>`, c);
  $('anim').onclick = () => play(k.p); play(k.p);
}
// A word: its reading, meanings and other forms, and the kanji it's written with.
async function showWord(key) {
  const here = () => fromHash()?.word === key, head = (word, reading) => `<h2 class="word" lang="ja"><ruby>${esc(word)}${reading ? `<rt>${esc(reading)}</rt>` : ''}</ruby></h2>`;
  if (!loaded) page(`${head(...key.split('/'))}<p id="loading" class="facts"></p>`, key.split('/')[0]); // its address already says this much
  const w = entries.get(key) ?? await ask({ entry: key }); if (!here()) return;
  if (!w && loaded) { close(); return; } // no such word
  if (!w) { page('<p>The dictionary could not be loaded. Connect once so the app can finish saving its data.</p>'); return; }
  entries.set(key, w); if (key !== w.key) { entries.set(w.key, w); history.replaceState(history.state, '', '#w-' + encodeURIComponent(w.key)); pages[1] = location.hash; key = w.key; } current = w.w; mark(); const label = l => [...new Set(l.map(t => names[t] ?? t))].join(', '), link = l => l.map(x => x.key ? `<a lang="ja" href="#w-${encodeURIComponent(x.key)}">${esc(x.t)}</a>` : `<span lang="ja">${esc(x.t)}</span>`).join(', ');
  const forms = l => `<ul class="forms">${l.map(x => `<li><span lang="ja">${esc(x.t)}</span>${x.f.length ? ` <small>${esc(label(x.f))}</small>` : ''}</li>`).join('')}</ul>`;
  const facts = s => [esc(label(s.tags)), s.only && `only for <span lang="ja">${esc(s.only)}</span>`, esc(s.info), s.from && `from ${esc(s.from)}`].filter(Boolean).join(', '), also = s => [s.see.length && `see also ${link(s.see)}`, s.not.length && `opposite ${link(s.not)}`].filter(Boolean).join(', ');
  page(`${head(w.word, w.reading)}${w.common ? '<p class="facts">common word</p>' : ''}${outside(encodeURIComponent(w.word))}
<ol class="senses">${w.senses.map(s => `<li>${facts(s) ? `<small>${facts(s)}</small>` : ''}${esc(s.gloss.join('; '))}${also(s) ? `<small>${also(s)}</small>` : ''}</li>`).join('')}</ol>
<div id="kanji"></div>${w.written.length ? `<h3>Also written</h3>${forms(w.written)}` : ''}${w.read.length ? `<h3>Also read</h3>${forms(w.read)}` : ''}
<footer>Words from ${JMDICT}, ${EDRDG}</footer>`, w.word);
  const cards = await Promise.all([...new Set(w.word)].filter(c => /\p{Script=Han}/u.test(c)).map(async c => { try { const i = await find(c); return i < 0 ? null : await info(i); } catch { return null; } })), box = $('kanji'), short = r => r.replaceAll('.', '');
  if (here() && box && cards.some(Boolean)) box.innerHTML = `<h3>Kanji</h3><ol class="cards" lang="ja">${cards.filter(Boolean).map(k => `<li><button data-c="${esc(k.c)}" style="--p:0"><b>${esc(k.c)}</b><span><i>${esc([k.on[0], k.kun[0]].filter(Boolean).map(short).join('、'))}</i><i>${esc(k.m.slice(0, 3).join(', '))}</i></span></button></li>`).join('')}</ol>`;
}
detail.addEventListener('click', e => { const c = e.target.closest('#kanji button'), w = e.target.closest('a[href^="#w-"]'); if (c) open(c.dataset.c, true); else if (w && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); go(w.getAttribute('href').slice(1), true); } });
let run = 0;
async function play(paths) {
  const me = ++run, box = $('anim');
  box.innerHTML = `<svg viewBox="0 0 109 109">${guide}${paths.map(d => `<path class="ghost" d="${d}"/>`).join('')}${paths.map(d => `<path d="${d}"/>`).join('')}</svg>`;
  const ps = [...box.querySelectorAll('path:not(.ghost):not(.guide)')], len = ps.map(p => p.getTotalLength()), size = paths.length > 14 ? 7 : 8;
  const spots = numberSpots(ps.map((p, i) => { const q = [], m = Math.max(2, Math.ceil(len[i] / 3)); for (let j = 0; j <= m; j++) { const t = p.getPointAtLength(len[i] * j / m); q.push(t.x, t.y); } return q; }), 109, size * .6);
  box.firstChild.insertAdjacentHTML('beforeend', spots.map(([x, y], n) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}">${n + 1}</text>`).join(''));
  const nums = [...box.querySelectorAll('text')];
  if (still.matches) return;
  ps.forEach((p, i) => { p.style.strokeDasharray = len[i] + 12; p.style.strokeDashoffset = len[i] + 12; p.style.visibility = nums[i].style.visibility = 'hidden'; });
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i]; p.style.visibility = nums[i].style.visibility = ''; p.classList.add('now');
    try { await p.animate([{ strokeDashoffset: len[i] + 12 }, { strokeDashoffset: 0 }], { duration: 160 + len[i] * 5, easing: 'ease-in-out', fill: 'forwards' }).finished; } catch {}
    if (me !== run || !p.isConnected) return; await new Promise(r => setTimeout(r, 110)); if (me !== run) return; p.classList.remove('now');
  }
}
wide.addEventListener('change', show);

// ---------- Offline ----------
// Says something only while the first save is running or if it fails.
if ('serviceWorker' in navigator) {
  const say = t => $('status').textContent = t, done = () => document.documentElement.dataset.offline = 'ready'; const had = !!navigator.serviceWorker.controller; if (had) done();
  navigator.serviceWorker.addEventListener('message', ({ data }) => { if (data.saved && !had) { say(data.saved < data.of ? `Saving for offline use: ${Math.round(100 * data.saved / data.of)}%` : ''); if (data.saved === data.of) done(); } if (data.failed && !had) say('Not saved for offline use yet. Reopen the app while connected to finish.'); });
  // Show an update as soon as nothing is in progress: on an empty pad, or else when the app is opened again, with the drawing kept.
  let fresh = false, checked = performance.now(); const settle = () => setTimeout(() => { if (fresh && !strokes.length && !live && !text.value && !fromHash()) location.reload(); }, 1000);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; settle(); } }); $('clear').addEventListener('click', settle);
  // A phone keeps a home-screen app running for days without loading it again, so look for updates each time it's opened.
  navigator.serviceWorker.register('sw.js').then(reg => {
    const look = () => { if (document.visibilityState !== 'visible') return; if (fresh && !live) { location.reload(); return; } if (performance.now() - checked > 30000) { checked = performance.now(); reg.update().catch(() => {}); } };
    document.addEventListener('visibilitychange', look); addEventListener('pageshow', look); addEventListener('online', look); navigator.storage?.persist?.();
  }).catch(() => {});
}

try { strokes = JSON.parse(sessionStorage.getItem('strokes')) || []; started = +sessionStorage.getItem('started'); text.value = sessionStorage.getItem('text') ?? ''; } catch {}
let last; try { last = sessionStorage.getItem('tab'); } catch {}
{ const here = fromHash(); tab(here && (wide.matches || !last) ? !!here.word : last === 'dictionary'); } show();
}
