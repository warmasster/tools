// TurboCUT botón a botón, con el Go de verdad detrás sobre un disco de muestra.
// Van de uno en uno: el análisis vive en Go y avisa a todas las ventanas abiertas a la vez.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { cierto, correr, espera, igual, ventana } from './_base.mjs';
import { INTERFACES } from '../herramientas.mjs';
import { MUESTRAS } from '../muestras.mjs';

// ---------- dentro de cada página ----------
// Apunta con qué datos se llama a Go, deja contestar otra cosa (__trampa) o retocar lo que contesta
// (__retoca), y deja mandar los avisos de Go a mano (__evento). Nunca se analiza nada de fuera de la
// carpeta temporal. «qa:inicio» en localStorage abre el programa como la primera vez, con tres discos inventados;
// «qa:tuyo» dice cuáles son Documentos, Imágenes… (ninguna del disco de muestra lo es).
// «qa:pronto»: un análisis acaba justo mientras la ventana está arrancando.
const DENTRO = `(() => {
  const real = window.fetch.bind(window);
  window.__cuerpos = []; window.__trampa = {}; window.__retoca = {}; window.__cuenta = {};
  const guarda = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const DISCOS = [
    { path: 'C:\\\\', label: 'Windows', fs: 'NTFS', kind: 'fijo', total: 1000 * 2 ** 30, free: 250 * 2 ** 30 },
    { path: 'D:\\\\', label: '', fs: 'exFAT', kind: 'usb', total: 100 * 2 ** 30, free: 5 * 2 ** 30 },
    { path: 'Z:\\\\', label: 'Casa', fs: 'NTFS', kind: 'red', total: 2000 * 2 ** 30, free: 1000 * 2 ** 30 },
  ];
  let mirado = false; // lo guardado se pone después de este guion: se mira al hacer la primera llamada
  const deInicio = () => { if (mirado) return; mirado = true; const tuyo = guarda('qa:tuyo'); if (tuyo) window.__retoca.GetInfo = (d) => ({ ...d, yours: JSON.parse(tuyo) }); if (guarda('qa:pronto')) window.__retoca.GetInfo = (d) => { window.__evento('scanned', d.scan); return { ...d, scan: null }; }; if (!guarda('qa:inicio')) return; window.__retoca.GetInfo = (d) => ({ ...d, scan: null, startScan: '', drives: DISCOS }); window.__trampa.Drives = () => ({ ok: DISCOS }); };
  window.fetch = async (u, o) => {
    const m = /__go\\/(\\w+)/.exec(String(u));
    if (!m) return real(u, o);
    deInicio();
    const a = JSON.parse((o && o.body) || '[]');
    window.__cuerpos.push([m[1], ...a]);
    if (window.__trampa[m[1]]) return Response.json(await window.__trampa[m[1]](...a));
    if (m[1] === 'Scan' && !String(a[0]).includes('turboqa-datos-')) return Response.json({ ok: null });
    const r = await real(u, o);
    if (!window.__retoca[m[1]]) return r;
    const d = await r.json();
    if (d.ok) d.ok = (await window.__retoca[m[1]](d.ok, ...a)) || d.ok;
    return Response.json(d);
  };
  const ES = window.EventSource;
  window.EventSource = class extends ES {
    constructor(...a) { super(...a); window.__evento = (nombre, ...datos) => this.__f({ data: JSON.stringify({ tipo: 'evento', nombre, datos }) }); }
    set onmessage(f) { this.__f = f; super.onmessage = (m) => { const d = JSON.parse(m.data); window.__cuenta[d.nombre] = (window.__cuenta[d.nombre] || 0) + 1; f(m); }; }
  };
  let rt; // si la página no pide las rutas de lo que se suelta, Windows no las da y soltar no hace nada
  Object.defineProperty(window, 'runtime', { configurable: true, get: () => rt, set(v) { rt = v; v.OnFileDrop = () => { window.__pideRutas = true; }; } });
})();`;
INTERFACES.find((x) => x.id === 'turbocut').antes = DENTRO;

// ---------- el disco de muestra ----------
const AJUSTES = { measure: 'size', alwaysAdmin: false, history: true, showHidden: true, showDeltas: true, deltaMin: 1 };
const raiz = (p) => join(p.fuente.srv.base, 'Disco de muestra');
const en = (p, ...x) => join(raiz(p), ...x);
/** Crea un archivo del disco de muestra (con «n» bytes a cero, sin escribirlos: vale para los grandes). */
function crea(p, ruta, n = 1000, { hace = 0, fuera = false } = {}) {
  const f = fuera ? join(p.fuente.srv.base, ruta) : en(p, ruta);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, ''); truncateSync(f, n);
  if (hace) { const t = Date.now() / 1000 - hace * 86400; utimesSync(f, t, t); }
  return f;
}
/** Pone una carpeta entera (con las de dentro) como si no se tocara desde hace esos días. */
function envejece(d, dias) { const t = Date.now() / 1000 - dias * 86400; for (const e of readdirSync(d, { withFileTypes: true })) { if (e.isDirectory()) envejece(join(d, e.name), dias); else utimesSync(join(d, e.name), t, t); } utimesSync(d, t, t); }
const huella = (d, pre = '') => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).map((e) => (e.isDirectory() ? `${pre}${e.name}/;` + huella(join(d, e.name), pre + e.name + '/') : `${pre}${e.name}:${statSync(join(d, e.name)).size};`)).join('') : '');
const buenas = new Map();
async function go(p, metodo, ...a) {
  const r = await (await fetch(p.fuente.srv.url + '__go/' + metodo, { method: 'POST', body: JSON.stringify(a) })).json();
  if ('error' in r) throw new Error(`${metodo}: ${r.error}`);
  return r.ok;
}
/** Vuelve a analizar el disco de muestra y espera a que la ventana lo enseñe. */
async function analiza(p, ruta = raiz(p)) {
  const n = await p.js('window.__cuenta.scanned || 0');
  await go(p, 'Scan', ruta);
  await p.hasta(`(window.__cuenta.scanned || 0) > ${n}`, 'el análisis no acaba', 15_000);
  await p.hasta(`document.querySelector('#v-results').classList.contains('on') && document.querySelector('#crumbs').title === ${JSON.stringify(ruta)}`, 'no sale el resultado');
  await espera(150);
}
/** Deja todo como recién analizado: mismo disco, mismos ajustes. */
async function fresco(p) {
  const { base } = p.fuente.srv, h = huella(raiz(p));
  if (buenas.get(base) !== h) {
    rmSync(raiz(p), { recursive: true, force: true, maxRetries: 5 });
    MUESTRAS.turbocut(base);
    buenas.set(base, huella(raiz(p)));
  }
  const s = (await go(p, 'GetInfo')).settings;
  if (JSON.stringify(s) !== JSON.stringify(AJUSTES)) { await go(p, 'SaveSettings', AJUSTES); await p.p.ir(p.fuente.srv.url); await espera(300); }
  await analiza(p);
  await p.js('window.__cuerpos.length = 0');
}
const cosas = ventana('turbocut', { preparar: fresco, reposo: 150 });
const inicio = ventana('turbocut', { guardado: { 'qa:inicio': '1' } });

// ---------- mirar y hacer ----------
const J = JSON.stringify;
const llamado = (p, m) => p.js(`window.__cuerpos.filter((x) => x[0] === ${J(m)}).map((x) => x.slice(1))`);
const trampa = (p, m, f = '() => ({ ok: null })') => p.js(`window.__trampa[${J(m)}] = ${f}; 0`);
const retoca = (p, m, f) => p.js(`window.__retoca[${J(m)}] = ${f}; 0`);
const evento = (p, n, ...d) => p.js(`window.__evento(${[n, ...d].map((x) => J(x)).join(',')}); 0`);
const aviso = (p, t) => p.hasta(() => p.hay(`.toast:texto(${t})`), `no avisa «${t}»`);
const filas = (p, l = '#list') => p.js(`[...document.querySelectorAll('${l} .row-i')].sort((a, b) => a.dataset.i - b.dataset.i).map((r) => r.querySelector('.t').firstChild.data.trim())`);
const numero = (p, nombre, l = '#list') => p.js(`[...document.querySelectorAll('${l} .row-i')].find((r) => r.querySelector('.t').firstChild.data.trim() === ${J(nombre)})?.dataset.i ?? -1`);
async function fila(p, nombre, l = '#list') { const i = await numero(p, nombre, l); if (+i < 0) throw new Error(`«${nombre}» no está en la lista: ${(await filas(p, l)).join(', ')}`); return `${l} .row-i[data-i="${i}"]`; }
const marcadas = (p, l = '#list') => p.js(`[...document.querySelectorAll('${l} .row-i.sel')].sort((a, b) => a.dataset.i - b.dataset.i).map((r) => r.querySelector('.t').firstChild.data.trim())`);
const enfocada = (p, l = '#list') => p.js(`document.querySelector('${l} .row-i.focus .t')?.firstChild.data.trim() ?? ''`);
const ruta = (p) => p.js(`document.querySelector('#crumbs').title`);
const estaEn = (p, ...x) => p.hasta(`document.querySelector('#crumbs').title === ${J(en(p, ...x))}`, `no está en ${en(p, ...x)}`);
const pestaña = (p) => p.js(`document.querySelector('#tabs button[data-tab].on')?.dataset.tab ?? 'ninguna'`);
async function entra(p, ...x) {
  for (let i = 0; i < x.length; i++) { await p.pulsa(await fila(p, x[i])); await estaEn(p, ...x.slice(0, i + 1)); await espera(80); }
}
const tab = async (p, t) => { await p.pulsa(`#tabs [data-tab="${t}"]`); await espera(120); };
const ventanaBorrar = (p) => p.hasta(() => p.hay('#m-delete .modal-card'), 'no sale la ventana de borrar');
/** Clic con Mayús (8) o Ctrl (2) en un punto de la fila. dx: desde el borde izquierdo. */
async function clicEn(p, sel, { dx, mods = 0 } = {}) {
  await p.punto(sel);
  const r = await p.js(`(() => { const b = document.querySelector(${J(sel)}).getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; })()`);
  const x = r.x + (dx ?? r.w / 2), y = r.y, ev = (type, o = {}) => p.p.pide('Input.dispatchMouseEvent', { type, x, y, modifiers: mods, button: 'left', clickCount: 1, ...o });
  await p.p.mover(x, y); await ev('mousePressed', { buttons: 1 }); await ev('mouseReleased'); await espera(80);
}
/** Doble clic como el de una persona: con su pausa entre los dos. */
async function dobleClic(p, sel, pausa = 130) {
  const c = await p.punto(sel), ev = (type, n) => p.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: n });
  await p.p.mover(c.x, c.y);
  await ev('mousePressed', 1); await espera(40); await ev('mouseReleased', 1); await espera(pausa); await ev('mousePressed', 2); await espera(40); await ev('mouseReleased', 2);
  await espera(300);
}
const escribeQ = async (p, t) => { await p.escribe('#q', t); await espera(260); };

/** Lo que ya se sabe que falla. Al arreglar algo, se quita su línea y el caso pasa a exigirlo. */
const PENDIENTE = {};
const casos = [], deInicio = [];
const apunta = (l) => (donde, boton, debe, prueba) => { const k = `${donde} › ${boton}`; l.push({ donde, boton, debe, prueba, ...(k in PENDIENTE ? { pendiente: PENDIENTE[k] } : {}) }); };
const caso = apunta(casos), casoInicio = apunta(deInicio);
// ==================== Barra de la ventana ====================
{
  const D = 'Barra de arriba';
  for (const [b, sel, que] of [['Minimizar', '#wb-min', 'WindowMinimise'], ['Maximizar', '#wb-max', 'WindowToggleMaximise'], ['Cerrar', '#wb-close', 'Quit']])
    caso(D, b, 'le pide a Windows eso y solo eso', async (p) => { await p.pulsa(sel); igual((await p.llamadas()).filter((x) => x.startsWith('ventana.')), ['ventana.' + que]); });
  caso(D, 'Doble clic en la barra', 'agranda la ventana; en un botón o en la ruta no', async (p) => {
    await p.doble('.brand'); cierto(await p.llamo('ventana.WindowToggleMaximise'), 'no agranda');
    await p.olvida(); await p.doble('.pill.path'); cierto(!(await p.llamo('ventana.WindowToggleMaximise')), 'agranda al pulsar la ruta');
  });
  caso(D, 'Casa', 'enseña los discos (preguntados otra vez) y «Volver a los resultados» vuelve a lo mismo', async (p) => {
    await entra(p, 'Fotos'); await p.pulsa('#wb-home');
    cierto(await p.hay('#v-home h1'), 'no sale el inicio'); igual((await llamado(p, 'Drives')).length, 1, 'preguntas por los discos');
    await p.pulsa('#back-results'); cierto(await p.hay('#v-results.on'), 'no vuelve'); igual(await ruta(p), en(p, 'Fotos')); igual(await filas(p), ['copia.jpg', 'IMG_1.jpg', 'IMG_2.jpg']);
  });
  caso(D, 'Casa, con un disco de casi 1 TB libre', 'pasa a la unidad siguiente: nada de «1024 GB»', async (p) => {
    await trampa(p, 'Drives', `() => ({ ok: [{ path: 'D:\\\\', label: 'Datos', fs: 'NTFS', kind: 'fijo', total: 2 * 2 ** 40, free: 1023.9 * 2 ** 30 }] })`); await p.pulsa('#wb-home'); await p.hasta(() => p.hay('.drive'), 'no salen los discos');
    const t = await p.texto('.drive'); cierto(/(^|\s)1 TB/.test(t) && !/1024/.test(t), `dice «${t}»`);
  });
  caso(D, 'Etiquetas de arriba', 'dicen qué se ha analizado y en qué modo, sin repetir lo que ya está debajo', async (p) => {
    igual(await p.texto('#pills'), 'Disco de muestra Modo normal'); await evento(p, 'scanned', { ...(await go(p, 'Summary')), isDrive: true, root: 'C:\\', mode: 'mft' }); await p.hasta(async () => (await p.texto('#pills')) === 'Disco C: Modo turbo', 'con un disco en modo turbo no dice «Disco C: Modo turbo»');
  });
  caso(D, 'Cerrar la tarjeta del modo turbo', 'se va para siempre y queda «Activar modo turbo» arriba; nunca las dos a la vez', async (p) => {
    cierto(!(await p.hay('#pill-mode')), 'salen la tarjeta y la etiqueta a la vez'); await p.pulsa('#side-turbo-no'); cierto(!(await p.hay('#side-turbo')), 'no se cierra'); igual(await p.texto('#pill-mode'), 'Activar modo turbo');
    await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); cierto(!(await p.hay('#side-turbo')) && await p.hay('#pill-mode'), 'al volver a abrir sale otra vez la tarjeta'); await p.pulsa('#wb-home'); cierto(!(await p.hay('#turbo-card')), 'en el inicio sigue saliendo');
  });
  caso(D, 'Activar modo turbo (etiqueta)', 'reinicia como administrador con lo que se está mirando', async (p) => { await p.pulsa('#side-turbo-no'); await p.pulsa('#pill-mode'); igual(await llamado(p, 'RestartAdmin'), [[raiz(p)]]); });
  caso(D, 'Activar modo turbo, y se dice que no a Windows', 'lo cuenta y todo sigue igual', async (p) => {
    await trampa(p, 'RestartAdmin', `() => ({ error: 'No se ha concedido el permiso de administrador' })`); await p.pulsa('#side-turbo');
    await aviso(p, 'No se ha concedido el permiso'); cierto(await p.hay('#v-results.on'), 'se va de los resultados');
  });
}

// ==================== Inicio ====================
{
  const D = 'Inicio (sin nada analizado)';
  casoInicio(D, 'Tarjetas de los discos', 'enseñan nombre, tipo, libre y ocupado', async (p) => {
    igual(await p.cuantos('.drive'), 3, 'discos'); const t = await p.texto('.drive', 1);
    cierto(/D:.*Extraíble · exFAT.*5 GB libres.*95 GB de 100 GB/.test(t.replace(/5,00/, '5')), t); igual(await p.js(`document.querySelectorAll('.drive .usage')[1].className + document.querySelectorAll('.drive .usage i')[1].style.width`), 'usage full95%');
    cierto(!(await p.hay('#back-results')), 'enseña «Volver a los resultados» sin resultados');
  });
  casoInicio(D, 'Un disco', 'analiza ese disco y enseña el progreso; un segundo clic no lanza otro', async (p) => {
    await p.doble('.drive'); igual(await llamado(p, 'Scan'), [['C:\\']]); igual(await p.texto('#scan-title'), 'Analizando C:\\');
  });
  casoInicio(D, 'Un disco que no se puede abrir', 'lo dice y vuelve al inicio', async (p) => {
    await trampa(p, 'Scan', `() => ({ error: 'No se puede abrir esa carpeta' })`); await p.pulsa('.drive', { n: 1 }); await aviso(p, 'No se puede abrir'); cierto(await p.hay('#v-home h1'), 'no vuelve al inicio');
  });
  casoInicio(D, 'Elegir una carpeta…', 'analiza la que se elige y enseña lo que hay', async (p) => {
    await p.pulsa('#pick-folder'); await p.hasta(() => p.hay('#list .row-i'), 'no sale el resultado', 10_000);
    igual(await llamado(p, 'Scan'), [[raiz(p)]]); igual((await filas(p)).slice(0, 2), ['Vídeos', 'Descargas']);
  });
  casoInicio(D, 'Elegir una carpeta… y cancelar', 'se queda en el inicio sin analizar nada', async (p) => { await trampa(p, 'PickFolder', `() => ({ ok: '' })`); await p.pulsa('#pick-folder'); await espera(150); igual(await llamado(p, 'Scan'), []); cierto(await p.hay('#v-home h1'), 'se ha ido del inicio'); });
  casoInicio(D, 'Activar modo turbo', 'pide el permiso sin carpeta que volver a analizar; si se niega, lo dice', async (p) => {
    await p.pulsa('#turbo-go'); igual(await llamado(p, 'RestartAdmin'), [['']]);
    await trampa(p, 'RestartAdmin', `() => ({ error: 'No se ha concedido el permiso de administrador' })`); await p.pulsa('#turbo-go'); await aviso(p, 'No se ha concedido');
  });
  casoInicio(D, 'La ✕ de la tarjeta amarilla', 'la quita, y arriba queda «Activar modo turbo»', async (p) => { await p.pulsa('#turbo-no'); cierto(!(await p.hay('#turbo-card')), 'no se quita'); igual(await p.texto('#pills'), 'Activar modo turbo'); });
  casoInicio(D, 'Ajustes', 'se abren también sin nada analizado y se guardan', async (p) => {
    await p.pulsa('#wb-settings'); cierto(await p.hay('#m-settings .modal-card'), 'no se abren'); await trampa(p, 'SaveSettings', '(s) => ({ ok: s })'); await p.pulsa('#s-save'); await aviso(p, 'Ajustes guardados'); igual(await llamado(p, 'Summary'), [], 'pregunta por un análisis que no hay');
  });

  const A = 'Arrastrar a la ventana';
  const arrastra = (p, type, data, x = 600, y = 400) => p.p.pide('Input.dispatchDragEvent', { type, x, y, data });
  const carpeta = (p) => ({ items: [], files: [raiz(p)], dragOperationsMask: 1 });
  const velo = (p) => p.js(`document.querySelector('#veil').classList.contains('on')`);
  casoInicio(A, 'Llevar una carpeta encima y salir', 'sale «Suelta para analizar» y se quita al salir', async (p) => {
    await arrastra(p, 'dragEnter', carpeta(p)); await arrastra(p, 'dragOver', carpeta(p)); await espera(80); cierto(await velo(p), 'no sale el aviso'); igual(await p.texto('#veil h2'), 'Suelta para analizar esta carpeta');
    await arrastra(p, 'dragOver', carpeta(p), 300, 300); await arrastra(p, 'dragOver', carpeta(p), -20, 300); await espera(120); cierto(!(await velo(p)), 'el aviso se queda puesto');
  });
  casoInicio(A, 'Soltar una carpeta', 'la analiza', async (p) => {
    for (const t of ['dragEnter', 'dragOver', 'drop']) { await arrastra(p, t, carpeta(p)); await espera(40); }
    cierto(!(await velo(p)), 'el aviso se queda puesto'); cierto(await p.js('!!window.__pideRutas'), 'al soltarla no pasa nada: la página no pide a Windows la ruta de lo que se suelta (falta window.runtime.OnFileDrop)');
  });
  casoInicio(A, 'Soltar una carpeta (lo que hace la ventana al llegarle la ruta)', 'quita el aviso y analiza esa ruta', async (p) => {
    await evento(p, 'dropped', raiz(p)); igual(await llamado(p, 'Scan'), [[raiz(p)]]); await p.hasta(() => p.hay('#list .row-i'), 'no sale el resultado', 10_000);
  });
  casoInicio(A, 'Llevar un texto encima', 'no ofrece analizarlo: no es una carpeta', async (p) => {
    const d = { items: [{ mimeType: 'text/plain', data: 'hola' }], files: [], dragOperationsMask: 1 };
    await arrastra(p, 'dragEnter', d); await arrastra(p, 'dragOver', d); await espera(80); const v = await velo(p); await arrastra(p, 'dragOver', d, -20, 300); cierto(!v, 'sale «Suelta para analizar esta carpeta» con un texto');
  });

  const S = 'Mientras analiza';
  const empieza = async (p) => { await p.pulsa('.drive'); await p.hasta(() => p.hay('#scan-cancel'), 'no sale el progreso'); };
  casoInicio(S, 'Progreso normal', 'cuenta archivos, carpetas, tamaño y tiempo, y dice por dónde va', async (p) => {
    await empieza(p); await evento(p, 'progress', { mode: 'walk', files: 12345, dirs: 678, bytes: 5 * 2 ** 30, cur: 'C:\\Users', seconds: 2.5 });
    igual([await p.texto('#sc-files'), await p.texto('#sc-dirs'), await p.texto('#sc-bytes'), await p.texto('#sc-time'), await p.texto('#scan-cur')], ['12.345', '678', '5 GB', '2,5 s', 'C:\\Users']); cierto(/Modo normal/.test(await p.texto('#scan-mode')), 'no dice el modo');
  });
  casoInicio(S, 'Progreso en modo turbo', 'la barra avanza con lo leído', async (p) => {
    await empieza(p); await evento(p, 'progress', { mode: 'mft', done: 250, total: 1000, files: 0, seconds: 1 }); igual(await p.js(`document.querySelector('#scan-bar i').style.width`), '25%'); igual(await p.texto('#sc-dirs'), '25 %'); cierto(/Modo turbo/.test(await p.texto('#scan-mode')), 'no dice el modo');
  });
  casoInicio(S, 'Cancelar', 'para el análisis y vuelve al inicio sin quejarse', async (p) => {
    await empieza(p); await p.pulsa('#scan-cancel'); igual((await llamado(p, 'CancelScan')).length, 1); await evento(p, 'scanfail', { cancelled: true }); await espera(100); cierto(await p.hay('#v-home h1'), 'no vuelve'); cierto(!(await p.hay('.toast.error')), 'lo cuenta como un fallo');
  });
  casoInicio(S, 'Falla a medias', 'dice por qué y vuelve al inicio; se puede volver a empezar', async (p) => {
    await empieza(p); await evento(p, 'scanfail', { error: 'el disco no está listo' }); await aviso(p, 'No se pudo analizar: el disco no está listo'); cierto(await p.hay('#v-home h1'), 'no vuelve'); await p.pulsa('.drive', { n: 1 }); igual((await llamado(p, 'Scan')).length, 2, 'no deja volver a empezar');
  });
  casoInicio(S, 'Soltar otra carpeta', 'no se hace caso hasta que acabe', async (p) => { await empieza(p); await evento(p, 'dropped', raiz(p)); await espera(100); igual((await llamado(p, 'Scan')).length, 1); });
}
caso('Mientras analiza', 'Cancelar con un análisis anterior', 'vuelve a los resultados que ya había, intactos', async (p) => {
  await entra(p, 'Fotos'); await p.pulsa('#wb-home'); await trampa(p, 'PickFolder', `() => ({ ok: 'D:\\\\Otra' })`); await p.pulsa('#pick-folder'); await p.hasta(() => p.hay('#scan-cancel')); await p.pulsa('#scan-cancel'); await evento(p, 'scanfail', { cancelled: true }); await espera(120);
  cierto(await p.hay('#v-results.on'), 'no vuelve a los resultados'); igual(await ruta(p), en(p, 'Fotos')); igual((await filas(p)).length, 3);
});
caso('Mientras analiza', 'Al acabar con un aviso', 'lo enseña (no se ha podido leer el índice del disco)', async (p) => { const s = await go(p, 'Summary'); await evento(p, 'scanned', { ...s, note: 'No se ha podido leer el índice del disco: se ha usado el modo normal.' }); await aviso(p, 'No se ha podido leer el índice'); });

