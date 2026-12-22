// Revisa las ventanas de las extensiones con Chrome invisible.
//   node qa/extensiones.mjs [turbodl…]
//
// TurboDL y TurboBLOCK se cargan de verdad, pero en una copia temporal en la que el
// programa de Windows es de mentira (qa/extensiones/*.js): no se arranca ni se cambia el
// que está instalado. La ventanita de TurboVAULT se prueba con respuestas de muestra.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAIZ } from './interfaz.mjs';
import { Explorador } from './lib/explorar.mjs';
import { Informe } from './lib/informe.mjs';
import { espera, Navegador } from './lib/navegador.mjs';
import { servir } from './lib/servidor.mjs';

const FUERA = /[\\/](dev|native|_metadata|\.git)([\\/]|$)|\.exe$|README/;
const lee = (f) => readFileSync(join(RAIZ, 'qa', 'extensiones', f), 'utf8');

/** Copia la extensión y le mete delante el programa de mentira. */
function copia(carpeta, falso) {
  const dir = mkdtempSync(join(tmpdir(), 'turboqa-ext-'));
  const de = join(RAIZ, carpeta);
  cpSync(de, dir, { recursive: true, filter: (f) => !FUERA.test(f.slice(de.length)) });
  const mf = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const sw = mf.background.service_worker;
  writeFileSync(join(dir, 'qa-falso.js'), lee(falso));
  writeFileSync(join(dir, 'qa-fondo.js'), mf.background.type === 'module' ? `import './qa-falso.js';\nimport './${sw}';\n` : `importScripts('qa-falso.js', '${sw}');\n`);
  mf.background.service_worker = 'qa-fondo.js';
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(mf));
  return dir;
}

/** Servidor de archivos de muestra: dice cuánto pesan, pero no hay nada que bajar. */
function archivos() {
  const srv = createServer((req, res) => {
    const total = 734003200;
    res.writeHead(206, { 'content-type': 'application/octet-stream', 'accept-ranges': 'bytes', 'content-range': `bytes 0-0/${total}`, 'content-length': 1, etag: '"muestra"' });
    res.end('x');
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

const VENTANITA = { normal: [380, 600], min: null, grande: null };
const PAGINA = { min: [760, 560], normal: [1200, 800], grande: [1920, 1040] };
const LISTA = [
  { id: 'turbodl-ventanita', de: 'turbodl', falso: 'turbodl.js', ...VENTANITA, navegadores: 3, inicios: [{ nombre: 'Ventanita', url: 'popup.html', preparar: siembra }] },
  { id: 'turbodl-gestor', de: 'turbodl', falso: 'turbodl.js', ...PAGINA, navegadores: 2, pagina: true, inicios: [{ nombre: 'Gestor', url: 'manager.html', preparar: siembra }] },
  { id: 'turboblock-ventanita', de: 'turboblock', falso: 'turboblock.js', ...VENTANITA, inicios: [{ nombre: 'Ventanita', url: 'popup.html', preparar: siembra }] },
  { id: 'turboblock-opciones', de: 'turboblock', falso: 'turboblock.js', ...PAGINA, navegadores: 3, pagina: true, inicios: [{ nombre: 'Opciones', url: 'options.html', preparar: siembra }, { nombre: 'Web bloqueada', url: 'blocked.html#https://malo.example/entrar?x=1' }] },
  { id: 'turbovault-ventanita', de: 'turbovault/extension', ...VENTANITA, antes: lee('turbovault.js'), inicios: ['abierta', 'sin-nada', 'cerrada', 'sin-vincular', 'sin-boveda', 'sin-conexion'].map((e) => ({ nombre: e, url: `popup.html?${e}` })) },
];

// Cada vez que se abre la página se vuelve a dejar la lista de descargas como al principio.
async function siembra(p) {
  await p.js("localStorage.clear(); chrome.runtime.sendMessage({ qa: 'siembra' })");
  const url = await p.js('location.href');
  if (url.includes('#')) await p.ir('about:blank');
  await p.ir(url);
  await espera(150);
}

async function una(h, informe, servidor) {
  const t0 = Date.now();
  let srv, url;
  const navs = [], dirs = [];
  try {
    for (let i = 0; i < (h.navegadores || 1); i++) navs.push(await new Navegador({ extensiones: true }).abrir());
    if (h.falso) {
      // La extensión guarda cosas (ajustes, descargas): cada pestaña con su navegador y su copia.
      for (const n of navs) {
        const dir = copia(h.de, h.falso);
        dirs.push(dir);
        writeFileSync(join(dir, 'qa-falso.js'), `globalThis.__qaServidor = 'http://127.0.0.1:${servidor.address().port}/';\n` + lee(h.falso));
        url = `chrome-extension://${(await n.pide('Extensions.loadUnpacked', { path: dir })).id}/`;
      }
      await espera(1200);
    } else { srv = await servir(join(RAIZ, h.de)); url = srv.url; }
    const e = new Explorador(navs, { ...h, url }, informe, h.falso ? navs.length : 3);
    await e.explorar();
    for (const [m, t] of [['largo', 'Textos largos'], ['vacio', 'Sin datos'], ['fallos', 'Todo falla']]) await e.variante(m, t);
    await e.antesDeCargar();
    const c = informe.cuenta(h.id);
    informe.paso(`Ventanas de ${h.id}`, !c.grave, `${e.pantallas.length} pantallas, ${e.clics} clics, ${c.grave} graves, ${c.medio} medios, ${c.leve} leves`, Date.now() - t0);
    console.log(`  ${h.id}: ${e.pantallas.length} pantallas, ${e.clics} clics · ${c.grave} graves, ${c.medio} medios, ${c.leve} leves · ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (err) {
    informe.paso(`Ventanas de ${h.id}`, false, err.stack);
    console.log(`  ${h.id}: ERROR ${err.stack}`);
  } finally {
    await srv?.cerrar(); await Promise.all(navs.map((n) => n.cerrar()));
    for (const d of dirs) try { rmSync(d, { recursive: true, force: true }); } catch { }
  }
}

export async function extensiones(informe, ids = []) {
  const s = await archivos();
  try { await Promise.all(LISTA.filter((h) => !ids.length || ids.some((i) => h.id.startsWith(i))).map((h) => una(h, informe, s))); } finally { s.close(); s.closeAllConnections(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inf = new Informe(join(RAIZ, 'qa', 'informe', 'extensiones' + (process.argv[2] ? '-' + process.argv[2] : '')));
  await extensiones(inf, process.argv.slice(2));
  inf.escribir();
  inf.imprimir();
  process.exit(inf.lista().some((f) => f.nivel === 'grave') ? 1 : 0);
}
