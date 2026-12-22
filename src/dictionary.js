// Finds words in the whole of JMdict (docs/words-NN.bin, made by tools/build-words.mjs), without an index: every search reads through
// all the words, which takes a few hundredths of a second.
// Each part has three blocks, split by \f, with one line per word in each, most common words first:
//   forms    |経済|c|經濟|r/|けいざい|c   every way to write it, a slash, every way to read it. c and r stand for flags (see FLAG and ONLY)
//   glosses  |economy|economics|<tab>|finance|(one's) finances|   the meanings, a tab between them
//   notes    n<tab>information<tab>only for<tab>see also<tab>opposite<tab>from   for each meaning, \v between them, no empty ends
// The bars around everything turn "is", "starts with" and "ends with" into plain searches for |x|, |x and x|.
const Dictionary = (() => {
  const BAR = 124, FLAG = 0xE000, ONLY = 0xE100, END = 0xE200; // after a form: its flags, then the numbers of the kanji forms a reading belongs to
  // Writings that count as the same in a search: hiragana and katakana, small and large kana, wide and plain letters, capitals.
  const SAME = Uint16Array.from({ length: 65536 }, (_, c) => c), VOWEL = new Uint16Array(65536);
  for (let c = 0xFF01; c < 0xFF5F; c++) SAME[c] = c - 0xFEE0; SAME[0x3000] = 32; for (let c = 65; c < 91; c++) SAME[c] = SAME[c + 0xFEE0] = c + 32;
  for (let c = 0x3041; c < 0x3097; c++) SAME[c + 96] = c; SAME[0x30FD] = 0x309D; SAME[0x30FE] = 0x309E;
  for (const [a, b] of ['ぁあ', 'ぃい', 'ぅう', 'ぇえ', 'ぉお', 'っつ', 'ゃや', 'ゅゆ', 'ょよ', 'ゎわ', 'ゕか', 'ゖけ', 'ぢじ', 'づず']) { const [x, y] = [a.charCodeAt(0), b.charCodeAt(0)]; SAME[x] = SAME[x + 96] = y; }
  for (const row of ['あかがさざただなはばぱまやらわ', 'いきぎしじちにひびぴみり', 'うくぐすずつぬふぶぷむゆるゔ', 'えけげせぜてでねへべぺめれ', 'おこごそぞとどのほぼぽもよろを']) for (const c of row) VOWEL[c.charCodeAt(0)] = row.charCodeAt(0);
  function fold(s) { // as long as s itself. ー turns into the vowel it stands for
    const o = new Uint16Array(s.length); let out = ''; for (let i = 0, last = 0; i < s.length; i++) { const c = s.charCodeAt(i); last = o[i] = c === 0x30FC ? VOWEL[last] || c : SAME[c]; }
    for (let i = 0; i < o.length; i += 32768) out += String.fromCharCode.apply(null, o.subarray(i, i + 32768)); return out;
  }

  // Romaji to hiragana, or '' if it isn't all romaji.
  const KANA = { a: 'あ', i: 'い', u: 'う', e: 'え', o: 'お', n: 'ん', "n'": 'ん', '-': 'ー' }, rows = { k: 'かきくけこ', s: 'さしすせそ', t: 'たちつてと', n: 'なにぬねの', h: 'はひふへほ', m: 'まみむめも', y: 'や ゆ よ', r: 'らりるれろ', w: 'わゐ ゑを', g: 'がぎぐげご', z: 'ざじずぜぞ', d: 'だぢづでど', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ' };
  for (const r in rows) [...rows[r]].forEach((k, i) => { if (k !== ' ') KANA[r + 'aiueo'[i]] = k; });
  const small = (r, k, list = 'aiueo') => { for (const v of list) KANA[r + v] = k + { a: 'ゃ', i: 'ぃ', u: 'ゅ', e: 'ぇ', o: 'ょ' }[v]; }, tiny = (r, k, list = 'aieo') => { for (const v of list) KANA[r + v] = k + { a: 'ぁ', i: 'ぃ', u: 'ぅ', e: 'ぇ', o: 'ぉ' }[v]; };
  for (const r of 'kgnhbpmr') small(r + 'y', KANA[r + 'i']); for (const [r, k] of [['sh', 'し'], ['sy', 'し'], ['ch', 'ち'], ['ty', 'ち'], ['cy', 'ち'], ['j', 'じ'], ['jy', 'じ'], ['zy', 'じ'], ['dy', 'ぢ']]) small(r, k);
  for (const [r, k] of [['f', 'ふ'], ['v', 'ゔ'], ['ts', 'つ'], ['q', 'く']]) tiny(r, k); Object.assign(KANA, { shi: 'し', chi: 'ち', ji: 'じ', tsu: 'つ', fu: 'ふ', vu: 'ゔ', wi: 'うぃ', we: 'うぇ', ye: 'いぇ', thi: 'てぃ', dhi: 'でぃ', la: 'ら', li: 'り', lu: 'る', le: 'れ', lo: 'ろ' });
  function kana(s) {
    s = s.toLowerCase().replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu').replace(/[ēê]/g, 'ee').replace(/[ōô]/g, 'ou').replace(/’/g, "'").replace(/ /g, ''); let out = '';
    for (let i = 0; i < s.length;) {
      if (s[i] === s[i + 1] && /[^aiueon'-]/.test(s[i]) || s.startsWith('tch', i)) { out += 'っ'; i++; continue; }
      if (s.startsWith('nn', i) && !/[aiueoy]/.test(s[i + 2] ?? '')) { out += 'ん'; i += 2; continue; }
      if (s[i] === 'm' && /[bpm]/.test(s[i + 1] ?? '')) { out += 'ん'; i++; continue; } // shimbun
      const n = [4, 3, 2, 1].find(n => i + n <= s.length && KANA[s.slice(i, i + n)]); if (!n) return ''; out += KANA[s.slice(i, i + n)]; i += n;
    }
    return out;
  }

  const lines = s => { const at = [0]; for (let i = -1; (i = s.indexOf('\n', i + 1)) >= 0;) at.push(i + 1); at.push(s.length + 1); return Int32Array.from(at); };
  const plain = s => s.replace(/[|/\s\uE000-\uE2FF]+/g, ' ').trim();
  return class {
    // parts: the text of each words-NN.bin, unpacked, in order. flags: the list from tags.json.
    constructor(parts, flags) {
      const blocks = parts.map(p => p.split('\f')); [this.forms, this.glosses, this.notes] = [0, 1, 2].map(k => blocks.map(b => b[k]).join('\n'));
      this.formAt = lines(this.forms); this.glossAt = lines(this.glosses); this.noteAt = lines(this.notes); this.size = this.formAt.length - 1; this.flags = flags;
      this.folded = fold(this.forms); this.lower = this.glosses.toLowerCase(); if (this.lower.length !== this.glosses.length) throw new Error('glosses changed length');
      let n = 0; while (n < this.size && this.forms.slice(this.formAt[n], this.formAt[n + 1]).includes(String.fromCharCode(FLAG))) n++; this.common = n; // how many words are common ones
    }
    // Calls f(word number, place) for every place where text comes up in s.
    each(s, at, text, f) { let w = 0; for (let i = -1; (i = s.indexOf(text, i + 1)) >= 0;) { while (at[w + 1] <= i) w++; if (f(w, i) === false) return; } }
    // 0 to 1: how far down the list of the most common words a word is.
    depth(w) { return w < this.common ? .5 * w / this.common : .75 + .25 * (w - this.common) / (this.size - this.common); }

    // The words that are, start with, end with and contain one of these texts: a map from text to four lists of [word, place, ...].
    // With a * in it, a text is a pattern for the whole word, and all the words that fit are in the first list.
    japanese(texts) {
      const F = this.folded, found = new Map(texts.map(t => [t, [[], [], [], []]]));
      for (const text of texts) {
        const all = found.get(text); if (text.includes('*')) { all[0] = this.pattern(text); continue; } let word = -1, kind = 9, place = 0; const done = () => { if (word >= 0) all[kind].push(word, place); };
        this.each(F, this.formAt, text, (w, i) => { if (w !== word) { done(); word = w; kind = 9; } const k = (F.charCodeAt(i - 1) === BAR ? 0 : 2) + (F.charCodeAt(i + text.length) === BAR ? 0 : 1), at = [0, 1, 2, 3][k]; if (at < kind) { kind = at; place = i; } }); done();
        // Common words that are written this way come first, then words that are usually written or read this way, then those that only can be.
        const is = all[0], best = [], main = [], rest = []; for (let k = 0; k < is.length; k += 2) { const [w, i] = [is[k], is[k + 1]]; (!this.usual(w, i) ? rest : w < this.common && this.written(w, i) ? best : main).push(w, i); } all[0] = [...best, ...main, ...rest];
      }
      return found;
    }
    pattern(text) { // for 間* 間 itself first. Spellings that are only there to be found by mistake don't count
      const F = this.folded, parts = text.split('*'), own = parts.filter(Boolean).length === 1 && text.length - parts.length + 1, hidden = String.fromCharCode(FLAG + this.flags.indexOf('hidden')), flagged = i => { for (; this.forms.charCodeAt(i) >= FLAG; i++) if (this.forms[i] === hidden) return true; return false; }, key = parts.map(t => t.replace(/^ー/, '')).reduce((a, b) => b.length > a.length ? b : a), long = !key && text.includes('ー'), is = [], out = []; let word = -1, end = -1;
      if (!key && !long) { for (let w = 0; w < this.size; w++) out.push(w, this.formAt[w] + 1); return out; }
      this.each(long ? this.forms : F, this.formAt, key || 'ー', (w, i) => { if (w === word || i < end) return; const from = F.lastIndexOf('|', i) + 1; end = F.indexOf('|', i); if (this.fit(parts, from, end) && !flagged(end + 1)) { word = w; (end - from === own ? is : out).push(w, from); } }); return [...is, ...out];
    }
    // Where the parts between the stars are in the form from one place to another, or null if it doesn't fit. A ー right after a star has
    // no vowel to stand for, so it has to be a ー there too.
    fit(parts, from, to) {
      const F = this.folded, at = (t, p) => p + t.length <= to && (t[0] === 'ー' ? this.forms[p] === 'ー' && F.startsWith(t.slice(1), p + 1) : F.startsWith(t, p)), out = []; let p = from;
      for (let k = 0; k < parts.length; k++) { const t = parts[k]; if (k === parts.length - 1) { if (to - t.length < p) return null; p = to - t.length; } else if (k) while (p + t.length <= to && !at(t, p)) p++; if (!at(t, p)) return null; if (t) out.push([p, p + t.length]); p += t.length; }
      return out;
    }
    written(w, i) { // a kanji form, or a reading of a word that has no ordinary kanji form or is usually written in kana
      const s = this.formAt[w], n = this.noteAt[w]; return i < this.forms.indexOf('/', s) || /^[^\t\v\n]*\buk\b/.test(this.notes.slice(n, this.noteAt[w + 1])) || !this.face(w).reading;
    }
    usual(w, i) { const s = this.formAt[w], f = this.forms, end = f.indexOf('|', i) + 1; return f.charCodeAt(end) === FLAG || i === s + 1 || f[i - 2] === '/'; } // a common form, or the first one

    // The words with text in one of their meanings, best first.
    english(text) {
      const L = this.lower, q = text.toLowerCase().replace(/\s+/g, ' ').trim(), core = s => (s.includes('(') ? s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim() : s).replace(/^(to|a|an|the) (?=.)/, ''), word = /[\p{L}\p{N}]/u, own = core(q), verb = q.startsWith('to '), best = new Map();
      // A * stands for any letters inside a word.
      const parts = own.split('*'), star = parts.length > 1, key = parts.map(t => t.trim()).reduce((a, b) => b.length > a.length ? b : a), like = star && new RegExp(`(?<![\\p{L}\\p{N}])${parts.map(t => t.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&')).join("[\\p{L}\\p{N}'-]*")}(?![\\p{L}\\p{N}])`, 'u');
      if (!key) return []; let end = -1;
      this.each(L, this.glossAt, key, (w, i) => {
        if (star ? i < end : word.test(L[i - 1])) return; const from = L.lastIndexOf('|', i) + 1, to = end = L.indexOf('|', i), g = L.slice(from, to), hit = star ? g.match(like)?.[0] : own; if (hit === undefined) return; const c = core(g), line = this.glossAt[w];
        let meaning = 0, nth = 0; for (let k = line; k < from - 1; k++) { const x = L.charCodeAt(k); if (x === 9) { meaning++; nth = 0; } else if (x === BAR) nth++; }
        const cost = (c === hit ? 0 : !star && word.test(L[i + own.length] ?? '') ? 5 : 2 + Math.min(2, .3 * (c.split(' ').length - own.split(' ').length)) - (c.startsWith(hit) ? .4 : 0)) + (g.includes('(') ? .4 : 0) + Math.min(2, .5 * meaning) + Math.min(1, .2 * nth) + 3 * this.depth(w) + (verb && !g.startsWith('to ') ? 1 : 0);
        if (!(best.get(w)?.[0] <= cost)) best.set(w, [cost, i]);
      });
      return [...best].sort((a, b) => a[1][0] - b[1][0]).flatMap(([w, [, i]]) => [w, ~i]); // ~: a place in the glosses
    }

    // text: what's in the search box. drawn: what the drawing after it may be, [[character, how likely]], best first.
    // Returns the sections of the results: { kind, text, list }, with kind is, starts, ends, has or means. list is [word, place, ...].
    // A * in the text stands for anything, and then only words that fit are found: 間* 間*く *かん nih*go econom*
    search(text, drawn = []) {
      text = plain(text).replace(/[*＊]+/g, '*'); if (!text && !drawn.length) return [];
      const star = text.includes('*'), said = text.split('*').map(t => [t.trim(), kana(t)]), latin = /^[\u0020-\u024F’]+$/.test(text), spoken = latin && !drawn.length && said.every(([t, k]) => k || !t) ? said.map(s => s[1]).join('*') : '', KINDS = ['is', 'starts', 'ends', 'has'];
      const sections = (all, shown, folded = [fold(shown)]) => all.map((list, k) => ({ kind: KINDS[k], text: shown, list, parts: star && folded.map(t => t.split('*')) })).filter(s => s.list.length);
      if (latin && !drawn.length) {
        const own = fold(text), read = fold(spoken), found = this.japanese([...new Set([own, read].filter(Boolean))]), a = found.get(own), b = spoken ? found.get(read) : [[], [], [], []], means = this.english(text);
        const is = a === b ? a[0] : [...a[0], ...b[0]], english = means.length ? [{ kind: 'means', text, list: means }] : [], japanese = sections([is], text, [own, read]);
        return [...(text.includes(' ') ? [...english, ...japanese] : [...japanese, ...english]), ...sections([[], ...b.slice(1)], spoken), ...sections([[], ...a.slice(1)], text)];
      }
      let base = text.replace(/ /g, ''); if (!latin) base = base.replace(/[a-z]+(?=\*|$)/gi, m => kana(m) || (/^[a-z]$/i.test(m) ? '' : m)); // the last letters of a word that's still being typed
      if (drawn.length) {
        // Each character the drawing may be, folded the way it would be after the text. How likely it is and what words it makes decide together.
        const f = fold(base), may = new Map(); for (const [c, p] of drawn) { const t = fold(base + c), old = may.get(t); if (old) old.p += p; else may.set(t, { p, shown: base + c }); }
        const found = this.japanese([...may.keys()].slice(0, 24)); let best = null; const is = [];
        for (const [t, all] of found) {
          const { p, shown } = may.get(t), top = Math.min(...[0, 1, 2, 3].map(k => all[k].length ? [0, base ? .3 : 0, 2, 2][k] + 2 * this.depth(all[k][0]) : 9)), cost = -Math.log(p + 1e-6) + top; if (top < 9 && !(best?.cost <= cost)) best = { cost, all, shown, t };
          for (let k = 0; k < Math.min(all[0].length, 8); k += 2) is.push([-Math.log(p + 1e-6) + .6 * (k / 2) + 3 * this.depth(all[0][k]), all[0][k], all[0][k + 1], t]);
        }
        if (best && star) return sections([best.all[0]], best.shown);
        if (best) {
          // Exact words first: those of the best character, then those of the others, unless they're far less likely.
          const limit = Math.min(...is.map(e => e[0])) + 4, seen = new Set(), list = []; for (const [cost, w, i] of is.sort((a, b) => a[0] - b[0])) if (cost <= limit && !seen.has(w)) { seen.add(w); list.push(w, i); }
          for (let k = 0; k < best.all[0].length; k += 2) if (!seen.has(best.all[0][k])) list.push(best.all[0][k], best.all[0][k + 1]);
          return sections([list, ...best.all.slice(1)], best.shown);
        }
      }
      for (; base; base = base.slice(0, -1)) { const all = this.japanese([fold(base)]).values().next().value; if (all.some(l => l.length)) return sections(all, base); if (star) break; } // nothing: what the text starts with
      return [];
    }

    // ---------- Reading a word ----------
    read(w) { // { kanji, kana }: lists of { t, f: flags, only: [numbers of kanji forms], at }
      const s = this.formAt[w], line = this.forms.slice(s, this.formAt[w + 1] - 1), cut = line.indexOf('/'), out = { kanji: [], kana: [] };
      for (let i = 0; i < line.length;) { if (i === cut) { i++; continue; } const e = line.indexOf('|', i + 1), x = { t: line.slice(i + 1, e), f: [], only: [], at: s + i + 1 }; let j = e + 1; for (let c; (c = line.charCodeAt(j)) >= FLAG && c < END; j++) if (c < ONLY) x.f.push(this.flags[c - FLAG]); else x.only.push(c - ONLY); (i < cut ? out.kanji : out.kana).push(x); i = j; }
      return out;
    }
    // How to show a word: the form that was found, or else the usual one, and its reading.
    face(w, place = -1, forms = this.read(w)) {
      const { kanji, kana } = forms, on = x => place >= x.at && place < x.at + x.t.length, open = x => !x.f.includes('hidden'), odd = x => x.f.some(f => /^(rK|oK|iK|io|rk|ok|ik)$/.test(f));
      const k = kanji.find(x => on(x) && open(x)) ?? kanji.find(x => open(x) && !odd(x)), n = kanji.indexOf(k), fits = x => open(x) && !x.f.includes('nokanji') && (!x.only.length || x.only.includes(n));
      const alone = kana.find(x => on(x) && open(x) && x.f.includes('nokanji')); if (alone) return { word: alone.t, reading: '', from: alone, by: null }; // テキトー isn't a reading of 適当
      const r = k ? kana.find(x => on(x) && fits(x)) ?? kana.find(fits) ?? kana[0] : kana.find(x => on(x) && open(x)) ?? kana.find(open) ?? kana[0]; return { word: (k ?? r).t, reading: k ? r.t : '', from: k ?? r, by: k ? r : null };
    }
    key(w, face) { // names a word in the page's address: 経済/けいざい, with a number if other words look and read the same
      const same = this.alike(face.word, face.reading), n = same.indexOf(w); return [face.word, face.reading, n > 0 ? n + 1 : ''].join('/').replace(/\/+$/, '');
    }
    alike(word, reading) {
      const main = [], rest = []; let last = -1; // words usually written this way first
      this.each(this.forms, this.formAt, '|' + word + '|', (w, i) => { if (last === w) return; const f = this.read(w), a = this.face(w, i + 1, f); if (a.word === word && (reading === undefined || a.reading === reading || f.kana.some(x => x.t === reading))) { last = w; (this.usual(w, i + 1) ? main : rest).push(w); } }); return [...main, ...rest];
    }
    find(key) { // the number can also be = and one of the word's meanings
      const [word, reading, ...more] = key.split('/'), n = more.join('/'), all = this.alike(word, reading || (key.includes('/') ? '' : undefined));
      return (n[0] === '=' ? all.find(w => this.meanings(w).flat().includes(n.slice(1))) ?? all[0] : all[(n || 1) - 1]) ?? this.alike(word)[0] ?? -1;
    }
    // One line of the results, for a section of them. mark and heard are the parts of the word and its reading that were looked for.
    row(w, place, { text, parts }) {
      const at = place >= 0 ? place : -1, forms = this.read(w), face = this.face(w, at, forms), found = x => { for (const p of parts || []) { const fit = this.fit(p, x.at, x.at + x.t.length); if (fit) return fit; } return parts ? [] : [[at, at + text.length]]; }, mark = x => x && at >= x.at && at < x.at + x.t.length ? found(x).map(r => r.map(i => i - x.at)) : [];
      return { w, place: at, word: face.word, reading: face.reading, mark: mark(face.from), heard: mark(face.by), common: w < this.common, means: this.meanings(w).slice(0, 4).map(g => g.slice(0, 4).join('; ')) };
    }
    meanings(w) { return this.glosses.slice(this.glossAt[w], this.glossAt[w + 1] - 1).split('\t').map(s => s.slice(1, -1).split('|')); }
    // Everything about one word: a word number and the place that was found, or its key.
    entry(key, place) {
      const named = typeof key === 'string', w = named ? this.find(key) : key; if (w < 0) return null; const forms = this.read(w), [word, said] = named ? key.split('/') : [], own = named ? [...forms.kanji, ...forms.kana].find(x => x.t === word)?.at : place;
      const face = this.face(w, own, forms), notes = this.notes.slice(this.noteAt[w], this.noteAt[w + 1] - 1).split('\v'); if (face.reading && forms.kana.some(x => x.t === said)) face.reading = said;
      const see = s => (s ? s.split('、') : []).map(x => { // 丸・まる・1: the word, its reading and the number of the meaning, the last two if needed
        const p = x.split('・'); for (let n = p.length; n; n--) { const t = p.slice(0, n).join('・'), a = this.alike(t), r = p[n], hit = a.find(v => !r || this.read(v).kana.some(k => k.t === r)) ?? a[0]; if (hit !== undefined) return { t, key: this.key(hit, this.face(hit, this.forms.indexOf('|' + t + '|', this.formAt[hit]) + 1)) }; } return { t: x.replace(/・\d+$/, '') }; });
      const other = x => !x.f.includes('hidden') && x.t !== face.word && x.t !== face.reading, label = x => ({ t: x.t, f: x.f.filter(f => f !== 'common' && f !== 'nokanji') });
      return { w, key: this.key(w, face), word: face.word, reading: face.reading, common: w < this.common, written: forms.kanji.filter(other).map(label), read: forms.kana.filter(other).map(label),
        senses: this.meanings(w).map((gloss, n) => { const [tags = '', info = '', only = '', also = '', not = '', from = ''] = (notes[n] ?? '').split('\t'); return { gloss, tags: tags.split(' ').filter(Boolean), info, only, see: see(also), not: see(not), from }; }) };
    }
    static fold = fold; static kana = kana;
  };
})();
if (typeof module !== 'undefined') module.exports = Dictionary;
