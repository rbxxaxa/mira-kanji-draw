// Builds docs/words-NN.bin (every word of JMdict, compressed) and docs/tags.json (the names of its labels) for the dictionary.
// KANJI_SRC is the folder with JMdict_e.gz. src/dictionary.js reads the files, and its first lines say how they're laid out.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path';
const src = process.env.KANJI_SRC; if (!src) throw new Error('Set KANJI_SRC to the folder with the source files (see README).');
const out = path.resolve(import.meta.dirname, '../docs'), xml = zlib.gunzipSync(fs.readFileSync(path.join(src, 'JMdict_e.gz'))).toString('utf8');
const unx = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const all = (s, t) => [...s.matchAll(new RegExp(`<${t}(?: [^>]*)?>([^<]*)</${t}>`, 'g'))].map(x => x[1]), text = (s, t) => all(s, t).map(unx), codes = (s, t) => all(s, t).map(x => x.slice(1, -1));

// ---------- Labels ----------
// JMdict's own names for its labels, without the grammar terms in brackets, and shorter ones for the ones that come up most.
const SHORT = { n: 'noun', 'n-adv': 'noun or adverb', 'n-t': 'time noun', 'n-pref': 'noun prefix', 'n-suf': 'noun suffix', vs: 'suru verb', 'vs-i': 'suru verb', 'vs-s': 'suru verb', vk: 'kuru verb', vt: 'transitive', vi: 'intransitive', 'adj-i': 'i-adjective', 'adj-ix': 'i-adjective', 'adj-na': 'na-adjective', 'adj-no': 'no-adjective', 'adj-t': 'taru adjective', 'adj-f': 'before a noun', 'adj-pn': 'before a noun', 'adv-to': 'adverb with to', exp: 'expression', v1: 'ichidan verb', 'v1-s': 'ichidan verb', 'v5aru': 'godan verb', 'v5k-s': 'godan verb', 'v5r-i': 'godan verb', 'v5u-s': 'godan verb', 'v5uru': 'godan verb',
  uk: 'usually in kana', arch: 'archaic', obs: 'obsolete', rare: 'rare', dated: 'dated', form: 'formal or literary', hist: 'historical', hon: 'honorific', hum: 'humble', pol: 'polite', id: 'idiom', joc: 'humorous', fam: 'familiar', fem: 'female language', male: 'male language', vulg: 'vulgar', X: 'rude or X-rated', yoji: 'four-character idiom', 'on-mim': 'sound or mimetic word', poet: 'poetic', person: 'person', place: 'place', given: 'given name', surname: 'surname', work: 'work of art', chn: "children's language",
  rK: 'rare kanji', oK: 'old kanji', iK: 'irregular kanji', io: 'irregular okurigana', ateji: 'ateji', ok: 'old reading', ik: 'irregular kana', rk: 'rare reading', gikun: 'gikun' };
for (const c of 'bgkmnrstu') SHORT['v5' + c] = 'godan verb';
const names = {}; for (const [, code, name] of xml.matchAll(/<!ENTITY (\S+) "([^"]*)">/g)) names[code] = SHORT[code] ?? unx(name).replace(/ \((?!archaic|game)[^)]*\)/g, '').replace(/^(Hokkaido|Kansai|Kantou|Kyoto|Kyuushuu|Nagano|Osaka|Ryuukyuu|Touhoku|Tosa|Tsugaru)-ben$/, '$1 dialect');

