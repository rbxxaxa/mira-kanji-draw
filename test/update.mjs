// Does the installed app update itself? Serves an older version, then today's docs/, to headless Chrome. node test/update.mjs [older commit]
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto';
import http from 'node:http'; import { execSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), prof = fs.mkdtempSync(path.join(os.tmpdir(), 'kanji-draw-')), old = path.join(prof, 'old'), next = path.join(prof, 'next'), shots = null;
// The older version comes from git. "next" is today's build with one small change, to stand for the version after this one.
fs.mkdirSync(old); execSync(`git archive ${process.argv[2] || '5adf255'} docs | tar -x -C "${old.replaceAll('\\', '/')}" --force-local`, { cwd: root, shell: 'C:/Program Files/Git/bin/bash.exe' });
fs.cpSync(path.join(root, 'docs'), next, { recursive: true }); { const css = path.join(next, 'style.css'), was = createHash('sha256').update(fs.readFileSync(css)).digest('hex'); fs.appendFileSync(css, '/* next */'); const sw = path.join(next, 'sw.js'); fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(was, createHash('sha256').update(fs.readFileSync(css)).digest('hex')).replace(/VERSION = '\w+'/, "VERSION = 'next'")); }
let dir = path.join(old, 'docs'), bytes = 0, asked = [], broken = null; const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', webmanifest: 'application/manifest+json' };
const server = http.createServer((q, r) => { const f = new URL(q.url, 'http://x').pathname.slice(1) || 'index.html', p = path.join(dir, f); if (f === broken || !fs.existsSync(p)) { r.writeHead(503).end(); return; } const d = fs.readFileSync(p); bytes += d.length; asked.push(f); r.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'text/plain', 'cache-control': 'max-age=600' }).end(d); });
await new Promise(r => server.listen(8913, '127.0.0.1', r)); const url = 'http://localhost:8913/';
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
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
  await c('Page.enable'); await c('Runtime.enable'); await c('Emulation.setTouchEmulationEnabled', { enabled: true }); await size(390, 844);
  const version = () => ev('caches.keys().then(k => k.join())'), served = d => 'kanji-draw-' + fs.readFileSync(path.join(d, 'sw.js'), 'utf8').match(/VERSION = '(\w+)'/)[1], today = path.join(root, 'docs');
  const until = async (f, s = 20) => { for (let i = 0; i < s * 5; i++) { if (await f().catch(() => false)) return true; await sleep(200); } return false; }, kb = () => Math.round(bytes / 1024) + ' kB in ' + asked.length + ' files';
  const reopen = `performance.now = (now => () => now() + 60000)(performance.now.bind(performance)); document.dispatchEvent(new Event('visibilitychange'))`; // what a phone does when the app comes back: no page load
  const ha = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'sample-ha.json')));
  await c('Page.navigate', { url }); await until(() => ev('document.documentElement.dataset.offline === "ready"')); await ev('document.querySelector("[name=mode][value=shape]")?.click()'); await draw(ha.strokes, ha.box); console.log('     older version:', await tops());

  dir = today; bytes = 0; asked = []; broken = 'helper.js'; await c('Page.navigate', { url: url + '?1' }); await sleep(3000); check('a download that breaks off leaves the older version working', !(await version()).split(',').every(v => v === served(today)) && (await tops()).length > 4, kb());
  broken = null; bytes = 0; asked = []; await c('Page.navigate', { url: url + '?2' }); check('the next opening finishes it', await until(async () => (await version()) === served(today)), kb() + ' ' + asked.join(' ')); await sleep(500);
  await c('Page.navigate', { url: url + '?3' }); await sleep(1500); check('then 派 comes first', (await tops()).startsWith('派'), await tops());

  dir = next; bytes = 0; asked = []; await ev('window.before = 1'); await ev(reopen); check('an app that was only in the background finds the update', await until(async () => (await version()) === 'kanji-draw-next'), kb() + ' ' + asked.join(' '));
  await sleep(2500); check('it does not reload under a drawing', (await ev('window.before')) === 1); await ev('document.dispatchEvent(new Event("visibilitychange"))').catch(() => {}); await sleep(2000);
  check('the next time it is opened it shows the update and keeps the drawing', (await ev('window.before')) !== 1 && (await tops()).startsWith('派'), await tops());
  dir = today; await ev('window.before = 1; document.getElementById("clear").click()'); await ev(reopen); check('with an empty pad it shows the update at once', await until(async () => (await ev('window.before')) !== 1)); check('no script errors', !logs.filter(l => !/503|Failed to load/.test(l)).length, logs.join('\n').slice(0, 400));
} catch (e) { bad++; console.log('FAIL', e); } finally { chrome.kill(); server.close(); }
process.exit(bad ? 1 : 0);
