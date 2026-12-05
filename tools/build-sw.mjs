// Genera la lista de archivos del service worker y una versión nueva.
// Ejecutar antes de publicar: node tools/build-sw.mjs
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const include = ['index.html', 'geo-frame.html', 'manifest.webmanifest', 'css', 'js', 'vendor', 'icons', 'img'];
const skip = (p) => /\.(map|md|txt)$/.test(p) || p.includes('LICENSE') || p.endsWith('.svg') && p.startsWith('icons');

function walk(p, out) {
  const st = statSync(p);
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f), out);
  else out.push(p);
}
const files = [];
for (const i of include) walk(join(root, i), files);
const rel = files.map((f) => relative(root, f).split('\\').join('/')).filter((f) => !skip(f)).sort();
const tpl = readFileSync(join(root, 'tools/sw.template.js'), 'utf8');
const hash = createHash('sha256').update(tpl);
for (const f of rel) hash.update(f).update(readFileSync(join(root, f)));
const version = new Date().toISOString().slice(0, 10) + '-' + hash.digest('hex').slice(0, 8);

writeFileSync(join(root, 'sw.js'), tpl.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(['./', ...rel], null, 2)));
console.log(`sw.js: ${rel.length} archivos, versión ${version}`);