// ---------- Words ----------
// How common a word is, from JMdict's word lists: nf01 to nf48 are the newspaper's 24,000 most used words in steps of 500.
const often = p => { let s = 0; for (const t of new Set(p)) s = t.startsWith('nf') ? s + 50 - t.slice(2) : s + ({ ichi1: 30, news1: 8, spec1: 20, gai1: 10 }[t] ?? 2); return s; };
const HIDDEN = new Set(['sK', 'sk']), FLAG = 0xE000, ONLY = 0xE100, LANG = { ger: 'German', fre: 'French', dut: 'Dutch', por: 'Portuguese', spa: 'Spanish', ita: 'Italian', rus: 'Russian', chi: 'Chinese', kor: 'Korean', lat: 'Latin', gre: 'Greek', san: 'Sanskrit', eng: 'English', ain: 'Ainu' };
const flags = ['common', 'hidden', 'rK', 'oK', 'iK', 'io', 'ateji', 'ok', 'ik', 'rk', 'gikun', 'nokanji'], languages = new Intl.DisplayNames('en', { type: 'language' });
const entries = [];
for (const [, e] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
  const read = (list, form, inf, pri) => list.map(x => { const i = codes(x, inf), p = text(x, pri); return { t: text(x, form)[0], p, only: text(x, 're_restr'), f: [p.some(q => /1$/.test(q) || /^nf/.test(q)) && 'common', i.some(q => HIDDEN.has(q)) && 'hidden', x.includes('<re_nokanji') && 'nokanji', ...i.filter(q => !HIDDEN.has(q))].filter(Boolean) }; });
  const kanji = read([...e.matchAll(/<k_ele>([\s\S]*?)<\/k_ele>/g)].map(m => m[1]), 'keb', 'ke_inf', 'ke_pri'), kana = read([...e.matchAll(/<r_ele>([\s\S]*?)<\/r_ele>/g)].map(m => m[1]), 'reb', 're_inf', 're_pri');
  const form = x => '|' + x.t + '|' + x.f.map(f => { const n = flags.indexOf(f); if (n < 0) throw new Error('flag ' + f); return String.fromCharCode(FLAG + n); }).join('') + x.only.map(o => String.fromCharCode(ONLY + kanji.findIndex(k => k.t === o))).join('');
  let pos = []; const senses = [...e.matchAll(/<sense>([\s\S]*?)<\/sense>/g)].map(([, s]) => {
    const p = codes(s, 'pos'); if (p.length) pos = p; // a sense without one has the same as the sense before it
    const from = [...s.matchAll(/<lsource([^>]*?)(?:\/>|>([^<]*)<\/lsource>)/g)].map(([, a, w]) => { const l = a.match(/xml:lang="(\w+)"/)?.[1] ?? 'eng'; return `${LANG[l] ?? languages.of(l)}${w ? ' ' + unx(w) : ''}`; });
    const list = [[...pos, ...codes(s, 'misc'), ...codes(s, 'field'), ...codes(s, 'dial')].join(' '), text(s, 's_inf').join('; '), [...text(s, 'stagk'), ...text(s, 'stagr')].join('、'), text(s, 'xref').join('、'), text(s, 'ant').join('、'), from.join(', ')];
    return { gloss: text(s, 'gloss').map(g => g.replace(/[|\n]/g, '/')), misc: codes(s, 'misc'), notes: list.join('\t').replace(/\t+$/, '') };
  });
  const rank = Math.max(...[...kanji, ...kana].map(x => often(x.p))), dusty = senses.every(s => s.misc.some(m => /^(arch|obs|rare)$/.test(m))) || kana.every(x => x.f.some(f => /^(rk|ok|ik|hidden)$/.test(f)));
  entries.push({ rank: rank - (dusty ? 40 : 0), size: (kanji[0] ?? kana[0]).t.length, many: senses.length, forms: kanji.map(form).join('') + '/' + kana.map(form).join(''), gloss: senses.map(s => '|' + s.gloss.join('|') + '|').join('\t'), notes: senses.map(s => s.notes).join('\v') });
}
// Most common first, so that every search finds the common words first. Among equals, short words and then words with many meanings.
entries.sort((a, b) => b.rank - a.rank || a.size - b.size || b.many - a.many);

// ---------- Write ----------
const PART = Math.ceil(entries.length / 10); for (const f of fs.readdirSync(out)) if (/^words-\d+\.bin$/.test(f)) fs.unlinkSync(path.join(out, f));
let size = 0; for (let n = 0; n * PART < entries.length; n++) {
  const part = entries.slice(n * PART, (n + 1) * PART), data = zlib.gzipSync([part.map(e => e.forms), part.map(e => e.gloss), part.map(e => e.notes)].map(l => l.join('\n')).join('\f'), { level: 9 }); data[9] = 255; // the same bytes on every system
  size += data.length; fs.writeFileSync(path.join(out, `words-${String(n).padStart(2, '0')}.bin`), data);
}
const shown = new Set(entries.flatMap(e => e.notes.split('\v').flatMap(s => s.split('\t')[0].split(' '))).concat(flags));
fs.writeFileSync(path.join(out, 'tags.json'), JSON.stringify({ made: xml.match(/JMdict created: ([\d-]+)/)[1], words: entries.length, parts: Math.ceil(entries.length / PART), flags, names: Object.fromEntries(Object.entries(names).filter(([c]) => shown.has(c))) }, null, 1) + '\n');
console.log(entries.length, 'words,', (size / 1e6).toFixed(1), 'MB; most common:', entries.slice(0, 5).map(e => e.forms).join(' '));
