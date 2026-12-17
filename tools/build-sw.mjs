// Genera la lista de archivos del service worker y una versión nueva.
// Ejecutar antes de publicar: node tools/build-sw.mjs
// También escribe js/version.js con la misma versión (va en los informes para Samuel).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const include = ['index.html', 'geo-frame.html', 'manifest.webmanifest', 'css', 'js', 'vendor', 'icons', 'img'];
const skip = (p) => /\.(map|md|txt)$/.test(p) || p.includes('LICENSE') || p.endsWith('.svg') && p.startsWith('icons');
const VERSION_FILE = 'js/version.js';

function walk(p, out) {
  const st = statSync(p);
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f), out);
  else out.push(p);
}
const files = [];
for (const i of include) walk(join(root, i), files);
const rel = [...new Set([...files.map((f) => relative(root, f).split('\\').join('/')), VERSION_FILE])].filter((f) => !skip(f)).sort();
const tpl = readFileSync(join(root, 'tools/sw.template.js'), 'utf8');
const hash = createHash('sha256').update(tpl);
// js/version.js no cuenta para la versión: la lleva dentro
for (const f of rel) if (f !== VERSION_FILE) hash.update(f).update(readFileSync(join(root, f)));
const version = new Date().toISOString().slice(0, 10) + '-' + hash.digest('hex').slice(0, 8);

writeFileSync(join(root, VERSION_FILE), `// La escribe tools/build-sw.mjs: la misma versión que sw.js\nexport const VERSION = '${version}';\n`);
writeFileSync(join(root, 'sw.js'), tpl.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(['./', ...rel], null, 2)));
console.log(`sw.js y ${VERSION_FILE}: ${rel.length} archivos, versión ${version}`);
