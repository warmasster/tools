// TurboBLOCK botón a botón: la ventanita, las opciones, la página de web bloqueada y lo que hace dentro de
// las webs (elegir un elemento, cerrar ventanas, ocultar). La extensión se carga de verdad en Chrome: sus
// reglas, sus ajustes y su programa de fondo son los reales. De mentira solo son TurboBLOCK.exe, la pestaña
// «actual» de la ventanita y la cuenta de reglas usadas (qa/extensiones/turboblock.js y limpia(), aquí).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cierto, correr, espera, extension, igual } from './_base.mjs';

// ---------- el programa de fondo ----------
/** Ejecuta algo dentro del programa de fondo de la extensión. */
async function fondo(m, expresion) {
  const { nav, url } = m.fuente;
  for (let i = 0; i < 60; i++, await espera(150)) {
    const t = (await nav.pide('Target.getTargets')).targetInfos.find((x) => x.type === 'service_worker' && x.url.startsWith(url));
    if (!t) continue;
    const { sessionId } = await nav.pide('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    const r = await nav.pide('Runtime.evaluate', { expression: expresion, awaitPromise: true, returnByValue: true }, sessionId);
    await nav.pide('Target.detachFromTarget', { sessionId }).catch(() => {});
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  throw new Error('el programa de fondo no está en marcha');
}
const NOTICIA = 'https://www.periodico.example/noticia/un-titulo-largo';
const AJUSTES = { allow: ['banco.example', 'tienda.example'], popupAllow: ['foro.example'], userFilters: '! Mis filtros\nperiodico.example##.aviso' };
/** Lo que contesta TurboBLOCK.exe: 'al-dia', 'nueva' (hay listas nuevas), 'falla', 'sin-red' (no puede mirar) o 'no-esta'. */
const programa = (como) => `
  globalThis.__pedido = []; globalThis.__copias ||= [];
  chrome.runtime.connectNative = () => {
    ${como === 'no-esta' ? "throw new Error('Specified native messaging host not found.');" : ''}
    const oye = [];
    const lee = (x) => { const c = __copias.find((y) => y.name === x.name), n = (x.from || 0) + 300; return c ? { ok: true, text: c.texto.slice(x.from || 0, n), next: n < c.texto.length ? n : 0 } : { ok: false, error: 'esa copia ya no está' }; };
    const di = (x) => x.cmd === 'copias' ? { ok: true, dir: 'C:\\\\copias', copias: __copias.map(({ texto, ...c }) => c) } : x.cmd === 'copia-lee' ? lee(x) : x.cmd === 'copia' ? { ok: true, saved: true } : x.cmd === 'aspecto' ? { ok: true, css: '' }
      : ${como === 'falla' ? "{ ok: false, result: { error: 'EasyList: el servidor respondió 503' } }"
    : como === 'sin-red' ? "{ ok: true, result: { build: x.build, stale: ['EasyList', 'EasyPrivacy'], why: 'no hay conexión a Internet', staleSince: new Date(Date.now() - 3 * 864e5).toISOString() } }"
      : `{ ok: true, result: { build: ${como === 'nueva' ? "'lista-nueva'" : 'x.build'} } }`};
    return { postMessage: (x) => { __pedido.push(x); setTimeout(() => oye.forEach((f) => f({ id: x.id, ...di(x) })), 60); },
      disconnect() {}, onMessage: { addListener: (f) => oye.push(f) }, onDisconnect: { addListener() {} } };
  };`;
/** Una copia automática guardada en el PC, para __copias. */
const copiaPC = (name, saved, settings) => ({ name, saved, webs: settings.allow.length, filters: 1, texto: JSON.stringify({ app: 'TurboBLOCK', version: '1.1.4', saved, settings }) });
/** Deja la extensión siempre igual antes de cada caso y apunta en __hecho lo que haría con las pestañas. */
async function limpia(m, { ajustes = {}, web = NOTICIA, exe = 'al-dia' } = {}) {
  await fondo(m, `(async () => {
    globalThis.__hecho = []; globalThis.__copias = []; const T = Date.now();
    chrome.tabs.get = async (id) => ({ id, url: ${JSON.stringify(web)}, title: 'Una noticia', index: 0, active: true });
    chrome.tabs.create = async (o) => { __hecho.push('abre ' + o.url); return { id: 99 }; };
    chrome.tabs.reload = async (id) => { __hecho.push('recarga ' + id); };
    chrome.scripting.executeScript = async (o) => { __hecho.push(o.files ? 'mete ' + o.files + ' en ' + o.target.tabId : 'dice ' + o.args?.[0]?.text); return []; };
    const usadas = Array.from({ length: 23 }, (_, i) => ({ tabId: 1, timeStamp: T, rule: { ruleId: 1 + i, rulesetId: i % 3 ? 'ads' : 'privacy' } }));
    chrome.declarativeNetRequest.getMatchedRules = async (f) => ({ rulesMatchedInfo: usadas.filter((x) => x.timeStamp >= (f?.minTimeStamp || 0)) });
    ${programa(exe)}
    await chrome.alarms.clearAll(); const { loadedBuild } = await chrome.storage.session.get('loadedBuild'); await chrome.storage.session.clear(); if (loadedBuild) await chrome.storage.session.set({ loadedBuild });
    const reglas = await chrome.declarativeNetRequest.getSessionRules();
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: reglas.map((r) => r.id) });
    await chrome.storage.local.remove(['updateState', 'lastUpdate', 'reloadedFor', 'offer', 'offerNo', 'news', 'draft', 'reopen']);
    await chrome.storage.local.set({ settings: ${JSON.stringify({ ...AJUSTES, ...ajustes })}, statsSeen: T });
    await turboblock.apply('qa');
  })()`);
}
// Sin contar lo que se mira al abrir la ventanita para saber qué hay ocultado en la web.
const hecho = (m) => fondo(m, `globalThis.__hecho.filter((x) => !/ocultos|dice undefined/.test(x))`);
/** Lo que se le ha pedido a TurboBLOCK.exe, sin el aspecto ni las copias, que salen solos. */
const pedido = (m) => fondo(m, `globalThis.__pedido.filter((x) => x.cmd === 'update')`);
const ajustes = (m) => m.js(`chrome.storage.local.get('settings').then((r) => r.settings)`);
const listas = async (m) => (await m.js('chrome.declarativeNetRequest.getEnabledRulesets()')).sort();
const propias = (m) => m.js('chrome.declarativeNetRequest.getDynamicRules()');
const guiones = (m) => m.js(`chrome.scripting.getRegisteredContentScripts().then((l) => l.map((x) => x.id))`);
/** Espera a que lo guardado cumpla f. */
const guarda = (m, f, que) => m.hasta(async () => f(await ajustes(m)), que);
/** Las piezas que mete «Ocultar elemento». */
const METE = 'mete content/aviso.js,content/picker.js en 1';

// ---------- abrir ----------
async function abre(m, ruta) {
  await m.p.ir('about:blank');
  await m.p.ir(m.fuente.url + ruta);
  if (ruta.startsWith('popup')) await m.hasta(`document.querySelectorAll('#cats .row').length === 5 && /\\d/.test(document.querySelector('#st-total').textContent) && document.querySelector('#host').textContent !== '—'`, 'la ventanita no acaba de cargar', 8000);
  if (ruta.startsWith('options')) await m.hasta(`!!document.querySelector('.page.on') && document.querySelectorAll('#lists tr').length > 0`, 'las opciones no acaban de cargar', 8000);
}
const ventanita = (o) => ({ reposo: 50, preparar: async (m) => { await limpia(m, o); await abre(m, 'popup.html'); } });
const opciones = (pagina, o) => ({ reposo: 50, preparar: async (m) => { await limpia(m, o); await abre(m, 'options.html#' + pagina); } });
const bloqueada = (url) => ({ reposo: 50, preparar: async (m) => { await limpia(m); await abre(m, 'blocked.html' + (url ? '#' + url : '')); } });
const aviso = (m) => m.js(`(() => { const t = document.querySelector('#toast'); return t.hidden ? '' : t.className + ': ' + t.textContent; })()`);
const avisa = (m, re, que) => m.hasta(async () => re.test(await aviso(m)), que || `no sale el aviso ${re}`);

// ---------- webs de verdad (de este PC) ----------
let srv;
const PAGINAS = {
  '/': (P) => `<!doctype html><title>web</title><style>body{margin:0;font:16px sans-serif}a,p,div{margin:0}button{display:block}</style>
    <a id="otra" href="http://otro.localhost:${P}/enlace" target="_blank" style="display:block;padding:10px;width:300px">enlace en otra pestaña</a>
    <button id="pagar" onclick="window.open('http://pago.localhost:${P}/pagar')" style="margin:10px;height:30px">Pagar</button>
    <div id="zona" onmousedown="0" style="width:700px;height:200px;background:#ddd">vídeo</div>
    <button id="lista" onclick="window.open('http://emergente.localhost:${P}/mala')" style="margin:10px;height:30px">Ver</button>
    <a id="ctrl" href="http://otro.localhost:${P}/ctrl" style="display:block;padding:10px;width:300px">otro sitio</a>
    <mi-caja id="caja"></mi-caja>
    <p id="texto" style="padding:10px;width:300px">Texto para buscar</p>
    <script>document.querySelector('#zona').addEventListener('click', () => window.open('http://otro.localhost:${P}/colada'));
    customElements.define('mi-caja', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<a target="_blank" href="http://otro.localhost:${P}/componente" style="display:block;padding:10px;width:700px">enlace dentro de un componente</a>'; } });</script>`,
  '/elegir': (P) => `<!doctype html><title>elegir</title><style>body{margin:0;font:16px sans-serif}p,div{margin:0}</style>
    <div class="columna" style="width:500px"><div class="tarjeta" style="padding:20px;background:#eee"><p class="promo" style="padding:10px;background:#fc0;width:200px" onclick="window.__clic=1">Oferta</p></div>
    <a id="ir" href="/fuera" style="display:block;padding:10px">un enlace</a><p class="nota" style="padding:10px">una nota</p><p class="nota" style="padding:10px">otra nota</p><div id="fila"><span class="chip" style="padding:9px">uno</span><span class="chip" style="padding:9px">dos</span></div></div>
    <iframe class="hueco" src="http://anuncio.localhost:${P}/marco" style="position:absolute;left:600px;top:0;width:300px;height:250px;border:0"></iframe>`,
  '/ocultar': () => `<!doctype html><title>ocultar</title><div class="aviso">aviso</div><div class="caja" id="a">Publicidad</div><div class="caja" id="b">Normal</div><div class="tinte" id="c">x</div><div class="libre" id="d">y</div><img id="img" src="http://imagenes.localhost:${srv.address().port}/x.png">
    <script>window.permiso = Notification.permission; Notification.requestPermission().then((r) => { window.pregunta = r; });</script><script src="http://anuncios.localhost:${srv.address().port}/ad.js"></script>`,
};
const llegado = [];
async function servidor() {
  if (srv) return srv.address().port;
  srv = createServer((q, r) => {
    const web = (q.headers.host || '').split(':')[0], P = srv.address().port;
    llegado.push(web + q.url);
    if (q.url.startsWith('/patrocinios/')) { const falla = sponsor.fallos-- > 0; r.writeHead(falla ? 503 : 200, { 'content-type': 'application/json' }); return r.end(falla ? '' : JSON.stringify([{ videoID: 'otroVideo00', segments: [{ segment: [0, 29], category: 'sponsor', actionType: 'skip' }] }, { videoID: sponsor.video, segments: [{ segment: sponsor.trozo, category: 'sponsor', actionType: 'skip' }] }])); }
    if (web === 'anuncios.localhost') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end('window.anuncio = 1;'); }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    if (web === 'anuncio.localhost') return r.end(`<!doctype html><body style="margin:0;height:250px;background:#fc0" onclick="fetch('/pulsado')">ANUNCIO</body>`);
    r.end((web.startsWith('web.') || web === '127.0.0.1') && PAGINAS[q.url.split('?')[0]] ? PAGINAS[q.url.split('?')[0]](P) : `<!doctype html><title>${web}</title><p>${web}</p>`);
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return srv.address().port;
}
class Web {
  constructor(m, p, puerto) { this.m = m; this.p = p; this.puerto = puerto; }
  async ir(ruta = '/', host = 'web.localhost') { await this.p.ir(`http://${host}:${this.puerto}${ruta}`); await espera(350); }
  js(e) { return this.p.js(e); }
  async sitio(sel) { return this.js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.x + Math.min(b.width / 2, 100), y: b.y + b.height / 2 }; })()`); }
  async pulsa(sel, o) { const c = await this.sitio(sel); await this.p.clic(c.x, c.y, o); await espera(80); }
  async encima(sel) { const c = await this.sitio(sel); await this.p.mover(c.x, c.y); await espera(80); }
  async abiertas(parte) { return (await this.p.nav.pide('Target.getTargets')).targetInfos.filter((t) => t.type === 'page' && t.url.includes(parte)); }
  /** Lo de «parte» se abre y sigue abierto (o no llega a quedarse). */
  async seQueda(parte) { await espera(1300); return (await this.abiertas(parte)).length > 0; }
  oculto(sel) { return this.js(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).display === 'none'`); }
  /** Piezas de los paneles de TurboBLOCK (van en una parte cerrada que la web no ve). */
  async piezas(clase) {
    const { root } = await this.p.pide('DOM.getDocument', { depth: -1, pierce: true }), out = [];
    const mira = (n) => { const a = n.attributes || [], i = a.indexOf('class'); if (i >= 0 && i % 2 === 0 && a[i + 1].split(/\s+/).includes(clase)) out.push(n); for (const c of [...(n.children || []), ...(n.shadowRoots || []), ...(n.contentDocument ? [n.contentDocument] : [])]) mira(c); };
    mira(root);
    return out;
  }
  async de(clase, f) {
    const n = (await this.piezas(clase))[0];
    if (!n) return undefined;
    const { object } = await this.p.pide('DOM.resolveNode', { nodeId: n.nodeId });
    return (await this.p.pide('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: f, returnByValue: true })).result.value;
  }
  async boton(clase) {
    const r = await this.de(clase, 'function () { const b = this.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }');
    if (!r) throw new Error(`no está el botón «${clase}»`);
    await this.p.clic(r.x, r.y); await espera(120);
  }
  pestana(filtro = `http://web.localhost/*`) { return fondo(this.m, `chrome.tabs.query({ url: ${JSON.stringify(filtro)} }).then((l) => l.at(-1)?.id)`); }
  /** Lo mismo que hace «Ocultar elemento» en la pestaña. */
  async elegir(filtro) {
    const id = await this.pestana(filtro); cierto(id, 'no encuentro la pestaña');
    await this.m.js(`chrome.scripting.executeScript({ target: { tabId: ${id} }, files: ['content/aviso.js', 'content/picker.js'] }).then(() => 1)`); await espera(150);
  }
  /** Ejecuta algo en la página como lo haría la extensión (sus guiones no se ven desde la web). */
  async dentro(f, ...args) { const id = await this.pestana(); return fondo(this.m, `__qaDeVerdad.mete({ target: { tabId: ${id} }, func: ${f}, args: ${JSON.stringify(args)} }).then((r) => r[0]?.result)`); }
  /** El aviso pequeño de abajo a la derecha: lo que dice, o ''. */
  async aviso() { return (await this.piezas('tx')).length ? this.de('t', 'function () { return this.querySelector(".m").textContent + " | " + this.querySelector(".u").textContent; }') : ''; }
  async avisa(re, que) { await this.m.hasta(async () => re.test(await this.aviso() || ''), que || `no sale el aviso ${re}`); }
  panel() { return this.js(`!!document.querySelector('turboblock-picker')`); }
  selector() { return this.de('sel', 'function () { return this.value; }'); }
  avisoVentana() { return this.js(`!!document.querySelector('turboblock-toast')`); }
}
/** Un caso que pasa dentro de una web, con las opciones abiertas en otra pestaña. */
const web = (f, ruta = '/') => async (m) => {
  const puerto = await servidor(); llegado.length = 0;
  const w = new Web(m, await m.fuente.nav.pagina({ ancho: 1000, alto: 720 }), puerto);
  try { if (ruta) await w.ir(ruta); await f(w, m); } finally {
    for (const t of await w.abiertas('.localhost:')) if (t.targetId !== w.p.targetId) await w.p.nav.pide('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
    w.quita?.(); await w.p.cerrar();
  }
};
/** La ventanita de verdad, puesta en la pestaña de la web. */
async function ventanitaDe(m, w) {
  const id = await w.pestana(); cierto(id, 'no encuentro la pestaña');
  await fondo(m, `(() => { const R = __qaDeVerdad; chrome.tabs.get = R.get; chrome.scripting.executeScript = R.mete; chrome.tabs.reload = (i) => { __hecho.push('recarga'); return R.reload(i); }; })()`);
  await m.p.pide('Page.addScriptToEvaluateOnNewDocument', { source: `if (window.chrome?.tabs) chrome.tabs.query = async () => [{ id: ${id}, active: true }];` });
  await abre(m, 'popup.html');
}
const EMERGENTE = { userFilters: '||emergente.localhost^$popup' };

// ---------- la ventanita ----------
const CATEGORIAS = [['ads', 'Anuncios'], ['privacy', 'Rastreadores'], ['malware', 'Malware y estafas'], ['cookies', 'Avisos de cookies'], ['annoyances', 'Molestias']];
const VENTANITA = [
  { donde: 'Ventanita · arriba', boton: 'Interruptor general (apagar)', debe: 'se guarda, lo dice y Chrome se queda sin ninguna regla ni guion', async prueba(m) {
    await m.pulsa('label.switch:has(#enabled)');
    await guarda(m, (s) => s.enabled === false, 'no se guarda');
    igual(await m.texto('#state'), 'Desactivado en todas las webs', 'estado');
    await m.hasta(async () => !(await listas(m)).length && !(await guiones(m)).length, 'Chrome sigue con reglas o guiones puestos', 8000);
    await m.hasta(async () => await m.js('chrome.action.getBadgeText({})') === 'OFF', 'no sale OFF en el icono');
    await m.hasta(`document.querySelector('#site-on').disabled && document.querySelector('#pick').disabled`, 'los botones de la web siguen vivos'); igual(await m.texto('#site-state'), 'Apagado', 'estado de la web');
  } },
  { donde: 'Ventanita · arriba', boton: 'Interruptor general (encender)', debe: 'vuelven las listas activadas y los guiones', en: ventanita({ ajustes: { enabled: false } }), async prueba(m) {
    igual(await listas(m), [], 'listas de partida');
    await m.pulsa('label.switch:has(#enabled)');
    await m.hasta(async () => (await listas(m)).join() === 'ads,base,malware,privacy' && (await guiones(m)).includes('cosmetic'), 'no vuelve todo', 10000);
    igual(await m.texto('#state'), 'Protección activada', 'estado'); await m.hasta(async () => await m.js('chrome.action.getBadgeText({})') === '', 'sigue el OFF en el icono');
    await m.hasta(`!document.querySelector('#site-on').disabled`, 'el botón de la web sigue apagado');
  } },
  { donde: 'Ventanita · arriba', boton: 'Interruptor general (dos veces seguidas)', debe: 'se queda como estaba, también en Chrome', async prueba(m) {
    await m.pulsa('label.switch:has(#enabled)', { espera: 0 }); await m.pulsa('label.switch:has(#enabled)', { espera: 0 });
    await espera(2500);
    igual((await ajustes(m)).enabled, true, 'guardado'); igual(await m.valor('#enabled'), true, 'interruptor');
    igual(await listas(m), ['ads', 'base', 'malware', 'privacy'], 'listas'); cierto((await guiones(m)).includes('popups'), 'faltan guiones');
  } },
  { donde: 'Ventanita · arriba', boton: 'Interruptor general (con el teclado)', debe: 'la barra espaciadora lo cambia', async prueba(m) {
    await m.js(`document.querySelector('#enabled').focus()`); await m.tecla(' ');
    await guarda(m, (s) => s.enabled === false, 'con el teclado no cambia');
  } },
  { donde: 'Ventanita · arriba', boton: 'Ajustes', debe: 'abre las opciones y se cierra', async prueba(m) { await m.pulsa('#options'); await m.hasta(() => m.llamo('window.close'), 'no se cierra'); cierto(await m.llamo('chrome.create'), 'no abre las opciones'); } },
  { donde: 'Ventanita · arriba', boton: 'Ajustes y cuentas (con las opciones ya abiertas)', debe: 'van a esa pestaña y no abren otra', async prueba(m) {
    const p = await m.fuente.nav.pagina({}); await p.ir(m.fuente.url + 'options.html#copia');
    try { for (const b of ['#options', '#stats']) { await m.olvida(); await m.pulsa(b); await m.hasta(() => m.llamo('window.close'), 'no se cierra'); cierto(await m.llamo('chrome.update'), b + ' no va a la pestaña'); cierto(!(await m.llamo('chrome.create')), b + ' abre otra'); } } finally { await p.cerrar(); }
  } },
  { donde: 'Ventanita · arriba', boton: 'Versión nueva', debe: 'dice «Actualizado a la…» una sola vez', async prueba(m) {
    await m.js(`chrome.storage.local.set({ news: '1.2.0' })`); await abre(m, 'popup.html'); await m.hasta(`document.querySelector('#state').textContent.trim() === 'Actualizado a la 1.2.0'`, 'no lo dice');
    await espera(200); await abre(m, 'popup.html'); await espera(300); igual(await m.texto('#state'), 'Protección activada', 'la segunda vez');
  } },
  { donde: 'Ventanita · esta web', boton: 'Contador', debe: 'enseña la web, el total y cuánto es de cada cosa', async prueba(m) {
    igual(await m.texto('#host'), 'periodico.example', 'web');
    await m.hasta(`document.querySelector('#count').textContent === '23'`, 'el total no es 23');
    igual(await m.texto('#legend'), 'Anuncios 15 Rastreadores 8', 'desglose'); igual(await m.texto('#count-cap'), 'bloqueados en esta página', 'texto');
  } },
  { donde: 'Ventanita · esta web', boton: 'Contador (con ventanas cerradas)', debe: 'las ventanas emergentes cerradas en esa pestaña también suman', async prueba(m) {
    await m.js(`chrome.storage.session.set({ tabPopups: { 1: 2, 7: 9 } })`); await abre(m, 'popup.html');
    await m.hasta(`document.querySelector('#count').textContent === '25'`, 'no suma las dos ventanas'); cierto((await m.texto('#legend')).includes('Ventanas emergentes 2'), 'no las desglosa');
  } },
  { donde: 'Ventanita · esta web', boton: 'Contador (Chrome no da la cuenta)', debe: 'dice que no lo sabe, no «0 bloqueados»', async prueba(m) {
    await fondo(m, `chrome.declarativeNetRequest.getMatchedRules = async () => { throw new Error('This request exceeds the MAX_GETMATCHEDRULES_CALLS_PER_INTERVAL quota.'); }`);
    await abre(m, 'popup.html'); await espera(500);
    igual(await m.texto('#count'), '—', 'cuenta'); cierto(/prueba en unos minutos/.test(await m.texto('#count-cap')), 'no dice por qué');
  } },
  { donde: 'Ventanita · esta web', boton: 'Contador (Chrome no da la cuenta, pero el icono sí)', debe: 'enseña el número del icono', async prueba(m) {
    await fondo(m, `chrome.declarativeNetRequest.getMatchedRules = async () => { throw new Error('quota'); }; globalThis.__letra ||= chrome.action.getBadgeText.bind(chrome.action); chrome.action.getBadgeText = async (o) => (o.tabId === 1 ? '17' : __letra(o))`);
    await abre(m, 'popup.html'); await m.hasta(`document.querySelector('#count').textContent === '17'`, 'no sale el 17'); await fondo(m, 'chrome.action.getBadgeText = __letra; 1');
  } },
  { donde: 'Ventanita · esta web', boton: 'Apagar en esta web', debe: 'la web queda libre en Chrome, se recarga y el botón lo dice', async prueba(m) {
    await m.pulsa('#site-on');
    await guarda(m, (s) => s.allow.includes('periodico.example') && s.allow.includes('banco.example'), 'no se apunta la web');
    await m.hasta(async () => (await propias(m)).some((r) => r.action.type === 'allowAllRequests' && r.condition.requestDomains.includes('periodico.example')), 'Chrome no la deja libre');
    await m.hasta(async () => (await hecho(m)).includes('recarga 1'), 'no recarga la página');
    await m.hasta(`document.querySelector('#site-on-txt').textContent === 'Volver a activar aquí' && !document.querySelector('#site-on').disabled`, 'el botón no cambia');
    igual(await m.texto('#site-state'), 'En pausa', 'estado'); igual(await m.texto('#count-cap'), 'TurboBLOCK está en pausa aquí', 'texto');
  } },
  { donde: 'Ventanita · esta web', boton: 'Volver a activar aquí', debe: 'quita solo esa web de la lista', en: ventanita({ ajustes: { allow: ['banco.example', 'periodico.example'] } }), async prueba(m) {
    igual(await m.texto('#site-on'), 'Volver a activar aquí', 'texto de partida');
    await m.pulsa('#site-on'); await guarda(m, (s) => s.allow.join() === 'banco.example', 'no queda solo banco.example');
    await m.hasta(`document.querySelector('#site-on-txt').textContent === 'Apagar en esta web'`, 'el botón no cambia'); igual(await m.texto('#site-state'), 'Protegida', 'estado');
  } },
  { donde: 'Ventanita · esta web', boton: 'Apagar en esta web (dos veces seguidas)', debe: 'el segundo clic no la deja a medias', async prueba(m) {
    await m.pulsa('#site-on', { espera: 0 }); await m.p.clic(190, 246).catch(() => {});
    await m.hasta(`!document.querySelector('#site-on').disabled`, 'se queda apagado'); await espera(200);
    const s = await ajustes(m); igual(await m.texto('#site-on'), s.allow.includes('periodico.example') ? 'Volver a activar aquí' : 'Apagar en esta web', 'el botón no dice lo guardado');
  } },
  { donde: 'Ventanita · esta web', boton: 'Apagar en esta web (equipo de la red, sin punto)', debe: 'la apaga, o dice que ahí no puede', en: ventanita({ web: 'http://nas/panel' }), async prueba(m) {
    igual(await m.texto('#host'), 'nas', 'web'); await m.pulsa('#site-on');
    await m.hasta(async () => (await m.texto('#site-on')) === 'Volver a activar aquí', 'el botón no cambia'); cierto((await ajustes(m)).allow.includes('nas'), 'no se apunta');
  } },
  { donde: 'Ventanita · esta web', boton: 'Apagar en esta web (falla)', debe: 'dice qué ha pasado y el botón vuelve a valer', async prueba(m) {
    await fondo(m, `chrome.tabs.get = async () => { throw new Error('No tab with id: 1.'); }`);
    await m.pulsa('#site-on'); await m.hasta(`document.querySelector('#lists').classList.contains('err')`, 'no avisa');
    await m.hasta(`!document.querySelector('#site-on').disabled`, 'se queda apagado');
  } },
  { donde: 'Ventanita · esta web', boton: 'En una página de Chrome', debe: 'no deja pulsar nada de la web y dice por qué', en: ventanita({ web: 'chrome://settings/' }), async prueba(m) {
    igual(await m.texto('#host'), 'Página del navegador', 'web'); igual(await m.texto('#count-cap'), 'aquí no hay nada que bloquear', 'texto');
    cierto(await m.js(`document.querySelector('#site-on').disabled && document.querySelector('#pick').disabled`), 'los botones siguen vivos');
  } },
  { donde: 'Ventanita · esta web', boton: 'Ocultar elemento', debe: 'mete el selector en la pestaña y se cierra', async prueba(m) {
    await m.pulsa('#pick'); await m.hasta(() => m.llamo('window.close'), 'no se cierra'); igual(await hecho(m), [METE], 'lo que hace');
  } },
  { donde: 'Ventanita · esta web', boton: 'Ocultar elemento (Chrome no deja)', debe: 'lo explica y no se cierra', async prueba(m) {
    await fondo(m, `chrome.scripting.executeScript = async () => { throw new Error('The extensions gallery cannot be scripted.'); }`);
    await m.pulsa('#pick'); await m.hasta(`document.querySelector('#lists').textContent === 'Chrome no deja ocultar nada en esta página'`, 'no lo dice'); cierto(!(await m.llamo('window.close')), 'se cierra sin decirlo');
  } },
  { donde: 'Ventanita · esta web', boton: 'Ocultar elemento (web en pausa)', debe: 'no se ofrece y dice por qué', en: ventanita({ ajustes: { allow: ['periodico.example'] } }), async prueba(m) {
    igual(await m.texto('#site-on'), 'Volver a activar aquí', 'partida'); cierto(await m.js(`document.querySelector('#pick').disabled`), 'deja elegir como si nada'); cierto(/volvería a salir/.test(await m.atributo('#pick', 'title')), 'no dice por qué');
  } },
  ...[['1 hora', 'hour', 3600e3], ['Hoy', 'today', 0], ['Siempre', 'always', 0]].map(([boton, how, ms]) => ({ donde: 'Ventanita · pausa', boton, debe: how === 'always' ? 'se queda hasta que la quites' : 'se guarda hasta cuándo, lo dice y Chrome tiene puesta la alarma', en: ventanita({ ajustes: { allow: ['banco.example', 'periodico.example'], allowUntil: how === 'always' ? { 'periodico.example': Date.now() + 36e6 } : {} } }), async prueba(m) {
    await m.pulsa(`#pause-for [data-how=${how}]`); await m.hasta(`document.querySelector('#pause-for [data-how=${how}]').getAttribute('aria-pressed') === 'true'`, 'no se marca');
    const u = (await ajustes(m)).allowUntil['periodico.example'], alarma = await fondo(m, `chrome.alarms.get('resume')`);
    if (how === 'always') { igual([u, !!alarma], [undefined, false], 'fin y alarma'); igual(await m.texto('#pause-left'), 'Hasta que la vuelvas a activar.', 'texto'); return; }
    cierto(ms ? Math.abs(u - Date.now() - ms) < 8000 : u - Date.now() >= 3590e3 && u - Date.now() <= 864e5, 'hasta ' + new Date(u)); cierto(Math.abs(alarma.scheduledTime - u) < 2000, 'alarma');
    cierto(/^Vuelve sola dentro de (1 hora|\d+ horas)\.$/.test(await m.texto('#pause-left')), 'dice: ' + await m.texto('#pause-left')); cierto(!(await ajustes(m)).allowUntil['banco.example'], 'toca otra web');
  } })),
  { donde: 'Ventanita · pausa', boton: 'Se acaba el tiempo', debe: 'la web vuelve a estar protegida sola, y las demás pausas siguen', async prueba(m) {
    await fondo(m, `turboblock.saveSettings({ allow: ['banco.example', 'periodico.example'], allowUntil: { 'periodico.example': Date.now() + 1500 } })`); await m.hasta(async () => (await propias(m)).some((r) => r.id === 1 && r.condition.requestDomains.includes('periodico.example')), 'no llega a estar libre');
    await m.hasta(async () => (await ajustes(m)).allow.join() === 'banco.example', 'no vuelve', 9000); await m.hasta(async () => (await propias(m)).find((r) => r.id === 1).condition.requestDomains.join() === 'banco.example', 'Chrome la sigue dejando libre'); igual((await ajustes(m)).allowUntil, {}, 'fin');
  } },
  { donde: 'Ventanita · ventanas cerradas', boton: 'Abrir la última', debe: 'dice cuántas, la abre y se cierra', async prueba(m) {
    cierto(!(await m.hay('#closed')), 'sale sin haber cerrado ninguna'); await m.js(`chrome.storage.session.set({ tabPopups: { 1: 2 }, tabPopupLast: { 1: { url: 'https://pago.example/x', host: 'pago.example', web: 'periodico.example' } } })`); await abre(m, 'popup.html');
    await m.hasta(() => m.hay('#closed'), 'no sale la línea'); igual(await m.texto('#closed-txt'), 'Ventanas cerradas: 2', 'texto'); await m.pulsa('#closed-open'); await m.hasta(async () => (await hecho(m)).includes('abre https://pago.example/x'), 'no la abre'); cierto(await m.llamo('window.close'), 'no se cierra');
  } },
  { donde: 'Ventanita · ventanas cerradas', boton: 'Permitir aquí', debe: 'apunta la web en «Pueden abrir ventanas» y lo dice', async prueba(m) {
    await m.js(`chrome.storage.session.set({ tabPopups: { 1: 1 }, tabPopupLast: { 1: { url: 'https://pago.example/x', host: 'pago.example', web: 'periodico.example' } } })`); await abre(m, 'popup.html'); await m.hasta(() => m.hay('#closed'), 'no sale la línea');
    await m.pulsa('#closed-allow'); await guarda(m, (s) => s.popupAllow.includes('periodico.example') && s.popupAllow.includes('foro.example'), 'no se apunta'); await m.hasta(async () => (await m.texto('#closed-txt')) === 'Esta web ya puede abrir ventanas.', 'no lo dice');
  } },
  { donde: 'Ventanita · esta web', boton: 'Recargar', debe: 'recarga la pestaña y se cierra', async prueba(m) { await m.pulsa('#reload'); cierto(await m.llamo('chrome.reload'), 'no recarga'); cierto(await m.llamo('window.close'), 'no se cierra'); } },
  { donde: 'Ventanita · cuentas', boton: 'Hoy, en total y ahorrados', debe: 'son las cuentas guardadas', async prueba(m) {
    const st = await m.js(`chrome.storage.local.get(['statsDays', 'statsTotal'])`), suma = (o) => Object.entries(o).reduce((t, [k, v]) => t + (k === 'since' ? 0 : v), 0), f = (n) => new Intl.NumberFormat('es-ES').format(n);
    const total = suma(st.statsTotal), hoy = suma(st.statsDays[Object.keys(st.statsDays).sort().at(-1)]);
    await m.hasta(`document.querySelector('#st-total').textContent === ${JSON.stringify(f(total))}`, 'el total no es ' + f(total)); await m.hasta(`document.querySelector('#st-today').textContent === ${JSON.stringify(f(hoy))}`, 'hoy no es ' + f(hoy));
    igual(await m.texto('#st-saved'), (total * 22 / 1024 / 1024).toFixed(1).replace('.', ',') + ' GB', 'ahorrados'); igual(await m.cuantos('#spark rect'), 14, 'días de la gráfica');
  } },
  { donde: 'Ventanita · cuentas', boton: 'Clic en las cuentas', debe: 'abre el panel de estadísticas y se cierra', async prueba(m) { await m.pulsa('#stats .stat'); await m.hasta(() => m.llamo('window.close'), 'no se cierra'); cierto(await m.llamo('chrome.create'), 'no abre nada'); } },
  { donde: 'Ventanita · cuentas', boton: 'Cuentas (con el teclado)', debe: 'se llega con el tabulador e Intro las abre', async prueba(m) { await m.js(`document.querySelector('#stats').focus()`); igual(await m.js('document.activeElement.id'), 'stats', 'foco'); await m.tecla('Enter'); await m.hasta(() => m.llamo('chrome.create'), 'no abre nada'); } },
  { donde: 'Ventanita · qué se bloquea', boton: 'Qué se bloquea', debe: 'dice cuántas hay puestas, las enseña y se vuelve con la flecha', async prueba(m) {
    igual(await m.texto('#group-txt'), '4 de 6', 'resumen'); cierto(!(await m.hay('#cats .row')), 'salen sin pedirlas'); await m.pulsa('#group'); igual(await m.cuantos('#cats .row'), 5, 'categorías'); cierto(!(await m.hay('#site')), 'sigue la ficha de la web'); await m.pulsa('#back'); cierto(await m.hay('#site'), 'no vuelve');
  } },
  ...CATEGORIAS.map(([id, nombre], i) => ({ donde: 'Ventanita · qué se bloquea', boton: nombre, debe: 'se guarda y Chrome pone o quita su lista de verdad; al volver sigue igual', async prueba(m) {
    const fila = `#cats .row:nth-child(${i + 1})`, antes = (await listas(m)).includes(id);
    await m.pulsa('#group'); igual(await m.texto(fila + ' .row-txt span'), nombre, 'fila');
    await m.pulsa(fila + ' .switch'); await guarda(m, (s) => s.cats?.[id] === !antes, 'no se guarda'); cierto(await m.hay('#stale'), 'no dice que hay que recargar');
    await m.hasta(async () => (await listas(m)).includes(id) === !antes, 'Chrome no cambia su lista', 10000);
    for (const [x] of CATEGORIAS) if (x !== id) igual((await listas(m)).includes(x), ['ads', 'privacy', 'malware'].includes(x), 'cambia también ' + x);
    await abre(m, 'popup.html'); igual(await m.valor(fila + ' input'), !antes, 'al volver'); igual(await m.js(`document.querySelector(${JSON.stringify(fila)}).classList.contains('dis')`), antes, 'se ve apagada');
  } })),
  { donde: 'Ventanita · qué se bloquea', boton: 'Recarga la página para verlo', debe: 'sale al cambiar algo; el botón recarga y se cierra', async prueba(m) { cierto(!(await m.hay('#stale')), 'sale sin haber cambiado nada'); await m.pulsa('label.switch:has(#enabled)'); await m.hasta(() => m.hay('#stale'), 'no sale'); await m.pulsa('#stale-go'); cierto(await m.llamo('chrome.reload'), 'no recarga'); cierto(await m.llamo('window.close'), 'no se cierra'); } },
  { donde: 'Ventanita · qué se bloquea', boton: 'Categoría que no cabe', debe: 'la marca y dice qué hacer', en: ventanita({ ajustes: { cats: { annoyances: true } } }), async prueba(m) {
    await m.js(`chrome.storage.local.get('status').then(({ status }) => chrome.storage.local.set({ status: { ...status, left: ['annoyances'] } }))`);
    await m.hasta(`!!document.querySelector('#cats .row:nth-child(5).nofit')`, 'no la marca'); igual(await m.texto('#group-txt'), 'algo no cabe', 'resumen'); await m.pulsa('#group'); igual(await m.texto('#cats .row:nth-child(5) small'), 'No cabe: desactiva otra para que entre', 'texto');
  } },
  { donde: 'Ventanita · ventanas emergentes', boton: 'Interruptor', debe: 'al apagarlo deja de vigilarlas y al encenderlo vuelve', async prueba(m) {
    await m.pulsa('#group'); await m.pulsa('#popups-row .switch'); await guarda(m, (s) => s.popups === false, 'no se guarda');
    await m.hasta(async () => !(await guiones(m)).includes('popups'), 'el guion sigue puesto', 8000);
    await m.pulsa('#popups-row .switch'); await m.hasta(async () => (await guiones(m)).includes('popups'), 'no vuelve', 8000);
  } },
  { donde: 'Ventanita · pie', boton: 'Listas: texto', debe: 'dice de cuándo son; «al día» solo si se han podido mirar todas', async prueba(m) {
    cierto(/^Listas de hace /.test(await m.texto('#lists')), 'sin haber mirado nunca dice: ' + await m.texto('#lists'));
    await m.js(`chrome.storage.local.set({ updateState: { lastCheck: Date.now() - 4 * 3600e3, native: true, ok: true, error: '', build: 'x' } })`); await m.hasta(async () => (await m.texto('#lists')) === 'Listas al día · hace 4 horas', 'no dice «al día»');
  } },
  { donde: 'Ventanita · pie', boton: 'Actualizar (sin Internet)', debe: 'no dice «al día»: dice que no ha podido y de cuándo son las puestas', en: ventanita({ exe: 'sin-red' }), async prueba(m) {
    await m.pulsa('#update'); await m.hasta(async () => (await m.texto('#lists')) === 'Sin comprobar: no hay conexión a Internet', 'no lo dice'); cierto(/hace 3 días/.test(await m.atributo('#lists', 'title')), 'no dice de cuándo son'); cierto(await m.js(`document.querySelector('#lists').classList.contains('err')`), 'no lo marca');
  } },
  { donde: 'Ventanita · pie', boton: 'Actualizar', debe: 'se lo pide a TurboBLOCK.exe una vez, aunque se pulse dos', async prueba(m) {
    await m.pulsa('#update', { espera: 0 }); cierto(await m.js(`document.querySelector('#update').disabled`), 'se puede volver a pulsar'); igual(await m.texto('#lists'), 'Buscando listas nuevas…', 'mientras');
    await m.hasta(`!document.querySelector('#update').disabled`, 'se queda girando'); const l = await pedido(m);
    igual(l.length, 1, 'veces'); igual([l[0].cmd, l[0].force], ['update', true], 'pedido'); await m.hasta(async () => (await m.texto('#lists')) === 'Listas al día · hace un momento', 'no vuelve el texto');
  } },
  { donde: 'Ventanita · pie', boton: 'Actualizar (sin TurboBLOCK.exe)', debe: 'dice que no está instalado', en: ventanita({ exe: 'no-esta' }), async prueba(m) {
    await m.pulsa('#update'); await m.hasta(`!document.querySelector('#update').disabled`, 'se queda girando'); await espera(500);
    cierto((await m.texto('#lists')).includes('TurboBLOCK.exe no está instalado'), 'dice: ' + await m.texto('#lists'));
  } },
  { donde: 'Ventanita · pie', boton: 'Actualizar (falla la descarga)', debe: 'el motivo se lee sin tener que pasar el ratón', en: ventanita({ exe: 'falla' }), async prueba(m) {
    await m.pulsa('#update'); await m.hasta(`!document.querySelector('#update').disabled && document.querySelector('#lists').classList.contains('err')`, 'no lo marca');
    cierto(/503/.test(await m.texto('#lists')), 'dice: ' + await m.texto('#lists')); cierto(/Se sigue con las de/.test(await m.atributo('#lists', 'title')), 'no dice con cuáles se queda');
  } },
  { donde: 'Ventanita · pie', boton: 'Listas (Chrome se cerró mientras buscaba)', debe: 'al volver a abrir no dice que sigue buscando', async prueba(m) {
    // Así queda guardado si Chrome se cierra a mitad de una búsqueda.
    await m.js(`chrome.storage.local.set({ updateState: { lastCheck: Date.now() - 3 * 3600e3, native: false, ok: false, error: '', build: 'x', running: true } })`); await abre(m, 'popup.html'); await espera(500);
    cierto((await m.texto('#lists')) !== 'Buscando listas nuevas…', 'dice «Buscando listas nuevas…» desde hace 3 horas');
  } },
  { donde: 'Ventanita · copia de antes', boton: 'Recuperar', debe: 'recién instalada, ofrece la copia del PC y la pone entera', async prueba(m) {
    const c = copiaPC('a.json', '2026-12-01T10:00:00Z', { ...AJUSTES, allow: ['vieja.example'], userFilters: '||mio.example^' }); await fondo(m, `(async () => { __copias = [${JSON.stringify(c)}]; await chrome.storage.local.remove('settings'); await turboblock.copies.offer(); })()`);
    await abre(m, 'popup.html'); await m.hasta(() => m.hay('#offer'), 'no la ofrece'); cierto(/1 web y 1 filtro/.test(await m.texto('#offer-txt')), 'dice: ' + await m.texto('#offer-txt'));
    await m.pulsa('#offer-yes'); await guarda(m, (s) => s?.allow.join() === 'vieja.example' && s.userFilters === '||mio.example^', 'no se recupera'); await m.hasta(async () => !(await m.hay('#offer')), 'se sigue ofreciendo'); await abre(m, 'popup.html'); cierto(!(await m.hay('#offer')), 'vuelve a salir');
  } },
  { donde: 'Ventanita · qué se bloquea', boton: 'Con el teclado', debe: 'al cambiar una categoría se sigue en ese interruptor cuando Chrome termina de aplicarla', async prueba(m) {
    await m.pulsa('#group'); await m.js(`document.querySelectorAll('#cats input')[1].focus(); window.antes = document.activeElement; 1`); await m.tecla(' '); await m.hasta(() => m.js(`!antes.isConnected`), 'no se repinta: la prueba no vale'); igual(await m.js(`document.activeElement.getAttribute('aria-label')`), 'Rastreadores', 'foco');
  } },
  { donde: 'Ventanita · copia de antes', boton: 'No', debe: 'no vuelve a salir y no cambia nada', async prueba(m) { await m.js(`chrome.storage.local.set({ offer: { name: 'a.json', webs: 2, filters: 3 } })`); await abre(m, 'popup.html'); await m.hasta(() => m.hay('#offer'), 'no sale'); await m.pulsa('#offer-no'); await m.hasta(async () => !(await m.hay('#offer')), 'sigue'); await fondo(m, `(async () => { __copias = [{ name: 'a.json', saved: '2026-12-01T10:00:00Z', webs: 2, filters: 3, texto: '' }]; const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.remove('settings'); await turboblock.copies.offer(); await chrome.storage.local.set({ settings }); })()`); await abre(m, 'popup.html'); cierto(!(await m.hay('#offer')), 'vuelve'); igual((await ajustes(m)).allow, AJUSTES.allow, 'webs'); } },
  { donde: 'Ventanita · copia de antes', boton: 'Con ajustes puestos', debe: 'no se ofrece ninguna copia', async prueba(m) { await fondo(m, `(async () => { __copias = [{ name: 'a.json', saved: '2026-12-01T10:00:00Z', webs: 9, filters: 9, texto: '' }]; await turboblock.copies.offer(); })()`); igual((await m.js(`chrome.storage.local.get('offer')`)).offer, undefined, 'oferta'); } },
];

// ---------- las opciones ----------
const PAGINAS_OPC = [['panel', 'Panel'], ['proteccion', 'Protección'], ['webs', 'Webs'], ['filtros', 'Mis filtros'], ['listas', 'Listas de filtros'], ['copia', 'Copia de seguridad'], ['acerca', 'Acerca de']];
const fila = (id) => `.opt:has(#${id})`;
/** Un interruptor de «Protección»: guarda la clave, lo dice y sigue al volver. */
const interruptor = (boton, id, clave, antes, dice, mas) => ({ donde: 'Opciones · Protección', boton, debe: 'se guarda, lo dice y sigue al volver', async prueba(m) {
  igual(await m.valor('#' + id), antes, 'de partida');
  await m.pulsa(fila(id)); await guarda(m, (s) => s[clave] === !antes, 'no se guarda'); await avisa(m, dice[0]); if (mas) await mas(m, !antes);
  await abre(m, 'options.html#proteccion'); igual(await m.valor('#' + id), !antes, 'al volver');
  await m.pulsa(fila(id)); await guarda(m, (s) => s[clave] === antes, 'no vuelve'); await avisa(m, dice[1]); if (mas) await mas(m, antes);
} });
const recupera = (m, texto) => m.js(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(texto)}], 'copia.json', { type: 'application/json' })); const i = document.querySelector('#import-file'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
/** Pulsa «Guardar copia» y devuelve el archivo sin llegar a bajarlo. */
async function guardaCopia(m) {
  await m.js(`HTMLAnchorElement.prototype.click = function () { window.__copia = { nombre: this.download, url: this.href }; }`);
  await m.pulsa('#export'); await m.hasta('!!window.__copia', 'no baja nada');
  return m.js(`fetch(window.__copia.url).then((r) => r.text()).then((texto) => ({ nombre: window.__copia.nombre, texto }))`);
}
const COPIA_VIEJA = JSON.stringify({ app: 'TurboBLOCK', saved: '2026-01-02T10:00:00Z', settings: { allow: ['vieja.example'] } });
const OPCIONES = [
  { grupo: 'panel', casos: [
    ...PAGINAS_OPC.map(([id, titulo]) => ({ donde: 'Opciones · menú', boton: titulo, debe: 'enseña su página y solo esa, y F5 la mantiene', async prueba(m) {
      await m.pulsa(`#nav a[href="#${id}"]`); igual(await m.cuantos('.page'), 1, 'páginas a la vista'); igual(await m.texto('.page.on h1'), titulo, 'título'); igual(await m.cuantos('nav a.on'), 1, 'marcadas');
      await abre(m, 'options.html#' + id); igual(await m.texto('.page.on h1'), titulo, 'tras F5');
    } })),
    { donde: 'Opciones · menú', boton: 'Atrás del navegador', debe: 'vuelve a la página anterior', async prueba(m) { await m.pulsa('#nav a[href="#webs"]'); await m.pulsa('#nav a[href="#copia"]'); await m.js('history.back()'); await m.hasta(`document.querySelector('.page.on').id === 'p-webs'`, 'no vuelve a Webs'); } },
    { donde: 'Opciones · menú', boton: 'Estado de abajo', debe: 'cambia al momento si se apaga desde la ventanita', async prueba(m) { igual(await m.texto('#side-state'), 'Protección activada', 'de partida'); await fondo(m, 'turboblock.saveSettings({ enabled: false })'); await m.hasta(`document.querySelector('#side-state').textContent.trim() === 'Desactivado'`, 'no cambia'); } },
    { donde: 'Opciones · menú', boton: 'Interruptor de abajo a la izquierda', debe: 'apaga y enciende TurboBLOCK entero', async prueba(m) {
      await m.pulsa('#side-state'); await guarda(m, (s) => s.enabled === false, 'no se apaga'); await m.hasta(async () => (await m.texto('#side-state')) === 'Desactivado', 'no lo dice'); await m.hasta(async () => !(await listas(m)).length, 'Chrome sigue bloqueando', 8000);
      await m.pulsa('#side-state'); await guarda(m, (s) => s.enabled === true, 'no se enciende'); await m.hasta(async () => (await listas(m)).length === 4, 'Chrome no vuelve a bloquear', 8000);
    } },
    { donde: 'Opciones · Panel', boton: 'Cuentas', debe: 'total, hoy, ahorro y ventanas salen de lo guardado', async prueba(m) {
      const f = (n) => new Intl.NumberFormat('es-ES').format(n); await m.hasta(`document.querySelector('#k-total').textContent === ${JSON.stringify(f(48210 + 23904 + 12 + 311))}`, 'el total no cuadra');
      await m.hasta(`document.querySelector('#k-popups').textContent === '311'`, 'ventanas'); await m.hasta(`document.querySelector('#k-today').textContent === '500'`, 'hoy no es 500'); igual(await m.texto('#k-today-s'), 'ayer 527', 'ayer'); cierto(/^desde el \d+ de /.test(await m.texto('#k-since')), 'desde cuándo');
      igual(await m.js(`[...document.querySelectorAll('#by-cat .bar-row')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim())`), ['Anuncios 48.210', 'Rastreadores 23.904', 'Ventanas emergentes 311', 'Malware y estafas 12'], 'por categoría');
    } },
    { donde: 'Opciones · Panel', boton: 'Gráfica (pasar el ratón)', debe: 'dice el día y cuánto de cada cosa, y se quita al salir', async prueba(m) {
      igual(await m.cuantos('#chart .col'), 30, 'días'); await m.encima('#chart .col:nth-of-type(31)'); await m.hasta(`!!document.querySelector('#chart .tip')`, 'no sale');
      const t = await m.texto('#chart .tip'); cierto(/Anuncios\s?300/.test(t) && /Rastreadores\s?200/.test(t), 'dice: ' + t); await m.encima('#p-panel h1'); await m.hasta(`!document.querySelector('#chart .tip')`, 'se queda puesto');
    } },
  ] },
  { grupo: 'proteccion', casos: [
    ...CATEGORIAS.map(([id, nombre], i) => ({ donde: 'Opciones · Protección', boton: nombre, debe: 'se guarda, lo dice y Chrome pone o quita su lista', async prueba(m) {
      const antes = (await listas(m)).includes(id), f = `#cats .opt:nth-child(${i + 1})`; await m.pulsa(f + ' b'); await guarda(m, (s) => s.cats?.[id] === !antes, 'no se guarda');
      await avisa(m, new RegExp(`${nombre}: ${antes ? 'desactivado' : 'activado'}`)); await m.hasta(async () => (await listas(m)).includes(id) === !antes, 'Chrome no cambia su lista', 10000);
      await abre(m, 'options.html#proteccion'); igual(await m.valor(f + ' input'), !antes, 'al volver'); cierto(/[\d.]+ reglas/.test(await m.texto(f + ' .meta')), 'no dice cuántas reglas');
    } })),
    interruptor('Bloquear ventanas emergentes', 'popups', 'popups', true, [/permitidas/, /se bloquean/], async (m, si) => {
      igual(await m.js(`['strict', 'toasts'].map((i) => document.getElementById(i).disabled)`), [!si, !si], 'los de debajo'); await m.hasta(async () => (await guiones(m)).includes('popups') === si, 'el guion no cambia', 8000);
    }),
    interruptor('Modo estricto', 'strict', 'strictPopups', true, [/Solo las ventanas de las listas/, /Modo estricto activado/]),
    interruptor('Avisar en la página', 'toasts', 'toasts', true, [/Sin avisos en la página/, /Se avisará/]),
    interruptor('Bloquear peticiones de notificaciones', 'nonotif', 'noNotifications', false, [/ya no pueden pedir/, /pueden volver a pedir/], async (m, si) => { await m.hasta(async () => (await guiones(m)).includes('no-notifications') === si, 'el guion no cambia', 8000); }),
    interruptor('Actualizar las listas solas', 'auto', 'autoUpdate', true, [/desactivada/, /se actualizarán solas/], async (m, si) => { await fondo(m, '__pedido = []; turboblock.runUpdate(false).then(() => 1)'); igual((await pedido(m)).length, si ? 1 : 0, 'veces que pregunta sola'); }),
    interruptor('Saltar los patrocinios de YouTube', 'sponsor', 'sponsor', false, [/Se saltarán los patrocinios/, /se verán enteros/], async (m, si) => { await m.hasta(async () => (await guiones(m)).includes('sponsor') === si, 'el guion no cambia', 8000); }),
    { donde: 'Opciones · Protección', boton: 'Saltar los patrocinios (qué se explica)', debe: 'dice a quién pregunta y qué le manda', async prueba(m) { const x = await m.texto(fila('sponsor')); cierto(/SponsorBlock/.test(x) && /servicio gratuito de otros/.test(x) && /solo el principio de una huella/.test(x), 'dice: ' + x); } },
    { donde: 'Opciones · Protección', boton: 'Modo estricto (con las ventanas permitidas)', debe: 'no se puede tocar y dice por qué', en: opciones('proteccion', { ajustes: { popups: false } }), async prueba(m) {
      await m.pulsa(fila('strict')).catch(() => {}); await espera(150); cierto((await ajustes(m)).strictPopups !== false, 'cambia estando apagado'); cierto(/Activa antes/.test(await m.atributo(fila('strict'), 'title')), 'no dice por qué');
    } },
    { donde: 'Opciones · Protección', boton: 'Atajos', debe: 'enseña los que tiene puestos Chrome de verdad', async prueba(m) {
      const l = await m.js('chrome.commands.getAll()'), x = await m.texto('#keys'); for (const id of ['toggle-site', 'pick-element']) { const k = l.find((y) => y.name === id).shortcut.split('+').at(-1); cierto(new RegExp(`Alt \\+ Mayús \\+ ${k}\\b`).test(x), `falta ${k} en: ${x}`); }
      await m.js(`chrome.commands.getAll = async () => [{ name: 'toggle-site', shortcut: '' }, { name: 'pick-element', shortcut: 'Ctrl+Shift+9' }]`); await m.js(`dispatchEvent(new Event('focus'))`); await m.hasta(async () => /Sin tecla.*Ctrl \+ Mayús \+ 9/.test(await m.texto('#keys')), 'no enseña el cambio');
    } },
    { donde: 'Opciones · Protección', boton: 'Cambiar los atajos', debe: 'abre la página de atajos', async prueba(m) { await m.pulsa('#shortcuts'); cierto(await m.llamo('chrome.create'), 'no la abre'); igual(await m.js('location.hash'), '#proteccion', 'se cambia de página'); } },
    { donde: 'Opciones · Protección', boton: 'Cambio desde la ventanita', debe: 'el interruptor se mueve solo', async prueba(m) {
      await fondo(m, `turboblock.saveSettings({ cats: { cookies: true }, popups: false })`); await espera(700); igual([await m.valor('#cats .opt:nth-child(4) input'), await m.valor('#popups')], [true, false], 'interruptores');
    } },
  ] },
  { grupo: 'webs', casos: [
    { donde: 'Opciones · Webs', boton: 'Añadir a «Sin bloqueo»', debe: 'se apunta, se vacía el campo y Chrome la deja libre', async prueba(m) {
      await m.escribe('#allow-in', 'https://www.Ejemplo.com/ruta?x=1'); await m.pulsa('#allow-add'); await avisa(m, /ok: ejemplo\.com añadida/);
      igual((await ajustes(m)).allow, ['banco.example', 'ejemplo.com', 'tienda.example'], 'guardado'); igual(await m.valor('#allow-in'), '', 'campo'); cierto(await m.hay('#allow-list li:texto(ejemplo.com)'), 'no sale en la lista');
      await m.hasta(async () => (await propias(m)).some((r) => r.id === 1 && r.condition.requestDomains.includes('ejemplo.com')), 'Chrome no la deja libre'); await abre(m, 'options.html#webs'); igual(await m.cuantos('#allow-list li'), 3, 'al volver');
    } },
    { donde: 'Opciones · Webs', boton: 'Añadir (Intro y varias a la vez)', debe: 'entran todas, sin repetir', async prueba(m) {
      await m.escribe('#allow-in', 'uno.com, dos.es  banco.example uno.com'); await m.tecla('Enter'); await avisa(m, /webs añadidas/); igual((await ajustes(m)).allow, ['banco.example', 'dos.es', 'tienda.example', 'uno.com'], 'guardado');
    } },
    { donde: 'Opciones · Webs', boton: 'Añadir (vacío o que no es una web)', debe: 'lo dice y no apunta nada', async prueba(m) {
      for (const t of ['', '   ', 'hola', '🙂.com', 'a@b.com']) { await m.escribe('#allow-in', t); await m.pulsa('#allow-add'); await avisa(m, /err: Escribe un dominio/, `«${t}»: no avisa`); await m.js(`document.querySelector('#toast').hidden = true`); }
      igual((await ajustes(m)).allow, AJUSTES.allow, 'guardado');
    } },
    ...[['mal escrita: ejemplo..com', 'ejemplo..com'], ['puntos suspensivos: ...', '...']].map(([como, t]) => ({ donde: 'Opciones · Webs', boton: `Añadir (${como})`, debe: 'no la acepta y todo sigue protegido', async prueba(m) {
      cierto((await guiones(m)).length > 10, 'de partida no hay guiones'); await m.escribe('#allow-in', t); await m.pulsa('#allow-add'); await espera(2500);
      cierto((await guiones(m)).length > 10, 'Chrome se queda sin ningún guion: ' + JSON.stringify(await m.js(`chrome.storage.local.get('status').then((r) => r.status.errors)`))); cierto(!(await ajustes(m)).allow.includes(t), 'se queda apuntada');
    } })),
    { donde: 'Opciones · Webs', boton: 'Añadir (con punto delante: .ejemplo.com)', debe: 'vale como ejemplo.com', async prueba(m) {
      await m.escribe('#allow-in', '.ejemplo.com'); await m.pulsa('#allow-add'); await guarda(m, (s) => s.allow.includes('ejemplo.com'), 'no se apunta'); cierto(!(await ajustes(m)).allow.includes('.ejemplo.com'), 'se apunta «.ejemplo.com»');
    } },
    { donde: 'Opciones · Webs', boton: 'Añadir (con eñe: españa.es)', debe: 'la acepta igual que con https:// delante', async prueba(m) {
      await m.escribe('#allow-in', 'https://españa.es'); await m.pulsa('#allow-add'); await avisa(m, /ok: .*añadida/); await m.js(`document.querySelector('#toast').hidden = true`);
      await m.escribe('#allow-in', 'mañana.es'); await m.pulsa('#allow-add'); await espera(300); cierto(/mañana\.es añadida/.test(await aviso(m)), 'dice: ' + await aviso(m)); cierto((await ajustes(m)).allow.includes('xn--maana-pta.es'), 'no se guarda como la usa Chrome'); cierto(await m.hay('#allow-list li:texto(españa.es)'), 'en la lista no se lee');
    } },
    { donde: 'Opciones · Webs', boton: 'Añadir (buenas y malas mezcladas)', debe: 'dice cuáles no han entrado', async prueba(m) { await m.escribe('#allow-in', 'buena.com mala_web otra'); await m.pulsa('#allow-add'); await avisa(m, /buena\.com añadida\. No valen: mala_web, otra/); igual(await m.valor('#allow-in'), 'mala_web otra', 'las malas no se quedan en el campo'); } },
    { donde: 'Opciones · Webs', boton: 'Pausa con hora', debe: 'dice cuánto le queda', en: opciones('webs', { ajustes: { allowUntil: { 'tienda.example': Date.now() + 3 * 3600e3 + 6e5 } } }), async prueba(m) { cierto(/vuelve en 3 horas/.test(await m.texto('#allow-list li:nth-child(2)')), 'dice: ' + await m.texto('#allow-list')); await m.pulsa('#allow-list li:nth-child(2) button'); await guarda(m, (s) => s.allow.join() === 'banco.example' && !Object.keys(s.allowUntil).length, 'no se quita del todo'); } },
    { donde: 'Opciones · Webs', boton: 'Quitar de «Con una parte apagada»', debe: 'sale solo si hay alguna, dice qué parte y al quitarla vuelve todo', async prueba(m) {
      cierto(!(await m.hay('#off-card')), 'sale vacía'); await fondo(m, `turboblock.saveSettings({ siteOff: { 'rota.example': ['ocultar'], 'otra.example': ['rastreadores'] } })`); await m.hasta(() => m.hay('#off-card'), 'no sale'); cierto(/rota\.example no se esconde nada/.test(await m.texto('#off-list')), 'dice: ' + await m.texto('#off-list'));
      await m.pulsa('#off-list li:nth-child(2) button'); await guarda(m, (s) => !s.siteOff['rota.example'] && s.siteOff['otra.example'], 'no se quita, o quita la otra');
    } },
    { donde: 'Opciones · Webs', boton: 'Quitar de «Peligrosas permitidas»', debe: 'sale solo si hay alguna y se puede quitar', en: opciones('webs', { ajustes: { enterAnyway: ['malo.example'] } }), async prueba(m) {
      cierto(await m.hay('#enter-card'), 'no sale'); await m.hasta(async () => (await propias(m)).some((r) => r.condition.requestDomains?.includes('malo.example')), 'Chrome no la deja pasar'); await m.pulsa('#enter-list li button'); await guarda(m, (s) => !s.enterAnyway.length, 'no se quita'); await m.hasta(async () => !(await m.hay('#enter-card')), 'la tarjeta se queda'); await m.hasta(async () => !(await propias(m)).some((r) => r.condition.requestDomains?.includes('malo.example')), 'Chrome la sigue dejando pasar');
    } },
    { donde: 'Opciones · Webs', boton: 'Quitar', debe: 'quita esa y solo esa', async prueba(m) {
      await m.pulsa('#allow-list li:nth-child(1) button'); await avisa(m, /banco\.example quitada/); igual((await ajustes(m)).allow, ['tienda.example'], 'guardado'); await m.pulsa('#allow-list li:nth-child(1) button'); await m.hasta(() => m.hay('#allow-list li.empty'), 'sin ninguna no dice «Ninguna»');
      await m.hasta(async () => !(await propias(m)).some((r) => r.id === 1), 'Chrome las sigue dejando libres');
    } },
    { donde: 'Opciones · Webs', boton: 'Añadir a «Pueden abrir ventanas»', debe: 'va a su lista y no a la otra; se puede quitar', async prueba(m) {
      await m.escribe('#pop-in', 'banco.es'); await m.pulsa('#pop-add'); await guarda(m, (s) => s.popupAllow.join() === 'banco.es,foro.example', 'no se apunta'); igual((await ajustes(m)).allow, AJUSTES.allow, 'la otra lista');
      await m.escribe('#pop-in', 'uno.es'); await m.tecla('Enter'); await guarda(m, (s) => s.popupAllow.includes('uno.es'), 'con Intro no entra'); await m.hasta(() => m.hay('#pop-list li:texto(uno.es)'), 'no sale en la lista'); await m.pulsa('#pop-list li:nth-child(1) button'); await guarda(m, (s) => s.popupAllow.join() === 'foro.example,uno.es', 'no se quita');
    } },
    { donde: 'Opciones · Webs', boton: 'Web apagada desde la ventanita', debe: 'aparece sola en la lista', async prueba(m) { await fondo(m, `turboblock.saveSettings({ allow: ['banco.example', 'nueva.example', 'tienda.example'] })`); await espera(600); cierto(await m.hay('#allow-list li:texto(nueva.example)'), 'no aparece'); } },
  ] },
  { grupo: 'filtros', casos: [
    { donde: 'Opciones · Mis filtros', boton: 'Cuadro de texto', debe: 'trae los guardados y cuenta los filtros sin los comentarios', async prueba(m) {
      igual(await m.valor('#filters'), AJUSTES.userFilters, 'texto'); igual(await m.texto('#filters-count'), '1 filtro', 'cuenta'); await m.js(`(() => { const t = document.querySelector('#filters'); t.focus(); t.setSelectionRange(1e6, 1e6); })()`);
      await m.p.escribir('\n! otro comentario\n||a.com^\n\n##.b'); igual(await m.texto('#filters-count'), '3 filtros', 'cuenta al escribir');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros', debe: 'se guardan y Chrome pone sus reglas; al volver siguen', async prueba(m) {
      const t = '! Comentario con tilde y ñ 🙂\n||anuncios.com^\n@@||buena.com^\n||web.com/banner/*$image'; await m.escribe('#filters', t); await m.pulsa('#save-filters'); await avisa(m, /ok: Filtros aplicados/); igual((await ajustes(m)).userFilters, t, 'guardado');
      const r = (await propias(m)).filter((x) => x.id >= 1000).sort((a, b) => a.id - b.id); igual(r.map((x) => [x.action.type, x.condition.urlFilter]), [['block', '||anuncios.com^'], ['allow', '||buena.com^'], ['block', '||web.com/banner/']], 'reglas'); igual(r[2].condition.resourceTypes, ['image'], 'solo imágenes');
      igual(await m.texto('#errors'), '', 'errores'); await abre(m, 'options.html#filtros'); igual(await m.valor('#filters'), t, 'al volver');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (vacío)', debe: 'se quitan todos', async prueba(m) { await m.escribe('#filters', ''); await m.pulsa('#save-filters'); await avisa(m, /Filtros aplicados/); igual((await ajustes(m)).userFilters, '', 'guardado'); igual((await propias(m)).filter((r) => r.id >= 1000).length, 0, 'reglas'); igual(await m.texto('#filters-count'), '0 filtros', 'cuenta'); } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (uno mal)', debe: 'dice la línea y el motivo, y los buenos funcionan', async prueba(m) {
      await m.escribe('#filters', '||una.com^\n||dos.com^$inventada\n##.x:has-text(a)\n/ab[c/$script\n||tres.com^'); await m.pulsa('#save-filters'); await m.hasta(`document.querySelectorAll('#errors div').length === 3`, 'no salen los tres errores');
      const e = await m.texto('#errors'); for (const x of ['Línea 2: Opción no admitida: inventada', 'Línea 3: Los selectores especiales', 'Línea 4: Expresión regular no admitida']) cierto(e.includes(x), 'falta: ' + x + ' en ' + e); igual((await propias(m)).filter((r) => r.id >= 1000).map((r) => r.condition.urlFilter).sort(), ['||tres.com^', '||una.com^'], 'los buenos');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (aviso con errores)', debe: 'el aviso cuenta los que no valen', async prueba(m) { await m.escribe('#filters', '||dos.com^$inventada'); await m.pulsa('#save-filters'); await avisa(m, /err: No se ha aplicado nada/); await m.escribe('#filters', '||dos.com^$inventada\n||tres.com^\n##.x'); await m.pulsa('#save-filters'); await avisa(m, /err: Aplicados 2 de 3/); } },
    ...[['*.web.com##.portada', 'con asterisco delante'], ['.web.com##.portada', 'con un punto delante'], ['españa.es##.portada', 'con eñe'], ['web.com:8080##.portada', 'con puerto']].map(([f, como]) => ({ donde: 'Opciones · Mis filtros', boton: `Filtro de una sola web (${como})`, debe: 'vale solo en esa web, o da error', prueba: web(async (w, m) => {
      await m.escribe('#filters', f.replace('.portada', '.libre')); await m.pulsa('#save-filters'); await avisa(m, /./); await w.ir('/ocultar'); await espera(300);
      cierto(!(await w.oculto('#d')), `«${f}» oculta también en otra web`);
    }, '') })),
    { donde: 'Opciones · Mis filtros', boton: 'Filtro con $domain= de una web que no entiende', debe: 'da error', async prueba(m) { await m.escribe('#filters', '||cdn.com^$domain=españa.es'); await m.pulsa('#save-filters'); await avisa(m, /./); const r = (await propias(m)).find((x) => x.id >= 1000); cierto(!r || r.condition.initiatorDomains?.length, 'bloquea cdn.com en todas partes'); } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (selector mal escrito)', debe: 'lo dice', async prueba(m) { await m.escribe('#filters', 'web.com##div['); await m.pulsa('#save-filters'); await avisa(m, /./); await espera(200); cierto((await m.texto('#errors')).includes('Línea 1'), 'no dice nada'); } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (muy largo)', debe: 'miles de filtros se guardan y se aplican', plazo: 40000, async prueba(m) {
      const t = Array.from({ length: 1500 }, (_, i) => `||sitio${i}.com^`).join('\n'); await m.js(`(() => { const t = document.querySelector('#filters'); t.value = ${JSON.stringify(t)}; t.dispatchEvent(new Event('input')); })()`); igual(await m.texto('#filters-count'), '1500 filtros', 'cuenta');
      await m.pulsa('#save-filters'); await m.hasta(async () => /Filtros aplicados/.test(await aviso(m)), 'no acaba', 20000); igual((await propias(m)).filter((r) => r.id >= 1000).length, 1500, 'reglas');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (con algo ocultado mientras tanto)', debe: 'no se pierde lo que se acaba de ocultar en una web', async prueba(m) {
      // Lo que manda la web al pulsar «Ocultar» en el panel de elegir.
      await fondo(m, `(async () => { const s = await turboblock.getSettings(); await turboblock.saveSettings({ userFilters: s.userFilters + '\\ntienda.example##.banner' }); })()`); await espera(400);
      await m.js(`(() => { const t = document.querySelector('#filters'); t.focus(); t.setSelectionRange(1e6, 1e6); })()`); await m.p.escribir('\n||mio.com^'); await m.pulsa('#save-filters'); await avisa(m, /Filtros aplicados/);
      const s = (await ajustes(m)).userFilters; cierto(s.includes('||mio.com^'), 'no guarda lo escrito'); cierto(s.includes('tienda.example##.banner'), 'se ha perdido «tienda.example##.banner»');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Aplicar filtros (quitando uno mientras se añade otro fuera)', debe: 'lo que quitas se quita y lo nuevo de fuera entra', en: opciones('filtros', { ajustes: { userFilters: '||uno.com^\n||dos.com^\n||tres.com^' } }), async prueba(m) {
      await m.escribe('#filters', '||uno.com^\n||tres.com^'); await fondo(m, `turboblock.saveSettings({ userFilters: '||uno.com^\\n||dos.com^\\n||tres.com^\\nweb.example##.x' })`); await m.hasta(async () => (await m.valor('#filters')).includes('web.example##.x'), 'lo de fuera no sale'); await m.pulsa('#save-filters'); await avisa(m, /Filtros aplicados/); igual((await ajustes(m)).userFilters, '||uno.com^\n||tres.com^\nweb.example##.x', 'guardado');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Ctrl+S', debe: 'aplica los filtros; antes dice «sin aplicar»', async prueba(m) {
      cierto(!(await m.hay('#dirty')), 'dice «sin aplicar» sin haber tocado nada'); await m.escribe('#filters', '||con-teclas.com^'); cierto(/1 filtro · sin aplicar/.test(await m.texto('.row-btns:has(#dirty)')), 'dice: ' + await m.texto('.row-btns:has(#dirty)')); await m.tecla('s', { mods: 2 }); await avisa(m, /ok: Filtros aplicados/); igual((await ajustes(m)).userFilters, '||con-teclas.com^', 'guardado'); cierto(!(await m.hay('#dirty')), 'sigue diciendo «sin aplicar»');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Descartar cambios', debe: 'vuelve a lo guardado, y se puede deshacer', async prueba(m) {
      cierto(!(await m.hay('#undo-filters')), 'sale sin cambios'); await m.escribe('#filters', '||otro.com^'); await m.pulsa('#undo-filters'); igual(await m.valor('#filters'), AJUSTES.userFilters, 'texto'); await m.pulsa('#toast button'); igual(await m.valor('#filters'), '||otro.com^', 'al deshacer'); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'guardado');
    } },
    { donde: 'Opciones · Mis filtros', boton: 'Cerrar sin aplicar', debe: 'pregunta, y si se cierra igual, al volver sigue lo escrito', async prueba(m) {
      await m.pulsa('#filters'); await m.p.escribir('||sin-guardar.com^\n'); await espera(500); m.p.dialogos = []; await m.p.ir('about:blank').catch(() => {}); await espera(300); cierto(m.p.dialogos.length || (await m.js('location.href')) !== 'about:blank', 'se va sin preguntar');
      await m.p.ir('about:blank').catch(() => {}); await m.p.ir(m.fuente.url + 'options.html#filtros').catch(() => {}); await m.hasta(async () => /sin-guardar/.test(await m.valor('#filters') || ''), 'lo escrito se ha perdido'); cierto(await m.hay('#dirty'), 'no dice que está sin aplicar'); await m.pulsa('#undo-filters');
    } },
  ] },
  { grupo: 'listas', casos: [
    { donde: 'Opciones · Listas', boton: 'Tabla', debe: 'sale cada lista con su categoría y de qué día es', async prueba(m) { const n = await m.js(`fetch('rules/meta.json').then((r) => r.json()).then((x) => x.lists.length)`); igual(await m.cuantos('#lists tr'), n, 'filas'); cierto(await m.hay('#lists tr:texto(EasyList Spanish)'), 'falta EasyList Spanish'); cierto(!/undefined|Invalid|NaN/.test(await m.texto('#lists')), 'sale undefined'); cierto(/Anuncios \d{1,2} de [a-z]+ de 20\d\d$/.test(await m.texto('#lists tr:texto(EasyList Spanish)')), 'dice: ' + await m.texto('#lists tr:texto(EasyList Spanish)')); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (al día)', debe: 'pregunta a TurboBLOCK.exe y lo dice', async prueba(m) { await m.pulsa('#update'); await avisa(m, /ok: Las listas ya estaban al día/); igual((await pedido(m)).map((x) => [x.cmd, x.force]), [['update', true]], 'pedido'); cierto(/^Listas al día · hace un momento\./.test(await m.texto('#update-state')), 'dice: ' + await m.texto('#update-state')); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (dos veces)', debe: 'solo busca una vez', async prueba(m) { await m.pulsa('#update', { espera: 0 }); cierto(await m.js(`document.querySelector('#update').disabled`), 'se puede volver a pulsar'); await avisa(m, /al día/); igual((await pedido(m)).length, 1, 'veces'); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (falla)', debe: 'dice el motivo y se puede repetir', en: opciones('listas', { exe: 'falla' }), async prueba(m) { await m.pulsa('#update'); await avisa(m, /err: EasyList: el servidor respondió 503/); cierto(/EasyList: el servidor respondió 503\. Se sigue con las de/.test(await m.texto('#update-state')), 'no lo deja escrito'); cierto(!(await m.js(`document.querySelector('#update').disabled`)), 'se queda apagado'); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (sin TurboBLOCK.exe)', debe: 'dice que falta y qué hacer', en: opciones('listas', { exe: 'no-esta' }), async prueba(m) { await m.pulsa('#update'); await avisa(m, /err: TurboBLOCK\.exe no está instalado/); cierto(/abre TurboBLOCK\.exe una vez/i.test(await m.texto('#update-state')), 'no dice qué hacer'); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (sin Internet)', debe: 'no dice que estén al día', en: opciones('listas', { exe: 'sin-red' }), async prueba(m) { await m.pulsa('#update'); await avisa(m, /err: No se han podido mirar todas: no hay conexión a Internet/); cierto(/Sin comprobar: no hay conexión a Internet\. .*hace 3 días/.test(await m.texto('#update-state')), 'dice: ' + await m.texto('#update-state')); } },
    { donde: 'Opciones · Listas', boton: 'Buscar listas nuevas (las del disco ya son otras)', debe: 'también las pone: otro navegador pudo bajarlas antes', async prueba(m) {
      // Chrome cargó unas reglas y en la carpeta ya hay otras (las bajó Edge, por ejemplo).
      await fondo(m, `(async () => { const { loadedBuild } = await chrome.storage.session.get('loadedBuild'); globalThis.__cargada = loadedBuild; await chrome.storage.session.set({ loadedBuild: 'la-de-antes' }); chrome.runtime.connectNative = () => { let f; return { postMessage: (x) => setTimeout(() => f({ id: x.id, ok: true, result: { build: __cargada } }), 20), disconnect() {}, onMessage: { addListener: (g) => { f = g; } }, onDisconnect: { addListener() {} } }; }; })()`);
      await m.pulsa('#update'); await avisa(m, /Hay listas nuevas/); await m.hasta(() => m.hay('#pending'), 'no deja ponerlas'); await fondo(m, `chrome.storage.session.remove('reloadPending').then(() => chrome.storage.session.set({ loadedBuild: __cargada }))`);
    } },
  ] },
  { grupo: 'copia', casos: [
    { donde: 'Opciones · Copia', boton: 'Guardar copia', debe: 'el archivo lleva ajustes, webs, filtros y cuentas', async prueba(m) { const c = await guardaCopia(m), d = JSON.parse(c.texto); cierto(/^turboblock-\d{4}-\d\d-\d\d\.json$/.test(c.nombre), 'nombre: ' + c.nombre); igual(d.app, 'TurboBLOCK', 'app'); igual(d.settings.allow, AJUSTES.allow, 'webs'); igual(d.settings.userFilters, AJUSTES.userFilters, 'filtros'); cierto(d.statsTotal.ads >= 48210 && Object.keys(d.statsDays).length >= 20, 'cuentas: ' + JSON.stringify(d.statsTotal)); } },
    { donde: 'Opciones · Copia', boton: 'Guardar y recuperar', debe: 'lo que se guarda se puede volver a poner entero', async prueba(m) {
      const c = await guardaCopia(m); await fondo(m, `turboblock.saveSettings({ allow: [], popupAllow: [], userFilters: '', strictPopups: false })`); await recupera(m, c.texto); await avisa(m, /ok: Copia recuperada/); const s = await ajustes(m);
      igual([s.allow, s.popupAllow, s.userFilters, s.strictPopups], [AJUSTES.allow, AJUSTES.popupAllow, AJUSTES.userFilters, true], 'ajustes'); cierto(/Recuperada la copia del/.test(await m.texto('#copy-msg')), 'no dice de cuándo era'); await m.pulsa('#nav a[href="#webs"]'); igual(await m.cuantos('#allow-list li'), 2, 'webs a la vista');
    } },
    { donde: 'Opciones · Copia', boton: 'Guardar y recuperar (recién instalado)', debe: 'una copia hecha sin haber tocado nada también vale', async prueba(m) { await m.js(`chrome.storage.local.remove('settings')`); await espera(300); const c = await guardaCopia(m); await recupera(m, c.texto); await avisa(m, /Copia recuperada/); } },
    { donde: 'Opciones · Acerca de', boton: 'sponsor.ajay.app', debe: 'abre la web de donde salen los datos, en otra pestaña', async prueba(m) { await m.js(`location.hash = '#acerca'`); await m.pulsa('#sponsor-web'); await m.hasta(() => m.llamo('chrome.create'), 'no la abre'); } },
    { donde: 'Opciones · Copia', boton: 'Recuperar copia', debe: 'abre el selector de archivos', async prueba(m) { await m.pulsa('#import'); await m.hasta(() => m.llamo('elegir archivo'), 'no lo abre'); await m.olvida(); await m.js(`document.querySelector('#import').focus()`); await m.tecla('Enter'); await m.hasta(() => m.llamo('elegir archivo'), 'con el teclado no lo abre'); } },
    { donde: 'Opciones · Copia', boton: 'Recuperar copia (pide confirmar)', debe: 'pregunta antes de cambiar tus webs y filtros por los del archivo', async prueba(m) {
      m.p.dialogos = []; await recupera(m, COPIA_VIEJA); await avisa(m, /Copia recuperada/); igual(m.p.dialogos, ['Se cambiará lo que tienes ahora (3 webs y 1 filtro) por lo de la copia (1 web y 0 filtros). ¿Seguir?'], 'pregunta');
    } },
    { donde: 'Opciones · Copia', boton: 'Recuperar copia (decir que no)', debe: 'no cambia nada', async prueba(m) { await m.js('window.confirm = () => false'); await recupera(m, COPIA_VIEJA); await espera(300); igual((await ajustes(m)).allow, AJUSTES.allow, 'webs'); igual(await aviso(m), '', 'aviso'); } },
    { donde: 'Opciones · Copia', boton: 'Recuperar copia: Deshacer', debe: 'todo vuelve a como estaba', async prueba(m) { const antes = await m.js(`chrome.storage.local.get(['settings', 'statsTotal'])`); await recupera(m, COPIA_VIEJA); await avisa(m, /Copia recuperada/); igual((await ajustes(m)).allow, ['vieja.example'], 'recuperada'); await m.pulsa('#copy-msg button'); await m.hasta(async () => /como antes/.test(await m.texto('#copy-msg')), 'no lo dice'); igual(await m.js(`chrome.storage.local.get(['settings', 'statsTotal'])`), antes, 'lo guardado'); } },
    { donde: 'Opciones · Copia', boton: 'Copias automáticas', debe: 'se guarda, y al apagarlas no se guarda ninguna', async prueba(m) {
      igual(await m.valor('#autocopy'), true, 'de partida'); await fondo(m, '__pedido = []; turboblock.copies.save()'); const l = await fondo(m, `__pedido.filter((x) => x.cmd === 'copia')`); igual(l.length, 1, 'copias'); igual([l[0].data.app, l[0].data.settings.allow], ['TurboBLOCK', AJUSTES.allow], 'lo que se guarda');
      await m.pulsa(fila('autocopy')); await guarda(m, (s) => s.autoCopy === false, 'no se guarda'); await fondo(m, '__pedido = []; turboblock.copies.save()'); igual(await fondo(m, `__pedido.filter((x) => x.cmd === 'copia').length`), 0, 'apagadas');
    } },
    { donde: 'Opciones · Copia', boton: 'Copias automáticas (cuándo)', debe: 'al cambiar algo se deja apuntada una para dentro de un minuto', async prueba(m) { await fondo(m, `chrome.alarms.clear('copy')`); await fondo(m, `turboblock.saveSettings({ allow: ['banco.example'] })`); await m.hasta(async () => !!(await fondo(m, `chrome.alarms.get('copy')`)), 'no se apunta'); } },
    { donde: 'Opciones · Copia', boton: 'Recuperar una copia automática', debe: 'salen las últimas con su fecha y lo que llevan; al elegir una, pregunta y la pone', async prueba(m) {
      const l = Array.from({ length: 6 }, (_, i) => copiaPC(`c${i}.json`, new Date(Date.now() - i * 864e5).toISOString(), { ...AJUSTES, allow: Array.from({ length: i + 1 }, (_, j) => `w${j}.example`) })); await fondo(m, `__copias = ${JSON.stringify(l)}; 1`); await abre(m, 'options.html#copia');
      await m.hasta(async () => (await m.cuantos('#copies li')) === 5, 'no salen cuatro y «Ver todas»'); cierto(/^Hoy \d+:\d\d · 1 web, 1 filtro/.test(await m.texto('#copies li:nth-child(1)')) && /^Ayer .*2 webs/.test(await m.texto('#copies li:nth-child(2)')), 'dice: ' + await m.texto('#copies')); cierto(/C:\\copias/.test(await m.texto('#copies-dir')), 'no dice dónde están');
      await m.pulsa('#copies button:texto(Ver las 6)'); await m.hasta(async () => (await m.cuantos('#copies li')) === 6, 'no salen todas'); m.p.dialogos = []; await m.pulsa('#copies li:nth-child(3) button'); await avisa(m, /Copia recuperada/); igual(m.p.dialogos.length, 1, 'preguntas'); igual((await ajustes(m)).allow, ['w0.example', 'w1.example', 'w2.example'], 'webs');
    } },
    { donde: 'Opciones · Copia', boton: 'Copias automáticas (sin TurboBLOCK.exe)', debe: 'dice por qué no hay ninguna', en: opciones('copia', { exe: 'no-esta' }), async prueba(m) { await m.hasta(async () => /TurboBLOCK\.exe no está instalado/.test(await m.texto('#copies-dir')), 'dice: ' + await m.texto('#copies-dir')); } },
    ...[['no es JSON', 'hola', /No se pudo leer/], ['de otro programa', '{"app":"Otro","settings":{}}', /no es una copia de TurboBLOCK/], ['vacío', '', /No se pudo leer/]].map(([q, t, re]) => ({ donde: 'Opciones · Copia', boton: `Recuperar copia (${q})`, debe: 'lo rechaza y no toca nada', async prueba(m) { await recupera(m, t); await avisa(m, re); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros'); } })),
    { donde: 'Opciones · Copia', boton: 'Recuperar copia (archivo estropeado)', debe: 'no guarda nada que no entienda', async prueba(m) {
      await recupera(m, '{"app":"TurboBLOCK","saved":"2026-01-02T10:00:00Z","settings":{"allow":null,"userFilters":7}}'); await avisa(m, /./); await espera(300); igual((await ajustes(m)).allow, AJUSTES.allow, 'webs guardadas');
    } },
    { donde: 'Opciones · Copia', boton: 'Soltar el archivo encima', debe: 'lo recupera, y no se va de la página', async prueba(m) {
      const dir = mkdtempSync(join(tmpdir(), 'turboqa-copia-')), f = join(dir, 'turboblock-2026-01-02.json');
      try { writeFileSync(f, JSON.stringify({ app: 'TurboBLOCK', saved: '2026-01-02T10:00:00Z', settings: { ...AJUSTES, allow: ['soltada.example'] } })); await m.sueltaArchivos('#drop', [f]); await guarda(m, (s) => s.allow.join() === 'soltada.example', 'no la recupera'); await espera(300); const l = await m.fuente.nav.pide('Target.getTargets'); cierto((await m.js('location.href')).startsWith(m.fuente.url), 'se va de las opciones'); cierto(!l.targetInfos.some((t) => t.type === 'page' && t.url.startsWith('file:')), 'abre el archivo en una pestaña'); }
      finally { for (const t of (await m.fuente.nav.pide('Target.getTargets')).targetInfos) if (t.type === 'page' && t.url.startsWith('file:') && t.targetId !== m.p.targetId) await m.fuente.nav.pide('Target.closeTarget', { targetId: t.targetId }); rmSync(dir, { recursive: true, force: true }); }
    } },
    { donde: 'Opciones · Copia', boton: 'Poner las estadísticas a cero', debe: 'pregunta, y al aceptar deja las cuentas a cero sin tocar los ajustes', async prueba(m) { m.p.dialogos = []; await m.pulsa('#reset-stats'); igual(m.p.dialogos, ['¿Poner a cero todas las estadísticas?'], 'pregunta'); await avisa(m, /Estadísticas a cero/); await m.pulsa('#nav a[href="#panel"]'); await m.hasta(`document.querySelector('#k-total').textContent === '0'`, 'el panel no se pone a cero'); igual((await ajustes(m)).allow, AJUSTES.allow, 'webs'); } },
    { donde: 'Opciones · Copia', boton: 'Poner las estadísticas a cero (cancelar)', debe: 'no toca nada', async prueba(m) { await m.js('window.confirm = () => false'); await m.pulsa('#reset-stats'); await espera(200); igual((await m.js(`chrome.storage.local.get('statsTotal')`)).statsTotal.ads, 48210, 'cuentas'); } },
  ] },
];

// ---------- la página de web bloqueada ----------
const MALA = 'https://malo.example/entrar?x=1';
const BLOQUEADA = [
  { donde: 'Web bloqueada', boton: 'Dirección', debe: 'enseña la dirección entera, sin ejecutarla', en: bloqueada('https://malo.example/<img src=x onerror=alert(1)>'), async prueba(m) { cierto((await m.texto('#url')).startsWith('https://malo.example/'), 'no la enseña'); igual(await m.js(`document.querySelectorAll('#url img').length`), 0, 'la mete como HTML'); } },
  { donde: 'Web bloqueada', boton: 'Volver atrás', debe: 'vuelve en esa pestaña', async prueba(m) { await m.pulsa('#back'); cierto(await m.llamo('chrome.goBack'), 'no vuelve'); } },
  ...[['de la lista de peligrosas', 'malware', /peligrosa/, /estafas/], ['de una lista de anuncios', 'ads', /anuncios/, /publicidad/], ['de la lista de rastreadores', 'privacy', /rastreador/, /por dónde navegas/], ['de uno de tus filtros', '_dynamic', /la bloqueas tú/, /Mis filtros/]].map(([boton, lista, titulo, texto]) => ({ donde: 'Web bloqueada', boton: `Motivo (${boton})`, debe: 'dice por qué se ha parado', async prueba(m) {
    await fondo(m, `globalThis.__prueba ||= chrome.declarativeNetRequest.testMatchOutcome.bind(chrome.declarativeNetRequest); chrome.declarativeNetRequest.testMatchOutcome = async () => ({ matchedRules: [{ ruleId: 1000, rulesetId: '${lista}' }] })`); await fondo(m, `turboblock.saveSettings({ userFilters: '||malo.example^$document' }).then(() => turboblock.apply('qa'))`);
    try { await abre(m, 'blocked.html#https://malo.example/x'); await m.hasta(async () => titulo.test(await m.texto('#title')), 'título: ' + await m.texto('#title')); cierto(texto.test(await m.texto('#why')), 'motivo: ' + await m.texto('#why')); igual(await m.hay('#always'), lista !== '_dynamic', 'ofrece permitirla siempre'); } finally { await fondo(m, 'chrome.declarativeNetRequest.testMatchOutcome = __prueba; 1'); }
  } })),
  { donde: 'Web bloqueada', boton: 'Permitir siempre esta web', debe: 'pregunta, la apunta en su lista y entra; ahí dentro se sigue bloqueando lo demás', en: bloqueada('https://www.malo.example/entrar?x=1'), async prueba(m) {
    await m.js(`navigation.addEventListener('navigate', (e) => { window.__destino = e.destination.url; e.preventDefault(); })`); m.p.dialogos = []; await m.pulsa('#always'); await guarda(m, (s) => s.enterAnyway.join() === 'malo.example', 'no se apunta'); cierto(/malo\.example se abrirá siempre/.test(m.p.dialogos[0]), 'no pregunta'); igual((await ajustes(m)).allow, AJUSTES.allow, 'no es dejarla sin bloqueo');
    await m.hasta(`window.__destino === 'https://www.malo.example/entrar?x=1'`, 'no entra'); const r = (await propias(m)).filter((x) => x.condition.requestDomains?.includes('malo.example')); cierto(r.length && r.every((x) => x.action.type === 'allow'), 'reglas: ' + JSON.stringify(r));
  } },
  { donde: 'Web bloqueada', boton: 'Permitir siempre esta web (decir que no)', debe: 'no cambia nada', async prueba(m) { await m.js('window.confirm = () => false'); await m.pulsa('#always'); await espera(200); igual((await ajustes(m)).enterAnyway ?? [], [], 'apuntadas'); cierto((await m.js('location.href')).startsWith(m.fuente.url), 'entra'); } },
  { donde: 'Web bloqueada', boton: 'Volver atrás (sin página anterior)', debe: 'deja una pestaña nueva', async prueba(m) { await m.js(`chrome.tabs.goBack = async () => { throw new Error('Cannot find a next page in history.'); }`); await m.pulsa('#back'); await m.hasta(() => m.llamo('chrome.update'), 'se queda en la página bloqueada'); } },
  { donde: 'Web bloqueada', boton: 'Entrar de todas formas', debe: 'deja pasar esa web y solo en esa pestaña', en: bloqueada('https://www.malo.example/entrar?x=1'), async prueba(m) {
    await m.js(`window.__destino = ''; navigation.addEventListener('navigate', (e) => { window.__destino = e.destination.url; e.preventDefault(); })`); await m.pulsa('#go'); await m.hasta(async () => (await fondo(m, 'chrome.declarativeNetRequest.getSessionRules()')).length === 1, 'no la deja pasar');
    const [r] = await fondo(m, 'chrome.declarativeNetRequest.getSessionRules()'); igual(r.condition.requestDomains, ['malo.example'], 'webs'); igual(r.condition.tabIds?.length, 1, 'pestañas'); igual((await ajustes(m)).allow, AJUSTES.allow, 'no la apunta para siempre');
  } },
  { donde: 'Web bloqueada', boton: 'Entrar de todas formas (falla)', debe: 'lo dice y no se va', async prueba(m) { await m.js('window.__qa.fallar = true'); await m.pulsa('#go'); await m.hasta(`/No se ha podido abrir/.test(document.querySelector('#msg').textContent)`, 'no lo dice'); } },
  { donde: 'Web bloqueada', boton: 'Entrar de todas formas (dirección que no es de una web)', debe: 'no la abre', en: bloqueada('javascript:window.__mal=1'), async prueba(m) { await espera(200); cierto(!(await m.hay('#go')) && !(await m.hay('#always')), 'ofrece entrar'); await m.js(`document.querySelector('#go').click()`); await espera(200); cierto(!(await m.js('window.__mal')), 'la ejecuta'); cierto(!(await m.llamo('go.allowOnce')), 'la deja pasar'); } },
  { donde: 'Web bloqueada', boton: 'Entrar (metida en el marco de otra web)', debe: 'no ofrece entrar', prueba: web(async (w, m) => {
    await w.js(`(() => { const f = document.createElement('iframe'); f.src = ${JSON.stringify(m.fuente.url + 'blocked.html#https://malo.example/')}; f.style = 'width:600px;height:400px'; document.body.prepend(f); })()`); await espera(900);
    const { targetInfos } = await m.fuente.nav.pide('Target.getTargets'), t = targetInfos.find((x) => x.type === 'iframe' && x.url.includes('blocked.html')); cierto(t, 'no se carga el marco');
    const { sessionId } = await m.fuente.nav.pide('Target.attachToTarget', { targetId: t.targetId, flatten: true }); const r = await m.fuente.nav.pide('Runtime.evaluate', { expression: `document.querySelector('#go').hidden && document.querySelector('#always').hidden`, returnByValue: true }, sessionId); igual(r.result.value, true, 'botones escondidos');
  }) },
  { donde: 'Web bloqueada', boton: 'Web de la lista de peligrosas', debe: 'al entrar sale el aviso con su dirección', prueba: web(async (w, m) => {
    const mala = await m.js(`fetch('rules/malware.json').then((r) => r.json()).then((l) => l.find((x) => x.action.redirect?.regexSubstitution).condition.requestDomains.find((d) => /^[a-z]+\\.com$/.test(d)))`);
    await w.p.ir(`http://${mala}/cosa`).catch(() => {}); await m.hasta(async () => (await w.js('location.href')).startsWith(m.fuente.url + 'blocked.html#'), 'no sale el aviso'); cierto((await w.js(`document.querySelector('#url').textContent`)).replace('https:', 'http:') === `http://${mala}/cosa`, 'dirección: ' + await w.js('location.href'));
  }, '') },
  { donde: 'Web bloqueada', boton: 'Página peligrosa dentro de una web normal', debe: 'sale el mismo aviso, con su botón para entrar', prueba: web(async (w, m) => {
    const url = await m.js(`fetch('rules/malware.json').then((r) => r.json()).then((l) => l.find((x) => x.action.type === 'block' && x.condition.resourceTypes?.join() === 'main_frame' && /^\\|\\|[a-z0-9.-]+\\/[a-z0-9/.-]+$/.test(x.condition.urlFilter || '')).condition.urlFilter.slice(2))`);
    const error = await w.p.ir('http://' + url).then(() => '', (e) => e.message); await m.hasta(async () => (await w.js('location.href').catch(() => '')).startsWith(m.fuente.url + 'blocked.html'), `${url}: ${error}`);
    await m.hasta(async () => /peligrosa/.test(await w.js(`document.querySelector('#title').textContent`)), 'no dice por qué'); await w.pulsa('#back'); await m.hasta(async () => (await w.js('location.hostname')) === 'web.localhost', 'no vuelve a la página de antes');
  }) },
  { donde: 'Web bloqueada', boton: 'Entrar de todas formas (qué queda protegido)', debe: 'dentro se siguen bloqueando anuncios, rastreadores y las demás webs peligrosas', en: { reposo: 50, preparar: async (m) => { await limpia(m, { ajustes: { userFilters: '||anuncios.localhost^' } }); await abre(m, 'options.html#panel'); } }, prueba: web(async (w, m) => {
    await w.ir('/ocultar'); igual(await w.js('window.anuncio'), undefined, 'antes: el anuncio');
    await w.p.ir(`${m.fuente.url}blocked.html#http://web.localhost:${w.puerto}/ocultar`); await espera(300); await w.pulsa('#go'); await m.hasta(async () => (await w.js('location.hostname')) === 'web.localhost', 'no entra'); await espera(500); igual(await w.js('window.anuncio'), undefined, 'el anuncio se carga');
  }) },
];

// ---------- dentro de las webs ----------
const conOpciones = (o) => opciones('panel', o);
const ELEGIR = [
  { boton: 'Pasar el ratón', debe: 'marca lo que hay debajo y dice cuántos son', prueba: web(async (w) => {
    await w.elegir(); cierto(await w.panel(), 'no sale el panel'); await w.encima('.promo'); igual(await w.selector(), 'p.promo', 'selector'); igual(await w.de('n', 'function () { return this.textContent; }'), '1 elemento', 'cuántos');
    const marco = await w.de('hl', 'function () { const b = this.getBoundingClientRect(); return [this.hidden, Math.round(b.width)]; }'); igual(marco[0], false, 'marco escondido'); cierto(Math.abs(marco[1] - 222) < 12, 'el marco no mide como el elemento: ' + marco[1]);
  }, '/elegir') },
  { boton: 'Clic en un elemento', debe: 'lo fija y el clic no le llega a la web', prueba: web(async (w) => { await w.elegir(); await w.pulsa('.promo'); await w.encima('#ir'); igual(await w.selector(), 'p.promo', 'se suelta al mover el ratón'); igual(await w.js('window.__clic'), undefined, 'la web recibe el clic'); await w.pulsa('#ir'); igual(await w.js('location.pathname'), '/elegir', 'el enlace se abre'); igual(await w.selector(), '#ir', 'no cambia al pulsar otro'); }, '/elegir') },
  { boton: 'Más grande ↑ y Más pequeño ↓', debe: 'suben y bajan de nivel, también con las flechas', prueba: web(async (w) => { await w.elegir(); await w.pulsa('.promo'); await w.boton('up'); igual(await w.selector(), 'div.tarjeta', '↑'); await w.boton('up'); igual(await w.selector(), 'div.columna', '↑↑'); await w.boton('up'); igual(await w.selector(), 'div.columna', 'no pasa de ahí'); await w.boton('down'); igual(await w.selector(), 'div.tarjeta', '↓'); await w.p.tecla('ArrowDown', { vk: 40 }); await espera(60); igual(await w.selector(), 'p.promo', 'flecha abajo'); await w.p.tecla('ArrowUp', { vk: 38 }); await espera(60); igual(await w.selector(), 'div.tarjeta', 'flecha arriba'); }, '/elegir') },
  { boton: 'Más grande ↑ (sin haber hecho clic)', debe: 'agranda lo que está marcado', prueba: web(async (w) => { await w.elegir(); await w.encima('.promo'); igual(await w.selector(), 'p.promo', 'marcado'); await w.p.tecla('ArrowUp', { vk: 38 }); await espera(100); igual(await w.selector(), 'div.tarjeta', '↑'); }, '/elegir') },
  { boton: 'Ocultar', debe: 'desaparece al momento, se apunta en Mis filtros y sigue oculto al recargar', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.promo'); await w.boton('ok'); cierto(await w.oculto('.promo'), 'sigue a la vista'); cierto(!(await w.panel()), 'el panel no se quita'); await w.avisa(/^Ocultado \|/); await guarda(m, (s) => s.userFilters === AJUSTES.userFilters + '\nweb.localhost##p.promo', 'no se apunta bien');
    await espera(500); await w.ir('/elegir'); await m.hasta(() => w.oculto('.promo'), 'al recargar vuelve a salir'); cierto(!(await w.oculto('.nota')), 'oculta de más'); await w.ir('/elegir', 'web.otra.localhost'); cierto(!(await w.oculto('.promo')), 'lo oculta también en otra web');
  }, '/elegir') },
  { boton: 'Ocultar (varios iguales)', debe: 'de partida quita solo ese y no los que se le parecen', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.nota'); const s = await w.selector(); igual(await w.js(`document.querySelectorAll(${JSON.stringify(s)}).length`), 1, 'coinciden con ' + s); igual(await w.de('n', 'function () { return this.textContent; }'), '1 elemento', 'cuántos');
    await w.boton('ok'); await guarda(m, (x) => x.userFilters.endsWith('##' + s), 'no se apunta'); igual(await w.js(`[...document.querySelectorAll('.nota')].map((e) => getComputedStyle(e).display === 'none')`), [true, false], 'ocultas');
  }, '/elegir') },
  { boton: 'Solo este, dentro de una caja con nombre', debe: 'quita el elegido y no sus hermanos', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('#fila .chip:nth-child(2)'); igual(await w.js(`document.querySelectorAll(${JSON.stringify(await w.selector())}).length`), 1, 'cuántos marca'); await w.boton('ok'); await w.avisa(/^Ocultado/);
    igual(await w.js(`[...document.querySelectorAll('.chip')].map((e) => getComputedStyle(e).display === 'none')`), [false, true], 'escondidos');
  }, '/elegir') },
  { boton: 'Todos los parecidos y Solo este', debe: 'marca en la página todos los que va a quitar', prueba: web(async (w, m) => {
    const marcados = async () => { let n = 0; for (const x of await w.piezas('hl')) { const { object } = await w.p.pide('DOM.resolveNode', { nodeId: x.nodeId }); if ((await w.p.pide('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function () { return !this.hidden; }', returnByValue: true })).result.value) n++; } return n; };
    await w.elegir(); await w.pulsa('.nota'); igual(await marcados(), 1, 'marcados de partida'); igual(await w.de('all', 'function () { return this.textContent; }'), 'Todos los parecidos (2)', 'botón'); await w.boton('all'); igual(await marcados(), 2, 'marcados'); igual(await w.selector(), 'p.nota', 'selector'); igual(await w.de('what', 'function () { return this.textContent; }'), '¿Quitamos los 2?', 'pregunta');
    await w.boton('one'); igual(await marcados(), 1, 'al volver a «Solo este»'); await w.boton('all'); await w.boton('ok'); await guarda(m, (x) => x.userFilters.endsWith('##p.nota'), 'no se apunta'); await w.avisa(/^Ocultados 2/); igual(await w.js(`[...document.querySelectorAll('.nota')].map((e) => getComputedStyle(e).display === 'none')`), [true, true], 'ocultas');
  }, '/elegir') },
  { boton: 'Ocultado · Deshacer', debe: 'vuelve a verse, se quita de Mis filtros y al recargar sigue', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.promo'); await w.boton('ok'); await guarda(m, (s) => s.userFilters.endsWith('##p.promo'), 'no se apunta'); await w.avisa(/Ocultado/); await w.boton('undo'); await guarda(m, (s) => s.userFilters === AJUSTES.userFilters, 'no se quita de Mis filtros'); await m.hasta(async () => !(await w.oculto('.promo')), 'no vuelve a verse'); await w.ir('/elegir'); await espera(300); cierto(!(await w.oculto('.promo')), 'al recargar desaparece');
  }, '/elegir') },
  { boton: 'Ocultar (no se puede guardar)', debe: 'lo dice y vuelve a enseñarlo', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.promo'); await fondo(m, `(() => { const g = chrome.storage.local.set; chrome.storage.local.set = async () => { chrome.storage.local.set = g; throw new Error('el disco está lleno'); }; })()`); await w.boton('ok'); await w.avisa(/No se ha podido guardar \| el disco está lleno/); cierto(!(await w.oculto('.promo')), 'lo deja oculto sin haberlo guardado');
  }, '/elegir') },
  { boton: 'Solo ahora', debe: 'desaparece sin apuntarse, con Deshacer, y al recargar vuelve', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.promo'); await w.boton('now'); cierto(await w.oculto('.promo'), 'sigue a la vista'); await w.avisa(/Quitado hasta que recargues/); await w.boton('undo'); cierto(!(await w.oculto('.promo')), 'no vuelve'); await w.elegir(); await w.pulsa('.promo'); await w.boton('now'); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros'); await w.ir('/elegir'); cierto(!(await w.oculto('.promo')), 'sigue oculto al recargar');
  }, '/elegir') },
  { boton: 'Supr', debe: 'quita y sigue eligiendo', prueba: web(async (w, m) => {
    await w.elegir(); await w.pulsa('.promo'); await w.p.tecla('Delete', { vk: 46 }); await espera(80); cierto(await w.oculto('.promo'), 'no lo quita'); cierto(await w.panel(), 'se cierra'); await w.pulsa('#ir'); await w.p.tecla('Delete', { vk: 46 }); await espera(80); cierto(await w.oculto('#ir'), 'no quita el segundo'); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros');
  }, '/elegir') },
  { boton: 'Avanzado', debe: 'el selector está escondido hasta que se pide', prueba: web(async (w) => { const ve = () => w.de('sel', 'function () { return this.getBoundingClientRect().width > 0; }'); await w.elegir(); await w.pulsa('.promo'); igual(await ve(), false, 'de partida'); await w.boton('adv'); igual(await ve(), true, 'al pulsar'); await w.boton('adv'); igual(await ve(), false, 'al pulsar otra vez'); }, '/elegir') },
  { boton: 'Mover el panel', debe: 'se arrastra por el título y lo de debajo se puede elegir', prueba: web(async (w) => {
    await w.elegir(); const donde = () => w.de('panel', 'function () { const b = this.getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y)]; }'); const a = await donde(), { x, y } = { x: a[0] + 60, y: a[1] + 22 };
    await w.p.mover(x, y); for (const [type, dx, dy] of [['mousePressed', 0, 0], ['mouseMoved', -40, -100], ['mouseMoved', -80, -200], ['mouseReleased', -80, -200]]) await w.p.pide('Input.dispatchMouseEvent', { type, x: x + dx, y: y + dy, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    await espera(80); const b = await donde(); cierto(Math.abs(b[0] - a[0] + 80) < 3 && Math.abs(b[1] - a[1] + 200) < 3, `va de ${a} a ${b}`); cierto(await w.panel(), 'se cierra');
  }, '/elegir') },
  { boton: 'Ocultar (dos veces lo mismo)', debe: 'no se apunta repetido', prueba: web(async (w, m) => { for (let i = 0; i < 2; i++) { await w.elegir(); await w.pulsa('.promo'); await w.boton('ok'); await espera(400); await w.js(`document.querySelector('.promo').style.setProperty('display', 'block', 'important')`); } igual((await ajustes(m)).userFilters.split('\n').filter((l) => l.includes('.promo')).length, 1, 'veces'); }, '/elegir') },
  { boton: 'Escribir el selector', debe: 'cuenta lo que coincide y oculta eso', prueba: web(async (w, m) => { await w.elegir(); await w.pulsa('.promo'); await w.boton('adv'); await w.boton('sel'); await w.de('sel', 'function () { this.select(); }'); await w.p.escribir('.nota'); await espera(80); igual(await w.de('n', 'function () { return this.textContent; }'), '2 elementos', 'cuántos'); await w.boton('ok'); await guarda(m, (s) => s.userFilters.endsWith('web.localhost##.nota'), 'no se apunta'); cierto(await w.oculto('.nota'), 'no lo oculta'); }, '/elegir') },
  { boton: 'Escribir un selector que no vale', debe: 'lo dice y no apunta nada', prueba: web(async (w, m) => { await w.elegir(); await w.pulsa('.promo'); await w.boton('adv'); await w.boton('sel'); await w.de('sel', 'function () { this.select(); }'); await w.p.escribir('div['); await espera(80); igual(await w.de('n', 'function () { return this.textContent; }'), 'no válido', 'cuántos'); await w.boton('ok'); await espera(200); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros'); cierto(await w.panel(), 'se cierra como si lo hubiera hecho'); }, '/elegir') },
  { boton: 'Cancelar', debe: 'se quita sin apuntar nada y la web vuelve a funcionar', prueba: web(async (w, m) => { await w.elegir(); await w.pulsa('.promo'); await w.boton('cancel'); cierto(!(await w.panel()), 'sigue el panel'); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros'); await w.pulsa('.promo'); igual(await w.js('window.__clic'), 1, 'la web se queda sin clics'); }, '/elegir') },
  { boton: 'Escape', debe: 'sale sin apuntar nada', prueba: web(async (w, m) => { await w.elegir(); await w.pulsa('.promo'); await w.p.escape(); await espera(80); cierto(!(await w.panel()), 'sigue el panel'); igual((await ajustes(m)).userFilters, AJUSTES.userFilters, 'filtros'); }, '/elegir') },
  { boton: 'Pulsar «Ocultar elemento» otra vez', debe: 'lo quita, no pone dos paneles', prueba: web(async (w) => { await w.elegir(); await w.elegir(); cierto(!(await w.panel()), 'sigue'); await w.elegir(); igual(await w.js(`document.querySelectorAll('turboblock-picker').length`), 1, 'paneles'); }, '/elegir') },
  { boton: 'Intro', debe: 'oculta lo elegido', prueba: web(async (w, m) => { await w.elegir(); await w.pulsa('.promo'); await w.p.tecla('Enter', { vk: 13, texto: '\r' }); await espera(400); cierto((await ajustes(m)).userFilters.includes('p.promo'), 'no hace nada'); }, '/elegir') },
  { boton: 'Clic en un anuncio que va en un marco', debe: 'elige el hueco del anuncio y el anuncio no recibe el clic', prueba: web(async (w, m) => { await w.elegir(); await w.encima('.promo'); await w.encima('.hueco'); const s = await w.selector(); await w.pulsa('.hueco'); await espera(300); cierto(!llegado.includes('anuncio.localhost/pulsado'), 'el clic se lo lleva el anuncio (y el panel sigue en «' + s + '»)'); cierto(/hueco/.test(await w.selector()), 'no elige el marco'); await w.boton('ok'); await guarda(m, (x) => x.userFilters.endsWith('##iframe.hueco'), 'no se apunta'); cierto(await w.oculto('.hueco'), 'sigue a la vista'); }, '/elegir') },
  { boton: 'En una web con guion bajo en la dirección', debe: 'no toca las demás webs', prueba: web(async (w, m) => {
    await w.ir('/ocultar', 'web.mi_blog.localhost'); await w.elegir('http://web.mi_blog.localhost/*'); await w.pulsa('#d'); await w.boton('ok'); await espera(700); const s = (await ajustes(m)).userFilters.split('\n').at(-1); cierto(s.includes('mi_blog'), 'no se apunta: ' + s);
    await w.ir('/ocultar'); await espera(300); cierto(!(await w.oculto('#d')), 'se apunta «' + s + '» y desaparece también en web.localhost');
  }, '') },
  { boton: 'En un archivo de tu PC', debe: 'solo deja quitarlo por ahora: no toca las demás webs', prueba: web(async (w, m) => {
    const dir = mkdtempSync(join(tmpdir(), 'turboqa-html-')), f = join(dir, 'nota.html');
    try {
      writeFileSync(f, '<!doctype html><title>local</title><div class="libre" style="padding:20px">un texto</div>'); await w.p.ir(pathToFileURL(f).href); await espera(300);
      const id = await fondo(m, `chrome.tabs.query({}).then((l) => l.find((t) => /^file:/.test(t.url || ''))?.id)`); cierto(id, 'no encuentro la pestaña');
      if (await m.js(`chrome.scripting.executeScript({ target: { tabId: ${id} }, files: ['content/aviso.js', 'content/picker.js'] }).then(() => false, () => true)`)) return; // Chrome no deja: también vale
      await espera(150); cierto(await w.panel(), 'no sale el panel');
      await w.pulsa('.libre'); igual(await w.de('ok', 'function () { return this.hidden; }'), true, '«Ocultar» escondido'); await w.p.tecla('Enter', { vk: 13, texto: '\r' }); await espera(500); cierto(await w.oculto('.libre'), 'Intro no lo quita'); const s = (await ajustes(m)).userFilters; igual(s, AJUSTES.userFilters, 'filtros'); await w.ir('/ocultar'); await espera(300); cierto(!(await w.oculto('#d')), 'se apunta «' + s.split('\n').at(-1) + '» y desaparece también en otra web');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, '') },
].map((c) => ({ donde: 'En la web · ocultar elemento', ...c }));

/** Un Chrome sin ventana no enseña su menú del botón derecho: se abre la pestaña y se da el mismo aviso que da Chrome al elegir la opción. */
async function menuDeChrome(w, m, url) {
  const de = await w.pestana(); await m.fuente.nav.pide('Target.createTarget', { url }); await espera(500); const a = await w.pestana(`http://${new URL(url).hostname}/*`);
  await fondo(m, `chrome.webNavigation.onCreatedNavigationTarget.dispatch({ sourceTabId: ${de}, sourceProcessId: 1, sourceFrameId: 0, tabId: ${a}, timeStamp: Date.now(), url: ${JSON.stringify(url)} })`);
}
const VENTANAS = [
  { boton: 'Enlace que se abre en otra pestaña', debe: 'se abre y no se cierra', prueba: web(async (w) => { await w.pulsa('#otra'); cierto(await w.seQueda('/enlace'), 'se cierra'); cierto(!(await w.avisoVentana()), 'sale el aviso'); }) },
  { boton: 'Botón que abre otra web (pagar)', debe: 'se abre y no se cierra', prueba: web(async (w) => { await w.pulsa('#pagar'); cierto(await w.seQueda('/pagar'), 'se cierra'); }) },
  { boton: 'Botón central en un enlace', debe: 'se abre en otra pestaña y se queda', prueba: web(async (w) => { const c = await w.sitio('#ctrl'); for (const type of ['mousePressed', 'mouseReleased']) await w.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'middle', clickCount: 1 }); cierto(await w.seQueda('/ctrl'), 'se cierra'); }) },
  { boton: 'Ventana colada al pulsar en un vídeo', debe: 'se cierra, se avisa y se cuenta', prueba: web(async (w, m) => { await w.pulsa('#zona'); cierto(!(await w.seQueda('/colada')), 'sigue abierta'); await m.hasta(() => w.avisoVentana(), 'no avisa'); igual(await w.de('u', 'function () { return this.textContent; }'), 'otro.localhost', 'de quién era'); igual((await m.js(`chrome.storage.local.get('statsTotal')`)).statsTotal.popups, 312, 'cuenta'); }) },
  { boton: 'Ventana de una web de la lista', debe: 'se cierra aunque la abra un botón', en: conOpciones({ ajustes: EMERGENTE }), prueba: web(async (w, m) => { await w.pulsa('#lista'); cierto(!(await w.seQueda('/mala')), 'sigue abierta'); await m.hasta(() => w.avisoVentana(), 'no avisa'); }) },
  { boton: 'Sin modo estricto', debe: 'solo se cierran las de las listas', en: conOpciones({ ajustes: { ...EMERGENTE, strictPopups: false } }), prueba: web(async (w) => { await w.pulsa('#zona'); cierto(await w.seQueda('/colada'), 'se cierra una que no está en la lista'); await w.pulsa('#lista'); cierto(!(await w.seQueda('/mala')), 'no cierra la de la lista'); }) },
  { boton: 'Sin avisos en la página', debe: 'la cierra callada', en: conOpciones({ ajustes: { toasts: false } }), prueba: web(async (w) => { await w.pulsa('#zona'); cierto(!(await w.seQueda('/colada')), 'sigue abierta'); cierto(!(await w.avisoVentana()), 'sale el aviso'); }) },
  { boton: 'Aviso: Abrir', debe: 'abre la que se había cerrado y quita el aviso', prueba: web(async (w, m) => { await w.pulsa('#zona'); await m.hasta(() => w.avisoVentana(), 'no avisa'); await w.boton('open'); await m.hasta(async () => (await hecho(m)).includes(`abre http://otro.localhost:${w.puerto}/colada`), 'no la abre'); cierto(!(await w.avisoVentana()), 'el aviso sigue'); }) },
  { boton: 'Aviso: Permitir en esta web', debe: 'se apunta y desde ya no se cierran', prueba: web(async (w, m) => { await w.pulsa('#zona'); await m.hasta(() => w.avisoVentana(), 'no avisa'); await w.boton('allow'); await guarda(m, (s) => s.popupAllow.join() === 'foro.example,web.localhost', 'no se apunta'); await w.pulsa('#zona'); cierto(await w.seQueda('/colada'), 'la sigue cerrando'); }) },
  { boton: 'Aviso: cerrar y contador', debe: 'cuenta las que lleva y la ✕ lo quita', prueba: web(async (w, m) => { await w.pulsa('#zona'); await m.hasta(() => w.avisoVentana(), 'no avisa'); await espera(300); await w.pulsa('#zona'); await m.hasta(async () => (await w.de('n', 'function () { return this.textContent; }')) === '2', 'no cuenta la segunda'); await w.boton('x'); cierto(!(await w.avisoVentana()), 'no se quita'); }) },
  { boton: 'Aviso: si no lo tocas', debe: 'se quita solo en unos segundos', plazo: 25000, prueba: web(async (w, m) => { await w.pulsa('#zona'); await m.hasta(() => w.avisoVentana(), 'no avisa'); await w.encima('#ctrl'); await espera(5000); cierto(await w.avisoVentana(), 'dura menos de 5 segundos'); await m.hasta(async () => !(await w.avisoVentana()), 'sigue puesto a los 13 segundos', 8000); }) },
  { boton: 'Enlace dentro de un componente de la web', debe: 'se abre como cualquier otro enlace', prueba: web(async (w) => { await w.pulsa('#caja'); cierto(await w.seQueda('/componente'), 'lo cierra como si fuera una ventana colada'); }) },
  { boton: 'Botón derecho › «Abrir enlace en una pestaña nueva»', debe: 'se queda abierta', prueba: web(async (w, m) => {
    await w.pulsa('#ctrl', { boton: 'right' }); await espera(150); await menuDeChrome(w, m, `http://otro.localhost:${w.puerto}/ctrl`); cierto(await w.seQueda('/ctrl'), 'se cierra');
  }) },
  { boton: 'Botón derecho › «Buscar … en Google»', debe: 'la búsqueda se queda abierta', prueba: web(async (w, m) => {
    await w.pulsa('#texto', { boton: 'right' }); await espera(150); await menuDeChrome(w, m, `http://buscador.localhost:${w.puerto}/search?q=texto`); cierto(await w.seQueda('buscador.localhost'), 'se cierra la búsqueda');
  }) },
  { boton: 'Formulario que se envía a otra pestaña (Intro)', debe: 'se abre y se queda', prueba: web(async (w) => {
    await w.js(`document.body.insertAdjacentHTML('afterbegin', '<form target="_blank" action="http://pago.localhost:${w.puerto}/formulario"><input id="campo" name="q" value="x"><button>Pagar</button></form>')`); await w.pulsa('#campo'); await w.p.tecla('Enter', { vk: 13, texto: '\r' }); cierto(await w.seQueda('/formulario'), 'se cierra');
  }) },
  { boton: 'Pago que abre la ventana en blanco y luego la lleva al banco', debe: 'se queda abierta', prueba: web(async (w) => {
    await w.js(`document.querySelector('#pagar').onclick = () => { const v = window.open('about:blank'); setTimeout(() => { v.location = 'http://banco.localhost:${w.puerto}/tarjeta'; }, 400); }`); await w.pulsa('#pagar'); await espera(500); cierto(await w.seQueda('/tarjeta'), 'se cierra');
  }) },
].map((c) => ({ donde: 'En la web · ventanas emergentes', ...c }));

const FILTROS = 'web.localhost##.aviso\nweb.localhost##.caja:has-text(Publicidad)\nweb.localhost##.tinte:style(visibility: hidden !important)\n##.libre\nweb.localhost#@#.libre\n||anuncios.localhost^\n||imagenes.localhost^$image';
const DENTRO = [
  { boton: 'Mis filtros en una web', debe: 'oculta por clase, por texto y con estilo, respeta la excepción y no pide lo bloqueado', en: conOpciones({ ajustes: { userFilters: FILTROS } }), prueba: web(async (w, m) => {
    await m.hasta(() => w.oculto('.aviso'), 'no oculta por clase'); await m.hasta(() => w.oculto('#a'), 'no oculta por texto'); cierto(!(await w.oculto('#b')), 'oculta la que no lleva el texto'); await m.hasta(() => w.js(`getComputedStyle(document.querySelector('#c')).visibility === 'hidden'`), 'no aplica :style()'); cierto(!(await w.oculto('#d')), 'no respeta la excepción #@#');
    igual(await w.js('window.anuncio'), undefined, 'el anuncio se ejecuta'); cierto(!llegado.some((x) => /^(anuncios|imagenes)\./.test(x)), 'se pide igualmente: ' + llegado.join(' '));
  }, '/ocultar') },
  { boton: 'Web en pausa', debe: 'ahí ni se bloquea ni se oculta nada', en: conOpciones({ ajustes: { userFilters: FILTROS, allow: ['web.localhost'] } }), prueba: web(async (w) => { await espera(300); cierto(!(await w.oculto('.aviso')) && !(await w.oculto('#a')), 'sigue ocultando'); igual(await w.js('window.anuncio'), 1, 'sigue bloqueando'); await w.ir('/'); await w.pulsa('#zona'); cierto(await w.seQueda('/colada'), 'sigue cerrando ventanas'); }, '/ocultar') },
  { boton: 'TurboBLOCK apagado', debe: 'no se bloquea ni se oculta nada', en: conOpciones({ ajustes: { userFilters: FILTROS, enabled: false } }), prueba: web(async (w) => { await espera(300); cierto(!(await w.oculto('.aviso')), 'sigue ocultando'); igual(await w.js('window.anuncio'), 1, 'sigue bloqueando'); }, '/ocultar') },
  { boton: 'Sin peticiones de notificaciones', debe: 'la web recibe un «no» sin preguntar', en: conOpciones({ ajustes: { noNotifications: true } }), prueba: web(async (w) => { await espera(200); igual(await w.js('[window.permiso, window.pregunta]'), ['denied', 'denied'], 'lo que ve la web'); }, '/ocultar') },
].map((c) => ({ donde: 'En la web · bloqueo', ...c }));

// ---------- menús y atajos ----------
// Lo que llega al elegir la opción o pulsar el atajo (los enseña Chrome, no la extensión).
const MENU = (id) => `chrome.contextMenus.onClicked.dispatch({ menuItemId: '${id}' }, { id: 1, url: ${JSON.stringify(NOTICIA)} })`;
const ATAJO = (id) => `chrome.commands.onCommand.dispatch('${id}', { id: 1, url: ${JSON.stringify(NOTICIA)} })`;
const MENUS = [
  { donde: 'Botón derecho en una web', boton: 'Ocultar un elemento de esta página', debe: 'mete el selector en esa pestaña', async prueba(m) { await fondo(m, MENU('pick')); await m.hasta(async () => (await hecho(m)).join() === METE, 'no hace nada'); } },
  { donde: 'Botón derecho en el icono', boton: 'Activar o desactivar en esta web', debe: 'la apunta o la quita, y recarga', async prueba(m) {
    await fondo(m, MENU('toggle-site')); await guarda(m, (s) => s.allow.includes('periodico.example'), 'no la apunta'); await m.hasta(async () => (await hecho(m)).includes('recarga 1'), 'no recarga'); await fondo(m, MENU('toggle-site')); await guarda(m, (s) => !s.allow.includes('periodico.example'), 'no la quita');
  } },
  { donde: 'Atajo de teclado', boton: 'Alt+Mayús+H (lo que hace)', debe: 'empieza a elegir', async prueba(m) { await fondo(m, ATAJO('pick-element')); await m.hasta(async () => (await hecho(m)).join() === METE, 'no hace nada'); } },
  ...[['Copiar enlace limpio', { menuItemId: 'clean-link', linkUrl: 'https://tienda.example/zapatos?talla=42&utm_source=correo&fbclid=abc#fotos' }, 'https://tienda.example/zapatos?talla=42#fotos'],
    ['Copiar enlace limpio de esta página', { menuItemId: 'clean-page' }, 'http://web.localhost:PUERTO/?token=x1']].map(([boton, info, sale]) => ({ donde: 'Botón derecho en una web', boton, debe: 'copia la dirección sin lo que te sigue y con lo que hace falta, y lo dice', prueba: web(async (w, m) => {
    await w.ir('/?token=x1&gclid=zz'); await fondo(m, 'chrome.scripting.executeScript = __qaDeVerdad.mete; 1');
    // El portapapeles es el de este PC: aquí se apunta lo que se copiaría, sin tocarlo.
    await w.dentro(`() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { globalThis.__copiado = x; } } }); }`);
    await fondo(m, `chrome.contextMenus.onClicked.dispatch(${JSON.stringify(info)}, { id: ${await w.pestana()}, url: ${JSON.stringify(`http://web.localhost:${w.puerto}/?token=x1&gclid=zz`)} })`); await w.avisa(/^Enlace limpio copiado \| http/); igual(await w.dentro('() => globalThis.__copiado'), sale.replace('PUERTO', w.puerto), 'copiado');
  }, '') })),
  { donde: 'Botón derecho en una web', boton: 'Copiar enlace limpio (la web no deja copiar)', debe: 'enseña el enlace y un botón «Copiar»', prueba: web(async (w, m) => {
    await fondo(m, 'chrome.scripting.executeScript = __qaDeVerdad.mete; 1'); await w.dentro(`() => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { if (!globalThis.__deja) throw new Error('no'); globalThis.__copiado = x; } } }); document.execCommand = () => false; }`);
    await fondo(m, `chrome.contextMenus.onClicked.dispatch({ menuItemId: 'clean-link', linkUrl: 'https://a.example/?utm_id=1' }, { id: ${await w.pestana()}, url: 'http://web.localhost/' })`); await w.avisa(/^Aquí está el enlace limpio \| https:\/\/a\.example\/$/); await w.dentro('() => { globalThis.__deja = 1; }'); await w.boton('copy'); await w.avisa(/^Enlace copiado/); igual(await w.dentro('() => globalThis.__copiado'), 'https://a.example/', 'copiado');
  }) },
  { donde: 'Botón derecho en una web', boton: 'Ocultar un elemento (web en pausa)', debe: 'no lo deja y dice por qué en la página', en: conOpciones({ ajustes: { allow: ['periodico.example'] } }), async prueba(m) { await fondo(m, MENU('pick')); await m.hasta(async () => (await hecho(m)).includes('dice TurboBLOCK está en pausa en esta web'), 'no lo dice'); cierto(!(await hecho(m)).includes(METE), 'deja elegir'); } },
  { donde: 'Atajo de teclado', boton: 'Alt+Mayús+E (lo que hace)', debe: 'apaga o enciende en esa web', async prueba(m) { await fondo(m, ATAJO('toggle-site')); await guarda(m, (s) => s.allow.includes('periodico.example'), 'no la apunta'); await m.hasta(async () => (await hecho(m)).includes('recarga 1'), 'no recarga'); } },
  ...[['Alt+Mayús+H', 'pick-element', /H$/], ['Alt+Mayús+E', 'toggle-site', /E$/]].map(([tecla, id, re]) => ({ donde: 'Atajo de teclado', boton: tecla + ' (puesto en Chrome)', debe: 'Chrome lo tiene asignado nada más instalar', async prueba(m) { const c = (await m.js('chrome.commands.getAll()')).find((x) => x.name === id); cierto(re.test(c.shortcut), 'Chrome lo tiene sin tecla: ' + JSON.stringify(c)); } })),
  { donde: 'Botón derecho en el icono', boton: 'Activar o desactivar en esta web (con TurboBLOCK apagado del todo)', debe: 'no cambia tu lista de webs a escondidas', en: conOpciones({ ajustes: { enabled: false } }), async prueba(m) { await fondo(m, MENU('toggle-site')); await m.hasta(async () => (await hecho(m)).includes('dice TurboBLOCK está apagado'), 'no lo dice'); igual((await ajustes(m)).allow, AJUSTES.allow, 'webs'); } },
  { donde: 'Icono', boton: 'Web en pausa', debe: 'se nota en el icono sin abrir la ventanita, y solo en esa pestaña', en: conOpciones({ ajustes: { allow: ['web.localhost'] } }), prueba: web(async (w, m) => {
    const id = await w.pestana(), icono = () => fondo(m, `Promise.all([chrome.action.getBadgeText({ tabId: ${id} }), chrome.action.getTitle({ tabId: ${id} })])`); await m.hasta(async () => /en pausa en esta web/.test((await icono())[1]), 'no lo dice al pasar el ratón'); igual((await icono())[0], 'II', 'marca');
    await w.ir('/', 'web.otra.localhost'); await m.hasta(async () => (await icono())[1] === 'TurboBLOCK', 'se queda puesto en otra web'); cierto((await icono())[0] !== 'II', 'la marca se queda');
  }) },
];

// ---------- lo que la ventanita hace en una web de verdad ----------
const pasosDe = (m) => m.js(`document.querySelectorAll('.steps .on').length`);
const SOLO_DOS = { userFilters: 'web.localhost##.aviso\nweb.localhost##.tinte\nweb.localhost##.no-esta-aqui\notra.example##.x\nweb.localhost,otra.example##.y\n##.z' };
const EN_LA_WEB = [
  { donde: 'Ventanita · ocultos aquí', boton: 'Lista', debe: 'cuenta solo lo de esta web y dice qué es cada cosa sin código', en: conOpciones({ ajustes: SOLO_DOS }), prueba: web(async (w, m) => {
    await ventanitaDe(m, w); await m.hasta(async () => (await m.texto('#hidden')) === '3 ocultos aquí', 'dice: ' + await m.texto('#hidden')); await m.pulsa('#hidden'); await m.hasta(async () => (await m.cuantos('.hid-row')) === 3, 'no salen los tres'); const x = await m.texto('#v-body'); cierto(/«aviso»/.test(x) && /«x»/.test(x) && /Algo que no está en esta página/.test(x), 'dice: ' + x); cierto(await m.js(`document.querySelectorAll('.hid-row')[2].querySelector('button').disabled`), 'deja señalar lo que no está');
  }, '/ocultar') },
  { donde: 'Ventanita · ocultos aquí', boton: 'Señalar', debe: 'lo enseña en la página unos segundos y vuelve a ocultarse', en: conOpciones({ ajustes: SOLO_DOS }), prueba: web(async (w, m) => {
    await m.hasta(() => w.oculto('.aviso'), 'de partida no está oculto'); await ventanitaDe(m, w); await m.hasta(() => m.hay('#hidden'), 'no sale'); await m.pulsa('#hidden'); await m.hasta(() => m.hay('.hid-row'), 'no se abre'); await m.pulsa('.hid-row button:texto(Señalar)'); await m.hasta(async () => !(await w.oculto('.aviso')) && await w.js(`!!document.querySelector('turboblock-marca')`), 'no lo señala');
    await m.hasta(async () => (await w.oculto('.aviso')) && !(await w.js(`!!document.querySelector('turboblock-marca')`)), 'se queda a la vista', 6000); igual((await ajustes(m)).userFilters, SOLO_DOS.userFilters, 'filtros');
  }, '/ocultar') },
  { donde: 'Ventanita · ocultos aquí', boton: 'Volver a mostrar', debe: 'aparece sin recargar, se quita de Mis filtros y no toca lo demás', en: conOpciones({ ajustes: SOLO_DOS }), prueba: web(async (w, m) => {
    await m.hasta(() => w.oculto('.aviso'), 'de partida no está oculto'); await ventanitaDe(m, w); await m.hasta(() => m.hay('#hidden'), 'no sale'); await m.pulsa('#hidden'); await m.hasta(() => m.hay('.hid-row'), 'no se abre'); await m.pulsa('.hid-row button:texto(Volver a mostrar)'); await m.hasta(async () => !(await w.oculto('.aviso')), 'no aparece'); await guarda(m, (s) => s.userFilters === SOLO_DOS.userFilters.replace('web.localhost##.aviso\n', ''), 'filtros'); await m.hasta(async () => (await m.cuantos('.hid-row')) === 2, 'sigue en la lista'); cierto(await w.oculto('.tinte'), 'enseña también el otro');
  }, '/ocultar') },
  { donde: 'Ventanita · ocultos aquí', boton: 'Nada ocultado', debe: 'la línea no sale', prueba: web(async (w, m) => { await ventanitaDe(m, w); await espera(400); cierto(!(await m.hay('#hidden')), 'sale'); cierto(await m.hay('#fix'), 'falta «Esta web se ve mal»'); }, '/ocultar') },
  { donde: 'Ventanita · esta web se ve mal', boton: 'Empezar y Ya va', debe: 'prueba primero a no esconder nada; al decir que ya va, se queda así solo en esa web', en: conOpciones({ ajustes: { userFilters: 'web.localhost##.aviso\nweb.otra.localhost##.aviso\n||anuncios.localhost^' } }), prueba: web(async (w, m) => {
    await m.hasta(() => w.oculto('.aviso'), 'de partida no está oculto'); await ventanitaDe(m, w); await m.pulsa('#fix'); cierto(/Se recarga en cada prueba/.test(await m.texto('#v-text')), 'no avisa de que recarga'); await m.pulsa('#v-body button:texto(Empezar)'); await m.hasta(async () => (await pasosDe(m)) === 1, 'no empieza'); cierto((await hecho(m)).includes('recarga'), 'no recarga');
    await espera(700); cierto(!(await w.oculto('.aviso')), 'sigue escondiendo'); igual(await w.js('window.anuncio'), undefined, 'deja de bloquear anuncios'); igual((await ajustes(m)).siteOff ?? {}, {}, 'se guarda sin haberlo dicho');
    await m.pulsa('#v-body button:texto(Ya va)'); await guarda(m, (s) => s.siteOff?.['web.localhost']?.join() === 'ocultar', 'no se guarda'); await m.hasta(async () => /ya no se va a esconder/.test(await m.texto('#v-text')), 'no dice qué ha quedado'); await w.ir('/ocultar'); await espera(300); cierto(!(await w.oculto('.aviso')), 'al recargar vuelve a esconder'); await w.ir('/ocultar', 'web.otra.localhost'); await m.hasta(() => w.oculto('.aviso'), 'en otra web deja de esconder');
  }, '/ocultar') },
  { donde: 'Ventanita · esta web se ve mal', boton: 'Sigue mal (hasta el final)', debe: 'va de menos a más, y si nada sirve lo deja todo como estaba', plazo: 40000, en: conOpciones({ ajustes: { userFilters: 'web.localhost##.aviso\n||anuncios.localhost^' } }), prueba: web(async (w, m) => {
    const antes = await ajustes(m); await ventanitaDe(m, w); await m.pulsa('#fix'); await m.pulsa('#v-body button:texto(Empezar)');
    for (const [i, re] of [[1, /no se esconde nada/], [2, /puede abrir ventanas/], [3, /pasar los rastreadores/], [4, /apagado del todo/]]) { await m.hasta(async () => (await pasosDe(m)) === i && re.test(await m.texto('#v-text')), `no llega al paso ${i}`, 8000); await espera(600); if (i === 4) igual(await w.js('window.anuncio'), 1, 'con todo apagado sigue bloqueando'); await m.pulsa('#v-body button:texto(Sigue mal)'); }
    await m.hasta(async () => (await m.texto('#v-title')) === 'No es cosa de TurboBLOCK', 'no lo dice'); await m.hasta(async () => (await w.oculto('.aviso').catch(() => false)) && (await w.js('window.anuncio')) === undefined, 'no lo deja como estaba'); igual(await ajustes(m), antes, 'ajustes');
  }, '/ocultar') },
  { donde: 'Ventanita · esta web se ve mal', boton: 'Dejarlo como estaba', debe: 'quita la prueba y recarga', en: conOpciones({ ajustes: { userFilters: 'web.localhost##.aviso' } }), prueba: web(async (w, m) => { await ventanitaDe(m, w); await m.pulsa('#fix'); await m.pulsa('#v-body button:texto(Empezar)'); await m.hasta(async () => !(await w.oculto('.aviso').catch(() => true)), 'no prueba nada'); await m.pulsa('#v-body button:texto(Dejarlo como estaba)'); await m.hasta(() => m.hay('#site'), 'no vuelve'); await m.hasta(() => w.oculto('.aviso').catch(() => false), 'no vuelve a esconder'); }, '/ocultar') },
  { donde: 'Ventanita · esta web se ve mal', boton: 'Cerrar la ventanita a medias', debe: 'al abrirla otra vez sigue por donde iba, y al irse a otra web se olvida', prueba: web(async (w, m) => {
    await ventanitaDe(m, w); await m.pulsa('#fix'); await m.pulsa('#v-body button:texto(Empezar)'); await m.hasta(async () => (await pasosDe(m)) === 1, 'no empieza'); await abre(m, 'popup.html'); await m.hasta(async () => (await pasosDe(m)) === 1, 'no sigue por donde iba'); await w.ir('/', 'web.otra.localhost'); await m.hasta(async () => !(await m.js(`chrome.storage.session.get('arreglo')`)).arreglo, 'la prueba sigue puesta');
  }, '/ocultar') },
  { donde: 'Ventanita · esta web se ve mal', boton: 'Elegir yo las partes', debe: 'cada interruptor apaga su parte solo en esa web', prueba: web(async (w, m) => {
    await ventanitaDe(m, w); await m.pulsa('#fix'); await m.pulsa('.parts summary'); igual(await m.cuantos('.parts .row'), 3, 'partes');
    await m.pulsa('.parts .row:has([data-part=ocultar])'); await guarda(m, (s) => s.siteOff?.['web.localhost']?.join() === 'ocultar', 'esconder'); await m.pulsa('.parts .row:has([data-part=ventanas])'); await guarda(m, (s) => s.popupAllow.includes('web.localhost'), 'ventanas'); await m.pulsa('.parts .row:has([data-part=rastreadores])'); await guarda(m, (s) => s.siteOff['web.localhost'].join() === 'ocultar,rastreadores', 'rastreadores');
    await m.hasta(async () => (await propias(m)).some((r) => r.condition.initiatorDomains?.includes('web.localhost')), 'Chrome no los deja pasar'); await m.hasta(() => m.hay('#stale'), 'no dice que hay que recargar'); await m.pulsa('#back'); await m.hasta(async () => (await m.texto('#fix')) === 'Partes apagadas aquí: 3', 'no lo cuenta'); await m.pulsa('#fix'); await m.pulsa('.parts .row:has([data-part=ocultar])'); await guarda(m, (s) => s.siteOff['web.localhost'].join() === 'rastreadores', 'no vuelve');
  }, '/ocultar') },
  { donde: 'Ventanita · qué se ha bloqueado aquí', boton: 'Clic en el anillo', debe: 'pide permiso para recargar y dice las webs, qué son y cuántas veces; «Permitir aquí» la deja pasar solo ahí y se deshace', en: conOpciones({ ajustes: { userFilters: '||anuncios.localhost^\n||imagenes.localhost^$image' } }), prueba: web(async (w, m) => {
    await ventanitaDe(m, w); await m.pulsa('#who'); await espera(200); cierto(!(await m.llamo('chrome.reload')), 'recarga sin avisar: se perdería lo que estés escribiendo'); await m.pulsa('#v-body button:texto(Recargar y mirar)'); cierto(await m.llamo('chrome.reload'), 'no recarga'); await w.ir('/ocultar'); await m.hasta(async () => (await m.cuantos('.who-row')) === 2, 'no salen las dos: ' + await m.texto('#v-body')); const x = await m.texto('.who-row:has([title="anuncios.localhost"])'); cierto(/anuncios\.localhost Uno de tus filtros · 1/.test(x), 'dice: ' + x);
    await m.pulsa('.who-row:has([title="anuncios.localhost"]) button'); await guarda(m, (s) => s.userFilters.endsWith('@@||anuncios.localhost^$domain=web.localhost'), 'no se apunta'); await espera(500); await w.ir('/ocultar'); igual(await w.js('window.anuncio'), 1, 'sigue bloqueada'); await w.ir('/ocultar', 'web.otra.localhost'); igual(await w.js('window.anuncio'), undefined, 'también se permite en otra web');
    await m.pulsa('.who-row:has([title="anuncios.localhost"]) button'); await guarda(m, (s) => !s.userFilters.includes('@@'), 'no se deshace'); await m.pulsa('#back'); cierto(await m.hay('#site'), 'no vuelve');
  }, '/ocultar') },
  { donde: 'Ventanita · qué se ha bloqueado aquí', boton: 'Si Chrome no lo cuenta', debe: 'el anillo no se puede pulsar', async prueba(m) { await m.p.pide('Page.addScriptToEvaluateOnNewDocument', { source: `if (window.chrome?.declarativeNetRequest) Object.defineProperty(chrome.declarativeNetRequest, 'onRuleMatchedDebug', { value: undefined });` }); await abre(m, 'popup.html'); await espera(200); cierto(await m.js(`document.querySelector('#who').disabled && document.querySelector('#who-go').hasAttribute('hidden')`), 'se ofrece'); } },
];

// ---------- patrocinios de YouTube, con un servicio y un YouTube de mentira en este PC ----------
/** Medio minuto de silencio que Chrome trata como un vídeo. */
const SILENCIO = (() => { const n = 8000 * 30, b = Buffer.alloc(44 + n, 128); b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40); return b; })();
/** Como YouTube: «&t=» lleva el vídeo a ese segundo antes de empezar. pon(t) lo cambia por otro sin cambiar de página. */
const YOUTUBE = `<!doctype html><title>vídeo</title><div id="movie_player"><video muted style="width:300px;height:200px"></video></div><script>
  const v = document.querySelector('video'); let n = 0;
  function pon(t) { v.src = '/silencio.wav?' + ++n; v.onloadedmetadata = () => { if (t) v.currentTime = t; v.play(); }; }
  pon(parseInt(new URLSearchParams(location.search).get('t')) || 0);</script>`;
/** Lo que contesta el servicio: los trozos de ese vídeo, después de fallar las veces que se diga. */
const sponsor = { video: '', trozo: [5, 15], fallos: 0, n: 0 };
/** Abre un vídeo en la dirección de YouTube de verdad, pero contestando esta prueba a todo: no sale nada del PC. */
async function conVideo(w, m, { t = 4, enciende = true, trozo = [5, 15], fallos = 0 } = {}) {
  Object.assign(sponsor, { video: 'video' + String(++sponsor.n).padStart(6, '0'), trozo, fallos }); // uno nuevo cada vez: lo ya preguntado se guarda
  const contesta = (e) => {
    if (e.sessionId !== w.p.s || e.method !== 'Fetch.requestPaused') return;
    const { requestId, request: q } = e.params, audio = q.url.includes('/silencio.wav');
    const a = +(/bytes=(\d+)/.exec(q.headers.Range || q.headers.range || '') || [])[1] || 0;
    const cab = audio ? { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${a}-${SILENCIO.length - 1}/${SILENCIO.length}` } : { 'content-type': 'text/html; charset=utf-8' };
    w.p.pide('Fetch.fulfillRequest', { requestId, responseCode: audio ? 206 : 200, responseHeaders: Object.entries(cab).map(([name, value]) => ({ name, value })), body: (audio ? SILENCIO.subarray(a) : Buffer.from(YOUTUBE)).toString('base64') }).catch(() => {});
  };
  w.p.nav.oyentes.add(contesta); w.quita = () => w.p.nav.oyentes.delete(contesta);
  await w.p.pide('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await fondo(m, `chrome.scripting.executeScript = __qaDeVerdad.mete; turboblock.sponsor.service.url = 'http://127.0.0.1:${w.puerto}/patrocinios'; 1`);
  if (enciende) await patrocinios(m, true);
  await w.p.ir(`https://www.youtube.com/watch?v=${sponsor.video}&t=${t}s`);
  await m.hasta(async () => (await ahora(w)) > t, 'el vídeo no anda');
}
/** Enciende o apaga la opción y espera a que Chrome tenga (o no) el guion. */
async function patrocinios(m, si) { await fondo(m, `turboblock.saveSettings({ sponsor: ${si} })`); await m.hasta(async () => (await guiones(m)).includes('sponsor') === si, 'el guion no cambia', 8000); }
const ahora = (w) => w.js(`document.querySelector('video').currentTime`);
const preguntas = () => llegado.filter((x) => x.includes('/patrocinios'));
/** Lo salta: pasa al final del trozo (segundo 15) sin pasarse. */
async function salta(w, m, que = 'no lo salta') { await m.hasta(async () => (await ahora(w)) >= 15, que, 7000); cierto((await ahora(w)) < 18, 'se pasa de largo: ' + await ahora(w)); await w.avisa(/^Patrocinio saltado/); }
/** No lo salta: al cabo de un rato sigue dentro del trozo. */
async function seVe(w, desde, hasta = 14) { await espera(1800); const t = await ahora(w); cierto(t >= desde && t < hasta, `va por ${t}`); }
const PATROCINIOS = [
  { boton: 'Patrocinio', debe: 'lo salta, lo dice y no le cuenta al servicio qué vídeo es', prueba: web(async (w, m) => {
    await conVideo(w, m); await salta(w, m); const q = preguntas(); igual(q.length, 1, 'preguntas'); cierto(/\/api\/skipSegments\/[0-9a-f]{4}\?categories=/.test(q[0]) && !q[0].includes(sponsor.video), 'pregunta: ' + q[0]);
  }, '') },
  { boton: 'Patrocinio saltado: Volver', debe: 'vuelve a donde estaba y ya no lo salta', prueba: web(async (w, m) => { await conVideo(w, m); await w.avisa(/^Patrocinio saltado/); await w.boton('back'); await m.hasta(async () => (await ahora(w)) < 9, 'no vuelve'); await seVe(w, 5); }, '') },
  { boton: 'Patrocinio saltado: Volver, cuando ya ha empezado otro vídeo', debe: 'no mueve el vídeo nuevo, y por ese también ha preguntado', prueba: web(async (w, m) => {
    await conVideo(w, m); await w.avisa(/^Patrocinio saltado/); await w.js(`history.pushState(0, '', '/watch?v=siguiente01'); pon(20)`); await m.hasta(() => preguntas().length === 2, 'no pregunta por el nuevo'); await w.boton('back'); await espera(600); const t = await ahora(w); cierto(t >= 20, 'lo lleva al segundo ' + t);
  }, '') },
  { boton: 'Ir a propósito a ese trozo', debe: 'se puede ver', prueba: web(async (w, m) => { await conVideo(w, m, { t: 18 }); await espera(1000); await w.js(`v.currentTime = 8`); await seVe(w, 8); }, '') },
  { boton: 'Ir a propósito antes de que conteste el servicio', debe: 'también se respeta cuando llega la respuesta', prueba: web(async (w, m) => { await conVideo(w, m, { t: 18, fallos: 1 }); await espera(1000); await w.js(`v.currentTime = 8`); await m.hasta(() => preguntas().length === 2, 'no vuelve a preguntar', 6000); await seVe(w, 8); }, '') },
  { boton: 'Abrir ya dentro del trozo (&t=)', debe: 'lo salta igual, y «Volver» te deja donde estabas', prueba: web(async (w, m) => { await conVideo(w, m, { t: 8 }); await salta(w, m); await w.boton('back'); await m.hasta(async () => (await ahora(w)) < 12, 'no vuelve'); await seVe(w, 8); }, '') },
  { boton: 'El servicio falla a la primera', debe: 'vuelve a preguntar y lo salta aunque ya estuviera dentro', prueba: web(async (w, m) => { await conVideo(w, m, { fallos: 1 }); await salta(w, m, 'no lo salta al llegar la respuesta'); igual(preguntas().length, 2, 'preguntas'); }, '') },
  { boton: 'YouTube cambia el vídeo mientras lo mueves', debe: 'aunque no llegue a avisar de que ha parado, el patrocinio se salta', prueba: web(async (w, m) => {
    await conVideo(w, m, { t: 18 }); await espera(1000);
    await w.js(`window.paradas = 0; v.addEventListener('seeked', () => paradas++); v.addEventListener('seeking', () => { v.defaultPlaybackRate = 3; pon(0); }, { once: true }); v.currentTime = 25; 1`);
    await m.hasta(async () => (await ahora(w)) < 10, 'no cambia el vídeo'); igual(await w.js('paradas'), 0, 'la prueba no vale: sí que avisa'); await salta(w, m);
  }, '') },
  { boton: 'Patrocinio hasta el final', debe: 'el vídeo acaba, sin dar vueltas en el último segundo', prueba: web(async (w, m) => { await conVideo(w, m, { trozo: [5, 31] }); await w.avisa(/^Patrocinio saltado/); await m.hasta(async () => await w.js('v.ended'), 'no acaba'); }, '') },
  { boton: 'Encender con el vídeo ya abierto', debe: 'funciona sin recargar la página', prueba: web(async (w, m) => { await conVideo(w, m, { enciende: false }); await w.js('window.misma = 1'); await patrocinios(m, true); await salta(w, m); igual(await w.js('window.misma'), 1, 'se ha recargado'); }, '') },
  { boton: 'Apagar con el vídeo ya abierto', debe: 'deja de saltar sin recargar la página', prueba: web(async (w, m) => { await conVideo(w, m, { t: 18 }); await patrocinios(m, false); await espera(1500); /* primero se quitan todos los guiones y luego se avisa a las pestañas */ await w.js('pon(7)'); await m.hasta(async () => (await ahora(w)) < 10, 'no cambia el vídeo'); await seVe(w, 7); await patrocinios(m, true); await salta(w, m, 'al volver a encenderlo no salta'); }, '') },
  { boton: 'Apagado (como viene)', debe: 'no pregunta a nadie ni salta nada', prueba: web(async (w, m) => { await conVideo(w, m, { enciende: false, t: 6 }); await seVe(w, 6); igual(preguntas().length, 0, 'preguntas'); }, '') },
].map((c) => ({ donde: 'En la web · patrocinios de YouTube', ...c }));

// ---------- cuando llegan listas nuevas (la extensión se recarga sola) ----------
/** Chrome solo deja recargar una extensión sin tienda con el modo de desarrollador puesto, como la tiene quien la usa. */
async function desarrollador(m) {
  const p = await m.fuente.nav.pagina({});
  await p.ir('chrome://extensions'); await espera(500); await p.js(`new Promise((ok) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, ok))`); await p.cerrar();
}
/** Llegan listas nuevas. Con alguna página de TurboBLOCK abierta la recarga espera. */
async function listasNuevas(m) { await desarrollador(m); return fondo(m, programa('nueva') + ' turboblock.runUpdate(true).then((r) => r.pending)'); }
const cierraOpciones = async (m) => { await m.p.ir('about:blank').catch(() => {}); await espera(2800); };
const RECARGA = [
  { donde: 'Listas nuevas', boton: 'Texto del pie de la ventanita', debe: 'mientras, dice que se ponen al cerrar; después de recargarse vuelve a decir de cuándo son', en: ventanita(), async prueba(m) {
    igual(await listasNuevas(m), true, 'quedan por poner'); await m.hasta(async () => (await m.texto('#lists')) === 'Hay listas nuevas: se ponen al cerrar TurboBLOCK', 'dice: ' + await m.texto('#lists')); await cierraOpciones(m);
    const p = await m.fuente.nav.pagina({ ancho: 380, alto: 600 }); await p.ir(m.fuente.url + 'popup.html'); await espera(1200); const x = await p.js(`document.querySelector('#lists').textContent`); await p.cerrar(); cierto(/^Listas al día/.test(x), 'dice: ' + x);
  } },
  { donde: 'Listas nuevas', boton: 'Lo que estabas escribiendo en Mis filtros', debe: 'las opciones no se cierran solas', en: opciones('filtros'), async prueba(m) {
    await m.escribe('#filters', '||a-medio-escribir.com^'); await listasNuevas(m); await espera(2500); igual(await m.valor('#filters'), '||a-medio-escribir.com^', 'texto'); await m.pulsa('#undo-filters');
  } },
  { donde: 'Listas nuevas', boton: 'Ponerlas ahora', debe: 'se recarga, y lo que estabas escribiendo sigue sin aplicar', en: opciones('filtros'), async prueba(m) {
    await m.escribe('#filters', '||a-medio-escribir.com^'); await listasNuevas(m); await m.pulsa('#nav a[href="#listas"]'); await m.hasta(() => m.hay('#pending'), 'no lo ofrece'); await m.pulsa('#pending-go'); await espera(3000);
    const p = await m.fuente.nav.pagina({}); await p.ir(m.fuente.url + 'options.html#filtros'); await espera(900); const x = await p.js(`[document.querySelector('#filters').value, document.querySelector('#dirty').hidden, document.querySelector('#pending').hidden]`); await p.js(`document.querySelector('#undo-filters').click()`); await espera(200); await p.cerrar(); igual(x, ['||a-medio-escribir.com^', false, true], 'al volver');
  } },
  { donde: 'Listas nuevas', boton: 'Enlaces en las pestañas que ya estaban abiertas', debe: 'se siguen abriendo', en: conOpciones(), prueba: web(async (w, m) => {
    await w.pulsa('#otra'); cierto(await w.seQueda('/enlace'), 'ni siquiera antes'); for (const x of await w.abiertas('/enlace')) await w.p.nav.pide('Target.closeTarget', { targetId: x.targetId });
    await listasNuevas(m); await cierraOpciones(m); await fondo(m, '1'); await w.pulsa('#otra'); cierto(await w.seQueda('/enlace'), 'el mismo enlace se cierra' + (await w.avisoVentana() ? '' : ' y ni avisa')); await w.pulsa('#pagar'); cierto(await w.seQueda('/pagar'), 'el pago se cierra');
  }) },
  // Chrome borra las alarmas al cambiar de versión: aquí se quitan a mano antes de recargar.
  { donde: 'Listas nuevas', boton: 'Una pausa de 1 hora y la copia automática', debe: 'la web sigue volviendo sola a su hora, y la copia se hace', en: conOpciones(), prueba: web(async (w, m) => {
    await fondo(m, `turboblock.saveSettings({ allow: ['web.localhost'], allowUntil: { 'web.localhost': Date.now() + 3600e3 } })`); await listasNuevas(m); await fondo(m, `chrome.alarms.clearAll()`); await cierraOpciones(m);
    const puestas = () => fondo(m, `chrome.alarms.getAll().then((l) => l.map((a) => a.name).filter((n) => n === 'resume' || n === 'copy').sort().join())`).catch(() => ''); await m.hasta(async () => (await puestas()) === 'copy,resume', 'no vuelve a poner: ' + await puestas(), 15000);
  }) },
];

await correr('turboblock', [
  { en: extension('turboblock-ventanita', ventanita()), casos: VENTANITA },
  ...OPCIONES.map((g) => ({ en: extension('turboblock-opciones', opciones(g.grupo)), casos: g.casos })),
  { en: extension('turboblock-opciones', bloqueada(MALA)), casos: BLOQUEADA },
  { en: extension('turboblock-opciones', conOpciones()), casos: [...ELEGIR, ...VENTANAS, ...DENTRO, ...MENUS, ...EN_LA_WEB, ...PATROCINIOS] },
  { en: extension('turboblock-opciones', conOpciones()), casos: RECARGA },
]);
srv?.close(); srv?.closeAllConnections();
