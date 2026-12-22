// Builds docs/kanji.json (what the recogniser needs), docs/info-NN.json (what the detail view needs) and docs/kana.json (the other
// characters that words are written with, for drawing in the dictionary).
// KANJI_SRC is the folder holding the source files listed in the README.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..');
const src = process.env.KANJI_SRC; if (!src) throw new Error('Set KANJI_SRC to the folder with the source files (see README).');
const out = path.join(root, 'docs');
const find = re => path.join(src, fs.readdirSync(src).find(f => re.test(f)));
const gz = re => zlib.gunzipSync(fs.readFileSync(find(re))).toString('utf8');

// ---------- KanjiVG ----------
function flatten(d) { // svg path -> dense polyline (absolute)
  const tok = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g); let i = 0, cmd = '', x = 0, y = 0, cx = 0, cy = 0, sx = 0, sy = 0; const pts = [];
  const n = () => parseFloat(tok[i++]);
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    const rel = cmd === cmd.toLowerCase(), ox = rel ? x : 0, oy = rel ? y : 0, c = cmd.toLowerCase();
    if (c === 'm' || c === 'l') { x = ox + n(); y = oy + n(); pts.push([x, y]); cx = x; cy = y; if (c === 'm') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; } }
    else if (c === 'h') { x = ox + n(); pts.push([x, y]); cx = x; cy = y; }
    else if (c === 'v') { y = oy + n(); pts.push([x, y]); cx = x; cy = y; }
    else if (c === 'z') { x = sx; y = sy; pts.push([x, y]); }
    else if (c === 'c' || c === 's') {
      let x1, y1; if (c === 'c') { x1 = ox + n(); y1 = oy + n(); } else { x1 = 2 * x - cx; y1 = 2 * y - cy; }
      const x2 = ox + n(), y2 = oy + n(), x3 = ox + n(), y3 = oy + n();
      for (let k = 1; k <= 12; k++) { const t = k / 12, u = 1 - t; pts.push([u*u*u*x + 3*u*u*t*x1 + 3*u*t*t*x2 + t*t*t*x3, u*u*u*y + 3*u*u*t*y1 + 3*u*t*t*y2 + t*t*t*y3]); }
      cx = x2; cy = y2; x = x3; y = y3;
    } else throw new Error('path command ' + cmd + ' in ' + d);
  }
  return pts;
}
function simplify(p, tol) { // Douglas-Peucker
  if (p.length < 3) return p;
  const [a, b] = [p[0], p[p.length - 1]]; const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); let m = 0, at = 0;
  for (let i = 1; i < p.length - 1; i++) { const e = L < 1e-6 ? Math.hypot(p[i][0] - a[0], p[i][1] - a[1]) : Math.abs(dx * (p[i][1] - a[1]) - dy * (p[i][0] - a[0])) / L; if (e > m) { m = e; at = i; } }
  return m <= tol ? [a, b] : [...simplify(p.slice(0, at + 1), tol).slice(0, -1), ...simplify(p.slice(at), tol)];
}
const enc = v => String.fromCharCode(35 + Math.max(0, Math.min(90, Math.round(v * 90 / 109)))); // '#'..'}'
const kvg = new Map(), others = new Map(); // others: every other character KanjiVG has
for (const m of gz(/^kanjivg.*xml\.gz$/).matchAll(/<kanji id="kvg:kanji_([0-9a-f]+)">([\s\S]*?)<\/kanji>/g)) {
  const ch = String.fromCodePoint(parseInt(m[1], 16));
  (/\p{Script=Han}/u.test(ch) && ch !== '〇' ? kvg : others).set(ch, [...m[2].matchAll(/<path[^>]* d="([^"]+)"/g)].map(p => p[1]));
}

// ---------- KANJIDIC2 + newer JLPT levels ----------
const dic = new Map(JSON.parse(execFileSync('tar', ['xzOf', path.basename(find(/^kanjidic2-en/))], { cwd: src, maxBuffer: 1 << 28 })).characters.map(c => [c.literal, c]));
const jlpt = JSON.parse(fs.readFileSync(path.join(src, 'kanji-data.json'), 'utf8'));

// ---------- JMdict ----------
const words = new Map(), used = new Map(); // used: how many words each character is written with
const unx = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tags = (s, t) => [...s.matchAll(new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`, 'g'))].map(x => unx(x[1]));
const priScore = p => { let s = 0; for (const t of p) { if (t.startsWith('nf')) s += 50 - +t.slice(2); else s += { ichi1: 30, news1: 8, spec1: 20, gai1: 10 }[t] ?? 2; } return s; };
for (const m of gz(/^JMdict_e\.gz$/).matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
  const e = m[1]; for (const w of [...tags(e, 'keb'), ...tags(e, 'reb')]) for (const c of new Set(w)) used.set(c, (used.get(c) ?? 0) + 1);
  if (!e.includes('<keb>')) continue;
  const kebs = [...e.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map(k => ({ t: tags(k[1], 'keb')[0], inf: tags(k[1], 'ke_inf').join(), pri: tags(k[1], 'ke_pri') })).filter(k => !/rK|sK|oK|iK/.test(k.inf));
  const rebs = [...e.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)].map(r => ({ t: tags(r[1], 'reb')[0], no: r[1].includes('<re_nokanji'), restr: tags(r[1], 're_restr'), inf: tags(r[1], 're_inf').join(), pri: tags(r[1], 're_pri') })).filter(r => !r.no && !/sk|ok|ik|rk/.test(r.inf));
  if (!kebs.length || !rebs.length) continue;
  const s0 = e.match(/<sense>([\s\S]*?)<\/sense>/)[1]; const misc = tags(s0, 'misc').join();
  const gloss = tags(s0, 'gloss').slice(0, 3).join('; ');
  const seen = new Set();
  kebs.forEach((k, ki) => {
    const r = rebs.filter(r => !r.restr.length || r.restr.includes(k.t)).sort((a, b) => priScore(b.pri) - priScore(a.pri))[0]; if (!r) return;
    let sc = priScore(k.pri); const common = k.pri.some(p => /1$/.test(p) || /^nf/.test(p));
    if (/&uk;/.test(misc)) sc *= .4; if (/arch|obs|rare|vulg|X;|derog/.test(misc)) sc -= 25; sc -= ki * 2 + Math.max(0, k.t.length - 3) * 2;
    for (const c of new Set(k.t)) if (kvg.has(c) && !seen.has(c)) { seen.add(c); if (!words.has(c)) words.set(c, []); words.get(c).push([sc, common, k.t, r.t, gloss]); }
  });
}

// ---------- Write ----------
const rank = c => dic.get(c)?.misc.frequency ?? (dic.get(c)?.misc.grade ? 2600 : words.get(c)?.some(w => w[1]) ? 3200 : 5000);
const chars = [...kvg.keys()].filter(c => dic.has(c)).sort((a, b) => rank(a) - rank(b) || a.codePointAt(0) - b.codePointAt(0));
const CH = 200; fs.mkdirSync(out, { recursive: true });
const idx = [], info = [], drawn = paths => paths.map(p => simplify(flatten(p), .9).map(q => enc(q[0]) + enc(q[1])).join('')).join(' ');
chars.forEach((c, i) => {
  const d = dic.get(c), g = d.readingMeaning?.groups ?? [];
  const rd = t => g.flatMap(x => x.readings.filter(r => r.type === t).map(r => r.value));
  const on = rd('ja_on'), kun = rd('ja_kun'), mean = g.flatMap(x => x.meanings.filter(x => x.lang === 'en').map(x => x.value));
  const ws = (words.get(c) ?? []).sort((a, b) => b[0] - a[0]); const com = ws.filter(w => w[1]).slice(0, 12); const rest = com.length < 4 ? ws.filter(w => !w[1]).slice(0, 6 - com.length) : [];
  idx.push([c, drawn(kvg.get(c)), mean.slice(0, 3).join(', '), [on[0], kun[0]].filter(Boolean).join('、'), rank(c)]);
  (info[Math.floor(i / CH)] ??= []).push({ c, on, kun, m: mean, g: d.misc.grade ?? 0, j: jlpt[c]?.jlpt_new ?? 0, f: d.misc.frequency ?? 0, p: kvg.get(c).map(p => p.replace(/\s+/g, ' ').replace(/-?\d*\.\d+/g, v => { const r = (+(+v).toFixed(1)); return (/^-/.test(v) && !(r < 0) ? ' ' : '') + r; })), w: [...com, ...rest].map(w => [w[2], w[3], w[4], w[1] ? 1 : 0]) });
});
// Kana, 々 and the like: every letter that words use and that isn't in the kanji list, most used first. Like kanji.json, without meanings.
const kana = [...others, ...kvg].filter(([c]) => /\p{L}/u.test(c) && used.has(c) && !dic.has(c)).sort((a, b) => used.get(b[0]) - used.get(a[0])).map(([c, paths], i) => [c, drawn(paths), '', '', i + 1]);
const lines = a => '[\n' + a.map(x => JSON.stringify(x)).join(',\n') + '\n]\n';
fs.writeFileSync(path.join(out, 'kanji.json'), lines(idx)); fs.writeFileSync(path.join(out, 'kana.json'), lines(kana));
info.forEach((a, i) => fs.writeFileSync(path.join(out, `info-${String(i).padStart(2, '0')}.json`), lines(a)));
const size = f => { const b = fs.readFileSync(path.join(out, f)); return [b.length, zlib.gzipSync(b).length]; };
console.log(chars.length, 'kanji;', chars.filter(c => !(words.get(c) ?? []).length).length, 'without words; not in KANJIDIC:', [...kvg.keys()].filter(c => !dic.has(c)).join(''));
console.log('kanji.json', size('kanji.json')); console.log('kana.json', size('kana.json'), kana.length, kana.map(k => k[0]).join('')); console.log('info', info.length, 'files', info.map((_, i) => size(`info-${String(i).padStart(2, '0')}.json`)[0]).reduce((a, b) => a + b), 'max', Math.max(...info.map((_, i) => size(`info-${String(i).padStart(2, '0')}.json`)[0])));
