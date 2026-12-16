// Copies src/ into docs/ (what GitHub Pages serves) and stamps the service worker with a version and the file list.
// The page shows the last commit that changed src/ or tools/, so commit those first, then build, then commit docs/.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { execFileSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), src = path.join(root, 'src'), docs = path.join(root, 'docs');
for (const f of fs.readdirSync(src)) if (f !== 'sw.js') fs.copyFileSync(path.join(src, f), path.join(docs, f));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('status', '--porcelain', '--', 'src', 'tools') ? 'uncommitted' : git('log', '-1', '--format=%H', '--', 'src', 'tools').slice(0, 7);
fs.writeFileSync(path.join(docs, 'index.html'), fs.readFileSync(path.join(src, 'index.html'), 'utf8').replaceAll('__COMMIT__', commit));
fs.writeFileSync(path.join(docs, '.nojekyll'), '');
const files = fs.readdirSync(docs).filter(f => f !== 'sw.js' && !f.startsWith('.')).sort(), h = createHash('sha256'), hashes = {};
for (const f of files) { const data = fs.readFileSync(path.join(docs, f)); h.update(f).update(data); hashes[f] = createHash('sha256').update(data).digest('hex'); }
h.update(fs.readFileSync(path.join(src, 'sw.js')));
const version = h.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(docs, 'sw.js'), fs.readFileSync(path.join(src, 'sw.js'), 'utf8').replace('__VERSION__', version).replace('__FILES__', JSON.stringify({ './': hashes['index.html'], ...hashes })));
console.log('docs/ version', version, files.length, 'files, commit', commit);