// ==================== Barra de la carpeta ====================
{
  const D = 'Barra de la carpeta';
  caso(D, 'Atrás', 'vuelve por donde se ha venido, una a una, y se apaga al principio', async (p) => {
    cierto(await p.js(`document.querySelector('#nav-back').disabled`), 'encendido sin haber entrado en nada');
    await entra(p, 'Vídeos', '2025'); await p.pulsa('#nav-back'); await estaEn(p, 'Vídeos'); await p.pulsa('#nav-back'); await estaEn(p); await espera(60); cierto(await p.js(`document.querySelector('#nav-back').disabled`), 'no se apaga');
  });
  caso(D, 'Atrás después de subir', 'vuelve a la carpeta de la que se ha subido', async (p) => { await entra(p, 'Fotos'); await p.pulsa('#nav-up'); await estaEn(p); await p.pulsa('#nav-back'); await estaEn(p, 'Fotos'); });
  caso(D, 'Atrás, en una lista larga', 'deja señalada la carpeta de la que se vuelve, como hace «Subir»', async (p) => { await entra(p, 'Documentos'); await p.pulsa('#nav-back'); await estaEn(p); await espera(150); igual(await enfocada(p), 'Documentos', 'fila señalada'); });
  caso(D, 'Adelante', 'deshace el «Atrás» y se apaga al entrar en otra', async (p) => {
    const off = () => p.js(`document.querySelector('#nav-fwd').disabled`); cierto(await off(), 'encendido sin haber vuelto'); await entra(p, 'Vídeos', '2025'); await p.pulsa('#nav-back'); await estaEn(p, 'Vídeos'); await p.pulsa('#nav-back'); await estaEn(p); await p.pulsa('#nav-fwd'); await estaEn(p, 'Vídeos'); await espera(60); await p.pulsa('#nav-fwd'); await estaEn(p, 'Vídeos', '2025'); await espera(60); cierto(await off(), 'no se apaga al final');
    await p.pulsa('#nav-back'); await estaEn(p, 'Vídeos'); await p.pulsa('#nav-up'); await estaEn(p); await espera(60); cierto(await off(), 'sigue encendido después de ir por otro camino');
  });
  caso(D, 'Subir un nivel', 'sube, señala la carpeta de la que se viene y se apaga arriba del todo', async (p) => {
    await entra(p, 'Vídeos', '2025'); await p.pulsa('#nav-up'); await estaEn(p, 'Vídeos'); await espera(100); igual(await enfocada(p), '2025'); await p.pulsa('#nav-up'); await estaEn(p); await espera(100); igual(await enfocada(p), 'Vídeos'); cierto(await p.js(`document.querySelector('#nav-up').disabled`), 'no se apaga');
  });
  caso(D, 'Nombres de la ruta', 'cada uno lleva a su carpeta; en el último no pasa nada', async (p) => {
    await entra(p, 'proyecto', 'node_modules', 'lib'); await p.pulsa('#crumbs .crumb:texto(lib)'); igual((await llamado(p, 'Listing')).length, 3); await p.pulsa('#crumbs .crumb:texto(proyecto)'); await estaEn(p, 'proyecto'); await p.pulsa('#crumbs .crumb.root'); await estaEn(p);
  });
  caso(D, 'Subir, Atrás y la ruta desde Limpieza, Duplicados, Programas o Qué ha crecido', 'llevan a Carpetas', async (p) => {
    for (const t of ['limpieza', 'duplicados', 'programas', 'crecido']) { await entra(p, 'Vídeos'); await tab(p, t); await p.pulsa('#nav-up'); await estaEn(p); igual(await pestaña(p), 'explorar', `«Subir» desde ${t}`); await tab(p, t); await p.pulsa('#nav-back'); await estaEn(p, 'Vídeos'); igual(await pestaña(p), 'explorar', `«Atrás» desde ${t}`); await p.pulsa('#crumbs .root'); await estaEn(p); }
  });
  caso(D, 'Copiar la ruta', 'copia la de la carpeta que se ve y lo dice; si falla, también', async (p) => {
    await entra(p, 'Fotos'); await p.pulsa('#copy-path'); await aviso(p, 'Ruta copiada'); const [[id]] = await llamado(p, 'CopyPath'); igual((await go(p, 'Listing', id)).path, en(p, 'Fotos')); cierto(await p.js(`document.querySelector('#copy-path').classList.contains('done')`), 'el botón no lo marca');
    await trampa(p, 'CopyPath', `() => ({ error: 'El portapapeles está ocupado' })`); await p.pulsa('#copy-path'); await aviso(p, 'El portapapeles está ocupado');
  });
  caso(D, 'Volver a leer', 'salen los archivos nuevos, se van los borrados y cambian los totales', async (p) => {
    await entra(p, 'Fotos'); crea(p, 'Fotos/nueva.jpg', 5_000_000); rmSync(en(p, 'Fotos', 'IMG_2.jpg')); await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada');
    igual(await filas(p), ['nueva.jpg', 'copia.jpg', 'IMG_1.jpg']); cierto((await p.texto('#disk')).includes(`${(await go(p, 'Summary')).files} archivos`), 'el panel no cuenta lo nuevo'); await p.pulsa('#nav-back'); await espera(100); igual((await filas(p))[0], 'Vídeos'); cierto(/7,1 MB/.test(await p.texto(await fila(p, 'Fotos'))), await p.texto(await fila(p, 'Fotos')));
  });
  caso(D, 'Volver a leer, con carpetas nuevas', 'el panel de la derecha cuenta bien las carpetas', async (p) => {
    const n = (await go(p, 'Summary')).dirs; for (const x of ['a', 'b', 'c']) crea(p, `Vacía/${x}/uno.txt`, 10); await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(80); cierto((await p.texto('#disk')).includes(`${n + 3} carpetas`), `tenía que decir ${n + 3} carpetas: ${await p.texto('#disk .stats')}`);
  });
  caso(D, 'Volver a leer una carpeta que ya no existe', 'sube a la de encima y la quita', async (p) => {
    await entra(p, 'Fotos'); rmSync(en(p, 'Fotos'), { recursive: true }); await p.pulsa('#refresh'); await estaEn(p); await espera(100); cierto(!(await filas(p)).includes('Fotos'), 'sigue en la lista');
  });
  caso(D, 'Volver a leer › Cancelar', 'para la lectura y dice que se queda como estaba', async (p) => {
    await trampa(p, 'Refresh', `() => new Promise((r) => { window.__suelta = r; })`); await p.pulsa('#refresh'); await evento(p, 'busy', 'Actualizando carpeta… 1.234 archivos'); await evento(p, 'busycancel', true); await espera(250);
    igual(await p.texto('#busy-t'), 'Actualizando carpeta… 1.234 archivos'); await p.pulsa('#busy-x'); igual((await llamado(p, 'CancelRefresh')).length, 1);
    await p.js(`window.__suelta({ error: 'cancelado' }); 0`); await evento(p, 'busycancel', false); await evento(p, 'busy', ''); await aviso(p, 'Cancelado: la carpeta se queda como estaba'); cierto(!(await p.hay('.toast.error')), 'lo cuenta como un fallo'); await espera(250); igual(await p.js(`getComputedStyle(document.querySelector('#busy')).opacity`), '0');
  });
  caso(D, 'Volver a leer con cosas marcadas', 'lo marcado sigue marcado, o se quita del todo: nunca «2 seleccionados» sin nada marcado', async (p) => {
    await entra(p, 'Fotos'); for (const x of ['IMG_1.jpg', 'IMG_2.jpg']) await p.pulsa(`${await fila(p, x)} .ckz`); await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(150);
    const n = (await marcadas(p)).length, barra = await p.js(`document.querySelector('#selbar').classList.contains('on') ? +document.querySelector('#sel-count').textContent.split(' ')[0] : 0`); igual(barra, n, 'marcadas según la barra de abajo y según la lista');
  });
  caso(D, 'Volver a leer con cosas marcadas, y borrarlas', 'se borran las que se enseñan', async (p) => {
    await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); await p.pulsa('#nav-up'); await estaEn(p); await espera(80); await p.pulsa(`${await fila(p, 'Documentos')} .ckz`); await entra(p, 'Fotos');
    await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(100); if (!(await p.hay('#selbar.on #sel-delete'))) return; await p.pulsa('#sel-delete'); await ventanaBorrar(p); const t = await p.texto('#del-list'); await p.pulsa('#del-go'); await aviso(p, 'En la papelera');
    if (t.includes('IMG_1.jpg')) cierto(!existsSync(en(p, 'Fotos', 'IMG_1.jpg')), 'la ventana decía que borraba IMG_1.jpg y sigue en el disco, sin avisar');
  });
}

// ==================== Carpetas: la lista ====================
{
  const D = 'Carpetas › la lista';
  caso(D, 'Lo que enseña', 'de mayor a menor, con su tamaño, sus archivos y su parte del total', async (p) => {
    const L = await go(p, 'Listing', (await go(p, 'Summary')).rootId); igual(await filas(p), L.items.map((x) => x.name)); igual(L.items.map((x) => x.size), L.items.map((x) => x.size).sort((a, b) => b - a));
    igual(await p.texto(`${await fila(p, 'Vídeos')} .sz`), '9,5 MB'); cierto(/^260 /.test(await p.js(`[...document.querySelectorAll('#list .row-i')].find((r) => /^Muchos/.test(r.innerText.trim())).querySelectorAll('.num')[0].textContent + ' '`)), 'archivos de Muchos');
  });
  caso(D, 'Clic en una carpeta', 'entra en ella', async (p) => { await entra(p, 'Fotos'); igual(await filas(p), ['copia.jpg', 'IMG_1.jpg', 'IMG_2.jpg']); });
  caso(D, 'Doble clic en una carpeta (la costumbre de Windows)', 'entra en esa y ya está: no abre ni entra en lo que hay dentro', async (p) => {
    crea(p, 'Vídeos/juego.exe', 60_000_000); await analiza(p); igual((await filas(p))[0], 'Vídeos'); await dobleClic(p, await fila(p, 'Vídeos')); const l = await llamado(p, 'Open');
    const id = await go(p, 'Locate', en(p, 'Vídeos')), n = (await go(p, 'Listing', id)).items; igual(l.map(([x]) => n.find((y) => y.id === x)?.name), [], 'archivos de dentro que ha abierto Windows'); igual(await ruta(p), en(p, 'Vídeos'));
  });
  caso(D, 'Doble clic en una carpeta con más carpetas dentro', 'entra en esa y ya está', async (p) => {
    crea(p, 'Vídeos/2024/x.mp4', 30_000_000); await analiza(p); igual((await filas(p))[0], 'Vídeos'); await dobleClic(p, await fila(p, 'Vídeos')); igual(await ruta(p), en(p, 'Vídeos'));
  });
  caso(D, 'Clic en un archivo', 'lo señala sin abrirlo ni marcarlo', async (p) => { await entra(p, 'Fotos'); await p.pulsa(await fila(p, 'IMG_1.jpg')); igual(await enfocada(p), 'IMG_1.jpg'); igual(await marcadas(p), []); igual(await llamado(p, 'Open'), []); });
  caso(D, 'Doble clic en un archivo', 'lo abre, una vez', async (p) => { await entra(p, 'Fotos'); await dobleClic(p, await fila(p, 'IMG_1.jpg')); const l = await llamado(p, 'Open'); igual(l.length, 1); const L = await go(p, 'Listing', (await go(p, 'Locate', en(p, 'Fotos')))); igual(L.items.find((x) => x.id === l[0][0]).name, 'IMG_1.jpg'); });
  caso(D, 'Doble clic en un archivo que Windows no sabe abrir', 'lo dice', async (p) => { await entra(p, 'Fotos'); await trampa(p, 'Open', `() => ({ error: 'No hay ningún programa para abrirlo' })`); await dobleClic(p, await fila(p, 'IMG_1.jpg')); await aviso(p, 'No hay ningún programa para abrirlo'); });
  caso(D, 'Franja izquierda (la casilla)', 'marca en cualquier punto, del borde al icono, y nunca entra', async (p) => {
    const f = await fila(p, 'Fotos'), icono = await p.js(`(() => { const r = document.querySelector(${J(f)}); return r.querySelector('.ic').getBoundingClientRect().x - r.getBoundingClientRect().x; })()`);
    for (const dx of [1, 6, 14, 22, icono - 3]) { await clicEn(p, f, { dx }); igual(await marcadas(p), ['Fotos'], `a ${dx} px del borde`); await clicEn(p, f, { dx }); igual(await marcadas(p), []); } igual(await ruta(p), raiz(p));
    await clicEn(p, f, { dx: icono + 6 }); await estaEn(p, 'Fotos');
  });
  caso(D, 'Casillas de varias', 'la barra de abajo cuenta y suma lo marcado', async (p) => {
    await entra(p, 'Fotos'); for (const x of ['IMG_1.jpg', 'IMG_2.jpg']) await p.pulsa(`${await fila(p, x)} .ckz`); igual(await p.texto('#sel-count'), '2 elementos seleccionados'); igual(await p.texto('#sel-size'), '1,6 MB en total'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); igual(await p.texto('#sel-count'), '1 elemento seleccionado');
  });
  caso(D, 'Casilla de la cabecera', 'marca todas; con algunas, sale a medias y las completa; con todas, las quita', async (p) => {
    await entra(p, 'Fotos'); const ck = () => p.js(`document.querySelector('#list .hk').className`); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); await espera(60); cierto(/some/.test(await ck()), 'no sale a medias');
    await p.pulsa('#list [data-all]'); igual((await marcadas(p)).length, 3); cierto(/\bon\b/.test(await ck()), 'no sale marcada'); await p.pulsa('#list [data-all]'); igual(await marcadas(p), []); cierto(!(await p.hay('#selbar.on')), 'la barra se queda');
  });
  caso(D, 'Mayús+clic', 'marca el rango y se puede encoger; no entra en las carpetas', async (p) => {
    const n = await filas(p), f = (i) => `#list .row-i[data-i="${i}"]`; await clicEn(p, f(1), { dx: 10 }); await clicEn(p, f(4), { mods: 8 }); igual(await marcadas(p), n.slice(1, 5)); await clicEn(p, f(2), { mods: 8 }); igual(await marcadas(p), n.slice(1, 3)); igual(await ruta(p), raiz(p));
  });
  caso(D, 'Ctrl+clic', 'marca y desmarca sueltas, sin entrar', async (p) => { const n = await filas(p), f = (i) => `#list .row-i[data-i="${i}"]`; await clicEn(p, f(0), { mods: 2 }); await clicEn(p, f(3), { mods: 2 }); igual(await marcadas(p), [n[0], n[3]]); await clicEn(p, f(0), { mods: 2 }); igual(await marcadas(p), [n[3]]); igual(await ruta(p), raiz(p)); });
  caso(D, 'Lo marcado al cambiar de carpeta', 'se guarda y sigue contando', async (p) => { await p.pulsa(`${await fila(p, 'Música')} .ckz`); await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); igual(await p.texto('#sel-count'), '2 elementos seleccionados'); await p.pulsa('#nav-up'); await estaEn(p); await espera(80); igual(await marcadas(p), ['Música']); });
  caso(D, 'Marcar una carpeta y algo de dentro', 'el total no cuenta dos veces lo mismo', async (p) => {
    await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await entra(p, 'Fotos'); await p.pulsa('#list [data-all]'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); igual(await p.texto('#del-total b'), '3,1 MB', 'espacio que se libera (la carpeta entera ocupa 3,1 MB)');
  });
  caso(D, 'Quitar selección', 'desmarca todo y esconde la barra', async (p) => { await p.pulsa('#list [data-all]'); await p.pulsa('#sel-clear'); await espera(60); igual(await marcadas(p), []); cierto(!(await p.hay('#selbar.on')), 'la barra se queda'); });
  caso(D, 'La barra de abajo, con la lista hasta el final', 'no tapa la última fila', async (p) => {
    await entra(p, 'Muchos'); await p.pulsa('#list [data-all]'); await p.js(`document.querySelector('#list .lscroll').scrollTop = 1e6; 0`); await espera(300);
    const r = await p.js(`(() => { const f = document.querySelector('#list .row-i[data-i="259"]').getBoundingClientRect(), b = document.querySelector('#selbar').getBoundingClientRect(); return [Math.round(f.bottom), Math.round(b.top)]; })()`); cierto(r[0] <= r[1] + 2, `la última fila acaba en ${r[0]} y la barra empieza en ${r[1]}: no hay forma de verla entera`);
  });
  const orden = (p, k) => p.pulsa(`#list .lhead [data-k="${k}"]`);
  caso(D, 'Cabecera «Nombre»', 'ordena de la A a la Z; otra vez, al revés', async (p) => { const n = (await filas(p)).sort((a, b) => a.localeCompare(b, 'es', { numeric: true })); await orden(p, 'name'); await espera(60); const uno = await filas(p); await orden(p, 'name'); await espera(60); igual(uno, n, 'primer clic'); igual(await filas(p), n.slice().reverse(), 'segundo clic'); });
  caso(D, 'Cabecera «Tamaño»', 'le da la vuelta y otra vez lo deja como estaba', async (p) => { const n = await filas(p); await orden(p, 'size'); await espera(60); igual((await filas(p)).at(-1), n[0]); await orden(p, 'size'); await espera(60); igual((await filas(p))[0], n[0]); });
  caso(D, 'Cabecera «Archivos»', 'ordena por cuántos hay dentro', async (p) => { await orden(p, 'files'); await espera(60); igual((await filas(p)).slice(0, 2), ['Muchos', 'Descargas']); });
  caso(D, 'Cabecera «Modificado»', 'lo más reciente primero, y se guarda al cambiar de carpeta', async (p) => {
    await entra(p, 'Fotos'); const d = Date.now() / 1000; utimesSync(en(p, 'Fotos/IMG_2.jpg'), d - 100, d - 100); utimesSync(en(p, 'Fotos/IMG_1.jpg'), d - 9e6, d - 9e6); utimesSync(en(p, 'Fotos/copia.jpg'), d - 9e5, d - 9e5); await analiza(p); await orden(p, 'mtime'); await entra(p, 'Fotos'); igual(await filas(p), ['IMG_2.jpg', 'copia.jpg', 'IMG_1.jpg']);
  });
  caso(D, 'Papelera de una fila', 'pregunta solo por esa, aunque haya otras marcadas', async (p) => { await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await p.encima(await fila(p, 'Música')); await p.pulsa(`${await fila(p, 'Música')} [data-del]`); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Borrar «Música»?'); igual(await p.cuantos('#del-list .del-it'), 1); });
  caso(D, 'Rueda en una lista larga', 'enseña las filas que tocan, sin huecos', async (p) => {
    await entra(p, 'Muchos'); await p.rueda('#list .lscroll', 3000); await espera(150); const r = await p.js(`(() => { const s = document.querySelector('#list .lscroll'), a = s.scrollTop / 40; return { i: [...s.querySelectorAll('.row-i')].map((x) => +x.dataset.i).sort((a, b) => a - b), a: Math.floor(a), b: Math.ceil(a + s.clientHeight / 40) - 1 }; })()`);
    cierto(r.a > 20, 'no baja'); cierto(r.i[0] <= r.a && r.i.at(-1) >= Math.min(259, r.b), J(r)); igual(r.i.length, r.i.at(-1) - r.i[0] + 1);
  });
  caso(D, 'Más de 2.500 elementos', '«Ver más» dice cuántos quedan y cuánto suman', async (p) => { await retoca(p, 'Listing', '(d) => ({ ...d, more: 12345, moreSize: 5 * 2 ** 20 })'); await entra(p, 'Fotos'); igual(await p.texto('#list .more-row'), 'Ver más quedan 12.345 (5 MB)'); });
  caso(D, 'Ver más, y ordenar', 'trae los que faltan, y al ordenar cuentan todos, no solo los que se ven', async (p) => {
    for (let i = 0; i < 2600; i++) crea(p, `Montones/f${String(i).padStart(4, '0')}.txt`, 5000 - i); await analiza(p); await entra(p, 'Montones'); const n = () => p.js(`document.querySelector('#list .lspace').clientHeight / 40`), fin = () => p.js(`document.querySelector('#list .lscroll').scrollTop = 1e7; 0`);
    igual(await n(), 2501, 'filas (con la de «Ver más»)'); await fin(); await espera(150); await p.pulsa('#list .more-row'); await p.hasta(async () => (await n()) === 2600, 'no trae las que faltan'); igual(await enfocada(p), 'f2500.txt', 'señala la primera de las nuevas');
    await p.pulsa('#list .lhead [data-k="size"]'); await espera(200); await p.js(`document.querySelector('#list .lscroll').scrollTop = 0; 0`); await espera(120); igual((await filas(p))[0], 'f2599.txt', 'la más pequeña de todas'); await p.pulsa('#nav-up'); await estaEn(p);
    await espera(80); await entra(p, 'Montones'); igual((await filas(p))[0], 'f2599.txt', 'al volver a entrar con ese orden'); await p.pulsa('#list .lhead [data-k="name"]'); await espera(200); igual((await filas(p))[0], 'f0000.txt'); await p.pulsa('#list .lhead [data-k="name"]'); await espera(200); igual((await filas(p))[0], 'f2599.txt', 'nombre al revés');
  });
  caso(D, 'Etiquetas', '«enlace», «sin acceso», «en la nube» y «enlace duro» salen donde tocan', async (p) => {
    await retoca(p, 'Listing', '(d) => (d.items.forEach((x, i) => { x.flags |= [8, 2, 64][i] || 0; }), d)'); await entra(p, 'Fotos'); igual(await p.js(`[...document.querySelectorAll('#list .row-i .tag')].map((x) => x.textContent)`), ['enlace', 'sin acceso', 'en la nube']);
  });
  caso(D, 'Carpeta vacía', 'lo dice y no enseña la casilla de arriba', async (p) => { await entra(p, 'Vacía'); igual(await p.texto('#list .empty'), 'Carpeta vacía'); cierto(!(await p.hay('#list .hk')), 'sale una casilla para marcar nada'); });
  caso(D, 'Nombres raros', 'tildes, emojis y signos se ven bien y se entra en ellos', async (p) => { const n = 'ñandú & café 100% 🎉 ’'; crea(p, `${n}/a.txt`, 20_000_000); await analiza(p); await entra(p, n); igual(await filas(p), ['a.txt']); });
  caso(D, 'Una carpeta que se borró por fuera', 'al abrir un archivo de dentro no se queda callado', async (p) => { await entra(p, 'Fotos'); await trampa(p, 'Open', `() => ({ error: 'No se encuentra el archivo' })`); await p.pulsa(await fila(p, 'IMG_1.jpg')); await p.tecla('Enter'); await aviso(p, 'No se encuentra el archivo'); });
}

// ==================== Carpetas: teclado ====================
{
  // el botón de atrás de verdad haría que Chrome cambiara de página: en el programa no hay a dónde ir
  const botonRaton = (p, button) => p.js(`(() => { const e = document.querySelector('#list .lscroll'); for (const t of ['mousedown', 'mouseup']) e.dispatchEvent(new MouseEvent(t, { button: ${button}, bubbles: true })); })()`);
  const D = 'Carpetas › teclado', lista = (p) => p.js(`document.querySelector('#list').focus(); 0`);
  caso(D, 'Flechas nada más analizar', 'bajan por la lista sin tener que pulsar antes en ella', async (p) => { await p.tecla('ArrowDown'); await espera(60); igual(await enfocada(p), 'Vídeos', 'fila señalada'); });
  caso(D, 'Flechas, Inicio, Fin y Av Pág', 'mueven la fila señalada y la lista la sigue', async (p) => {
    await entra(p, 'Muchos'); await p.tecla('ArrowDown'); await p.tecla('ArrowDown'); await espera(60); const n = await filas(p); igual(await enfocada(p), n[1]); await p.tecla('ArrowUp'); await p.tecla('ArrowUp'); await espera(60); igual(await enfocada(p), n[0]);
    await p.tecla('End'); await espera(120); igual(await enfocada(p), (await filas(p)).at(-1)); cierto(await p.js(`(() => { const f = document.querySelector('#list .row-i.focus').getBoundingClientRect(), s = document.querySelector('#list .lscroll').getBoundingClientRect(); return f.bottom <= s.bottom + 1 && f.top >= s.top; })()`), 'la última no se ve'); await p.tecla('Home'); await espera(120); igual(await enfocada(p), n[0]); await p.tecla('PageDown'); await espera(120); cierto(+(await p.js(`document.querySelector('#list .row-i.focus').dataset.i`)) > 5, 'Av Pág no baja una página');
  });
  caso(D, 'Intro y Retroceso', 'entra en la señalada y vuelve arriba', async (p) => { await lista(p); await p.tecla('ArrowDown'); await p.tecla('Enter'); await estaEn(p, 'Vídeos'); await espera(60); await p.tecla('Backspace'); await estaEn(p); });
  caso(D, 'Alt+←', 'vuelve atrás', async (p) => { await entra(p, 'Fotos'); await p.tecla('ArrowLeft', { mods: 1 }); await estaEn(p); });
  caso(D, 'Botón de atrás del ratón', 'vuelve atrás', async (p) => { await entra(p, 'Fotos'); await botonRaton(p, 3); await estaEn(p); });
  caso(D, 'Botón de atrás del ratón con una pregunta abierta', 'no mueve lo de detrás', async (p) => { await entra(p, 'Fotos'); await p.tecla('ArrowDown'); await p.tecla('Delete'); await ventanaBorrar(p); await botonRaton(p, 3); await espera(200); igual(await ruta(p), en(p, 'Fotos')); });
  caso(D, 'Botón de adelante del ratón y Alt+→', 'deshacen el «Atrás», como en el Explorador', async (p) => { await entra(p, 'Fotos'); await p.pulsa('#nav-back'); await estaEn(p); await p.tecla('ArrowRight', { mods: 1 }); await espera(200); igual(await ruta(p), en(p, 'Fotos')); await botonRaton(p, 3); await estaEn(p); await espera(60); await botonRaton(p, 4); await estaEn(p, 'Fotos'); });
  caso(D, 'Flechas al cambiar de carpeta con un botón', 'siguen siendo de la lista', async (p) => { await entra(p, 'Vídeos', '2025'); await p.pulsa('#nav-up'); await estaEn(p, 'Vídeos'); await espera(80); await p.pulsa('#crumbs .root'); await estaEn(p); await espera(80); await p.tecla('ArrowDown'); await espera(60); igual(await enfocada(p), 'Vídeos'); });
  caso(D, 'Cabeceras, tipos y copias', 'también valen con Intro y Espacio', async (p) => {
    const foco = (s) => p.js(`document.querySelector(${J(s)}).focus(); 0`); await foco('#list .lhead [data-k="name"]'); await p.tecla('Enter'); await espera(80); igual((await filas(p))[0], '$RECYCLE.BIN'); igual(await p.js('document.activeElement.dataset.k'), 'name', 'el teclado sigue en la cabecera'); await p.tecla(' '); await espera(80); cierto((await filas(p))[0] !== '$RECYCLE.BIN', 'no se invierte');
    await foco('#types .trow'); await p.tecla('Enter'); await espera(200); igual(await pestaña(p), 'grandes'); await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('.dfile'), 'no acaba', 15_000); await foco('.dfile'); await p.tecla(' '); igual(await p.atributo('.dfile', 'aria-checked'), 'true'); igual(await p.texto('#sel-count'), '1 elemento seleccionado');
  });
  caso(D, 'Escape', 'quita la selección si no hay nada abierto; en el buscador, no', async (p) => { await entra(p, 'Fotos'); await p.pulsa('#list [data-all]'); await p.derecho(await fila(p, 'IMG_1.jpg')); await p.hasta(() => p.hay('#ctx button')); await p.tecla('Escape'); igual((await marcadas(p)).length, 3, 'con el menú abierto, marcadas'); await p.tecla('Escape'); await espera(60); igual((await marcadas(p)).length, 0); cierto(!(await p.hay('#selbar.on')), 'la barra se queda'); });
  caso(D, 'Espacio y Mayús+flechas', 'marcan sin entrar', async (p) => { await lista(p); await p.tecla('ArrowDown'); await p.tecla(' '); await espera(60); const n = await filas(p); igual(await marcadas(p), [n[0]]); await p.tecla('ArrowDown', { mods: 8 }); await p.tecla('ArrowDown', { mods: 8 }); await espera(60); igual(await marcadas(p), n.slice(0, 3)); await p.tecla('ArrowUp', { mods: 8 }); await espera(60); igual(await marcadas(p), n.slice(0, 2)); });
  caso(D, 'Ctrl+A', 'marca todas y otra vez las quita', async (p) => { await entra(p, 'Fotos'); await p.tecla('a', { mods: 2 }); await espera(60); igual((await marcadas(p)).length, 3); await p.tecla('a', { mods: 2 }); await espera(60); igual((await marcadas(p)).length, 0); });
  caso(D, 'Supr y Mayús+Supr', 'preguntan por la señalada; con Mayús, ya puesto «para siempre»', async (p) => {
    await entra(p, 'Fotos'); await p.tecla('ArrowDown'); await p.tecla('Delete'); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Borrar «copia.jpg»?'); igual(await p.valor('#del-perm'), false); await p.tecla('Escape'); await p.tecla('Delete', { mods: 8 }); await ventanaBorrar(p); igual(await p.valor('#del-perm'), true); igual(await p.texto('#del-go'), 'Borrar para siempre');
  });
  caso(D, 'F5', 'vuelve a leer la carpeta', async (p) => { await entra(p, 'Fotos'); crea(p, 'Fotos/nueva.jpg', 5_000_000); await p.tecla('F5'); await aviso(p, 'Carpeta actualizada'); igual((await filas(p))[0], 'nueva.jpg'); });
  caso(D, 'Ctrl+F', 'va al buscador, con lo escrito ya cogido', async (p) => { await p.tecla('f', { mods: 2 }); await espera(80); igual(await p.js('document.activeElement.id'), 'q'); igual(await pestaña(p), 'buscar'); });
  caso(D, 'Ctrl+F con el Bloq Mayús puesto', 'también va al buscador', async (p) => { await p.tecla('F', { mods: 2 }); await espera(80); igual(await p.js('document.activeElement.id'), 'q'); });
  caso(D, 'Retroceso escribiendo en el buscador', 'borra letras y no sube de carpeta', async (p) => { await entra(p, 'Fotos'); await escribeQ(p, 'img'); await p.tecla('Backspace'); await espera(150); igual(await p.valor('#q'), 'im'); igual(await ruta(p), en(p, 'Fotos')); });
}

