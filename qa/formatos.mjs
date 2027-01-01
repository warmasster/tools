// D1: recorre todo el historial y dice qué campos guardó alguna versión que la de ahora ya
// no lee, o lee con otro tipo. Un campo que desaparece es un dato que alguien pierde al
// actualizar: hay que seguir leyéndolo (y convertirlo) o apuntarlo aquí diciendo por qué no.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CARPETAS = ['turbosend', 'turbocut', 'turbogames', 'turbomenu', 'turbovault', 'turbocam', 'turbomon', 'turbodl/native', 'turboblock/native', 'installer'];

/** Cosas que cambiaron y no se guardan en ningún archivo. */
const VALE = [
  /turbomenu qrUpload$/, // subidas en marcha: solo en memoria
  /turbomenu PlanOpt\.color$/, // color de una opción en la ventana: el plan se calcula cada vez
  /installer ToolView\.url$/, // lo que se enseña de cada herramienta: se calcula al abrir
  /turbomenu Settings\.lastVideo$/, // solo qué botón salía elegido; ahora lo último de cada tipo va en reducir.json
  /turbomon\/internal\/checks (Monitor|DIMM)$/, // piezas del PC: se miran cada vez (ahora en internal/parts)
];

const git = (args, input) => execFileSync('git', ['-C', RAIZ, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', maxBuffer: 1 << 29, input });

/** Campos con etiqueta json de cada tipo: { Tipo: { campo: tipo } }. */
function tipos(src) {
  const o = {};
  for (const m of src.replace(/\r/g, '').matchAll(/^type (\w+) struct \{\n([\s\S]*?)^\}/gm)) {
    for (const l of m[2].split('\n')) {
      const f = l.match(/^\s*(\w+)\s+([^`]+?)\s*`[^`]*json:"([\w-]*)[^"]*"/);
      if (f && f[3] !== '-') (o[m[1]] ||= {})[f[3] || f[1]] = f[2].trim();
    }
  }
  return o;
}
/** Lo mismo para los ajustes de las extensiones (export const DEFAULTS = { … }). */
function ajustes(src) {
  const m = src.replace(/\r/g, '').match(/export const DEFAULTS = \{\n([\s\S]*?)^\};/m);
  return m ? { DEFAULTS: Object.fromEntries([...m[1].matchAll(/^ {2}(\w+):\s*(.)/gm)].map((x) => [x[1], /[tf]/.test(x[2]) ? 'sí o no' : /\d/.test(x[2]) ? 'número' : /['"`]/.test(x[2]) ? 'texto' : x[2] === '[' ? 'lista' : 'otro'])) } : {};
}
const AJUSTES = ['turbodl/lib/settings.js', 'turboblock/lib/settings.js'];
const lee = (f, src) => (AJUSTES.includes(f) ? ajustes(src) : tipos(src));
const esGo = (f) => f.endsWith('.go') && !f.endsWith('_test.go');
const recorre = (d) => readdirSync(join(RAIZ, d)).flatMap((n) => { const p = `${d}/${n}`; return statSync(join(RAIZ, p)).isDirectory() ? recorre(p) : esGo(n) ? [p] : []; });

export function formatos() {
  const mal = [], visto = new Set(), hoy = new Map();
  for (const f of [...CARPETAS.flatMap(recorre), ...AJUSTES]) for (const [t, cs] of Object.entries(lee(f, readFileSync(join(RAIZ, f), 'utf8')))) { const k = `${dirname(f)} ${t}`; hoy.set(k, { ...hoy.get(k), ...cs }); }

  // Cada contenido distinto que ha tenido un .go, una sola vez (los commits repiten casi todo).
  const pares = git(['log', '--format=c %h', '--raw', '--no-abbrev', '--no-renames', '--diff-filter=AM', '--', ...CARPETAS, ...AJUSTES]).split('\n');
  const blobs = [];
  let commit = '';
  for (const l of pares) {
    if (l.startsWith('c ')) { commit = l.slice(2, 9); continue; }
    const m = l.match(/^:\d+ \d+ \w+ (\w+) \w\t(.+)$/);
    if (m && (esGo(m[2]) || AJUSTES.includes(m[2])) && !visto.has(m[1])) { visto.add(m[1]); blobs.push([m[1], m[2], commit]); }
  }
  const todo = Buffer.from(execFileSync('git', ['-C', RAIZ, 'cat-file', '--batch'], { input: blobs.map((b) => b[0]).join('\n') + '\n', maxBuffer: 1 << 29 }));
  let i = 0;
  const dicho = new Set();
  for (const [, f, c] of blobs) {
    const fin = todo.indexOf(10, i), n = +todo.subarray(i, fin).toString().split(' ')[2];
    const src = todo.subarray(fin + 1, fin + 1 + n).toString('utf8');
    i = fin + 2 + n;
    for (const [t, cs] of Object.entries(lee(f, src))) {
      const k = `${dirname(f)} ${t}`, h = hoy.get(k);
      const di = (que, txt) => { if (!dicho.has(que) && !VALE.some((r) => r.test(que))) { dicho.add(que); mal.push(`${que}: ${txt} (${c})`); } };
      if (!h) { di(k, 'ya no existe ese tipo'); continue; }
      for (const [campo, ty] of Object.entries(cs)) {
        if (!(campo in h)) di(`${k}.${campo}`, 'ya no se lee');
        else if (h[campo] !== ty) di(`${k}.${campo}`, `era ${ty} y ahora es ${h[campo]}`);
      }
    }
  }
  return { mal, versiones: blobs.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) { const r = formatos(); console.log(r.mal.length ? r.mal.join('\n') : `Todo lo que guardó alguna versión se sigue leyendo (${r.versiones} versiones de archivos miradas)`); process.exitCode = r.mal.length ? 1 : 0; }
