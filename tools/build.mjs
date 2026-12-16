// Copies src/ into docs/ (what GitHub Pages serves) and stamps the service worker with a version and the file list.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..'), src = path.join(root, 'src'), docs = path.join(root, 'docs');
for (const f of fs.readdirSync(src)) if (f !== 'sw.js') fs.copyFileSync(path.join(src, f), path.join(docs, f));
fs.writeFileSync(path.join(docs, '.nojekyll'), '');
const files = fs.readdirSync(docs).filter(f => f !== 'sw.js' && !f.startsWith('.')).sort(), h = createHash('sha256'), hashes = {};
for (const f of files) { const data = fs.readFileSync(path.join(docs, f)); h.update(f).update(data); hashes[f] = createHash('sha256').update(data).digest('hex'); }
h.update(fs.readFileSync(path.join(src, 'sw.js')));
const version = h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(docs, 'sw.js'), fs.readFileSync(path.join(src, 'sw.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify({ './': hashes['index.html'], ...hashes })));
console.log('docs/ version', version, files.length, 'files');