// ==================== Menú del botón derecho ====================
{
  const D = 'Menú del botón derecho', menu = async (p, nombre, op, l) => { await p.derecho(await fila(p, nombre, l)); await p.hasta(() => p.hay('#ctx button'), 'no sale el menú'); if (op) { await p.pulsa(`#ctx button:texto(${op})`); await espera(100); } };
  caso(D, 'En un archivo', 'ofrece abrir, enseñar, copiar y borrar; en una carpeta, además entrar y volver a leer', async (p) => {
    const op = () => p.js(`[...document.querySelectorAll('#ctx button')].map((b) => b.textContent.trim())`); await menu(p, 'Fotos'); igual(await op(), ['Entrar en la carpeta', 'Mostrar en el Explorador', 'Copiar ruta', 'Volver a leer esta carpeta', 'Mover a otro disco…', 'Comprimir sin borrar…', 'Guardar esta lista…', 'Enviar a la papelera…', 'Borrar para siempre…']); igual(await p.texto('#ctx .ch'), 'Fotos · 3,1 MB');
    await p.tecla('Escape'); cierto(!(await p.hay('#ctx')), 'Escape no lo cierra'); await entra(p, 'Fotos'); await menu(p, 'IMG_1.jpg'); igual(await op(), ['Abrir', 'Ver en grande', 'Mostrar en el Explorador', 'Copiar ruta', 'Mover a otro disco…', 'Guardar esta lista…', 'Enviar a la papelera…', 'Borrar para siempre…']);
  });
  caso(D, 'Abrir, Mostrar y Copiar', 'lo hacen con ese archivo', async (p) => {
    await entra(p, 'Fotos'); const id = (await go(p, 'Listing', await go(p, 'Locate', en(p, 'Fotos')))).items.find((x) => x.name === 'IMG_1.jpg').id;
    for (const [op, m] of [['Abrir', 'Open'], ['Mostrar en el Explorador', 'Reveal'], ['Copiar ruta', 'CopyPath']]) { await menu(p, 'IMG_1.jpg', op); igual(await llamado(p, m), [[id]], op); cierto(!(await p.hay('#ctx')), 'el menú se queda abierto'); } await aviso(p, 'Ruta copiada');
  });
  caso(D, 'Entrar en la carpeta', 'entra', async (p) => { await menu(p, 'Fotos', 'Entrar en la carpeta'); await estaEn(p, 'Fotos'); });
  caso(D, 'Volver a leer esta carpeta', 'relee solo esa, sin moverse de sitio', async (p) => { crea(p, 'Fotos/nueva.jpg', 5_000_000); await menu(p, 'Fotos', 'Volver a leer'); await aviso(p, 'Carpeta actualizada'); igual(await ruta(p), raiz(p)); cierto(/7,8 MB/.test(await p.texto(await fila(p, 'Fotos'))), await p.texto(await fila(p, 'Fotos'))); });
  caso(D, 'Enviar a la papelera… y Borrar para siempre…', 'abren la pregunta, cada uno con lo suyo ya puesto', async (p) => { await menu(p, 'Música', 'Enviar a la papelera'); await ventanaBorrar(p); igual([await p.texto('#del-title'), await p.valor('#del-perm')], ['¿Borrar «Música»?', false]); await p.tecla('Escape'); await menu(p, 'Música', 'Borrar para siempre'); await ventanaBorrar(p); igual(await p.valor('#del-perm'), true); });
  caso(D, 'Con varias marcadas, sobre una de ellas', 'borrar vale para todas las marcadas, como en el Explorador', async (p) => { await entra(p, 'Fotos'); await p.pulsa('#list [data-all]'); await menu(p, 'IMG_1.jpg', 'Enviar a la papelera'); await ventanaBorrar(p); igual(await p.cuantos('#del-list .del-it'), 3, 'cosas que se van a borrar con 3 marcadas'); });
  caso(D, 'Con varias marcadas: lo que dice', 'cuántas son y cuánto suman; sobre una sin marcar, solo esa', async (p) => {
    await entra(p, 'Fotos'); for (const x of ['IMG_1.jpg', 'IMG_2.jpg']) await p.pulsa(`${await fila(p, x)} .ckz`); await menu(p, 'IMG_1.jpg'); igual(await p.texto('#ctx .ch'), '2 elementos · 1,6 MB'); igual(await p.js(`[...document.querySelectorAll('#ctx button')].map((b) => b.textContent.trim())`), ['Copiar las rutas', 'Mover a otro disco…', 'Guardar lista de lo marcado…', 'Enviar a la papelera…', 'Borrar para siempre…']);
    await p.pulsa('#ctx button:texto(Copiar las rutas)'); await aviso(p, '2 rutas copiadas'); igual((await llamado(p, 'CopyPaths'))[0][0].length, 2); await menu(p, 'copia.jpg'); igual(await p.texto('#ctx .ch'), 'copia.jpg · 1,4 MB');
  });
  const guardado = (p) => join(p.fuente.srv.base, 'Guardado');
  caso(D, 'Guardar esta lista…', 'guarda una hoja de cálculo con lo que se ve, y también desde el hueco de la lista', async (p) => {
    rmSync(guardado(p), { recursive: true, force: true }); await menu(p, 'Fotos', 'Guardar esta lista'); await aviso(p, 'Lista guardada: Disco de muestra.xlsx'); cierto(existsSync(join(guardado(p), 'Disco de muestra.xlsx')), 'no está'); await p.pulsa('.toast .btn:texto(Ver dónde está)'); igual(await llamado(p, 'RevealPath'), [[join(guardado(p), 'Disco de muestra.xlsx')]]);
    await entra(p, 'Fotos'); const c = await p.punto('#list .lscroll'); await p.p.clic(c.x, c.y + c.h / 2 - 12, { boton: 'right' }); await p.hasta(() => p.hay('#ctx button')); igual(await p.texto('#ctx'), 'Guardar esta lista…'); await p.pulsa('#ctx button'); await aviso(p, 'Lista guardada: Fotos.xlsx'); igual((await llamado(p, 'SaveList')).at(-1)[0].length, 3);
  });
  caso(D, 'Guardar lista de lo marcado…', 'guarda solo lo marcado; si se cancela, no dice nada', async (p) => {
    await entra(p, 'Fotos'); for (const x of ['IMG_1.jpg', 'IMG_2.jpg']) await p.pulsa(`${await fila(p, x)} .ckz`); const no = join(p.fuente.srv.base, 'no-guardar'); writeFileSync(no, ''); try { await menu(p, 'IMG_1.jpg', 'Guardar lista de lo marcado'); await espera(200); cierto(!(await p.hay('.toast')), 'dice algo'); } finally { rmSync(no); }
    await menu(p, 'IMG_1.jpg', 'Guardar lista de lo marcado'); await aviso(p, 'Lista guardada: Lo marcado en TurboCUT.xlsx'); igual((await llamado(p, 'SaveList')).at(-1)[0].length, 2);
  });
  caso(D, 'Con el teclado', 'Mayús+F10 lo abre, las flechas lo recorren, Intro elige y Escape vuelve a la lista', async (p) => {
    await p.tecla('ArrowDown'); const abre = async () => { await p.tecla('F10', { mods: 8 }); await p.hasta(() => p.hay('#ctx button'), 'no sale'); }, en1 = () => p.js(`document.activeElement.textContent.trim()`); await abre(); igual(await p.texto('#ctx .ch'), 'Vídeos · 9,5 MB'); igual(await en1(), 'Entrar en la carpeta'); await p.tecla('ArrowUp'); igual(await en1(), 'Borrar para siempre…'); await p.tecla('ArrowDown'); await p.tecla('ArrowDown'); igual(await en1(), 'Mostrar en el Explorador');
    await p.tecla('Escape'); cierto(!(await p.hay('#ctx')), 'no se cierra'); igual(await p.js('document.activeElement.id'), 'list'); await abre(); await p.tecla('Enter'); await estaEn(p, 'Vídeos');
  });
  caso(D, 'Junto al borde de abajo', 'sale entero', async (p) => { await entra(p, 'Muchos'); await p.tecla('End'); await espera(150); const c = await p.punto('#list .row-i.focus'); await p.p.clic(c.x + c.w / 2 - 60, c.y, { boton: 'right' }); await p.hasta(() => p.hay('#ctx button')); const r = await p.js(`(() => { const b = document.querySelector('#ctx').getBoundingClientRect(); return [b.right <= innerWidth, b.bottom <= innerHeight, b.left >= 0, b.top >= 0]; })()`); igual(r, [true, true, true, true]); });
  caso(D, 'Clic fuera', 'lo cierra sin hacer nada', async (p) => { await menu(p, 'Fotos'); await p.p.clic(1200, 700); await espera(60); cierto(!(await p.hay('#ctx')), 'sigue abierto'); igual(await ruta(p), raiz(p)); });
}

// ==================== Mapa ====================
{
  const D = 'Mapa', abre = async (p) => { await p.pulsa('#t-map'); await p.hasta(() => p.hay('#tm-hl'), 'no sale el mapa'); await p.hasta(async () => (await llamado(p, 'Treemap')).length > 0, 'no pide el mapa'); await espera(250); };
  /** Un punto del mapa donde el cartelito dice ese nombre. */
  const enMapa = async (p, nombre) => {
    const c = await p.js(`(() => { const c = document.querySelector('#tm-hl'), b = c.getBoundingClientRect(), vistos = new Set(); for (let y = 3; y < b.height; y += 6) for (let x = 3; x < b.width; x += 10) { c.dispatchEvent(new MouseEvent('mousemove', { clientX: b.x + x, clientY: b.y + y, bubbles: true })); const t = document.querySelector('#tip'); if (t.hidden) continue; const n = t.querySelector('b').textContent; vistos.add(n); if (n === ${J(nombre)}) return { x: b.x + x, y: b.y + y }; } return { vistos: [...vistos] }; })()`);
    if (c.vistos) throw new Error(`«${nombre}» no sale en el mapa: ${c.vistos.join(', ')}`); await p.p.mover(c.x, c.y); await espera(60); return c;
  };
  caso(D, 'Mapa', 'sale debajo de la lista con lo de esta carpeta; otra vez, se quita', async (p) => { const [[id]] = (await abre(p), await llamado(p, 'Treemap')); igual(id, (await go(p, 'Summary')).rootId); cierto(await p.js(`(() => { const c = document.querySelector('#tm'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s = new Set(); for (let i = 0; i < d.length; i += 400) s.add(d[i]); return s.size > 4; })()`), 'el mapa está en blanco'); await p.pulsa('#t-map'); cierto(!(await p.hay('#tm-hl')), 'no se quita'); });
  caso(D, 'Quitar el mapa', 'deja la lista a la vista', async (p) => { await abre(p); await p.pulsa('#t-map'); await espera(250); igual([await pestaña(p), await p.hay('#list .row-i')], ['explorar', true], 'pestaña encendida y lista a la vista'); });
  caso(D, 'El botón, al ir a otra pestaña y volver', 'sigue encendido si el mapa sigue puesto', async (p) => { await abre(p); const on = () => p.js(`document.querySelector('#t-map').classList.contains('on')`); igual(await on(), true, 'encendido nada más ponerlo'); await tab(p, 'grandes'); await tab(p, 'explorar'); await espera(200); igual([await p.hay('#tm-hl'), await on()], [true, true], 'mapa a la vista y botón encendido'); });
  caso(D, 'Mapa, desde otra pestaña', 'va a Carpetas y lo enseña', async (p) => { await tab(p, 'grandes'); await p.pulsa('#t-map'); await espera(200); igual(await pestaña(p), 'explorar'); cierto(await p.hay('#tm-hl'), 'no sale'); });
  caso(D, 'Mapa ya puesto, desde otra pestaña', 'lleva a verlo; no lo quita sin que se vea', async (p) => { await abre(p); await tab(p, 'grandes'); await p.pulsa('#t-map'); await espera(200); igual([await pestaña(p), await p.hay('#tm-hl')], ['explorar', true], 'pestaña y mapa a la vista'); });
  caso(D, 'Pasar por encima', 'dice qué es, dónde está y cuánto ocupa; al salir se quita', async (p) => { await abre(p); await enMapa(p, 'viaje a la nieve.mp4'); const t = await p.texto('#tip'); cierto(/viaje a la nieve\.mp4 Vídeos 5,7 MB \d+ % · vídeo/.test(t), t); await p.p.mover(5, 5); await espera(60); cierto(!(await p.hay('#tip')), 'el cartelito se queda'); });
  caso(D, 'Clic en una carpeta de este nivel', 'la señala en la lista', async (p) => { await abre(p); const c = await enMapa(p, 'Vídeos'); await p.p.clic(c.x, c.y); await espera(150); igual(await enfocada(p), 'Vídeos'); igual(await ruta(p), raiz(p)); });
  caso(D, 'Clic en algo de más adentro', 'va a su carpeta y lo señala', async (p) => { await abre(p); const c = await enMapa(p, 'cumple.mkv'); await p.p.clic(c.x, c.y); await estaEn(p, 'Vídeos', '2025'); await espera(150); igual(await enfocada(p), 'cumple.mkv'); });
  caso(D, 'Doble clic', 'entra en la carpeta donde se pulsa', async (p) => { await abre(p); const c = await enMapa(p, 'Vídeos'), ev = (type, n) => p.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: n }); for (const n of [1, 2]) { await ev('mousePressed', n); await espera(40); await ev('mouseReleased', n); await espera(100); } await estaEn(p, 'Vídeos'); igual(await llamado(p, 'Open'), []); });
  caso(D, 'Botón derecho', 'abre el menú de ese archivo, con su ruta entera', async (p) => { await abre(p); const c = await enMapa(p, 'viaje a la nieve.mp4'); await p.p.clic(c.x, c.y, { boton: 'right' }); await p.hasta(() => p.hay('#ctx button')); igual(await p.texto('#ctx .ch'), 'viaje a la nieve.mp4 · 5,7 MB'); await p.pulsa('#ctx button:texto(Enviar a la papelera)'); await ventanaBorrar(p); igual(await p.texto('#del-list .p'), en(p, 'Vídeos', 'viaje a la nieve.mp4')); });
  caso(D, 'Borrar desde el mapa un archivo del sistema', 'avisa igual que desde la lista', async (p) => {
    const f = crea(p, 'pagina.sys', 40_000_000); spawnSync('attrib', ['+S', f], { windowsHide: true }); await analiza(p); await p.derecho(await fila(p, 'pagina.sys')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Enviar a la papelera)'); await ventanaBorrar(p); cierto(await p.hay('#del-warn'), 'la prueba no vale: tampoco avisa desde la lista'); await p.tecla('Escape');
    await abre(p); const c = await enMapa(p, 'pagina.sys'); await p.p.clic(c.x, c.y, { boton: 'right' }); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Enviar a la papelera)'); await ventanaBorrar(p); cierto(await p.hay('#del-warn'), 'desde el mapa lo borra sin avisar de que es del sistema');
  });
  caso(D, 'Arrastrar la barra de en medio', 'cambia el alto, con un mínimo para cada parte, y se guarda para la próxima vez', async (p) => {
    await abre(p); const alto = () => p.js(`document.querySelector('#tm-wrap').clientHeight`), a = await alto(); await p.arrastra('#splitter', '#splitter', { dy: -80 }); const b = await alto(); cierto(Math.abs(b - a - 80) <= 3, `de ${a} a ${b}`); igual(await p.js(`JSON.parse(localStorage.getItem('tc:tmHeight'))`), b);
    await p.arrastra('#splitter', '#splitter', { dy: -900 }); cierto(await p.js(`document.querySelector('#list').clientHeight`) >= 120, 'se come la lista'); await p.arrastra('#splitter', '#splitter', { dy: 900 }); cierto((await alto()) >= 118, 'se queda sin mapa'); const c = await alto(); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(200); cierto(Math.abs((await alto()) - c) <= 2, 'no se acuerda del alto');
  });
  caso(D, 'Dejarlo puesto y volver a abrir el programa', 'el mapa sigue puesto', async (p) => { await abre(p); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(200); cierto(await p.hay('#tm-hl') && await p.js(`document.querySelector('#t-map').classList.contains('on')`), 'hay que ponerlo cada vez (el alto sí se guarda)'); await p.pulsa('#t-map'); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(150); cierto(!(await p.hay('#tm-hl')), 'quitado, vuelve a salir'); });
  caso(D, 'Un mapa muy alto guardado de una ventana más grande', 'no deja la lista sin sitio', async (p) => { await p.js(`localStorage.setItem('tc:tmHeight', '2000'); 0`); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(200); await abre(p); const r = await p.js(`(() => { const a = document.querySelector('#list').getBoundingClientRect(), b = document.querySelector('#splitter').getBoundingClientRect(); return [a.height >= 100, b.bottom < innerHeight]; })()`); igual(r, [true, true], 'se ve la lista y la barra para moverlo'); });
  caso(D, 'Pasar por un tipo de archivo', 'deja en el mapa solo los de ese tipo y al salir vuelve', async (p) => { await abre(p); await p.p.mover(5, 5); const foto = () => p.js(`document.querySelector('#tm').toDataURL()`), a = await foto(); await p.encima('#types .trow'); await espera(80); const b = await foto(); cierto(a !== b, 'no cambia nada'); await p.p.mover(5, 5); await espera(80); cierto((await foto()) === a, 'no vuelve a como estaba'); });
  caso(D, 'Con los ocultos quitados', 'no llama «Archivos pequeños» a un archivo oculto enorme', async (p) => {
    const f = crea(p, 'copia de seguridad.bak', 90_000_000); spawnSync('attrib', ['+H', f], { windowsHide: true }); await go(p, 'SaveSettings', { ...AJUSTES, showHidden: false }); await analiza(p); await abre(p); let t = ''; try { await enMapa(p, 'Archivos pequeños'); t = await p.texto('#tip'); } catch { } cierto(!/8\d MB/.test(t), `el cartelito dice: ${t}`);
  });
}

