{
const $ = id => document.getElementById(id), store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pad = $('pad'), ctx = pad.getContext('2d'), list = $('list'), detail = $('detail'), wide = matchMedia('(min-width: 860px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
const CHUNK = 200;
const modes = [...document.querySelectorAll('[name=mode]')], mode = () => modes.find(m => m.checked).value, saved = modes.find(m => m.value === store.get('mode')); if (saved) saved.checked = true;
let strokes = [], live = null, request = 0, matches = [], current = null;

// ---------- No zooming ----------
// The pad swallows touches, so a zoomed-in page could not be zoomed back out. Safari ignores the viewport limits, hence the events.
for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
for (const t of ['touchstart', 'touchmove']) document.addEventListener(t, e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
const viewport = document.querySelector('meta[name=viewport]'), unzoom = () => { if (visualViewport.scale > 1.01) { const c = viewport.content; viewport.content = c + ', minimum-scale=1'; setTimeout(() => viewport.content = c, 100); } };
if (window.visualViewport) { visualViewport.addEventListener('resize', unzoom); addEventListener('pageshow', unzoom); }

// ---------- Help ----------
const help = on => { $('buttons').hidden = !on; $('help').textContent = on ? 'Hide help' : 'Show help'; $('help').setAttribute('aria-expanded', on); };
$('help').onclick = () => { const on = $('buttons').hidden; store.set('help', on ? 'shown' : 'hidden'); help(on); };
help(store.get('help') !== 'hidden');

// ---------- Settings ----------
const mirror = on => { document.documentElement.classList.toggle('mirrored', on); $('mirror').checked = on; };
$('mirror').onchange = e => { store.set('mirror', e.target.checked ? 'on' : 'off'); mirror(e.target.checked); };
mirror(store.get('mirror') === 'on');

// ---------- Recogniser ----------
const worker = new Worker('worker.js'), finds = new Map();
worker.onmessage = ({ data }) => {
  if (data.error) $('status').textContent = 'The kanji data could not be loaded. Check your connection and reopen the app.';
  if (data.found) { finds.get(data.found)?.(data.i); finds.delete(data.found); }
  if (data.id === request && strokes.length) { if (data.done) better(data.list); else { matches = data.list; showList(); shown = performance.now(); } for (const m of data.list.slice(0, 3)) info(m.i).catch(() => {}); }
};
// Helpers take a share of the deeper search. Each gets its own line to the worker.
for (let n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 2)); n--;) { const line = new MessageChannel(); worker.postMessage({ helper: line.port1 }, [line.port1]); new Worker('helper.js').postMessage(line.port2, [line.port2]); }
const find = c => new Promise(r => { finds.set(c, r); worker.postMessage({ find: c }); });
function recognise() {
  request++; $('undo').disabled = $('clear').disabled = !strokes.length; keep();
  try { sessionStorage.setItem('strokes', JSON.stringify(strokes)); sessionStorage.setItem('started', started); } catch {}
  if (strokes.length) worker.postMessage({ id: request, strokes, mode: mode(), at: performance.timeOrigin + performance.now() }); else { matches = []; showList(); }
}
// The quick matches show first. A moment later the deeper search may reorder them. Unless that's almost at once, cards slide to
// their new places. Nothing moves under a finger, and a tap that lands just after a change still opens the card that was there before it.
let shown = 0, holding = false, held = null, before = null, changed = -1e9, aimed = null;
function better(next) {
  if (holding) { held = { next, id: request }; return; }
  const top = $('results').scrollTop, focus = document.activeElement?.dataset?.c, at = () => new Map([...list.children].map(li => [li.firstChild.dataset.c, li])), box = li => [li.offsetLeft, li.offsetTop], was = new Map([...at()].map(([c, li]) => [c, box(li)]));
  if (next.some((m, i) => m.c !== matches[i]?.c)) { before = matches; changed = performance.now(); } matches = next; showList(); $('results').scrollTop = top;
  for (const [c, li] of at()) { if (c === focus) li.firstChild.focus({ preventScroll: true }); if (still.matches || performance.now() - shown < 200) continue; const a = was.get(c), b = box(li); if (!a) li.animate([{ opacity: 0 }, { opacity: 1 }], 160); else if (a[0] !== b[0] || a[1] !== b[1]) li.animate([{ transform: `translate(${a[0] - b[0]}px,${a[1] - b[1]}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' }); }
}
list.onpointerdown = e => { const li = e.target.closest('li'); holding = true; aimed = li && performance.now() - changed < 250 ? before[[...list.children].indexOf(li)]?.c : null; };
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { if (holding) setTimeout(() => { holding = false; if (held?.id === request) better(held.next); held = null; }); });
function showList() {
  $('hint').hidden = !!matches.length; showPast();
  list.innerHTML = matches.map(m => `<li><button data-c="${esc(m.c)}" style="--p:${m.p.toFixed(3)}" aria-current="${m.c === current}"><b>${esc(m.c)}</b><span><i>${esc(m.r.replaceAll('.', ''))}</i><i>${esc(m.m)}</i></span></button></li>`).join('');
  $('results').scrollTop = 0;
}
list.onclick = e => { const b = e.target.closest('button'); if (b) open((e.detail && aimed) || b.dataset.c); aimed = null; };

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
function showPast() { const all = matches.length ? [] : drawings(); $('past').hidden = !all.length; $('drawings').innerHTML = all.map(picture).join(''); }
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
const undo = () => { if (strokes.length) { strokes.pop(); started ||= Date.now(); paint(); recognise(); } }, clear = () => { strokes = []; started = 0; paint(); recognise(); };
$('undo').onclick = undo; $('clear').onclick = clear;
$('modes').onchange = () => { store.set('mode', mode()); recognise(); };
addEventListener('keydown', e => { if ((e.key === 'z' && (e.ctrlKey || e.metaKey)) || e.key === 'Backspace') { e.preventDefault(); undo(); } else if (e.key === 'Escape') { if ($('settings').matches(':popover-open')) return; if (!wide.matches && !detail.hidden) close(); else clear(); } });

// ---------- Details ----------
const chunks = new Map();
const info = async i => { const n = Math.floor(i / CHUNK); if (!chunks.has(n)) chunks.set(n, fetch(`info-${String(n).padStart(2, '0')}.json`).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { chunks.delete(n); throw e; })); return (await chunks.get(n))[i % CHUNK]; };
const fromHash = () => { const m = location.hash.match(/^#k-([0-9a-f]{4,6})$/); return m ? String.fromCodePoint(parseInt(m[1], 16)) : null; };
let pushed = false;
function open(c) { if (fromHash() === c) return; if (wide.matches) { history.replaceState(null, '', '#k-' + c.codePointAt(0).toString(16)); show(); } else { pushed = true; location.hash = 'k-' + c.codePointAt(0).toString(16); } }
function close() { if (pushed) { pushed = false; history.back(); } else { history.replaceState(null, '', location.pathname); show(); } }
addEventListener('hashchange', show);
const guide = '<path class="guide" d="M54.5 0V109M0 54.5H109"/>';
async function show() {
  const c = fromHash(); current = c; for (const b of list.querySelectorAll('button')) b.setAttribute('aria-current', b.dataset.c === c);
  if (!c) { detail.hidden = true; detail.innerHTML = ''; return; }
  let k; try { const i = matches.find(m => m.c === c)?.i ?? await find(c); if (i < 0) throw 0; k = await info(i); } catch { if (current === c) { detail.hidden = false; detail.innerHTML = '<nav><button id="back">Back</button></nav><p>This kanji\'s details could not be loaded. Connect once so the app can finish saving its data.</p>'; $('back').onclick = close; } return; }
  if (current !== c) return;
  const q = encodeURIComponent(c), facts = [`${k.p.length} strokes`, k.j && `JLPT N${k.j}`, k.g && (k.g <= 6 ? `school grade ${k.g}` : k.g === 8 ? 'taught in secondary school' : 'used in names'), k.f && `number ${k.f} by newspaper use`].filter(Boolean);
  const reading = r => { const [a, b] = r.split('.'); return `<span>${esc(a)}${b ? `<small>${esc(b)}</small>` : ''}</span>`; };
  const common = k.w.some(w => w[3]);
  detail.innerHTML = `<nav><button id="back">Back</button><button id="copy">Copy ${esc(c)}</button></nav>
<div class="top"><button id="anim" aria-label="Play the stroke order again"></button><div><h2>${esc(k.m.slice(0, 6).join(', ') || 'No English meaning listed')}</h2><p class="facts">${facts.join(', ')}</p>
<p class="links"><a href="https://jisho.org/search/${q}%20%23kanji" target="_blank" rel="noopener">Jisho</a><a href="https://takoboto.jp/?q=${q}" target="_blank" rel="noopener">Takoboto</a></p></div></div>
<ol class="frames" aria-label="Stroke order, step by step">${k.p.map((_, n) => `<li><svg viewBox="0 0 109 109">${k.p.slice(0, n + 1).map((d, j) => `<path d="${d}"${j === n ? ' class="now"' : ''}/>`).join('')}</svg></li>`).join('')}</ol>
<dl>${k.on.length ? `<dt>On</dt><dd lang="ja">${k.on.map(reading).join('')}</dd>` : ''}${k.kun.length ? `<dt>Kun</dt><dd lang="ja">${k.kun.map(reading).join('')}</dd>` : ''}</dl>
<h3>${common ? 'Common words' : 'Words'}</h3>${k.w.length ? `<ul class="words">${k.w.map(w => `<li><a href="https://jisho.org/search/${encodeURIComponent(w[0])}" target="_blank" rel="noopener"><span lang="ja"><b>${esc(w[0]).replaceAll(c, `<mark>${c}</mark>`)}</b> ${esc(w[1])}</span>${common && !w[3] ? '<em> (less common)</em>' : ''}<p>${esc(w[2])}</p></a></li>`).join('')}</ul>` : '<p class="facts">No dictionary words use this kanji.</p>'}
<footer>Stroke order from <a href="https://kanjivg.tagaini.net">KanjiVG</a> by Ulrich Apel, CC BY-SA 3.0. Meanings, readings and words from <a href="https://www.edrdg.org/wiki/index.php/KANJIDIC_Project">KANJIDIC2</a> and <a href="https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project">JMdict</a>, property of the <a href="https://www.edrdg.org/">Electronic Dictionary Research and Development Group</a>, used under its <a href="https://www.edrdg.org/edrdg/licence.html">licence</a>. JLPT levels from <a href="https://www.tanos.co.uk/jlpt/">Jonathan Waller's lists</a>.</footer>`;
  detail.hidden = false; detail.scrollTop = 0; $('back').onclick = close;
  $('copy').onclick = e => navigator.clipboard.writeText(c).then(() => e.target.textContent = 'Copied', () => e.target.textContent = 'Copy failed');
  $('anim').onclick = () => play(k.p); play(k.p);
}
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
  let fresh = false, checked = performance.now(); const settle = () => setTimeout(() => { if (fresh && !strokes.length && !live && !fromHash()) location.reload(); }, 1000);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { fresh = true; settle(); } }); $('clear').addEventListener('click', settle);
  // A phone keeps a home-screen app running for days without loading it again, so look for updates each time it's opened.
  navigator.serviceWorker.register('sw.js').then(reg => {
    const look = () => { if (document.visibilityState !== 'visible') return; if (fresh && !live) { location.reload(); return; } if (performance.now() - checked > 30000) { checked = performance.now(); reg.update().catch(() => {}); } };
    document.addEventListener('visibilitychange', look); addEventListener('pageshow', look); addEventListener('online', look); navigator.storage?.persist?.();
  }).catch(() => {});
}

try { strokes = JSON.parse(sessionStorage.getItem('strokes')) || []; started = +sessionStorage.getItem('started'); } catch {}
recognise(); show();
}
