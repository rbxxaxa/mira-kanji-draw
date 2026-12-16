// End-to-end check in headless Chrome at iPhone size, including offline use. node test/browser.mjs <url> <screenshot folder>
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const url = process.argv[2] || 'http://localhost:8912/', shots = process.argv[3]; const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kanji-draw-'));
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const ws = new WebSocket(await new Promise(r => { let s = ''; chrome.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) r(m[0]); }); })); await new Promise(r => ws.onopen = r);
let id = 0; const wait = new Map(), logs = []; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') logs.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); else if (d.method === 'Runtime.consoleAPICalled' || d.method === 'Log.entryAdded') logs.push(JSON.stringify(d.params.entry?.text ?? d.params.args?.map(a => a.value))); };
const send = (method, params = {}, sessionId) => new Promise(r => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params, sessionId })); });
const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' }); const { result: { sessionId: S } } = await send('Target.attachToTarget', { targetId, flatten: true });
const c = (m, p) => send(m, p, S), sleep = ms => new Promise(r => setTimeout(r, ms));
const ev = async e => { const r = await c('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception.description); return r.result.result.value; };
const shot = async n => { if (shots) fs.writeFileSync(path.join(shots, n + '.png'), Buffer.from((await c('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); };
const size = (w, h, mobile = true) => c('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile });
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, x); };
const draw = async (strokes, box) => { const r = JSON.parse(await ev('JSON.stringify(document.getElementById("pad").getBoundingClientRect())')); const [x0, y0, w] = box; const P = (x, y) => ({ x: r.left + (x - x0) / w * r.width, y: r.top + (y - y0) / w * r.height });
  for (const s of strokes) { await c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [P(s[0], s[1])] }); for (let i = 2; i < s.length; i += 2) for (let u = 1; u <= 4; u++) await c('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [P(s[i - 2] + (s[i] - s[i - 2]) * u / 4, s[i - 1] + (s[i + 1] - s[i - 1]) * u / 4)] }); await c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); } await sleep(900); };
const tops = () => ev('[...document.querySelectorAll("#list b")].slice(0,8).map(b=>b.textContent).join("")');
try {
  await c('Page.enable'); await c('Runtime.enable'); await c('Log.enable'); await c('Network.enable'); await c('Emulation.setTouchEmulationEnabled', { enabled: true }); await size(390, 844);
  await c('Page.addScriptToEvaluateOnNewDocument', { source: 'window.shares = []; window.Worker = class extends Worker { constructor(...a) { super(...a); this.addEventListener("message", e => { if (e.data.done) shares.push(e.data.redrawn); }); } };' });
  await c('Page.navigate', { url }); await sleep(1500); await shot('1-empty');
  for (let i = 0; i < 60 && (await ev('document.documentElement.dataset.offline')) !== 'ready'; i++) await sleep(500);
  check('saved for offline', (await ev('document.documentElement.dataset.offline')) === 'ready'); check('start screen is just the title', (await ev('document.getElementById("hint").innerText.trim()')) === 'draw a kanji'); await shot('1-empty');
  const version = await ev('document.getElementById("version").textContent'); check('shows its commit, with a link to it', /^([0-9a-f]{7}|uncommitted)$/.test(version) && (await ev('document.getElementById("version").href')).endsWith('/commit/' + version), version);
  const first = ev(`new Promise(r => { let t0; document.getElementById('pad').addEventListener('pointerup', () => t0 = performance.now(), { capture: true, once: true }); let n = 0; new MutationObserver((_, o) => { if (++n === 2) { o.disconnect(); r(Math.round(performance.now() - t0)); } }).observe(document.getElementById('list'), { childList: true }); })`);
  const sample = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-nayamu.json'))).strokes;
  await draw(sample.slice(0, 1), [12, 15, 376]); console.log('     final list after the very first stroke:', await first, 'ms'); await draw(sample.slice(1), [12, 15, 376]); let t = await tops(); check('rough 悩 comes first', t.startsWith('悩'), t); await shot('2-matches');
  await ev('document.getElementById("undo").click()'); await sleep(700); check('undo removes a stroke', JSON.parse(await ev('sessionStorage.getItem("strokes")')).length === 9, await tops());
  await ev('document.getElementById("clear").click()'); await sleep(300); check('clear empties the list', (await tops()) === '');
  const onna = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-onna.json')));
  await ev('document.querySelector("[name=mode][value=shape]").click()'); await draw(onna.strokes, onna.box); await sleep(900); t = await tops(); check('two-stroke 女 comes first by shape', t.startsWith('女'), t); await shot('6-shape');
  // The deeper search must not hold up the page: frames keep coming, the quick list shows first, and nothing moves under a finger.
  await ev(`window.seen = []; window.gap = 0; new MutationObserver(() => seen.push([performance.now(), [...document.querySelectorAll('#list b')].map(b => b.textContent).join('')])).observe(document.getElementById('list'), { childList: true }); { let last = performance.now(); const tick = () => { const n = performance.now(); gap = Math.max(gap, n - last); last = n; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }`);
  const redo = `document.querySelector('[name=mode][value=strokes]').click(); await new Promise(r => setTimeout(r, 1500)); seen.length = 0; gap = 0; const t0 = performance.now(); document.querySelector('[name=mode][value=shape]').click();`;
  const timing = JSON.parse(await ev(`(async () => { ${redo} await new Promise(r => setTimeout(r, 1500)); return JSON.stringify([seen.length, Math.round(seen[0][0] - t0), Math.round(seen.at(-1)[0] - t0), Math.round(gap)]); })()`));
  check('quick list first, then the deeper one, with no frozen frames', timing[0] === 2 && timing[3] < 60, `lists ${timing[0]}, shown after ${timing[1]} and ${timing[2]} ms, longest gap between frames ${timing[3]} ms`);
  const hold = JSON.parse(await ev(`(async () => { ${redo} while (!seen.length) await new Promise(r => setTimeout(r)); const b = document.querySelector('#list button'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise(r => setTimeout(r, 1200)); const during = seen.length; dispatchEvent(new PointerEvent('pointerup')); await new Promise(r => setTimeout(r, 100)); return JSON.stringify([during, seen.length]); })()`));
  check('the list waits while a finger is on it', hold[0] === 1 && hold[1] === 2, hold.join());
  const quickly = JSON.parse(await ev(`(async () => { ${redo} for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r, 60)); document.querySelector('[name=mode][value=' + (i % 2 ? 'shape' : 'order') + ']').click(); } const t1 = performance.now(); await new Promise(r => setTimeout(r, 1500)); return JSON.stringify([seen.length, Math.round(seen.filter(s => s[0] > t1)[0][0] - t1)]); })()`));
  check('a newer drawing cuts the search short', quickly[1] < 400, `first list ${quickly[1]} ms after the last change`);
  const times = []; await ev(`document.getElementById('pad').addEventListener('pointerup', () => { seen.length = 0; window.lifted = performance.now(); }, true);`);
  for (const m of ['strokes', 'order', 'shape']) { await ev(`document.getElementById('clear').click(); document.querySelector('[name=mode][value=${m}]').click(); shares.length = 0`); const all = [];
    for (const f of ['nayamu', 'takara', 'kinoko', 'onna']) { const s = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `sample-${f}.json`))); for (const one of s.strokes) { await draw([one], s.box ?? [12, 15, 376]); all.push(await ev('seen.length === 2 ? seen[1][0] - lifted : 1e9')); } await ev('document.getElementById("clear").click()'); }
    all.sort((a, b) => a - b); times.push(all.at(-1)); console.log('     final list after a stroke,', m + ':', 'middle', Math.round(all[all.length >> 1]), 'ms, slowest', Math.round(all.at(-1)), 'ms, of', all.length, '| share of the kanji redrawn in time: lowest', (await ev('Math.min(...shares)')).toFixed(2), 'average', (await ev('shares.reduce((a, b) => a + b) / shares.length')).toFixed(2)); }
  check('the final list is there within 200 ms of every stroke', Math.max(...times) <= 200);
  await ev('document.getElementById("clear").click()'); const kinoko = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-kinoko.json')));
  await draw(kinoko.strokes, kinoko.box); await sleep(900); t = await tops(); check('苜 comes first and 茸 is in the top 8 by shape', t.startsWith('苜') && t.slice(0, 8).includes('茸'), t); await shot('8-kinoko');
  await ev('document.getElementById("clear").click()'); const takara = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-takara.json')));
  await draw(takara.strokes, takara.box); await sleep(900); t = await tops(); check('宝 comes first by shape', t.startsWith('宝'), t); await shot('7-takara');
  await ev('document.querySelector("[name=mode][value=strokes]").click()'); await sleep(900); t = await tops(); check('宝 comes first by strokes', t.startsWith('宝'), t);
  await ev('document.getElementById("clear").click()'); await draw(onna.strokes, onna.box);
  await ev('document.querySelector("[name=mode][value=strokes]").click()'); await sleep(900); console.log('     two-stroke 女 by strokes:', await tops()); await ev('document.getElementById("clear").click()');
  const one = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-line.json'))), firsts = [];
  for (const m of ['shape', 'order', 'strokes']) { await ev(`document.querySelector('[name=mode][value=${m}]').click()`); for (const s of [one.strokes, [[300, 100, 170, 360]], [[80, 230, 390, 215]]]) { await draw(s, one.box); t = await tops(); firsts.push(m === 'shape' && s[0][2] === 170 && t[1] === '丿' ? '丿' : t[0]); await ev('document.getElementById("clear").click()'); } }
  check('single lines find 丨, 丿 and 一 in every mode (丿 may come second by shape)', firsts.join('') === '丨丿一'.repeat(3), firsts.join(''));
  const ha = [];
  for (const m of ['shape', 'order', 'strokes']) { await ev(`document.querySelector('[name=mode][value=${m}]').click()`); for (const f of ['ha', 'ha2']) { const s = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, `sample-${f}.json`))); await draw(s.strokes, s.box); await sleep(300); ha.push((await tops())[0]); if (f === 'ha2') await shot('9-ha2-' + m); await ev('document.getElementById("clear").click()'); } }
  check('派 comes first in every mode, handwritten and as in print', ha.join('') === '派'.repeat(6), ha.join(''));
  await c('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); await c('Page.navigate', { url }); await sleep(2500);
  check('opens offline', (await ev('document.title')) === 'Kanji Draw' && (await ev('!!document.getElementById("pad")')));
  await draw(sample, [12, 15, 376]); t = await tops(); check('recognises offline', t.startsWith('悩'), t);
  await ev('document.querySelector("#list button").click()'); await sleep(1500); await shot('3-detail-playing'); await sleep(7000); await shot('4-detail');
  check('details offline', /trouble/.test(await ev('document.getElementById("detail").innerText')) && (await ev('document.querySelectorAll("#anim .now").length')) === 0);
  check('diagram numbers every stroke', await ev('[...document.querySelectorAll("#anim text")].map(t=>t.textContent).join()===[1,2,3,4,5,6,7,8,9,10].join()'));
  check('links', true, await ev('[...document.querySelectorAll(".links a")].map(a=>decodeURI(a.href)).join("  ")'));
  await ev('history.back()'); await sleep(500); check('back returns to the drawing', await ev('document.getElementById("detail").hidden && document.querySelectorAll("#list li").length > 0'));
  const pinch = async (x, y, dx) => { const P = d => [{ x: x - d, y, id: 1 }, { x: x + d, y, id: 2 }]; await c('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: P(20) }); for (let d = 20; d <= dx; d += 10) { await c('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: P(d) }); await sleep(16); } await c('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(300); };
  await pinch(195, 200, 150); await pinch(195, 600, 150); check('pinching does not zoom', Math.abs(await ev('visualViewport.scale') - 1) < .01, await ev('visualViewport.scale'));
  await sleep(1200); await ev('document.getElementById("results").scrollTop = 0'); const finger = (type, y) => c('Input.dispatchTouchEvent', { type, touchPoints: y ? [{ x: 195, y }] : [] });
  await finger('touchStart', 330); for (let y = 320; y >= 130; y -= 10) { await finger('touchMove', y); await sleep(16); } await finger('touchEnd'); await sleep(500);
  const list = await ev('(r => [r.scrollTop, r.clientHeight, r.scrollHeight].join())(document.getElementById("results"))'); check('the list still scrolls', +list.split(',')[0] > 50, list);
  for (const [w, h] of [[320, 568], [375, 667], [430, 932], [844, 390], [1280, 800]]) { await size(w, h, w < 860); await sleep(500); const o = await ev('[document.documentElement.scrollWidth<=innerWidth, document.documentElement.scrollHeight<=innerHeight+1, document.getElementById("results").clientHeight, document.getElementById("pad").clientWidth].join()'); check(`fits ${w}x${h}`, o.startsWith('true,true'), o); await shot(`size-${w}x${h}`); }
  await ev('document.querySelector("#list button").click()'); await sleep(8500); await shot('5-desktop');
  check('no script errors', !logs.length, logs.join('\n'));
} finally { await send('Browser.close'); await sleep(500); try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} }
process.exit(bad ? 1 : 0);