// ==================== Más grandes ====================
{
  const D = 'Más grandes', dentro = async (p) => { await tab(p, 'grandes'); await p.hasta(() => p.hay('#big .row-i'), 'no sale nada'); };
  caso(D, 'Más grandes', 'los mayores de esta carpeta y las de dentro, de mayor a menor y con su carpeta', async (p) => { await dentro(p); igual((await filas(p, '#big')).slice(0, 3), ['viaje a la nieve.mp4', 'cumple.mkv', 'instalador.exe']); igual(await p.texto(`${await fila(p, 'cumple.mkv', '#big')} .p`), 'Vídeos\\2025'); cierto(/^\d{3} archivos de Disco de muestra y sus subcarpetas, de mayor a menor/.test(await p.texto('#big-head')), await p.texto('#big-head')); });
  caso(D, 'Con más de 300', 'enseña los 300 mayores y lo dice', async (p) => { for (let i = 0; i < 60; i++) crea(p, `Muchos/otro${i}.txt`, 2000 + i); await analiza(p); await dentro(p); cierto(/^Los 300 archivos más grandes de Disco de muestra y sus subcarpetas/.test(await p.texto('#big-head')), await p.texto('#big-head')); });
  caso(D, 'Más grandes con un solo archivo', 'no dice «Los 1 archivos»', async (p) => { await entra(p, 'Música'); await dentro(p); const t = await p.texto('#big-head'); igual(t.split(' Sin cambios en')[0], '1 archivo en Música y sus subcarpetas · 684 KB'); });
  caso(D, 'Con menos de 300 archivos', 'no dice «los más grandes»: son todos', async (p) => { await entra(p, 'Vídeos'); await dentro(p); igual((await p.texto('#big-head')).split(' Sin cambios en')[0], '2 archivos de Vídeos y sus subcarpetas, de mayor a menor · 9,5 MB'); });
  caso(D, 'Todos · 6 meses · 1 año · 2 años', 'dejan solo lo que lleva más de ese tiempo sin cambios, con la fecha en palabras', async (p) => {
    crea(p, 'Vídeos/boda.avi', 5_500_000, { hace: 1200 }); crea(p, 'Vídeos/verano.avi', 5_400_000, { hace: 400 }); crea(p, 'Vídeos/otoño.avi', 5_300_000, { hace: 200 }); await analiza(p); await entra(p, 'Vídeos'); await dentro(p); igual((await filas(p, '#big')).length, 5);
    for (const [d, r] of [['182', ['boda.avi', 'verano.avi', 'otoño.avi']], ['365', ['boda.avi', 'verano.avi']], ['730', ['boda.avi']]]) { await p.pulsa(`#big-days [data-days="${d}"]`); await espera(150); igual(await filas(p, '#big'), r, d); } cierto(/^1 archivo en Vídeos y sus subcarpetas sin ningún cambio desde hace más de 2 años/.test(await p.texto('#big-head')), await p.texto('#big-head')); cierto(/hace 3 años/.test(await p.texto('#big .row-i')), await p.texto('#big .row-i'));
    await p.pulsa('#crumbs .root'); await estaEn(p); await espera(150); igual(await filas(p, '#big'), ['boda.avi'], 'al cambiar de carpeta se queda puesto'); await p.pulsa('#big-days [data-days="0"]'); await espera(150); cierto((await filas(p, '#big')).length > 20, 'no vuelven todos');
  });
  caso(D, 'Nada tan antiguo', 'lo dice', async (p) => { await entra(p, 'Música'); await dentro(p); await p.pulsa('#big-days [data-days="730"]'); await espera(150); igual(await p.texto('#big .empty'), 'Nada lleva tanto tiempo sin cambios'); });
  caso(D, 'Cambiar de carpeta desde la ruta', 'la lista pasa a ser la de esa carpeta', async (p) => { await entra(p, 'Fotos'); await dentro(p); igual((await filas(p, '#big')).length, 3); await p.pulsa('#crumbs .root'); await espera(250); igual((await filas(p, '#big'))[0], 'viaje a la nieve.mp4'); });
  caso(D, 'Filtro por tipo', '«Por tipo» deja solo ese tipo y la ✕ lo quita', async (p) => { await p.pulsa('#types .trow:texto(Imágenes)'); await espera(200); igual(await pestaña(p), 'grandes'); igual(new Set((await filas(p, '#big')).map((x) => x.split('.').pop())).size, 1); cierto(/Solo imágenes/.test(await p.texto('#big-head')), 'no dice el filtro'); await p.pulsa('#big-cat'); await espera(200); igual((await filas(p, '#big'))[0], 'viaje a la nieve.mp4'); });
  caso(D, 'Doble clic', 'abre el archivo', async (p) => { await dentro(p); await dobleClic(p, await fila(p, 'cumple.mkv', '#big')); igual((await llamado(p, 'Open')).length, 1); });
  caso(D, 'Marcar y borrar', 'pregunta con la ruta entera y, al borrar, desaparece de la lista y del disco', async (p) => { await entra(p, 'Vídeos'); await dentro(p); await p.pulsa(`${await fila(p, 'cumple.mkv', '#big')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); igual(await p.texto('#del-list .p'), en(p, 'Vídeos', '2025', 'cumple.mkv')); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await espera(200); igual(await filas(p, '#big'), ['viaje a la nieve.mp4']); cierto(!existsSync(en(p, 'Vídeos/2025/cumple.mkv')), 'sigue en el disco'); });
  caso(D, 'Con los ocultos quitados en Ajustes', 'tampoco salen aquí', async (p) => { const f = crea(p, 'oculto.bin', 90_000_000); spawnSync('attrib', ['+H', f], { windowsHide: true }); await go(p, 'SaveSettings', { ...AJUSTES, showHidden: false }); await analiza(p); cierto(!(await filas(p)).includes('oculto.bin'), 'la prueba no vale: sale en Carpetas'); await dentro(p); cierto(!(await filas(p, '#big')).includes('oculto.bin'), 'en Carpetas y en Buscar no sale, y aquí es el primero'); });
}

// ==================== Buscar ====================
{
  const D = 'Buscar', hallados = async (p) => (await filas(p, '#found')).sort();
  caso(D, 'Escribir', 'busca sola en todo lo analizado y dice cuántos hay', async (p) => { await entra(p, 'Vídeos'); await escribeQ(p, 'copia'); igual(await pestaña(p), 'buscar'); igual(await hallados(p), ['copia (1).jpg', 'copia.jpg']); cierto(/^2 resultados · 2,9 MB/.test(await p.texto('#f-stat')), await p.texto('#f-stat')); igual(await p.texto(`${await fila(p, 'copia.jpg', '#found')} .p`), en(p, 'Fotos')); });
  caso(D, 'Varias palabras, comillas y extensiones', 'cada una hace lo suyo', async (p) => { for (const [q, r] of [['img .jpg', ['IMG_1.jpg', 'IMG_2.jpg']], ['"copia ("', ['copia (1).jpg']], ['ext:mp4,mkv', ['cumple.mkv', 'viaje a la nieve.mp4']], ['*.zip', ['cosas.zip']], ['CANCIÓN', ['canción.mp3']]]) { await escribeQ(p, q); igual(await hallados(p), r, q); } });
  caso(D, 'Sin tildes', '«cancion» encuentra «canción.mp3»', async (p) => { await escribeQ(p, 'cancion'); igual(await hallados(p), ['canción.mp3']); });
  caso(D, 'Con asterisco en medio', '«IMG_*.jpg» encuentra las fotos, como en Windows', async (p) => { await escribeQ(p, 'IMG_*.jpg'); igual(await hallados(p), ['IMG_1.jpg', 'IMG_2.jpg']); });
  caso(D, 'Con las tildes escritas', 'lo que las lleva sale primero, aunque haya otros más grandes', async (p) => { crea(p, 'Vídeos/mama.avi', 9_000_000); crea(p, 'Documentos/mamá.txt', 100); await analiza(p); await escribeQ(p, 'mamá'); igual(await filas(p, '#found'), ['mamá.txt', 'mama.avi']); await escribeQ(p, 'mama'); igual(await filas(p, '#found'), ['mama.avi', 'mamá.txt']); });
  caso(D, 'Algo que no está, muy largo o con emojis', 'lo dice y no se rompe', async (p) => { for (const q of ['no existe esto', 'x'.repeat(3000), '🎉🎉', '<b>a</b>']) { await escribeQ(p, q); cierto(/No hay nada que coincida|Busca entre/.test(await p.texto('#found .empty')), `«${q.slice(0, 20)}»: ${(await p.texto('#found')).slice(0, 80)}`); } });
  caso(D, 'Qué buscar', 'solo archivos o solo carpetas', async (p) => { await escribeQ(p, 'nie'); igual(await hallados(p), ['viaje a la nieve.mp4']); await p.elige('#f-kind', 'dirs'); await espera(200); igual(await hallados(p), []); await escribeQ(p, 'fotos'); igual(await hallados(p), ['Fotos']); await p.elige('#f-kind', 'files'); await espera(200); igual(await hallados(p), []); });
  caso(D, 'Tipo', 'deja solo ese tipo, también sin escribir nada', async (p) => { await tab(p, 'buscar'); await p.elige('#f-cat', '3'); await espera(200); igual(await hallados(p), ['canción.mp3']); });
  caso(D, 'Tamaño', 'más de 1 MB o menos de 1 MB', async (p) => { await tab(p, 'buscar'); await p.elige('#f-kind', 'files'); await p.elige('#f-size', '1m'); await espera(200); igual((await hallados(p)).length, 8); await escribeQ(p, '.pdf'); igual(await hallados(p), []); await p.elige('#f-size', '-1m'); await espera(200); igual(await hallados(p), ['apuntes.pdf']); });
  caso(D, 'Fecha', 'hoy, y hace más de un año', async (p) => { crea(p, 'viejo.dat', 5000, { hace: 500 }); await analiza(p); await tab(p, 'buscar'); await p.elige('#f-date', '-365'); await espera(200); igual(await hallados(p), ['viejo.dat']); await escribeQ(p, 'viejo'); await p.elige('#f-date', '1'); await espera(200); igual(await hallados(p), []); });
  caso(D, 'Todo o Esta carpeta', 'en «Esta carpeta» solo lo de dentro, y sigue a la carpeta al cambiar', async (p) => { await entra(p, 'Fotos'); await escribeQ(p, '.jpg'); igual((await hallados(p)).length, 5); await p.pulsa('#f-scope [data-v="here"]'); await espera(200); igual((await hallados(p)).length, 3); cierto(/en Fotos/.test(await p.texto('#f-stat')), await p.texto('#f-stat')); await p.pulsa('#crumbs .root'); await espera(300); igual((await hallados(p)).length, 5); });
  caso(D, 'Orden: Por nombre', 'de la A a la Z', async (p) => { await escribeQ(p, '.jpg'); await p.elige('#f-sort', 'name'); await espera(250); igual(await filas(p, '#found'), ['copia (1).jpg', 'copia.jpg', 'IMG_1.jpg', 'IMG_2.jpg', 'otra.jpg']); });
  caso(D, 'Cabecera «Nombre», dos veces', 'la segunda le da la vuelta', async (p) => { await escribeQ(p, 'img'); await p.pulsa('#found .lhead [data-k="name"]'); await espera(200); igual(await filas(p, '#found'), ['IMG_1.jpg', 'IMG_2.jpg']); await p.pulsa('#found .lhead [data-k="name"]'); await espera(200); igual(await filas(p, '#found'), ['IMG_2.jpg', 'IMG_1.jpg']); });
  caso(D, 'Orden: Más recientes primero', 'el más nuevo, el primero', async (p) => { crea(p, 'Fotos/IMG_0.jpg', 10, { hace: 3 }); crea(p, 'Fotos/IMG_9.jpg', 10, { hace: 90 }); await analiza(p); await escribeQ(p, 'img'); await p.elige('#f-sort', 'mtime'); await espera(250); igual((await filas(p, '#found')).slice(-2), ['IMG_0.jpg', 'IMG_9.jpg']); });
  caso(D, 'Cabeceras de la lista', 'cambian también el desplegable', async (p) => { await escribeQ(p, '.jpg'); await p.pulsa('#found .lhead [data-k="mtime"]'); await espera(200); igual(await p.valor('#f-sort'), 'mtime'); igual((await llamado(p, 'Find')).at(-1)[0].sort, 'mtime'); await p.pulsa('#found .lhead [data-k="size"]'); await espera(200); igual(await p.valor('#f-sort'), 'size'); });
  caso(D, 'Ejemplos', 'pulsar uno lo escribe y lo busca', async (p) => { await tab(p, 'buscar'); await p.pulsa('#found [data-h="ext:mp4,mkv"]'); await espera(250); igual(await p.valor('#q'), 'ext:mp4,mkv'); igual((await hallados(p)).length, 2); });
  caso(D, '✕ del buscador', 'borra lo escrito y deja escribir otra cosa', async (p) => { await escribeQ(p, 'copia'); await p.pulsa('#q-clear'); await espera(150); igual(await p.valor('#q'), ''); igual(await p.js('document.activeElement.id'), 'q'); igual(await hallados(p), []); cierto(!(await p.hay('#q-clear')), 'la ✕ se queda'); });
  caso(D, 'Escape', 'borra y vuelve a la pestaña donde se estaba', async (p) => { await tab(p, 'grandes'); await escribeQ(p, 'copia'); await p.tecla('Escape'); await espera(150); igual(await pestaña(p), 'grandes'); igual(await p.valor('#q'), ''); });
  caso(D, 'Flecha abajo o Intro', 'pasa a los resultados y se pueden recorrer', async (p) => { await escribeQ(p, 'ext:mp4,mkv'); await p.tecla('ArrowDown'); await p.tecla('ArrowDown'); await espera(80); igual(await enfocada(p, '#found'), 'viaje a la nieve.mp4'); await p.tecla('Enter'); igual((await llamado(p, 'Open')).length, 1); });
  caso(D, 'Clic en una carpeta encontrada', 'la abre en Carpetas', async (p) => { await escribeQ(p, '2025'); await p.pulsa(await fila(p, '2025', '#found')); await estaEn(p, 'Vídeos', '2025'); igual(await pestaña(p), 'explorar'); });
  caso(D, 'Botón derecho › Entrar en la carpeta', 'la abre en Carpetas, igual que el clic', async (p) => { await escribeQ(p, '2025'); await p.derecho(await fila(p, '2025', '#found')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Entrar en la carpeta)'); await estaEn(p, 'Vídeos', '2025'); igual(await pestaña(p), 'explorar', 'pestaña que se ve'); });
  caso(D, 'Escribir deprisa', 'gana lo último aunque conteste antes lo primero', async (p) => { await retoca(p, 'Find', `async (d, q) => { if (q.text === 'copia') await new Promise((r) => setTimeout(r, 700)); return d; }`); await escribeQ(p, 'copia'); await escribeQ(p, 'cosas'); await espera(800); igual(await hallados(p), ['cosas.zip']); });
  caso(D, 'Volver a leer (F5) con resultados a la vista', 'los resultados se siguen pudiendo abrir', async (p) => { await escribeQ(p, 'cumple'); await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(200); await p.derecho(await fila(p, 'cumple.mkv', '#found')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Copiar ruta)'); await espera(150); cierto(!(await p.hay('.toast.error')), `sale: ${await p.texto('.toast.error')}`); });
  caso(D, 'Cambiar «En disco / Tamaño real» con resultados a la vista', 'los tamaños cambian', async (p) => { await escribeQ(p, 'notas'); igual(await p.texto(`${await fila(p, 'notas.txt', '#found')} .sz`), '1,2 KB'); await p.pulsa('#wb-settings'); await p.pulsa('#s-measure [data-v="alloc"]'); await p.pulsa('#s-save'); await aviso(p, 'Ajustes guardados'); await espera(250); cierto(!/1,2 KB/.test(await p.texto(`${await fila(p, 'notas.txt', '#found')} .sz`)), 'sigue con el tamaño de antes'); });
}

// ==================== Duplicados ====================
{
  const D = 'Duplicados', TRES = ['Descargas/copia (1).jpg', 'Descargas/otra.jpg', 'Fotos/copia.jpg'];
  const busca = async (p) => { await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-again'), 'no acaba de buscar', 15_000); await espera(80); };
  const lasMarcadas = (p) => p.js(`[...document.querySelectorAll('#dupes .dfile.sel')].map((x) => x.title)`);
  /** Fechas distintas: la más antigua es «otra.jpg»; la más nueva, «copia (1).jpg»; la de ruta más corta, la de Fotos. */
  const fechas = async (p) => { const d = Date.now() / 1000; [[TRES[0], 10], [TRES[1], 30], [TRES[2], 20]].forEach(([f, h]) => utimesSync(en(p, f), d - h * 86400, d - h * 86400)); await analiza(p); };
  caso(D, 'Buscar duplicados', 'encuentra los idénticos, dice cuánto liberan y lo pone en la pestaña', async (p) => {
    await busca(p); igual((await llamado(p, 'StartDupes'))[0][0].minSize, 1 << 20); igual(await p.cuantos('.dgroup'), 1); igual((await p.js(`[...document.querySelectorAll('.dfile')].map((x) => x.title)`)).sort(), TRES.map((x) => en(p, ...x.split('/'))).sort()); cierto(/Puedes liberar 2,9 MB/.test(await p.texto('#dupes h2')), await p.texto('#dupes h2')); igual(await p.texto('#dupe-badge'), '2,9 MB');
  });
  caso(D, 'Desde 10 MB', 'busca con ese mínimo y dice que no hay', async (p) => { await tab(p, 'duplicados'); await p.pulsa(`#d-min [data-v="${10 << 20}"]`); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-again')); igual((await llamado(p, 'StartDupes'))[0][0].minSize, 10 << 20); cierto(/No hay duplicados Ningún archivo de más de 10 MB/.test(await p.texto('.dupe-head .txt')), await p.texto('.dupe-head .txt')); });
  caso(D, 'Incluir Windows, programas y AppData', 'mira también en esas carpetas', async (p) => { for (const x of ['AppData/uno.bin', 'node_modules/dos.bin']) crea(p, x, 3_000_000); await analiza(p); await busca(p); igual(await p.cuantos('.dgroup'), 1); await p.pulsa('#d-again'); await p.pulsa('.chk:texto(Incluir Windows)'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-again')); await espera(80); igual(await p.cuantos('.dgroup'), 2); });
  caso(D, 'Solo en esta carpeta', 'busca nada más dentro', async (p) => { await entra(p, 'Descargas'); await tab(p, 'duplicados'); await p.pulsa('#d-scope [data-v="here"]'); igual(await p.texto('#d-scope .on'), 'Solo en Descargas'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-again')); await espera(80); igual(await p.cuantos('.dfile'), 2); });
  caso(D, 'Solo en esta carpeta, y cambiar de carpeta arriba', 'el botón dice dónde va a buscar de verdad', async (p) => { await entra(p, 'Descargas'); await tab(p, 'duplicados'); await p.pulsa('#d-scope [data-v="here"]'); await p.pulsa('#crumbs .root'); await estaEn(p); await tab(p, 'duplicados'); const dice = await p.texto('#d-scope .on'); await p.pulsa('#d-go'); await espera(150); const [[{ scope }]] = await llamado(p, 'StartDupes'); igual(dice, 'Solo en ' + basename((await go(p, 'Listing', scope)).path), 'lo que pone el botón y dónde se busca'); });
  const enMarcha = async (p) => { await trampa(p, 'StartDupes'); await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-cancel'), 'no enseña que está buscando'); };
  caso(D, 'Progreso', 'dice qué está haciendo y cuánto lleva', async (p) => { await enMarcha(p); await evento(p, 'dupes', { phase: 'principio', done: 50, total: 200 }); cierto(/Leyendo el principio.*50 de 200/.test(await p.texto('.dprog')), await p.texto('.dprog')); await evento(p, 'dupes', { phase: 'contenido', bytes: 2 ** 30, bytesTotal: 2 ** 32 }); cierto(/1 GB de 4 GB/.test((await p.texto('.dprog')).replaceAll(',00', '')), await p.texto('.dprog')); igual(await p.js(`document.querySelector('.dbar i').style.width`), '25%'); });
  caso(D, 'Cancelar', 'para la búsqueda y deja volver a empezar', async (p) => { await enMarcha(p); await p.pulsa('#d-cancel'); igual((await llamado(p, 'CancelDupes')).length, 1); await evento(p, 'dupesdone', { cancelled: true }); await espera(80); cierto(await p.hay('#d-go'), 'no deja volver a empezar'); cierto(!(await p.js(`document.querySelector('#d-go').disabled`)), 'el botón se queda apagado'); });
  caso(D, 'Cancelar mientras avanza', 'hace caso al primer clic', async (p) => {
    await enMarcha(p); const sitio = await p.punto('#d-cancel'); await p.js(`window.__n = 0; window.__reloj = setInterval(() => window.__evento('dupes', { phase: 'contenido', bytes: ++window.__n * 1e6, bytesTotal: 1e10 }), 150); 0`); await espera(200); // Go avisa cada 150 ms
    const VECES = 10; for (let i = 0; i < VECES; i++) { const c = sitio, ev = (type) => p.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 }); await p.p.mover(c.x, c.y); await espera(i * 17); await ev('mousePressed'); await espera(100); await ev('mouseReleased'); await espera(30); } // un clic normal dura unos 100 ms
    await p.js('clearInterval(window.__reloj); 0'); const n = (await llamado(p, 'CancelDupes')).length; igual(n, VECES, `clics en «Cancelar» que hacen algo, de ${VECES}`);
  });
  caso(D, 'Falla o acaba desde otra pestaña', 'lo dice con un aviso', async (p) => { await enMarcha(p); await tab(p, 'explorar'); await evento(p, 'dupesdone', { result: { groups: [], wasted: 0, copies: 0, seconds: 1, minSize: 1 << 20, skipped: 0 } }); await aviso(p, 'No hay duplicados'); await tab(p, 'duplicados'); await p.pulsa('#d-again'); await p.pulsa('#d-go'); await evento(p, 'dupesdone', { error: 'El disco se ha desconectado' }); await aviso(p, 'El disco se ha desconectado'); cierto(await p.hay('#d-go'), 'no deja volver a empezar'); });
  caso(D, 'Marcar copias, dejando la más antigua, la más reciente o la de ruta más corta', 'deja sin marcar justo esa', async (p) => {
    await fechas(p); await busca(p); for (const [k, queda] of [['old', TRES[1]], ['new', TRES[0]], ['short', TRES[2]]]) { await p.pulsa(`#d-keep [data-v="${k}"]`); await p.pulsa('#d-mark'); await espera(60); igual((await lasMarcadas(p)).sort(), TRES.filter((x) => x !== queda).map((x) => en(p, ...x.split('/'))).sort(), k); } igual(await p.texto('#sel-count'), '2 elementos seleccionados');
  });
  caso(D, 'Cambiar cuál se deja con las copias ya marcadas', 'lo marcado cambia con ella, o se ve que hay que volver a marcar', async (p) => { await fechas(p); await busca(p); await p.pulsa('#d-mark'); await p.pulsa('#d-keep [data-v="new"]'); await espera(80); const m = await lasMarcadas(p); cierto(!m.includes(en(p, 'Descargas', 'copia (1).jpg')), 'pone «dejar la más reciente», y la más reciente es una de las marcadas para borrar'); });
  caso(D, 'Desmarcar', 'quita las marcas de las copias', async (p) => { await busca(p); await p.pulsa('#d-mark'); await p.pulsa('#d-unmark'); await espera(60); igual(await lasMarcadas(p), []); cierto(!(await p.hay('#selbar.on')), 'la barra se queda'); });
  caso(D, 'Pulsar una copia', 'la marca o la desmarca; la última no se deja marcar', async (p) => { await busca(p); for (const n of [0, 1]) await p.pulsa('.dfile .dp', { n }); igual((await lasMarcadas(p)).length, 2); await p.pulsa('.dfile .dp', { n: 2 }); await aviso(p, 'Deja al menos una copia'); igual((await lasMarcadas(p)).length, 2); await p.pulsa('.dfile .dp', { n: 0 }); igual((await lasMarcadas(p)).length, 1); });
  caso(D, 'Borrar las copias', 'queda una sola en el disco y el grupo desaparece', async (p) => { await fechas(p); await busca(p); await p.pulsa('#d-mark'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); await p.pulsa('#del-go'); await aviso(p, 'En la papelera: 2,9 MB'); await espera(200); igual(TRES.filter((x) => existsSync(en(p, x))), [TRES[1]]); igual(await p.cuantos('.dgroup'), 0); igual(await p.texto('#dupe-badge'), ''); });
  caso(D, 'Abrir y Mostrar en el Explorador', 'lo hacen con ese archivo sin marcarlo', async (p) => { await busca(p); await p.encima('.dfile'); await p.pulsa('.dfile [data-reveal]'); await p.pulsa('.dfile [data-open]'); const [a] = await llamado(p, 'Reveal'), [b] = await llamado(p, 'Open'); igual(a, b); igual(await lasMarcadas(p), []); });
  caso(D, 'Buscar de nuevo', 'vuelve a las opciones', async (p) => { await busca(p); await p.pulsa('#d-again'); cierto(await p.hay('#d-go') && await p.hay('#d-scope'), 'no salen'); });
  caso(D, 'Buscar de nuevo con copias marcadas', 'no deja «2 seleccionados» de algo que ya no se ve', async (p) => { await busca(p); await p.pulsa('#d-mark'); await p.pulsa('#d-again'); await espera(80); cierto(!(await p.hay('#selbar.on')), `la barra sigue: ${await p.texto('#selbar .sel-info')}, y en pantalla no hay nada marcado`); });
  caso(D, 'Más de 120 grupos', '«Ver más» enseña los que faltan', async (p) => { await enMarcha(p); await p.js(`window.__evento('dupesdone', { result: { groups: Array.from({ length: 150 }, (_, i) => ({ size: 1e6, wasted: 1e6, files: [0, 1].map((k) => ({ id: 1e6 + i * 2 + k, name: 'g' + i + '.bin', path: 'C:\\\\d' + k, size: 1e6, mtime: 1, cat: 0, flags: 0 })) })), wasted: 15e7, copies: 150, seconds: 2, minSize: 1048576, skipped: 0 } }); 0`); await espera(100); igual(await p.cuantos('.dgroup'), 120); igual(await p.texto('#d-more'), 'Ver 30 grupos más (quedan 30)'); await p.pulsa('#d-more'); await espera(100); igual(await p.cuantos('.dgroup'), 150); cierto(!(await p.hay('#d-more')), 'el botón se queda'); });
  caso(D, 'Volver a leer (F5) con los resultados a la vista', 'se siguen pudiendo abrir y borrar, o se pide buscar otra vez', async (p) => { await busca(p); await p.pulsa('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(200); if (!(await p.hay('.dfile'))) return; await p.pulsa('#d-mark'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); await p.pulsa('#del-go'); await espera(500); cierto(!(await p.hay('.toast.error')), `con 2 copias marcadas y a la vista, al borrar dice: «${await p.texto('.toast.error')}»`); });
  caso(D, 'Analizar otra vez mientras busca', 'deja buscar en el análisis nuevo (la búsqueda vieja se para)', async (p) => {
    for (const x of ['gigante 1.iso', 'gigante 2.iso', 'gigante 3.iso', 'gigante 4.iso']) { const f = en(p, x); writeFileSync(f, ''); spawnSync('fsutil', ['sparse', 'setflag', f], { windowsHide: true }); truncateSync(f, 3 * 2 ** 30); }
    await analiza(p); await tab(p, 'duplicados'); await p.pulsa('#d-go'); await espera(400); cierto(await p.hay('#d-cancel'), 'la prueba no vale: ha acabado demasiado pronto'); await analiza(p); await tab(p, 'duplicados'); await p.pulsa('#d-go'); await espera(300); const mal = await p.texto('.toast.error'), c = await p.hay('#d-cancel'); await go(p, 'CancelDupes'); await espera(300); cierto(!mal && c, `dice «${mal}» y no hay ningún «Cancelar» para parar la otra`);
  });
}

// ==================== Limpieza ====================
{
  const D = 'Limpieza', MB = 2 ** 20;
  /** Grupos inventados (los de verdad dependen del PC). «Descargas» apunta a la carpeta de muestra. */
  const grupos = async (p) => {
    await analiza(p); const id = await go(p, 'Locate', en(p, 'Descargas')), c = [
      { id: 'papelera', title: 'Papelera de reciclaje', desc: 'Lo que ya enviaste a la papelera.', level: 'papelera', when: Date.now() / 1000 - 2 * 86400, icon: 'trash', size: 500 * MB, count: 12, permanent: true, where: [{ id: -1, path: 'C:\\$Recycle.Bin', size: 500 * MB }] },
      { id: 'temp', title: 'Archivos temporales', desc: 'Lo que dejan los programas.', level: 'seguro', icon: 'temp', size: 300 * MB, count: 40, permanent: true, where: [{ id, path: en(p, 'Descargas'), size: 300 * MB }] },
      { id: 'dev', title: 'Cachés de programación', desc: 'npm, pip…', level: 'seguro', icon: 'code', size: 100 * MB, count: 9, permanent: true, where: [{ id, path: en(p, 'Descargas'), size: 100 * MB }] },
      { id: 'instaladores', title: 'Instaladores en Descargas', desc: 'Programas que bajaste.', level: 'revisar', icon: 'box', size: 200 * MB, count: 3, permanent: false, where: [{ id, path: en(p, 'Descargas'), size: 200 * MB }], items: (await go(p, 'Listing', id)).items.filter((x) => /\.(exe|msi)$/.test(x.name)).map((x) => ({ ...x, path: en(p, 'Descargas', x.name) })) },
      { id: 'pagefile', title: 'Archivo de paginación', desc: 'Memoria virtual.', level: 'info', icon: 'memory', size: 9000 * MB, count: 1, permanent: false, tip: 'Se ajusta en Configuración avanzada', where: null },
    ];
    await p.js(`window.__grupos = ${J(c)}; window.__trampa.Cleanup = () => ({ ok: window.__grupos }); 0`); await analiza(p);
    await p.js(`window.__trampa.Clean = async (ids) => { const s = await (await fetch('/__go/Summary', { method: 'POST', body: '[]' })).json(); const q = window.__grupos.filter((x) => ids.includes(x.id)); window.__grupos = window.__grupos.filter((x) => !ids.includes(x.id)); return { ok: { freed: q.reduce((a, x) => a + x.size, 0), deleted: 5, kept: window.__quedan || 0, failed: null, removed: null, info: s.ok } }; }; 0`);
  };
  const abre = async (p) => { await grupos(p); await tab(p, 'limpieza'); }, on = (p) => p.js(`[...document.querySelectorAll('#clean .card.on')].map((x) => x.dataset.id)`), card = (id) => `#clean .card[data-id="${id}"]`;
  caso(D, 'Al abrirla', 'separa seguro, revisar y para que lo sepas; marcado solo lo seguro, sin la papelera', async (p) => { await abre(p); igual(await on(p), ['temp', 'dev']); igual(await p.cuantos('#clean .group-t'), 4); cierto(/Puedes liberar 400 MB sin riesgo/.test(await p.texto('#clean h2')), 'la papelera cuenta como «sin riesgo»: ' + await p.texto('#clean h2')); cierto(/400 MB marcados en 2 grupos/.test(await p.texto('#clean-sum')), await p.texto('#clean-sum')); cierto(!(await p.hay(`${card('pagefile')} [data-ck]`)), 'deja marcar lo que no se borra desde aquí'); });
  caso(D, 'Casilla de un grupo', 'lo marca o desmarca sin abrirlo, y la suma cambia', async (p) => { await abre(p); await p.pulsa(`${card('instaladores')} [data-ck]`); cierto(/600 MB marcados en 3/.test(await p.texto('#clean-sum')), await p.texto('#clean-sum')); cierto(!(await p.js(`document.querySelector(${J(card('instaladores'))}).classList.contains('open')`)), 'lo abre'); for (const x of ['instaladores', 'temp', 'dev']) await p.pulsa(`${card(x)} [data-ck]`); igual(await p.texto('#clean-sum'), 'Marca algún grupo para limpiarlo'); cierto(await p.js(`document.querySelector('#clean-go').disabled`), 'se puede limpiar sin nada marcado'); });
  caso(D, 'La papelera, aparte', 'dice cuándo se tiró lo último y su «Vaciar…» pregunta antes', async (p) => { await abre(p); cierto(/Lo último lo tiraste hace 2 días/.test(await p.texto(card('papelera'))), await p.texto(card('papelera'))); cierto(!(await p.hay(`${card('papelera')} [data-ck]`)), 'tiene casilla'); await p.pulsa(`${card('papelera')} [data-empty]`); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Vaciar la papelera de C:?'); igual(await llamado(p, 'EmptyBin'), []); await p.pulsa('#del-go'); await espera(150); igual(await llamado(p, 'EmptyBin'), [[]]); });
  caso(D, 'Con el teclado', 'la casilla y el desplegable se pueden pulsar sin ratón', async (p) => { await abre(p); await p.js(`document.querySelector(${J(card('dev') + ' [data-ck]')}).focus(); 0`); await p.tecla(' '); igual(await on(p), ['temp']); await p.js(`document.querySelector(${J(card('dev') + ' .exp')}).focus(); 0`); await p.tecla('Enter'); await espera(80); cierto(await p.hay(`${card('dev')} .where`), 'no se despliega'); });
  caso(D, 'Nada seguro, pero algo que revisar', 'lo dice en la pestaña y en el panel, y ofrece revisarlo', async (p) => {
    await grupos(p); await p.js(`window.__grupos = window.__grupos.filter((x) => x.level === 'revisar'); 0`); await analiza(p); await p.hasta(() => p.hay('.q-none')); igual(await p.texto('#quick'), 'Limpieza rápida No hay nada seguro que borrar Pero revisa estos 200 MB: puede que ya no los quieras. Revisarlo'); igual(await p.texto('#clean-badge'), ''); await p.pulsa('#quick-go'); igual(await pestaña(p), 'limpieza'); cierto(/^No hay nada seguro que borrar Pero revisa estos 200 MB/.test(await p.texto('#clean .clean-head .txt')), await p.texto('#clean .clean-head .txt'));
  });
  caso(D, 'Desplegar un grupo', 'enseña dónde está; «Ver en TurboCUT» va a esa carpeta', async (p) => { await abre(p); await p.pulsa(`${card('temp')} .ct`); await espera(80); cierto(await p.hay(`${card('temp')} .where`), 'no se despliega'); igual(await on(p), ['temp', 'dev']); await p.pulsa(`${card('temp')} [data-goto]`); await estaEn(p, 'Descargas'); igual(await pestaña(p), 'explorar'); });
  caso(D, 'Abrir en el Explorador', 'enseña esa ruta', async (p) => { await abre(p); await p.pulsa(`${card('papelera')} .ct`); await espera(80); await p.pulsa(`${card('papelera')} [data-reveal]`); igual(await llamado(p, 'RevealPath'), [['C:\\$Recycle.Bin']]); });
  caso(D, 'Limpiar lo marcado', 'pregunta antes con la lista y borra solo esos grupos', async (p) => { await abre(p); await p.pulsa(`${card('dev')} [data-ck]`); await p.pulsa(`${card('instaladores')} [data-ck]`); await p.pulsa('#clean-go'); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Limpiar 2 grupos?'); igual(await p.texto('#del-go'), 'Limpiar 500 MB'); cierto(/Instaladores en Descargas puede tener cosas/.test(await p.texto('#del-warn')), 'no avisa de lo que hay que revisar'); igual(await llamado(p, 'Clean'), []); await p.pulsa('#del-go'); igual(await llamado(p, 'Clean'), [[['temp', 'instaladores'], []]]); await aviso(p, 'Liberados 500 MB'); });
  caso(D, 'Limpiar y arrepentirse', 'Cancelar no borra nada y lo marcado sigue', async (p) => { await abre(p); await p.pulsa('#clean-go'); await ventanaBorrar(p); await p.pulsa('#m-delete .modal-foot [data-close]'); igual(await llamado(p, 'Clean'), []); igual(await on(p), ['temp', 'dev']); });
  caso(D, 'Limpiar algo que está en uso', 'dice cuánto se ha quedado sin borrar', async (p) => { await abre(p); await p.js('window.__quedan = 7; 0'); await p.pulsa('#clean-go'); await p.pulsa('#del-go'); await aviso(p, '7 elementos estaban en uso'); });
  caso(D, 'Desmarcar un grupo, limpiar los demás y seguir', 'lo que se desmarcó sigue desmarcado', async (p) => { await abre(p); await p.pulsa(`${card('dev')} [data-ck]`); await p.pulsa('#clean-go'); await p.pulsa('#del-go'); await aviso(p, 'Liberados'); await espera(300); cierto(!(await on(p)).includes('dev'), '«Cachés de programación», que se había desmarcado a mano, vuelve a estar marcado para borrar'); });
  caso(D, 'La pregunta de «Instaladores en Descargas»', 'enseña qué archivos se van a borrar, como al borrar desde la lista', async (p) => {
    for (const x of ['programa viejo.exe', 'factura electronica.msi']) crea(p, `Descargas/${x}`, 3_000_000); await grupos(p); await tab(p, 'limpieza'); await p.pulsa(`${card('temp')} [data-ck]`); await p.pulsa(`${card('dev')} [data-ck]`); await p.pulsa(`${card('instaladores')} [data-ck]`); await p.pulsa('#clean-go'); await ventanaBorrar(p); const t = await p.texto('#del-list'); cierto(/\.exe|\.msi/.test(t), `solo pone: ${t}`);
  });
  caso(D, 'Quitar uno de la lista de la pregunta', 'no se borra ese, y el total baja', async (p) => {
    for (const x of ['uno.exe', 'dos.msi']) crea(p, `Descargas/${x}`, 3 * MB); await abre(p); for (const x of ['temp', 'dev', 'instaladores']) await p.pulsa(`${card(x)} [data-ck]`); await p.pulsa('#clean-go'); await ventanaBorrar(p); const antes = await p.texto('#del-total b'); await p.pulsa('#del-list .sub:texto(uno.exe)'); await espera(60);
    igual([antes, await p.texto('#del-total b'), await p.texto('#del-go')], ['200 MB', '197 MB', 'Limpiar 197 MB']); const id = await p.js(`+document.querySelector('#del-list .sub[aria-checked="false"]').dataset.id`); await p.pulsa('#del-go'); igual((await llamado(p, 'Clean'))[0], [['instaladores'], [id]]);
  });
  caso(D, 'node_modules sin tocar (de verdad)', 'sale para revisar, y «Ver en TurboCUT» lleva a ella', async (p) => { crea(p, 'proyecto viejo/node_modules/lib/a.js', 4_000_000); crea(p, 'proyecto viejo/package.json', 10); envejece(en(p, 'proyecto viejo'), 90); await analiza(p); await tab(p, 'limpieza'); cierto(await p.hay(card('node')), await p.texto('#clean')); igual(await on(p), []); await p.pulsa(`${card('node')} .ct`); await espera(80); await p.pulsa(`${card('node')} [data-goto]`); await estaEn(p, 'proyecto viejo', 'node_modules'); });
  caso(D, 'Piezas de un programa instalado (node_modules dentro del programa)', 'no las propone: no son de un proyecto y sin ellas el programa no arranca', async (p) => {
    crea(p, 'Program Files/nodejs/node.exe', 1000); crea(p, 'Program Files/nodejs/node_modules/npm/index.js', 4_000_000); crea(p, 'AppData/Local/Programs/Editor/Editor.exe', 1000); crea(p, 'AppData/Local/Programs/Editor/resources/app/node_modules/lib/a.js', 4_000_000); for (const x of ['Program Files', 'AppData']) envejece(en(p, x), 90);
    await analiza(p); await tab(p, 'limpieza'); const l = (await p.hay(card('node'))) ? await p.js(`[...document.querySelectorAll(${J(card('node') + ' .wp')})].map((x) => x.title)`) : []; igual(l.map((x) => x.slice(raiz(p).length + 1)), [], 'carpetas de programas que ofrece borrar como «dependencias de proyectos sin tocar»');
  });
  caso(D, 'Ruta de arriba (carpetas), desde esta pestaña', 'lleva a esa carpeta, como dice', async (p) => { await entra(p, 'Vídeos', '2025'); await abre(p); await p.js(`window.scrollTo(0, 0); 0`); await tab(p, 'limpieza'); const antes = await pestaña(p); await p.pulsa('#crumbs .root'); await espera(250); igual([antes, await pestaña(p)], ['limpieza', 'explorar'], 'pestaña antes y después de pulsar el disco en la ruta'); });
  caso(D, 'Más de 30 sitios en un grupo', 'dice cuántos no enseña', async (p) => { for (let i = 0; i < 35; i++) { crea(p, `web ${i}/node_modules/a.js`, 100_000); crea(p, `web ${i}/package.json`, 10); envejece(en(p, `web ${i}`), 90); } await analiza(p); await tab(p, 'limpieza'); await p.pulsa(`${card('node')} .ct`); await espera(80); const n = await p.js(`document.querySelectorAll(${J(card('node') + ' .where')}).length`), t = await p.texto(`${card('node')} .card-body`); cierto(n === 35 || /más/.test(t.slice(-60)), `enseña ${n} carpetas de 35 y no dice que hay más; al limpiar se borran las 35`); });
  caso(D, 'Archivos temporales de hace un momento', 'no se proponen: puede que un programa los esté usando', async (p) => {
    const f = crea(p, 'Temp/Temp1_trabajo.zip/informe a medio escribir.docx', 3_000_000, { fuera: true }); try { await analiza(p, p.fuente.srv.base); await tab(p, 'limpieza'); await p.hasta(() => p.hay('#clean .card, #clean .empty')); cierto(!(await on(p)).includes('temp'), 'un documento creado hace un segundo en la carpeta temporal ya sale marcado para borrar para siempre'); } finally { rmSync(dirname(f), { recursive: true, force: true }); }
  });
  caso(D, 'Sin nada que limpiar', 'lo dice', async (p) => { await trampa(p, 'Cleanup', '() => ({ ok: [] })'); await analiza(p); await tab(p, 'limpieza'); igual(await p.texto('#clean b'), 'No hay nada evidente que limpiar'); igual(await p.texto('#quick'), 'Limpieza rápida No hay nada seguro que borrar Ni temporales, ni cachés, ni descargas viejas.'); });
  caso(D, 'Limpieza rápida (panel de la derecha)', 'suma lo seguro, dice lo que conviene revisar y lleva a la pestaña', async (p) => { await grupos(p); await p.hasta(() => p.hay('#quick-go')); igual(await p.texto('.q-big'), '400MB'); cierto(/otros 200 MB que conviene revisar/.test(await p.texto('#quick')), await p.texto('#quick')); igual(await p.texto('#clean-badge'), '400 MB'); await p.pulsa('#quick-go'); igual(await pestaña(p), 'limpieza'); });
}

// ==================== Qué ha crecido ====================
{
  const D = 'Qué ha crecido', MB = 2 ** 20, historial = (p) => join(p.fuente.srv.base, 'AppData', 'Roaming', 'TurboCUT', 'historial'), olvida = (p) => rmSync(historial(p), { recursive: true, force: true });
  const crece = async (p) => { olvida(p); crea(p, 'Sube/a.bin', 40 * MB); crea(p, 'Baja/b.bin', 60 * MB); crea(p, 'Se va/c.bin', 40 * MB); await analiza(p); truncateSync(en(p, 'Sube/a.bin'), 70 * MB); truncateSync(en(p, 'Baja/b.bin'), 45 * MB); rmSync(en(p, 'Se va'), { recursive: true }); crea(p, 'Nueva/d.bin', 50 * MB); await analiza(p); };
  const col = (p, c) => p.js(`[...document.querySelectorAll('#grow .gcol.${c} .grow-row')].map((x) => x.querySelector('.gn').innerText.replace(/\\s+/g, ' ').trim() + ' ' + x.querySelector('.gd b').textContent)`);
  caso(D, 'Qué ha crecido', 'dice qué carpetas han crecido, bajado, aparecido o desaparecido, y cuánto', async (p) => { await crece(p); await tab(p, 'crecido'); await espera(100); igual(await col(p, 'up'), ['Nueva nueva +50 MB', 'Sube +30 MB']); igual(await col(p, 'down'), ['Se va ya no existe −40 MB', 'Baja −15 MB']); });
  caso(D, 'Una carpeta que ya no existe', 'sale con su nombre tal cual', async (p) => { await crece(p); await tab(p, 'crecido'); await espera(80); cierto((await p.texto('#grow .gcol.down')).includes('Se va'), 'la carpeta «Se va» sale en minúsculas: «se va»'); });
  caso(D, 'Clic en una carpeta', 'la abre en Carpetas', async (p) => { await crece(p); await tab(p, 'crecido'); await p.pulsa('#grow .grow-row:texto(Sube)'); await estaEn(p, 'Sube'); igual(await pestaña(p), 'explorar'); });
  caso(D, 'Flechas en la lista', '▲, ▼ y «nueva» salen donde tocan', async (p) => { await crece(p); const t = await p.js(`Object.fromEntries([...document.querySelectorAll('#list .row-i .dl')].map((x) => [x.parentElement.firstChild.data.trim(), x.textContent]))`); igual([t.Sube, t.Baja, t.Nueva], ['▲ 30 MB', '▼ 15 MB', 'nueva']); });
  caso(D, 'Sin un análisis anterior', 'explica que se verá la próxima vez', async (p) => { rmSync(historial(p), { recursive: true, force: true }); await analiza(p); await tab(p, 'crecido'); await espera(80); cierto(/Todavía no hay con qué comparar/.test(await p.texto('#grow')), await p.texto('#grow')); });
  caso(D, 'Con «Recordar escaneos» apagado', 'dice que está apagado, no que la próxima vez se verá', async (p) => { rmSync(historial(p), { recursive: true, force: true }); await go(p, 'SaveSettings', { ...AJUSTES, history: false }); await p.p.ir(p.fuente.srv.url); await espera(300); await analiza(p); await analiza(p); await tab(p, 'crecido'); await espera(80); const t = await p.texto('#grow'); cierto(!/TurboCUT recuerda el tamaño/.test(t), `pone: «${t}», y con ese ajuste no guarda nada`); await p.pulsa('#grow-on'); await espera(200); igual((await llamado(p, 'SaveSettings')).at(-1)[0].history, true); cierto(readdirSync(historial(p)).length > 0, 'al encenderlo no guarda el análisis de ahora'); });
  caso(D, 'Analizar otra vez al momento', 'no pierde lo que había crecido desde la última vez', async (p) => { await crece(p); await analiza(p); await tab(p, 'crecido'); await espera(100); cierto((await col(p, 'up')).length > 0, `al volver a analizar (o al reiniciar en modo turbo) solo compara con hace un momento: «${await p.texto('#grow')}»`); });
  caso(D, 'Vaciar casi del todo una carpeta grande', 'sale en «Ha bajado»', async (p) => { olvida(p); crea(p, 'Llena/a.bin', 200 * MB); await analiza(p); truncateSync(en(p, 'Llena/a.bin'), 5 * MB); await analiza(p); cierto(await p.hay('#list .dl.down'), 'la prueba no vale: tampoco sale la flecha en Carpetas'); await tab(p, 'crecido'); await espera(80); igual(await col(p, 'down'), ['Llena −195 MB'], 'en Carpetas pone ▼ 195 MB, y en «Ha bajado» sale'); });
  caso(D, 'Una carpeta que ya estaba y era pequeña', 'no la llama «nueva» al crecer', async (p) => { olvida(p); crea(p, 'Ya estaba/a.bin', 20 * MB); await analiza(p); truncateSync(en(p, 'Ya estaba/a.bin'), 90 * MB); await analiza(p); await tab(p, 'crecido'); await espera(80); const c = await col(p, 'up'); cierto(!c.some((x) => /nueva/.test(x)), `sale «${c.join(' · ')}», y tenía 20 MB en el análisis de antes`); });
  caso(D, 'Las fechas', 'salen con lo que quedaba libre; al pulsar otra cambian la lista y las flechas de Carpetas', async (p) => {
    await crece(p); const hoy = Math.floor(Date.now() / 1000), g = await go(p, 'Growth'); await p.js(`window.__prev = ${g.prevTime}; 0`); await trampa(p, 'Dates', `() => ({ ok: [{ time: ${hoy - 90 * 86400}, total: 1e9, free: 90e9, disk: 5e11 }, { time: ${g.prevTime}, total: 1e9, free: 60e9, disk: 5e11 }, { time: ${hoy}, total: 1e9, free: 40e9, disk: 5e11, current: true }] })`);
    await tab(p, 'crecido'); await espera(100); igual(await p.cuantos('#g-dates button'), 3); igual(await p.texto('#g-dates button.on span'), '55,9 GB libres'); cierto(await p.hay('#g-dates .g-line'), 'no sale la línea'); cierto(/^Ahora/.test(await p.texto('#g-dates button', 2)), 'la de ahora no sale como «Ahora»'); cierto(await p.js(`document.querySelectorAll('#g-dates button')[2].disabled`), 'deja comparar con ahora');
    await trampa(p, 'CompareWith', `async () => { const s = await (await fetch('/__go/Summary', { method: 'POST', body: '[]' })).json(); window.__trampa.Growth = () => ({ ok: { prevTime: ${hoy - 90 * 86400}, items: [{ id: -1, path: 'X', size: 5e8, delta: 3e8 }] } }); window.__retoca.Listing = (d) => (d.items.forEach((x) => { delete x.delta; delete x.new; }), d.items[0].delta = 7 * 2 ** 30, d); return s; }`);
    await p.pulsa('#g-dates button'); await espera(250); igual(await llamado(p, 'CompareWith'), [[hoy - 90 * 86400]]); igual(await col(p, 'up'), ['X +286 MB']); await tab(p, 'explorar'); await espera(100); igual(await p.texto('#list .dl.up'), '▲ 7 GB');
  });
  caso(D, 'Con una sola fecha anterior', 'no enseña fechas que elegir: no hay', async (p) => { await crece(p); await tab(p, 'crecido'); await espera(100); cierto(!(await p.hay('#g-dates')), 'sale la fila de fechas'); });
  caso(D, 'Nada ha cambiado', 'lo dice en las dos columnas', async (p) => { olvida(p); await analiza(p); await analiza(p); await tab(p, 'crecido'); await espera(80); const t = await p.texto('#grow'); cierto(/Nada ha crecido/.test(t) && /Nada ha bajado/.test(t), t); });
}

// ==================== Borrar ====================
{
  const D = 'Borrar', pregunta = async (p, ...x) => { await entra(p, 'Fotos'); for (const n of x) await p.pulsa(`${await fila(p, n)} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); };
  caso(D, 'La pregunta', 'dice qué y cuánto, con la ruta de cada uno y de mayor a menor', async (p) => { await pregunta(p, 'IMG_2.jpg', 'copia.jpg'); igual(await p.texto('#del-title'), '¿Borrar 2 archivos?'); igual(await p.js(`[...document.querySelectorAll('#del-list .t')].map((x) => x.textContent)`), ['copia.jpg', 'IMG_2.jpg']); igual(await p.texto('#del-list .p'), en(p, 'Fotos', 'copia.jpg')); igual(await p.texto('#del-total b'), '2,2 MB'); });
  caso(D, 'Carpetas y archivos juntos', 'los cuenta por separado', async (p) => { await p.pulsa(`${await fila(p, 'Música')} .ckz`); await entra(p, 'Fotos'); await p.pulsa('#list [data-all]'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Borrar 3 archivos y 1 carpeta?'); });
  for (const [como, f] of [['Cancelar', (p) => p.pulsa('#m-delete .modal-foot [data-close]')], ['La ✕', (p) => p.pulsa('#m-delete .modal-head [data-close]')], ['Escape', (p) => p.tecla('Escape')], ['Clic fuera', (p) => p.p.clic(40, 400)]])
    caso(D, como, 'cierra sin borrar y lo marcado sigue marcado', async (p) => { await pregunta(p, 'IMG_1.jpg'); await f(p); await espera(80); cierto(!(await p.hay('#m-delete .modal-card')), 'no se cierra'); igual(await llamado(p, 'Delete'), []); igual(await marcadas(p), ['IMG_1.jpg']); cierto(existsSync(en(p, 'Fotos/IMG_1.jpg')), 'se ha borrado'); });
  caso(D, 'Enviar a la papelera', 'lo pide sin «para siempre», quita el archivo de la lista y actualiza los totales', async (p) => { const n = (await go(p, 'Summary')).files; await pregunta(p, 'IMG_1.jpg'); await p.pulsa('#del-go'); await p.hasta(() => !existsSync(en(p, 'Fotos/IMG_1.jpg')), 'sigue en el disco'); const [[ids, para]] = await llamado(p, 'Delete'); igual([ids.length, para], [1, false]); await p.hasta(async () => (await filas(p)).length === 2, 'sigue en la lista'); cierto(!(await p.hay('#selbar.on')), 'la barra se queda'); cierto((await p.texto('#disk')).includes(`${n - 1} archivos`), 'el panel no se entera'); });
  caso(D, 'Enviar a la papelera: el aviso de después', 'dice que está en la papelera, no que ya se ha liberado', async (p) => { await pregunta(p, 'IMG_1.jpg'); await p.pulsa('#del-go'); await p.hasta(() => p.hay('.toast'), 'no avisa'); cierto(/papelera/i.test(await p.texto('.toast')), `dice «${await p.texto('.toast')}», y hasta vaciar la papelera no se libera nada`); });
  caso(D, 'Borrar para siempre', 'cambia el botón y el texto, y se lo dice así a Go', async (p) => { await pregunta(p, 'IMG_1.jpg'); igual(await p.texto('#del-when'), 'Espacio que se libera, al vaciar la papelera'); await p.pulsa('#del-perm-row'); igual(await p.texto('#del-when'), 'Espacio que se libera'); igual([await p.texto('#del-go'), await p.texto('#del-note')], ['Borrar para siempre', 'No se podrá recuperar.']); await p.pulsa('#del-go'); await aviso(p, 'Liberados'); igual((await llamado(p, 'Delete'))[0][1], true); });
  caso(D, 'La próxima vez', '«para siempre» no se queda puesto', async (p) => { await pregunta(p, 'IMG_1.jpg'); await p.pulsa('#del-perm-row'); await p.tecla('Escape'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); igual(await p.valor('#del-perm'), false); });
  caso(D, 'Pulsar «Borrar» dos veces', 'borra una', async (p) => { await pregunta(p, 'IMG_1.jpg'); await p.doble('#del-go'); await aviso(p, 'En la papelera'); igual((await llamado(p, 'Delete')).length, 1); });
  caso(D, 'Intro con la pregunta abierta', 'no hace nada por detrás', async (p) => { await p.js(`document.querySelector('#list').focus(); 0`); await p.tecla('ArrowDown'); await p.tecla('Delete'); await ventanaBorrar(p); await p.tecla('Enter'); await espera(250); igual(await ruta(p), raiz(p), 'al pulsar Intro en «¿Borrar «Vídeos»?», la lista de detrás entra en'); });
  caso(D, 'Intro con la pregunta abierta sobre un archivo', 'no lo abre', async (p) => { await entra(p, 'Fotos'); await p.tecla('ArrowDown'); await p.tecla('Delete'); await ventanaBorrar(p); await p.tecla('Enter'); await espera(200); igual((await llamado(p, 'Open')).length, 0, 'veces que se abre el archivo que se iba a borrar'); });
  caso(D, 'Espacio con la pregunta abierta', 'no cambia lo marcado por detrás', async (p) => { await entra(p, 'Fotos'); await p.tecla('ArrowDown'); await p.tecla(' '); igual((await marcadas(p)).length, 1, 'la prueba no vale'); await p.tecla('Delete'); await ventanaBorrar(p); await p.tecla(' '); await espera(80); igual((await marcadas(p)).length, 1, 'marcadas en la lista de detrás'); });
  caso(D, 'Teclado dentro de la pregunta', 'Tab va a sus botones, no a lo de detrás', async (p) => { await entra(p, 'Fotos'); await p.tecla('ArrowDown'); await p.tecla('Delete'); await ventanaBorrar(p); const d = []; for (let i = 0; i < 3; i++) { await p.tecla('Tab'); d.push(await p.js(`!!document.activeElement.closest('#m-delete')`)); } igual(d, [true, true, true], 'a dónde lleva Tab'); });
  caso(D, 'Algo del sistema', 'avisa y no deja borrar hasta marcar «Sé lo que hago»', async (p) => { const f = crea(p, 'Fotos/sistema.dat', 5_000_000); spawnSync('attrib', ['+S', f], { windowsHide: true }); await analiza(p); await pregunta(p, 'sistema.dat'); cierto(await p.js(`document.querySelector('#del-go').disabled`), 'deja borrarlo'); await p.pulsa('#del-warn label'); cierto(!(await p.js(`document.querySelector('#del-go').disabled`)), 'no se enciende'); await p.pulsa('#del-warn label'); cierto(await p.js(`document.querySelector('#del-go').disabled`), 'no se vuelve a apagar'); });
  caso(D, 'Un archivo que tiene abierto otro programa', 'dice cuál lo tiene y no lo quita de la lista', async (p) => {
    const f = crea(p, 'Fotos/abierto.jpg', 5_000_000); await analiza(p); const ps = spawn('powershell', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${f}','Open','Read','None'); 'listo'; [Console]::In.ReadLine() | Out-Null; $f.Close()`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    try { await Promise.race([new Promise((r) => ps.stdout.once('data', r)), espera(15_000)]); await pregunta(p, 'abierto.jpg'); await p.pulsa('#del-go'); await p.hasta(() => p.hay('#m-result .modal-card'), 'no enseña el problema', 12_000); const t = await p.texto('#res-body'); cierto(/Lo tiene abierto otro programa/.test(t) && /PowerShell/i.test(t), t); await p.pulsa('#m-result .modal-foot [data-close]'); cierto((await filas(p)).includes('abierto.jpg'), 'lo quita de la lista'); } finally { ps.stdin.end('\n'); await Promise.race([new Promise((r) => ps.once('exit', r)), espera(4000)]); }
  });
  caso(D, 'Un archivo que sigue estando con otro nombre (enlace duro)', 'no dice que ha liberado lo que no ha liberado', async (p) => { crea(p, 'Fotos/a.bin', 5_000_000); linkSync(en(p, 'Fotos/a.bin'), en(p, 'Fotos/b.bin')); await analiza(p); await entra(p, 'Fotos'); cierto(await p.hay('#list .tag:texto(enlace duro)'), 'la prueba no vale: no reconoce el enlace'); await p.pulsa(`${await fila(p, 'a.bin')} .ckz`); await p.pulsa('#sel-delete'); await p.pulsa('#del-go'); await p.hasta(() => p.hay('.toast')); cierto(!/4,8 MB/.test(await p.texto('.toast')), `dice «${await p.texto('.toast')}», y el contenido sigue en el disco con su otro nombre`); });
  caso(D, 'Vaciar la papelera desde el aviso', 'pregunta antes, con lo que hay en ella, y no se podrá recuperar', async (p) => {
    await pregunta(p, 'IMG_1.jpg'); await p.pulsa('#del-go'); await p.pulsa('.toast .btn:texto(Vaciar la papelera)'); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Vaciar la papelera de C:?'); cierto(/3 elementos/.test(await p.texto('#del-list')), await p.texto('#del-list')); igual(await p.texto('#del-total b'), '5 MB');
    await p.pulsa('#m-delete .modal-foot [data-close]'); igual(await llamado(p, 'EmptyBin'), []); await espera(400); await p.pulsa(`${await fila(p, 'IMG_2.jpg')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); await p.pulsa('#del-go'); await p.pulsa('.toast .btn:texto(Vaciar la papelera)'); await ventanaBorrar(p); await p.pulsa('#del-go'); await espera(150); igual(await llamado(p, 'EmptyBin'), [[]]);
  });
  caso(D, 'Decir que no en el aviso de Windows', 'dice que se ha cancelado, no que ha fallado', async (p) => { await pregunta(p, 'IMG_1.jpg'); await retoca(p, 'Summary', '(d) => d'); await trampa(p, 'Delete', `async () => { const s = await (await fetch('/__go/Summary', { method: 'POST', body: '[]' })).json(); return { ok: { freed: 0, binned: 0, deleted: 0, kept: 1, cancelled: true, failed: [], removed: [], info: s.ok } }; }`); await p.pulsa('#del-go'); await aviso(p, 'Cancelado: no se ha borrado nada'); cierto(!(await p.hay('#m-result .modal-card')), 'sale como un problema'); });
  caso(D, 'Una carpeta y algo de dentro', 'la pregunta enseña solo la carpeta: lo de dentro va con ella', async (p) => { await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); igual([await p.texto('#del-title'), await p.cuantos('#del-list .del-it')], ['¿Borrar «Fotos»?', 1]); });
  caso(D, 'Si falla del todo', 'lo dice y el archivo sigue', async (p) => { await pregunta(p, 'IMG_1.jpg'); await trampa(p, 'Delete', `() => ({ error: 'La unidad se ha desconectado' })`); await p.pulsa('#del-go'); await aviso(p, 'La unidad se ha desconectado'); cierto((await filas(p)).includes('IMG_1.jpg'), 'lo quita'); });
  caso(D, 'Borrar una carpeta', 'baja también el número de carpetas del panel', async (p) => { const n = (await go(p, 'Summary')).dirs; await p.pulsa(`${await fila(p, 'Vídeos')} .ckz`); await p.pulsa('#sel-delete'); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await espera(150); cierto((await p.texto('#disk .stats')).includes(`${n - 2} carpetas`), `había ${n} y se han ido 2: ${await p.texto('#disk .stats')}`); });
  caso(D, 'Borrar uno a uno en una lista larga', 'se queda donde estaba, con el siguiente señalado', async (p) => { await entra(p, 'Muchos'); await p.tecla('ArrowDown'); for (let i = 0; i < 6; i++) await p.tecla('PageDown'); await espera(150); const antes = await p.js(`document.querySelector('#list .lscroll').scrollTop`); cierto(antes > 1000, 'la prueba no vale'); await p.tecla('Delete'); await ventanaBorrar(p); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await espera(250); const ahora = await p.js(`document.querySelector('#list .lscroll').scrollTop`); cierto(Math.abs(ahora - antes) <= 80, `la lista salta de la posición ${antes / 40 | 0} a la ${ahora / 40 | 0} y no queda nada señalado`); });
  caso(D, 'Borrar todo lo de una carpeta', 'la deja vacía y se puede subir', async (p) => { await entra(p, 'Fotos'); await p.pulsa('#list [data-all]'); await p.pulsa('#sel-delete'); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await espera(150); igual(await p.texto('#list .empty'), 'Carpeta vacía'); await p.pulsa('#nav-up'); await estaEn(p); });
  caso(D, 'Borrar, desde Buscar, la carpeta donde se está', 'sube a la primera que sigue existiendo', async (p) => { await entra(p, 'Vídeos', '2025'); await escribeQ(p, 'vídeos'); await p.pulsa(`${await fila(p, 'Vídeos', '#found')} .ckz`); await p.pulsa('#sel-delete'); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await estaEn(p); igual(await filas(p, '#found'), []); });
}

// ==================== Deshacer ====================
{
  const D = 'Deshacer', cubo = (p) => join(p.fuente.srv.base, 'Papelera de mentira');
  /** Borrar con el Go de verdad, contra una papelera de mentira (una carpeta temporal). */
  const conPapelera = async (p) => { rmSync(cubo(p), { recursive: true, force: true }); await trampa(p, 'Delete', `(ids, para) => fetch('/__go/QABorra', { method: 'POST', body: JSON.stringify([ids, para]) }).then((r) => r.json())`); };
  const borra = async (p, ...x) => { for (const n of x) await p.pulsa(`${await fila(p, n)} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); await p.pulsa('#del-go'); await aviso(p, 'En la papelera'); await espera(200); };
  caso(D, 'Deshacer, en el aviso', 'devuelve justo lo borrado a su carpeta y a la lista', async (p) => {
    await conPapelera(p); const f = en(p, 'Fotos/IMG_1.jpg'), n = statSync(f).size; await entra(p, 'Fotos'); await borra(p, 'IMG_1.jpg', 'copia.jpg'); cierto(!existsSync(f), 'no se ha borrado'); igual(await filas(p), ['IMG_2.jpg']);
    await p.pulsa('.toast .btn:texto(Deshacer)'); await aviso(p, '2 elementos han vuelto a su sitio'); igual(statSync(f).size, n); await espera(200); igual((await filas(p)).sort(), ['IMG_1.jpg', 'IMG_2.jpg', 'copia.jpg']); igual(readdirSync(cubo(p)), [], 'lo que queda en la papelera'); cierto(!(await p.hay('#undo-last')), 'sigue ofreciendo deshacer');
  });
  caso(D, 'Ctrl+Z', 'hace lo mismo, de lo último hacia atrás, y al final dice que no queda nada', async (p) => {
    await conPapelera(p); await entra(p, 'Fotos'); await borra(p, 'IMG_1.jpg'); await borra(p, 'IMG_2.jpg'); await p.tecla('z', { mods: 2 }); await aviso(p, '«IMG_2.jpg» ha vuelto a su sitio'); await espera(250); igual([existsSync(en(p, 'Fotos/IMG_1.jpg')), existsSync(en(p, 'Fotos/IMG_2.jpg'))], [false, true]); igual(await enfocada(p), 'IMG_2.jpg', 'fila señalada');
    await p.tecla('z', { mods: 2 }); await aviso(p, '«IMG_1.jpg» ha vuelto a su sitio'); await espera(250); cierto(existsSync(en(p, 'Fotos/IMG_1.jpg')), 'no vuelve'); await p.tecla('z', { mods: 2 }); await aviso(p, 'No hay nada que deshacer');
  });
  caso(D, 'Una carpeta entera', 'vuelve con todo lo de dentro', async (p) => { await conPapelera(p); await borra(p, 'Vídeos'); const s = await go(p, 'Summary'); await p.tecla('z', { mods: 2 }); await aviso(p, '«Vídeos» ha vuelto'); cierto(existsSync(en(p, 'Vídeos/2025/cumple.mkv')), 'falta lo de dentro'); await espera(200); cierto((await filas(p)).includes('Vídeos'), 'no sale en la lista'); igual((await go(p, 'Summary')).files, s.files + 2, 'archivos contados'); });
  caso(D, 'Deshacer, en el panel del disco', 'sigue ahí cuando el aviso ya se ha ido', async (p) => { await conPapelera(p); await entra(p, 'Fotos'); await borra(p, 'IMG_1.jpg'); await p.js(`document.querySelectorAll('.toast').forEach((x) => x.remove()); 0`); cierto(/En la papelera: IMG_1\.jpg · 879 KB/.test(await p.texto('.undo-line')), await p.texto('.undo-line')); await p.pulsa('#undo-last'); await aviso(p, 'ha vuelto a su sitio'); cierto(existsSync(en(p, 'Fotos/IMG_1.jpg')), 'no vuelve'); });
  const ocupado = async (p) => { await conPapelera(p); await entra(p, 'Fotos'); await borra(p, 'IMG_1.jpg'); writeFileSync(en(p, 'Fotos/IMG_1.jpg'), 'otra cosa'); await p.pulsa('.toast .btn:texto(Deshacer)'); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no pregunta'); igual(await p.texto('#ask-title'), 'Ya hay otro «IMG_1.jpg»'); };
  caso(D, 'Si ya hay otra cosa con ese nombre', 'pregunta, y la devuelve con otro nombre sin pisar nada', async (p) => { await ocupado(p); await p.pulsa('#ask-foot button:texto(Devolver con otro nombre)'); await aviso(p, 'Con otro nombre'); igual(readFileSync(en(p, 'Fotos/IMG_1.jpg'), 'utf8'), 'otra cosa'); igual(statSync(en(p, 'Fotos/IMG_1 (devuelto).jpg')).size, 900_000); });
  caso(D, 'Si ya hay otra cosa, y se deja', 'no toca nada y se puede deshacer más tarde', async (p) => { await ocupado(p); await p.pulsa('#ask-foot button:texto(Dejarlo en la papelera)'); await espera(150); igual(readFileSync(en(p, 'Fotos/IMG_1.jpg'), 'utf8'), 'otra cosa'); rmSync(en(p, 'Fotos/IMG_1.jpg')); await p.tecla('z', { mods: 2 }); await aviso(p, 'ha vuelto a su sitio'); igual(statSync(en(p, 'Fotos/IMG_1.jpg')).size, 900_000); });
  caso(D, 'Lo borrado para siempre', 'no ofrece deshacer', async (p) => { await conPapelera(p); await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); await p.pulsa('#del-perm-row'); await p.pulsa('#del-go'); await aviso(p, 'Liberados'); await espera(150); cierto(!(await p.hay('.toast .btn')) && !(await p.hay('#undo-last')), 'ofrece deshacer'); });
  caso(D, 'Con la papelera ya vaciada', 'dice que no se puede, y deja de ofrecerlo', async (p) => { await conPapelera(p); await entra(p, 'Fotos'); await borra(p, 'IMG_1.jpg'); rmSync(cubo(p), { recursive: true, force: true }); await p.pulsa('.toast .btn:texto(Deshacer)'); await aviso(p, 'ya no estaba en la papelera'); await espera(150); cierto(!(await p.hay('#undo-last')), 'lo sigue ofreciendo'); });
}

// ==================== La cesta ====================
{
  const D = 'La cesta', abre = async (p) => { await p.pulsa(`${await fila(p, 'Música')} .ckz`); await entra(p, 'Fotos'); for (const x of ['IMG_1.jpg', 'copia.jpg']) await p.pulsa(`${await fila(p, x)} .ckz`); await p.pulsa('#sel-open'); await p.hasta(() => p.hay('#basket .bk'), 'no se despliega'); };
  const texto = async (p, s) => (await p.texto(s)).replaceAll('\u200e', '');
  const lista = (p) => p.js(`[...document.querySelectorAll('#basket .bk b')].map((x) => x.textContent)`);
  caso(D, '«3 elementos seleccionados»', 'despliega la lista con la ruta y el tamaño de cada uno, y otra vez la cierra', async (p) => { await abre(p); igual(await lista(p), ['copia.jpg', 'IMG_1.jpg', 'Música']); igual(await texto(p, '#basket .bk'), `copia.jpg ${en(p, 'Fotos')} 1,4 MB`); igual(await p.atributo('#sel-open', 'aria-expanded'), 'true'); await p.pulsa('#sel-open'); cierto(!(await p.hay('#basket')), 'no se cierra'); });
  caso(D, 'La ✕ de cada uno', 'lo quita de lo marcado, aquí y en la lista', async (p) => { await abre(p); await p.pulsa('#basket [data-out]'); igual(await lista(p), ['IMG_1.jpg', 'Música']); igual(await marcadas(p), ['IMG_1.jpg']); igual(await p.texto('#sel-count'), '2 elementos seleccionados'); for (let i = 0; i < 2; i++) await p.pulsa('#basket [data-out]'); cierto(!(await p.hay('#basket')) && !(await p.hay('#selbar.on')), 'vacía, se queda abierta'); });
  caso(D, 'Pulsar el nombre', 'lleva a donde está y lo señala, sin desmarcar nada', async (p) => { await abre(p); await p.pulsa('#basket .bk-go:texto(Música)'); await estaEn(p); await espera(150); igual(await enfocada(p), 'Música'); igual(await p.texto('#sel-count'), '3 elementos seleccionados'); cierto(!(await p.hay('#basket')), 'tapa la lista'); });
  caso(D, 'Una carpeta y algo de dentro', 'dice que lo de dentro ya va con ella', async (p) => { await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'IMG_1.jpg')} .ckz`); await p.pulsa('#sel-open'); cierto(/IMG_1\.jpg ya va dentro de otra carpeta marcada/.test(await texto(p, '#basket')), await texto(p, '#basket')); });
  caso(D, 'Escape', 'cierra la lista y deja lo marcado; otra vez, lo desmarca', async (p) => { await abre(p); await p.tecla('Escape'); cierto(!(await p.hay('#basket')) && await p.hay('#selbar.on'), 'no hace eso'); await p.tecla('Escape'); await espera(80); cierto(!(await p.hay('#selbar.on')), 'no desmarca'); });
  caso(D, 'Lo marcado en Duplicados', 'también sale', async (p) => { await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-mark'), 'no acaba', 15_000); await p.pulsa('#d-mark'); await p.pulsa('#sel-open'); await espera(80); igual((await lista(p)).length, 2); });
  caso(D, 'La barra de abajo en Duplicados', 'no tapa las últimas copias', async (p) => { for (let i = 0; i < 12; i++) for (const c of ['a', 'b']) { mkdirSync(en(p, 'Rep'), { recursive: true }); writeFileSync(en(p, `Rep/${c}${i}.bin`), Buffer.alloc(1_200_000 + i, i + 1)); } await analiza(p); await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-mark'), 'no acaba', 15_000); await p.pulsa('#d-mark'); await p.js(`document.querySelector('#p-duplicados').scrollTop = 1e6; 0`); await espera(250); const r = await p.js(`[[...document.querySelectorAll('.dfile')].at(-1).getBoundingClientRect().bottom, document.querySelector('#selbar').getBoundingClientRect().top]`); cierto(r[0] <= r[1] + 2, `la última acaba en ${r[0]} y la barra empieza en ${r[1]}`); });
}

// ==================== Necesito espacio ====================
{
  const D = 'Necesito espacio', G = 2 ** 30, item = (id, n, gb, x = {}) => ({ id, name: n, path: `C:\\Cosas\\${n}`, size: gb * G, mtime: Date.now() / 1000 - 800 * 86400, dir: false, cat: 1, flags: 0, ...x });
  const PLAN = { drive: 'C:', free: 40 * G, total: 500 * G, groups: [
    { id: 'temp', kind: 'limpieza', title: 'Archivos temporales', why: 'Lo que dejan los programas.', icon: 'temp', safe: true, permanent: true, size: 3 * G, count: 40, items: [] },
    { id: 'navegador', kind: 'limpieza', title: 'Copias de páginas', why: 'Se vuelven a bajar.', icon: 'temp', safe: true, permanent: true, size: 9 * G, count: 40, items: [] },
    { id: 'dev', kind: 'limpieza', title: 'Descargas de programación', why: 'Se vuelven a bajar.', icon: 'code', safe: true, permanent: true, size: 2 * G, count: 40, items: [] },
    { id: 'papelera', kind: 'papelera', title: 'Papelera de reciclaje', why: 'Ya lo tiraste.', icon: 'trash', safe: false, permanent: true, size: 5 * G, count: 12, when: Date.now() / 1000 - 2 * 86400, items: [] },
    { id: 'instaladores', kind: 'limpieza', title: 'Instaladores en Descargas', why: 'Programas que bajaste.', icon: 'box', safe: false, permanent: false, size: 4 * G, count: 2, items: [item(901, 'uno.exe', 3), item(902, 'dos.msi', 1)] },
    { id: 'olvidados', kind: 'sueltos', title: 'Archivos grandes sin cambios desde hace más de un año', why: 'Elige tú.', icon: 'history', safe: false, permanent: false, size: 30 * G, count: 2, items: [item(903, 'boda.mp4', 20), item(904, 'viaje.mp4', 10)] },
  ] };
  const abre = async (p, plan = PLAN) => { await trampa(p, 'SpacePlan', `() => ({ ok: ${J(plan)} })`); await p.pulsa('#need'); await p.hasta(() => p.hay('#sp-list .spg'), 'no sale'); };
  const puestos = (p) => p.js(`[...document.querySelectorAll('#sp-list .spr .ck.on')].map((x) => x.dataset.row)`), ck = (id) => `#sp-list .spr [data-row="${id}"]`, dice = (p) => p.texto('#sp-say');
  caso(D, 'Al abrirla', 'marca solo lo seguro, de mayor a menor, y para al llegar; lo demás lo propone sin marcar', async (p) => {
    await abre(p); igual(await puestos(p), ['temp', 'navegador']); igual(await dice(p), 'Conseguido: 12 GB'); igual(await p.texto('#sp-free'), 'Ahora hay 40 GB libres en C: · quedarían 52 GB'); igual(await p.texto('#sp-go'), 'Liberar 12 GB'); cierto(/Lo último lo tiraste hace 2 días/.test(await p.texto('#sp-list')), 'no dice de cuándo es la papelera');
  });
  caso(D, '10, 50 o 100 GB', 'cambia la meta: marca más de lo seguro y dice cuánto falta', async (p) => { await abre(p); await p.pulsa('#sp-goal [data-v="50"]'); igual(await puestos(p), ['temp', 'navegador', 'dev']); igual(await dice(p), '14 GB · faltan 36 GB'); igual(await p.js(`document.querySelector('#sp-bar .now').style.width`), '28%'); await p.pulsa('#sp-goal [data-v="100"]'); igual(await dice(p), '14 GB · faltan 86 GB'); });
  caso(D, 'Otra cantidad', 'vale escrita, con coma, y se recuerda', async (p) => { await abre(p); await p.escribe('#sp-other', '2,5'); igual(await puestos(p), ['navegador']); cierto(await p.js(`!document.querySelector('#sp-goal .on')`), 'sigue marcado 10 GB'); await p.escribe('#sp-other', 'abc'); igual(await puestos(p), ['navegador'], 'con letras'); await p.tecla('Escape'); await abre(p); igual(await p.valor('#sp-other'), '2,5'); });
  caso(D, 'Quitar y poner a mano', 'manda sobre lo marcado solo, también al cambiar la meta', async (p) => { await abre(p); await p.pulsa(ck('navegador')); igual(await puestos(p), ['temp']); await p.pulsa(ck('papelera')); await p.pulsa('#sp-goal [data-v="50"]'); igual(await puestos(p), ['temp', 'dev', 'papelera']); });
  caso(D, 'Elegir uno a uno', 'suma solo los elegidos; lo que va a la papelera se dice', async (p) => {
    await abre(p); await p.pulsa('[data-open="olvidados"]'); igual(await p.cuantos('.spis .spi'), 2); cierto(await p.js(`document.querySelector('.spi').getBoundingClientRect().bottom <= document.querySelector('#sp-list').getBoundingClientRect().bottom`), 'lo que se abre queda fuera de la vista'); const uno = (await p.texto('.spi')).replaceAll('\u200e', ''); igual(uno, 'boda.mp4 C:\\Cosas\\boda.mp4 hace 2 años 20 GB'); await p.pulsa('.spi [data-item="904"]'); cierto(await p.js(`document.querySelector(${J(ck('olvidados'))}).classList.contains('some')`), 'el grupo no sale a medias'); igual(await dice(p), 'Conseguido: 22 GB'); igual(await p.texto('#sp-note'), '10 GB van a la papelera: ese espacio queda libre al vaciarla.');
    await p.pulsa(ck('olvidados')); igual(await dice(p), 'Conseguido: 42 GB'); await p.pulsa('.spi [data-show]'); igual(await llamado(p, 'RevealPath'), [['C:\\Cosas\\boda.mp4']]);
  });
  caso(D, 'Liberar', 'pide justo lo marcado, y cuenta cuánto se ha liberado', async (p) => {
    await abre(p); await p.pulsa('[data-open="instaladores"]'); await p.pulsa(ck('instaladores')); await p.pulsa('.spi [data-item="902"]'); await p.pulsa('[data-open="olvidados"]'); await p.pulsa('.spi [data-item="904"]'); await trampa(p, 'MakeRoom', `async () => { const s = await (await fetch('/__go/Summary', { method: 'POST', body: '[]' })).json(); return { ok: { freed: 12 * 2 ** 30, binned: 13 * 2 ** 30, deleted: 9, kept: 0, failed: [], removed: [], info: s.ok, undo: { id: 7, items: 2, size: 13 * 2 ** 30, when: 1 } } }; }`);
    await p.pulsa('#sp-go'); igual(await llamado(p, 'MakeRoom'), [[['temp', 'navegador', 'instaladores'], [902], [904], []]]); await aviso(p, 'Liberados 12 GB. En la papelera: 13 GB'); cierto(await p.hay('.toast .btn:texto(Deshacer)') && await p.hay('.toast .btn:texto(Vaciar la papelera)'), 'no ofrece deshacer ni vaciar');
  });
  caso(D, 'Liberar, con la papelera marcada', 'avisa antes de que eso no se recupera; «Volver» no borra nada', async (p) => { await abre(p); await p.pulsa(ck('papelera')); await p.pulsa('#sp-go'); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no avisa'); cierto(/«Papelera de reciclaje» se borra para siempre/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); await p.pulsa('#ask-foot [data-close]'); igual(await llamado(p, 'MakeRoom'), []); cierto(await p.hay('#m-space .modal-card'), 'se cierra todo'); await trampa(p, 'MakeRoom', `() => ({ error: 'prueba' })`); await p.pulsa('#sp-go'); await p.pulsa('#ask-foot button:texto(Borrar para siempre)'); await aviso(p, 'prueba'); igual((await llamado(p, 'MakeRoom'))[0][0], ['temp', 'navegador', 'papelera']); });
  caso(D, 'Copias repetidas › Buscar', 'las busca sin salir de aquí; las propone sin marcar y siempre deja una', async (p) => {
    const d = Date.now() / 1000; [['Descargas/copia (1).jpg', 10], ['Descargas/otra.jpg', 30], ['Fotos/copia.jpg', 20]].forEach(([f, h]) => utimesSync(en(p, f), d - h * 86400, d - h * 86400)); await analiza(p); await abre(p); await p.pulsa('#sp-list [data-find]'); await p.hasta(() => p.hay(ck('copias')), 'no acaba', 15_000); cierto(!(await puestos(p)).includes('copias'), 'salen marcadas'); await p.pulsa('[data-open="copias"]'); igual((await p.js(`[...document.querySelectorAll('.spi b')].map((x) => x.textContent)`)).sort(), ['copia (1).jpg', 'copia.jpg'], 'las que sobran (la más antigua se queda)');
  });
  caso(D, 'Copias repetidas, con la que se quedaba elegida en otro sitio', 'salva una de las otras', async (p) => {
    const d = Date.now() / 1000; [['Descargas/copia (1).jpg', 10], ['Descargas/otra.jpg', 30], ['Fotos/copia.jpg', 20]].forEach(([f, h]) => utimesSync(en(p, f), d - h * 86400, d - h * 86400)); await analiza(p); const id = await go(p, 'Locate', en(p, 'Descargas/otra.jpg')); await abre(p, { ...PLAN, groups: [{ ...PLAN.groups[5], items: [item(id, 'otra.jpg', 1, { path: en(p, 'Descargas/otra.jpg') })], size: G }] });
    await p.pulsa('#sp-list [data-find]'); await p.hasta(() => p.hay(ck('copias')), 'no acaba', 15_000); await p.pulsa(ck('copias')); await p.pulsa(ck('olvidados')); await p.pulsa('[data-open="copias"]'); igual(await p.cuantos('.spis .ck.on'), 1, 'copias que se borrarían'); cierto(/se queda: es la última copia/.test(await p.texto('.spis')), await p.texto('.spis')); await trampa(p, 'MakeRoom', `() => ({ error: 'prueba' })`); await p.pulsa('#sp-go'); igual((await llamado(p, 'MakeRoom'))[0][2].length, 2, 'archivos que manda borrar, de los tres iguales');
  });
  caso(D, 'Copias repetidas, con la carpeta de la que se quedaba elegida en otro sitio', 'salva una que esté fuera, y se lo dice también a Go', async (p) => {
    const d = Date.now() / 1000; [['Descargas/copia (1).jpg', 10], ['Descargas/otra.jpg', 30], ['Fotos/copia.jpg', 20]].forEach(([f, h]) => utimesSync(en(p, f), d - h * 86400, d - h * 86400)); await analiza(p); const id = (...x) => go(p, 'Locate', en(p, ...x)), dir = await id('Descargas'), fuera = await id('Fotos', 'copia.jpg'), todas = [fuera, await id('Descargas', 'copia (1).jpg'), await id('Descargas', 'otra.jpg')];
    await abre(p, { ...PLAN, groups: [{ ...PLAN.groups[4], items: [item(dir, 'Descargas', 1, { dir: true, path: en(p, 'Descargas') })], size: G, count: 1 }] }); await p.pulsa('#sp-list [data-find]'); await p.hasta(() => p.hay(ck('copias')), 'no acaba', 15_000); await p.pulsa(ck('copias')); await p.pulsa(ck('instaladores')); await p.pulsa('[data-open="copias"]');
    cierto(/copia\.jpg \u200e?se queda: es la última copia/.test(await p.texto('.spis')), await p.texto('.spis')); await trampa(p, 'MakeRoom', `() => ({ error: 'prueba' })`); await p.pulsa('#sp-go'); const [grupos, , ids, iguales] = (await llamado(p, 'MakeRoom'))[0]; igual(grupos, ['instaladores']); cierto(!ids.includes(fuera), 'manda borrar la última que quedaba'); igual(iguales.map((x) => x.slice().sort()), [todas.slice().sort()]);
  });
  caso(D, 'Copias repetidas, con las demás elegidas dentro de un grupo entero', 'la que se queda se quita también de ese grupo', async (p) => {
    await analiza(p); const fs = ['Fotos/copia.jpg', 'Descargas/copia (1).jpg', 'Descargas/otra.jpg'], ids = []; for (const f of fs) ids.push(await go(p, 'Locate', en(p, f)));
    await abre(p, { ...PLAN, groups: [{ ...PLAN.groups[4], items: fs.map((f, i) => item(ids[i], f.split('/')[1], 1, { path: en(p, f) })), size: 3 * G, count: 3 }] }); await p.pulsa('#sp-list [data-find]'); await p.hasta(() => p.hay(ck('copias')), 'no acaba', 15_000); await p.pulsa(ck('copias')); await p.pulsa(ck('instaladores'));
    await trampa(p, 'MakeRoom', `() => ({ error: 'prueba' })`); await p.pulsa('#sp-go'); const [grupos, skip] = (await llamado(p, 'MakeRoom'))[0]; igual(grupos, ['instaladores']); igual(skip.length, 1, 'los que se dejan del grupo'); cierto(ids.includes(skip[0]), 'deja otra cosa');
  });
  caso(D, 'Copias repetidas › Cancelar', 'para la búsqueda', async (p) => { await trampa(p, 'StartDupes'); await abre(p); await p.pulsa('#sp-list [data-find]'); await p.pulsa('#sp-list [data-nofind]'); igual((await llamado(p, 'CancelDupes')).length, 1); await evento(p, 'dupesdone', { cancelled: true }); await espera(80); cierto(await p.hay('#sp-list [data-find]'), 'no deja volver a buscar'); });
  caso(D, 'De verdad, de principio a fin', 'manda a la papelera lo elegido, lo cuenta y se puede deshacer', async (p) => {
    rmSync(join(p.fuente.srv.base, 'Papelera de mentira'), { recursive: true, force: true }); const f = crea(p, 'Vídeos/boda.mp4', 150 * 2 ** 20, { hace: 800 }); crea(p, 'Vídeos/nuevo.mp4', 120 * 2 ** 20); await analiza(p); await p.pulsa('#need'); await p.hasta(() => p.hay(ck('olvidados')), 'no propone el vídeo olvidado'); igual((await puestos(p)).includes('olvidados'), false, 'sale marcado'); await p.pulsa('[data-open="olvidados"]'); igual(await p.js(`[...document.querySelectorAll('.spi b')].map((x) => x.textContent)`), ['boda.mp4']);
    await p.pulsa(ck('olvidados')); await p.pulsa('#sp-go'); await aviso(p, 'En la papelera: 150 MB'); cierto(!existsSync(f), 'sigue en su sitio'); await p.pulsa('.toast .btn:texto(Deshacer)'); await aviso(p, '«boda.mp4» ha vuelto'); igual(statSync(f).size, 150 * 2 ** 20);
  });
  caso(D, 'Cerrar', 'con la ✕, Cancelar o Escape no borra nada', async (p) => { for (const c of [() => p.pulsa('#m-space .modal-head [data-close]'), () => p.pulsa('#m-space .modal-foot [data-close]'), () => p.tecla('Escape')]) { await abre(p); await c(); await espera(60); cierto(!(await p.hay('#m-space .modal-card')), 'no se cierra'); } igual(await llamado(p, 'MakeRoom'), []); });
}

// ==================== Vista previa ====================
{
  const D = 'Ver qué es antes de borrar', PNG = 'iVBORw0KGgoAAAANSUhEUgAAAGQAAAA8CAIAAAAfXYiZAAAAOklEQVR42u3BMQEAAADCoPVPbQhfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4GThEAAGPnQ3YAAAAAElFTkSuQmCC';
  const pinta = async (p) => { writeFileSync(en(p, 'Fotos/foto.png'), Buffer.from(PNG, 'base64')); writeFileSync(en(p, 'Fotos/lista.txt'), 'Lista de la compra: pan, leche y ñoras'); await analiza(p); await entra(p, 'Fotos'); };
  caso(D, 'Señalar un archivo', 'sale arriba a la derecha con su tipo, su tamaño y su fecha; en una carpeta no sale nada', async (p) => {
    await pinta(p); cierto(!(await p.hay('#vista')), 'sale sin señalar nada'); await p.pulsa(await fila(p, 'lista.txt')); cierto(await p.hay('#vista'), 'no sale'); await p.hasta(async () => /Lista de la compra: pan, leche y ñoras/.test(await p.texto('#v-big')), 'no enseña el texto'); cierto(/lista\.txt Texto · \d+ B Cambiado hoy/.test(await p.texto('#vista .v-txt')), await p.texto('#vista .v-txt')); await p.pulsa('#nav-up'); await estaEn(p); await espera(80); cierto(!(await p.hay('#vista')), 'se queda la del archivo de antes');
  });
  caso(D, 'Pasar deprisa por muchos', 'solo pide la vista del último', async (p) => { await entra(p, 'Muchos'); for (let i = 0; i < 8; i++) await p.js(`document.querySelector('#list').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); 0`); await espera(700); igual((await llamado(p, 'Preview')).length, 1, 'vistas pedidas'); });
  caso(D, 'Ver en grande', 'lo abre, las flechas pasan al siguiente saltando carpetas y Espacio lo marca', async (p) => {
    await pinta(p); mkdirSync(en(p, 'Fotos/Aparte')); await p.pulsa(await fila(p, 'lista.txt')); await p.pulsa('#v-big'); await p.hasta(async () => /ñoras/.test(await p.texto('#v-body')), 'no enseña el texto'); igual([await p.texto('#v-title'), await p.texto('#v-pos')], ['lista.txt', '5 de 5']);
    const antes = await p.texto('#v-pos'); await p.tecla('ArrowLeft'); await espera(150); cierto((await p.texto('#v-pos')) !== antes && (await p.texto('#v-title')) !== 'lista.txt', 'no pasa al anterior'); const n = await p.texto('#v-title'); await p.tecla(' '); await espera(60); igual(await p.texto('#v-mark'), 'Quitar de lo marcado'); await p.pulsa('#v-next'); await espera(100); igual(await p.texto('#v-title'), 'lista.txt'); igual(await p.texto('#v-mark'), 'Marcar'); await p.tecla('Escape'); igual(await marcadas(p), [n]); igual(await enfocada(p), 'lista.txt');
  });
  caso(D, 'Marcar y Abrir, en grande', 'hacen lo suyo con el que se ve', async (p) => { await pinta(p); await p.derecho(await fila(p, 'lista.txt')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Ver en grande)'); await p.pulsa('#v-mark'); await p.pulsa('#v-open'); igual((await llamado(p, 'Open')).length, 1); await p.pulsa('#m-view [data-close]'); igual(await marcadas(p), ['lista.txt']); });
  caso(D, 'Uno que no tiene vista previa', 'sale en pequeño, con su tipo y lo que ocupa', async (p) => { await entra(p, 'Descargas'); await p.pulsa(await fila(p, 'cosas.zip')); await p.hasta(() => p.hay('#vista.flat')); await p.hasta(async () => /^cosas\.zip Archivo ZIP · 1,9 MB Cambiado hoy/.test(await p.texto('#vista .v-txt')), 'no lo dice'); await espera(700); cierto(await p.hay('#vista.flat'), 'cambia de tamaño'); });
  caso(D, 'Cuando llega la miniatura', 'lo de debajo no se mueve', async (p) => { await entra(p, 'Fotos'); await p.pulsa(await fila(p, 'IMG_1.jpg')); const y = () => p.js(`document.querySelector('#disk').getBoundingClientRect().y`), antes = await y(); await p.hasta(async () => (await llamado(p, 'Preview')).length > 0); await espera(500); igual(await y(), antes); });
  caso(D, 'Una foto', 'enseña la foto y sus medidas', async (p) => { await pinta(p); await p.pulsa(await fila(p, 'foto.png')); await p.hasta(() => p.hay('#v-big img'), 'no sale la miniatura', 9000); cierto(/Imagen · 100 × 60/.test(await p.texto('#vista')), await p.texto('#vista')); await p.pulsa('#v-big'); await p.hasta(() => p.hay('#v-body > img'), 'no sale en grande', 9000); });
  caso(D, 'Algo que no se puede enseñar', 'lo dice', async (p) => { crea(p, 'Fotos/datos.qqq', 5000); await analiza(p); await entra(p, 'Fotos'); await p.pulsa(await fila(p, 'datos.qqq')); await p.pulsa('#v-big'); await p.hasta(async () => /No hay vista previa de este archivo/.test(await p.texto('#v-body')), 'no lo dice', 9000); });
}

// ==================== ¿Qué es esto? ====================
{
  const D = '¿Qué es esto?';
  caso(D, 'El «?» de una carpeta conocida', 'dice qué es y si se puede borrar, sin entrar en ella', async (p) => { await entra(p, 'proyecto'); await p.pulsa(`${await fila(p, 'node_modules')} .know`); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no sale'); igual(await p.texto('#ask-title'), 'Piezas de un proyecto de programación'); cierto(/Con cuidado.*npm install/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); igual(await ruta(p), en(p, 'proyecto')); await p.pulsa('#ask-foot button:texto(Entendido)'); cierto(!(await p.hay('#m-ask .modal-card')), 'no se cierra'); });
  caso(D, 'En las que no se conocen', 'no sale nada', async (p) => { igual(await p.cuantos('#list .know'), 0); await p.derecho(await fila(p, 'Fotos')); await p.hasta(() => p.hay('#ctx button')); cierto(!(await p.hay('#ctx button:texto(¿Qué es esto?)')), 'sale en el menú'); await p.tecla('Escape'); await entra(p, 'proyecto'); igual(await p.cuantos('#list .know'), 1); });
  caso(D, 'La papelera, desde el menú', 'explica cómo vaciarla y lleva a hacerlo', async (p) => { await retoca(p, 'MenuFor', `(d) => ({ ...d, know: 'recycle' })`); await p.derecho(await fila(p, '$RECYCLE.BIN')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(¿Qué es esto?)'); await p.hasta(() => p.hay('#m-ask .modal-card')); await p.pulsa('#ask-foot button:texto(Vaciar la papelera)'); await ventanaBorrar(p); igual(await p.texto('#del-title'), '¿Vaciar la papelera de C:?'); });
  caso(D, 'Si hay una forma segura de vaciarla', 'el botón lleva a Limpieza, con ese grupo abierto', async (p) => { await trampa(p, 'Cleanup', `() => ({ ok: [{ id: 'dev', title: 'Cachés de programación', desc: 'npm', level: 'seguro', icon: 'code', size: 1e8, count: 3, permanent: true, where: [] }] })`); await analiza(p); await trampa(p, 'WhatIs', `() => ({ ok: { title: 'Descargas de programación', what: 'Paquetes.', del: 'si', clean: 'dev' } })`); await entra(p, 'proyecto'); await p.pulsa(`${await fila(p, 'node_modules')} .know`); await p.pulsa('#ask-foot button:texto(Verlo en Limpieza)'); await espera(100); igual(await pestaña(p), 'limpieza'); cierto(await p.hay('#clean .card.open[data-id="dev"]'), 'no lo abre'); });
}

// ==================== Programas ====================
{
  const D = 'Programas y juegos', lista = (p, l) => writeFileSync(join(p.fuente.srv.base, 'programas.json'), J(l)), apuntes = (p) => { try { return readFileSync(join(p.fuente.srv.base, 'abierto.txt'), 'utf8').trim().split(/\r?\n/); } catch { return []; } };
  const TRES = (p) => [{ key: 'a', name: 'Editor de fotos', publisher: 'Ejemplo SL', kind: 'programa', path: en(p, 'Editor'), size: 9e6, when: Math.floor(Date.now() / 1000) - 400 * 86400 }, { key: 'b', name: 'Juego de naves', kind: 'steam', path: en(p, 'Naves'), size: 0 }, { key: 'c', name: 'Programa raro sin desinstalador', publisher: 'Nadie', kind: 'programa', path: '', size: 3e6 }];
  const abre = async (p) => { rmSync(join(p.fuente.srv.base, 'abierto.txt'), { force: true }); crea(p, 'Editor/editor.exe', 20 * 2 ** 20); crea(p, 'Editor/partidas/uno.sav', 2 * 2 ** 20); crea(p, 'Naves/naves.pak', 40 * 2 ** 20); lista(p, TRES(p)); await analiza(p); await tab(p, 'programas'); await p.hasta(() => p.hay('#progs .pg'), 'no sale la lista'); };
  const boton = (n, que) => `#progs .pg:nth-child(${n}) ${que}`;
  caso(D, 'La pestaña', 'de mayor a menor con lo que ocupa su carpeta de verdad; si no se sabe, lo que dice Windows, avisando de que es aproximado', async (p) => { await abre(p); igual(await p.js(`[...document.querySelectorAll('#progs .pg')].map((x) => x.querySelector('b').textContent + ' ' + x.querySelector('.z').textContent.replace(/\\s/g, ' '))`), ['Juego de naves 40 MB', 'Editor de fotos 22 MB', 'Programa raro sin desinstalador ≈ 2,9 MB']); cierto(/Ejemplo SL · instalado hace un año/.test(await p.texto('#progs')), await p.texto('#progs')); cierto(/≈ es aproximado/.test(await p.texto('#progs')), 'no lo explica'); });
  caso(D, 'Ver su carpeta', 'la abre en Carpetas', async (p) => { await abre(p); await p.pulsa(boton(1, '[data-dir]')); await estaEn(p, 'Naves'); igual(await pestaña(p), 'explorar'); });
  caso(D, 'Desinstalar…', 'pregunta, abre su desinstalador y, al acabar, dice qué restos han quedado', async (p) => {
    await abre(p); await p.pulsa(boton(2, '[data-un]')); await p.hasta(() => p.hay('#m-ask .modal-card')); igual(apuntes(p), [], 'abierto antes de decir que sí'); await p.pulsa('#ask-foot button:texto(Abrir el desinstalador)'); await p.hasta(() => p.hay(boton(2, '[data-stop]')), 'no dice que está esperando'); igual(apuntes(p), ['desinstalador a']);
    rmSync(en(p, 'Editor/editor.exe')); lista(p, TRES(p).slice(1)); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no dice nada al acabar', 9000); igual(await p.texto('#ask-title'), '«Editor de fotos» ha dejado restos'); cierto(/han quedado 2 MB en 1 archivo/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); await p.pulsa('#ask-foot button:texto(Borrar los restos)'); await ventanaBorrar(p); igual(await p.texto('#del-list .p'), en(p, 'Editor')); await p.pulsa('#m-delete .modal-foot [data-close]'); cierto(!/Editor de fotos/.test(await p.texto('#progs')), 'sigue en la lista');
  });
  caso(D, 'Desinstalar sin dejar nada', 'lo dice con un aviso, y lo quita de la lista', async (p) => { await abre(p); await p.pulsa(boton(1, '[data-un]')); await p.hasta(() => p.hay('#m-ask .modal-card')); cierto(/Se abrirá Steam/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); await p.pulsa('#ask-foot button:texto(Abrir Steam)'); await espera(100); rmSync(en(p, 'Naves'), { recursive: true }); lista(p, TRES(p).filter((x) => x.key !== 'b')); await p.hasta(() => p.hay('.toast:texto(«Juego de naves» se ha desinstalado. Se han liberado 40 MB.)'), 'no lo dice', 9000); await espera(200); igual(await p.cuantos('#progs .pg'), 2); });
  caso(D, 'Desinstalar… algo que se quita desde Windows', 'lo dice así', async (p) => { await retoca(p, 'Programs', `(d) => d.map((x) => ({ ...x, settings: x.kind !== 'steam' }))`); await abre(p); await p.pulsa(boton(2, '[data-un]')); await p.hasta(() => p.hay('#m-ask .modal-card')); cierto(/Se abrirá la Configuración de Windows/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); cierto(await p.hay('#ask-foot button:texto(Abrir Configuración)'), 'el botón dice otra cosa'); });
  caso(D, 'Dejar de esperar', 'vuelve a como estaba', async (p) => { await abre(p); await p.pulsa(boton(2, '[data-un]')); await p.pulsa('#ask-foot button:texto(Abrir el desinstalador)'); await p.pulsa(boton(2, '[data-stop]')); await p.hasta(() => p.hay(boton(2, '[data-un]')), 'sigue esperando'); });
  caso(D, 'Decir que no', 'no abre nada', async (p) => { await abre(p); await p.pulsa(boton(2, '[data-un]')); await p.pulsa('#ask-foot [data-close]'); await espera(100); igual(apuntes(p), []); });
  caso(D, 'Un desinstalador que no se abre', 'lo dice y qué hacer', async (p) => { await abre(p); await p.pulsa(boton(3, '[data-un]')); await p.pulsa('#ask-foot button:texto(Abrir el desinstalador)'); await aviso(p, 'Prueba desde Configuración de Windows'); cierto(await p.hay(boton(3, '[data-un]')), 'se queda esperando'); });
  caso(D, 'Configuración de Windows', 'abre la lista de aplicaciones de Windows', async (p) => { await abre(p); await p.pulsa('#pg-store'); await espera(100); igual(apuntes(p), ['enlace ms-settings:appsfeatures']); });
  caso(D, 'Sin nada instalado', 'lo dice', async (p) => { lista(p, []); await tab(p, 'programas'); await p.hasta(() => p.hay('#progs .empty b'), 'no dice nada'); igual(await p.texto('#progs .empty b'), 'No hay programas que desinstalar'); });
}

// ==================== Mover a otro disco ====================
{
  const D = 'Mover a otro disco', otro = (p, ...x) => join(p.fuente.srv.base, 'Otro disco', ...x);
  const abre = async (p, ...x) => { rmSync(otro(p), { recursive: true, force: true }); for (const n of x) await p.pulsa(`${await fila(p, n)} .ckz`); await p.hasta(() => p.hay('#sel-move:not([disabled])'), 'no se enciende el botón'); await p.pulsa('#sel-move'); await p.hasta(() => p.hay('#m-move .modal-card'), 'no se abre'); };
  caso(D, 'Mover a…', 'enseña los otros discos con su sitio libre, y no deja elegir donde no cabe', async (p) => { crea(p, 'Fotos/grande.bin', 5_000_000); await analiza(p); await abre(p, 'Fotos'); igual(await p.texto('#mv-title'), '¿A qué disco muevo «Fotos»?'); igual(await p.cuantos('#mv-body .mv'), 2, 'discos (el de ahora no sale)'); cierto(/^Copias .*1 TB libres/.test(await p.texto('#mv-body .mv')), await p.texto('#mv-body .mv')); cierto(await p.js(`document.querySelectorAll('#mv-body .mv')[1].disabled`), 'deja elegir el disco lleno'); cierto(/No cabe/.test(await p.texto('#mv-body .mv', 1)), 'no dice por qué'); });
  caso(D, 'Mover', 'copia, comprueba y quita el original, y ofrece ver dónde está', async (p) => {
    const f = en(p, 'Fotos/IMG_1.jpg'), b = readFileSync(f); await abre(p, 'Fotos'); await p.pulsa('#mv-go'); await p.hasta(() => p.hay('.toast:texto(«Fotos» está ahora en)'), 'no avisa', 12_000); cierto(!existsSync(en(p, 'Fotos')), 'el original sigue'); cierto(readFileSync(otro(p, 'Fotos/IMG_1.jpg')).equals(b), 'no ha llegado igual'); igual(readdirSync(otro(p)).filter((x) => /copiando/.test(x)), []); await espera(200); cierto(!(await filas(p)).includes('Fotos'), 'sigue en la lista'); await p.pulsa('.toast .btn'); igual(await llamado(p, 'RevealPath'), [[otro(p, 'Fotos')]]);
  });
  caso(D, 'Elegir una carpeta…', 'lo deja en la que se elige', async (p) => { await abre(p, 'Música'); await p.pulsa('#mv-pick'); await espera(100); igual(await p.texto('#mv-body [aria-checked="true"] b'), 'Elegida'); await p.pulsa('#mv-go'); await p.hasta(() => existsSync(otro(p, 'Elegida', 'Música', 'canción.mp3')), 'no llega', 12_000); });
  caso(D, 'Cancelar a medias', 'todo sigue donde estaba', async (p) => { await abre(p, 'Fotos'); await trampa(p, 'Move', `() => new Promise((r) => { window.__suelta = r; })`); await p.pulsa('#mv-go'); await p.hasta(() => p.hay('#w-cancel')); await evento(p, 'work', { phase: 'copiando', name: 'IMG_1.jpg', done: 25 * 2 ** 20, total: 100 * 2 ** 20, files: 1, of: 4, seconds: 10 }); await espera(80); igual([await p.texto('#w-name'), await p.texto('#w-done'), await p.texto('#w-left')], ['Copiando: IMG_1.jpg', '25 MB de 100 MB · 1 de 4 archivos', 'quedan unos 30 segundos']); await p.tecla('Escape'); igual((await llamado(p, 'CancelWork')).length, 1); await p.js(`window.__suelta({ ok: { moved: 0, size: 0, paths: [], cancelled: true, failed: [], removed: [], info: {} } }); 0`); await aviso(p, 'Cancelado: todo sigue donde estaba'); cierto(!(await p.hay('#m-work .modal-card')), 'no se cierra'); });
  caso(D, 'Mover a…, en la barra', 'al encenderse o apagarse no mueve «Borrar…» de sitio', async (p) => { crea(p, 'Mis juegos/steamapps/common/uno.pak', 1_000_000); await analiza(p); const sitio = async (n) => { await p.pulsa(`${await fila(p, n)} .ckz`); await espera(450); const x = await p.js(`document.querySelector('#sel-delete').getBoundingClientRect().x`), si = await p.hay('#sel-move:not([disabled])'); await p.pulsa('#sel-clear'); return [x, si]; }; const [a, si] = await sitio('Fotos'), [b, no] = await sitio('Mis juegos'); igual([si, no], [true, false], 'encendido'); cierto(Math.abs(a - b) < 12, `${a} y ${b}`); });
  caso(D, 'Lo que no se puede mover', 'no lo ofrece: ni carpetas de programas ni enlaces', async (p) => { crea(p, 'Mis juegos/steamapps/common/uno.pak', 1_000_000); await analiza(p); await p.pulsa(`${await fila(p, 'Mis juegos')} .ckz`); await espera(400); cierto(await p.hay('#sel-move[disabled]'), '«Mover a…» no sale apagado'); await p.derecho(await fila(p, 'Mis juegos')); await p.hasta(() => p.hay('#ctx button')); cierto(!(await p.hay('#ctx button:texto(Mover)')), 'sale en el menú'); });
}

// ==================== Comprimir ====================
{
  const D = 'Comprimir sin borrar', opcion = async (p) => { await p.derecho(await fila(p, 'Textos')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Comprimir)'); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no dice cuánto ahorraría', 15_000); };
  caso(D, 'Comprimir… y deshacerlo', 'dice cuánto ahorraría, lo hace sin tocar el contenido y desde el mismo sitio vuelve a como estaba', async (p) => {
    const linea = Buffer.from('una línea de un registro cualquiera que se repite mucho\r\n'), b = Buffer.alloc(24 * 2 ** 20); for (let i = 0; i < b.length; i += linea.length) linea.copy(b, i); mkdirSync(en(p, 'Textos')); writeFileSync(en(p, 'Textos/registro.log'), b); await analiza(p);
    await opcion(p); cierto(/^≈ \d+/.test(await p.texto('#ask-body')) && /sin borrar nada: ahora ocupa 24 MB/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); await p.pulsa('#ask-foot button:texto(Comprimir)'); await p.hasta(() => p.hay('.toast:texto(«Textos» ocupa)'), 'no acaba', 15_000); cierto(readFileSync(en(p, 'Textos/registro.log')).equals(b), 'el contenido ha cambiado');
    await espera(200); await opcion(p); cierto(/1 archivo ya está comprimido y ahorra/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); await p.pulsa('#ask-foot button:texto(Descomprimir)'); await p.hasta(() => p.hay('.toast:texto(está como antes de comprimirla)'), 'no vuelve', 15_000); cierto(readFileSync(en(p, 'Textos/registro.log')).equals(b), 'el contenido ha cambiado al descomprimir');
  });
  caso(D, 'Una carpeta de fotos', 'dice que no merece la pena, y no ofrece hacerlo', async (p) => { await p.derecho(await fila(p, 'Fotos')); await p.hasta(() => p.hay('#ctx button')); await p.pulsa('#ctx button:texto(Comprimir)'); await p.hasta(() => p.hay('#m-ask .modal-card'), 'no contesta', 15_000); cierto(/ya vienen comprimidos/.test(await p.texto('#ask-body')), await p.texto('#ask-body')); igual(await p.texto('#ask-foot'), 'Entendido'); });
}

// ==================== Tus carpetas ====================
caso('Al abrir', 'Un análisis que acaba mientras arranca la ventana', 'se enseña igual', async (p) => { await p.js(`localStorage.setItem('qa:pronto', '1'); 0`); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i'), 'no sale el resultado', 5000); await estaEn(p); cierto((await filas(p)).includes('Fotos'), 'no está la lista'); });
caso('Borrar', 'Una de tus carpetas entera (Documentos, Imágenes…)', 'avisa de que ahí está todo lo tuyo y no deja borrar hasta decir que sí; lo de dentro, normal', async (p) => {
  await p.js(`localStorage.setItem('qa:tuyo', ${J(J([{ path: en(p, 'Documentos').toUpperCase(), name: 'Documentos' }]))}); 0`); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(200);
  const off = () => p.js(`document.querySelector('#del-go').disabled`); await p.pulsa(`${await fila(p, 'Documentos')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); cierto(/^Aquí está todo lo tuyo: con esto se va entera tu carpeta «Documentos»/.test(await p.texto('#del-warn')), await p.texto('#del-warn')); cierto(await off(), 'deja borrar sin decir que sí'); await p.pulsa('#del-risk'); cierto(!(await off()), 'no deja ni diciendo que sí');
  await p.tecla('Escape'); await p.pulsa('#sel-clear'); await entra(p, 'Documentos'); await p.pulsa('#list .row-i .ckz'); await p.pulsa('#sel-delete'); await ventanaBorrar(p); cierto(!(await p.hay('#del-warn')) && !(await off()), 'también avisa con lo de dentro');
});

caso('Borrar', 'Una carpeta con una de las tuyas dentro', 'avisa igual', async (p) => {
  await p.js(`localStorage.setItem('qa:tuyo', ${J(J([{ path: en(p, 'proyecto', 'Imágenes'), name: 'Imágenes' }]))}); 0`); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await espera(200);
  await p.pulsa(`${await fila(p, 'proyecto')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); cierto(/se va entera tu carpeta «Imágenes»/.test(await p.texto('#del-warn')), await p.texto('#del-warn')); cierto(await p.js(`document.querySelector('#del-go').disabled`), 'deja borrar sin decir que sí');
});
caso('Borrar', 'Todas las copias de un archivo repetido', 'avisa de que no quedaría ninguna; con una sin marcar, no', async (p) => {
  await tab(p, 'duplicados'); await p.pulsa('#d-go'); await p.hasta(() => p.hay('#d-mark'), 'no acaba', 15_000); await tab(p, 'explorar'); await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); cierto(!(await p.hay('#del-warn')), 'avisa y quedan otras dos'); await p.tecla('Escape');
  await p.pulsa(`${await fila(p, 'Descargas')} .ckz`); await p.pulsa('#sel-delete'); await ventanaBorrar(p); cierto(/^No quedaría ninguna copia de «(copia|otra)/.test(await p.texto('#del-warn')), await p.texto('#del-warn')); cierto(!(await p.js(`document.querySelector('#del-go').disabled`)), 'no deja borrar');
});
caso('Analizar', 'Soltar una carpeta mientras se mueve algo', 'dice que espere: ni lo tapa ni empieza otra cosa', async (p) => {
  await p.pulsa(`${await fila(p, 'Fotos')} .ckz`); await p.hasta(() => p.hay('#sel-move:not([disabled])')); await p.pulsa('#sel-move'); await p.hasta(() => p.hay('#m-move .modal-card')); await trampa(p, 'Move', `() => new Promise((r) => { window.__suelta = r; })`); await p.pulsa('#mv-go'); await p.hasta(() => p.hay('#w-cancel')); await p.js('window.__cuerpos.length = 0');
  await evento(p, 'dropped', raiz(p)); await aviso(p, 'Espera a que acabe'); cierto(await p.hay('#m-work .modal-card'), 'deja de verse lo que se está moviendo'); igual(await llamado(p, 'Scan'), []);
  await p.js(`window.__suelta({ ok: { moved: 0, size: 0, paths: [], cancelled: true, failed: [], removed: [], info: {} } }); 0`); await p.hasta(async () => !(await p.hay('#m-work .modal-card')));
});
caso('Carpetas', 'Entrar en otra mientras la de antes tarda en leerse', 'se queda en la última que se ha pulsado', async (p) => {
  const lenta = await go(p, 'Locate', en(p, 'Muchos')); await retoca(p, 'Listing', `async (d, id) => { if (id === ${lenta}) await new Promise((r) => setTimeout(r, 600)); return d; }`); await p.pulsa(await fila(p, 'Muchos')); await espera(50); await p.pulsa(await fila(p, 'Fotos')); await estaEn(p, 'Fotos'); await espera(800); igual(await ruta(p), en(p, 'Fotos'));
});

// ==================== Panel de la derecha ====================
{
  const D = 'Panel de la derecha';
  caso(D, 'Disco y carpeta', 'dice lo que ocupa lo analizado, y sus archivos y carpetas', async (p) => { const s = await go(p, 'Summary'), t = await p.texto('#disk'); cierto(/^ESTA CARPETA/i.test(t), t); cierto(t.includes(`${s.files} archivos ${s.dirs} carpetas analizado hace un momento`), t); });
  caso(D, 'Activar modo turbo', 'lo pide con la carpeta analizada', async (p) => { await p.pulsa('#side-turbo'); igual(await llamado(p, 'RestartAdmin'), [[raiz(p)]]); });
  caso(D, 'Por tipo', 'suma lo mismo que la carpeta y cambia al entrar en otra', async (p) => { const t = await go(p, 'Types', (await go(p, 'Summary')).rootId); igual(await p.cuantos('#types .trow'), t.cats.filter((c) => c.size > 0).length); await entra(p, 'Música'); await espera(100); igual(await p.cuantos('#types .trow'), 1); cierto(/^Música y audio/.test(await p.texto('#types .trow')), await p.texto('#types .trow')); });
  caso(D, 'Extensiones', 'las enseña de mayor a menor', async (p) => { await p.pulsa('#types-mode [data-m="ext"]'); const l = await p.js(`[...document.querySelectorAll('#types .tn.ext')].map((x) => x.firstChild.data)`); igual(l.slice(0, 3), ['.jpg', '.mp4', '.mkv']); await p.pulsa('#types-mode [data-m="cat"]'); cierto(!(await p.hay('#types .tn.ext')), 'no vuelve a tipos'); });
  caso(D, 'Pulsar una extensión', 'enseña los archivos de esa extensión', async (p) => { await p.pulsa('#types-mode [data-m="ext"]'); await p.pulsa('#types .trow:texto(.mkv)'); await espera(250); const l = [...new Set([...(await filas(p, '#big')), ...(await filas(p, '#found'))].map((x) => x.split('.').pop()))]; igual(l, ['mkv'], 'extensiones que salen al pulsar «.mkv»'); });
}

// ==================== Ajustes ====================
{
  const D = 'Ajustes', olvida = (p) => rmSync(join(p.fuente.srv.base, 'AppData', 'Roaming', 'TurboCUT', 'historial'), { recursive: true, force: true }), abre = async (p) => { await p.pulsa('#wb-settings'); await p.hasta(() => p.hay('#m-settings .modal-card'), 'no se abren'); }, guarda = async (p) => { await p.pulsa('#s-save'); await aviso(p, 'Ajustes guardados'); await espera(200); return (await llamado(p, 'SaveSettings')).at(-1)[0]; };
  const disco = (p) => JSON.parse(readFileSync(join(p.fuente.srv.base, 'AppData', 'Roaming', 'TurboCUT', 'ajustes.json'), 'utf8'));
  caso(D, 'Ajustes', 'enseñan lo que hay guardado y la versión', async (p) => { await abre(p); igual([await p.texto('#s-measure .on'), await p.valor('#s-hidden'), await p.valor('#s-history'), await p.valor('#s-deltas'), await p.valor('#s-admin')], ['Tamaño real', true, true, true, false]); cierto(/^TurboCUT \d+\.\d+\.\d+/.test(await p.texto('#s-ver')), await p.texto('#s-ver')); });
  caso(D, 'En disco', 'los tamaños pasan a ser lo que ocupan de verdad, y se guarda', async (p) => { await entra(p, 'Documentos'); igual(await p.texto(`${await fila(p, 'notas.txt')} .sz`), '1,2 KB'); await abre(p); await p.pulsa('#s-measure [data-v="alloc"]'); igual((await guarda(p)).measure, 'alloc'); igual(await p.texto(`${await fila(p, 'notas.txt')} .sz`), '4 KB'); igual(disco(p).measure, 'alloc'); });
  caso(D, 'Mostrar archivos ocultos', 'apagado, desaparecen de la lista; encendido, vuelven', async (p) => { const f = crea(p, 'Fotos/oculta.jpg', 5_000_000); spawnSync('attrib', ['+H', f], { windowsHide: true }); await analiza(p); await entra(p, 'Fotos'); cierto((await filas(p)).includes('oculta.jpg'), 'no sale'); for (const v of [false, true]) { await abre(p); await p.pulsa('.toggle:texto(Mostrar archivos ocultos)'); igual((await guarda(p)).showHidden, v); igual((await filas(p)).includes('oculta.jpg'), v); } });
  caso(D, 'Ocultar los ocultos con uno marcado', 'deja de estar marcado: no se borra algo que no se ve', async (p) => { const f = crea(p, 'Fotos/oculta.jpg', 5_000_000); spawnSync('attrib', ['+H', f], { windowsHide: true }); await analiza(p); await entra(p, 'Fotos'); await p.pulsa(`${await fila(p, 'oculta.jpg')} .ckz`); await abre(p); await p.pulsa('.toggle:texto(Mostrar archivos ocultos)'); await guarda(p); cierto(!(await p.hay('#selbar.on')), `sigue «${await p.texto('#sel-count')}», y ya no está en la lista`); });
  caso(D, 'Marcar en la lista lo que ha crecido', 'apagado, no salen flechas', async (p) => { olvida(p); crea(p, 'Sube/a.bin', 40 * 2 ** 20); await analiza(p); truncateSync(en(p, 'Sube/a.bin'), 70 * 2 ** 20); await analiza(p); cierto(await p.hay('#list .dl'), 'la prueba no vale'); await abre(p); await p.pulsa('.toggle:texto(Marcar en la lista)'); igual((await guarda(p)).showDeltas, false); cierto(!(await p.hay('#list .dl')), 'siguen saliendo'); });
  caso(D, 'Cambios que se tienen en cuenta', 'se guarda y se usa', async (p) => { olvida(p); crea(p, 'Sube/a.bin', 40 * 2 ** 20); await analiza(p); truncateSync(en(p, 'Sube/a.bin'), 70 * 2 ** 20); await analiza(p); await tab(p, 'crecido'); await espera(80); cierto(await p.hay('#grow .grow-row'), 'la prueba no vale'); await abre(p); await p.pulsa('#s-deltamin [data-v="500"]'); igual((await guarda(p)).deltaMin, 500); await espera(100); cierto(!(await p.hay('#grow .grow-row')), 'sigue saliendo un cambio de 30 MB'); });
  caso(D, 'Recordar escaneos y Abrir siempre en modo turbo', 'se guardan y siguen así al volver a abrirlos', async (p) => { await abre(p); await p.pulsa('.toggle:texto(Recordar escaneos)'); await p.pulsa('.toggle:texto(Abrir siempre)'); const s = await guarda(p); igual([s.history, s.alwaysAdmin], [false, true]); await p.p.ir(p.fuente.srv.url); await p.hasta(() => p.hay('#list .row-i')); await abre(p); igual([await p.valor('#s-history'), await p.valor('#s-admin')], [false, true]); });
  for (const [como, f] of [['Cerrar con la ✕', (p) => p.pulsa('#m-settings .modal-head [data-close]')], ['Cerrar con Escape', (p) => p.tecla('Escape')], ['Cerrar con un clic fuera', (p) => p.p.clic(30, 400)]])
    caso(D, como, 'no guarda nada, y al volver a abrir sale lo de antes', async (p) => { await abre(p); await p.pulsa('.toggle:texto(Mostrar archivos ocultos)'); await p.pulsa('#s-measure [data-v="alloc"]'); await f(p); await espera(80); cierto(!(await p.hay('#m-settings .modal-card')), 'no se cierra'); igual(await llamado(p, 'SaveSettings'), []); await abre(p); igual([await p.valor('#s-hidden'), await p.texto('#s-measure .on')], [true, 'Tamaño real']); });
  caso(D, 'Guardar y que falle', 'lo dice y no cierra los ajustes', async (p) => { await abre(p); await trampa(p, 'SaveSettings', `() => ({ error: 'El disco está lleno' })`); await p.pulsa('#s-save'); await aviso(p, 'El disco está lleno'); cierto(await p.hay('#m-settings .modal-card'), 'se cierran'); });
  caso(D, 'Guardar cuando no se puede escribir el archivo', 'no dice «Ajustes guardados»', async (p) => {
    const f = join(p.fuente.srv.base, 'AppData', 'Roaming', 'TurboCUT', 'ajustes.json'), b = readFileSync(f); rmSync(f); mkdirSync(join(f, 'x'), { recursive: true });
    try { await abre(p); await p.pulsa('.toggle:texto(Abrir siempre)'); await p.pulsa('#s-save'); await p.hasta(() => p.hay('.toast'), 'no dice nada', 5000); cierto(!/Ajustes guardados/.test(await p.texto('.toast')), 'dice «Ajustes guardados» y no se ha guardado nada'); } finally { rmSync(f, { recursive: true, force: true }); writeFileSync(f, b); }
  });
}
caso('Volver a leer', 'Pulsar dos veces', 'actualiza una vez y no se queja', async (p) => { await entra(p, 'Fotos'); await p.doble('#refresh'); await aviso(p, 'Carpeta actualizada'); await espera(300); cierto(!(await p.hay('.toast.error')), `sale: «${await p.texto('.toast.error')}»`); });

const nombres = [...deInicio, ...casos].map((c) => `${c.donde} › ${c.boton}`), sueltos = Object.keys(PENDIENTE).filter((x) => nombres.filter((y) => y === x).length !== 1);
if (sueltos.length) throw new Error('PENDIENTE con un nombre que no es de un solo caso: ' + sueltos.join(' | '));
await correr('turbocut', [{ en: inicio, casos: deInicio }, { en: cosas, casos }], { obreros: 1 });
