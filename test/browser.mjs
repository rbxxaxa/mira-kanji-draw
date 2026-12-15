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
  await c('Page.navigate', { url }); await sleep(1500); await shot('1-empty');
  for (let i = 0; i < 60 && (await ev('document.documentElement.dataset.offline')) !== 'ready'; i++) await sleep(500);
  check('saved for offline', (await ev('document.documentElement.dataset.offline')) === 'ready'); check('start screen is just the title', (await ev('document.getElementById("hint").innerText.trim()')) === 'Draw a kanji'); await shot('1-empty');
  const sample = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-nayamu.json'))).strokes;
  await draw(sample, [12, 15, 376]); let t = await tops(); check('rough 悩 comes first', t.startsWith('悩'), t); await shot('2-matches');
  await ev('document.getElementById("undo").click()'); await sleep(700); check('undo removes a stroke', JSON.parse(await ev('sessionStorage.getItem("strokes")')).length === 9, await tops());
  await ev('document.getElementById("clear").click()'); await sleep(300); check('clear empties the list', (await tops()) === '');
  const onna = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-onna.json')));
  await ev('document.querySelector("[name=mode][value=shape]").click()'); await draw(onna.strokes, onna.box); await sleep(900); t = await tops(); check('two-stroke 女 comes first by shape', t.startsWith('女'), t); await shot('6-shape');
  await ev('document.querySelector("[name=mode][value=strokes]").click()'); await sleep(900); console.log('     same drawing by strokes:', await tops()); await ev('document.getElementById("clear").click()');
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
