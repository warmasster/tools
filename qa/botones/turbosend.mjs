// TurboSEND botón a botón: la ventana y la página web del otro lado, con el Go de verdad detrás.
// Cada caso crea su propio chat: lo que hace uno no lo nota otro. Van de uno en uno porque el
// programa avisa a todas las ventanas abiertas a la vez.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

// ---------- archivos de muestra ----------
const cosas = mkdtempSync(join(tmpdir(), 'turboqa-botones-send-'));
process.on('exit', () => { try { rmSync(cosas, { recursive: true, force: true }); } catch {} });
const crea = (ruta, datos) => { const f = join(cosas, ruta); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, datos); return f; };
const PDF = crea('informe final ñ.pdf', randomBytes(90_000));
const FOTOS = join(cosas, 'Fotos de Ibiza');
crea('Fotos de Ibiza/uno.jpg', randomBytes(40_000)); crea('Fotos de Ibiza/dos.jpg', randomBytes(50_000)); crea('Fotos de Ibiza/sub/tres.jpg', randomBytes(60_000)); crea('Fotos de Ibiza/notas.txt', '');
const VACIA = join(cosas, 'Carpeta vacía'); mkdirSync(VACIA);
const FOTO_A = crea('A/foto.jpg', randomBytes(60_000)), FOTO_B = crea('B/foto.jpg', randomBytes(60_000));
const huella = (b) => createHash('sha256').update(b).digest('hex');
const leeTodo = (dir, base = dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? leeTodo(join(dir, e.name), base) : [join(dir, e.name).slice(base.length + 1).replaceAll('\\', '/')])) : []);

// Lo que «elige» el cuadro de Windows de mentira. Tiene que estar puesto antes de cargar la base.
process.env.TURBOQA_ARCHIVO = PDF;
process.env.TURBOQA_CARPETA = FOTOS;
const { correr, ventana, cierto, igual, espera, Mano } = await import('./_base.mjs');
const { INTERFACES } = await import('../herramientas.mjs');

// ---------- dentro de cada página ----------
// Apunta con qué datos se llama a Go, deja contestar otra cosa (__trampa), retocar lo que contesta
// (__retoca) y retocar el estado que llega cada medio segundo (__estado). «Guardar en…» escribe en
// una carpeta privada de Chrome.
const DENTRO = `(() => {
  const real = window.fetch.bind(window);
  window.__cuerpos = []; window.__trampa = {}; window.__retoca = {}; window.__estado = null;
  window.fetch = async (u, o) => {
    const m = /__go\\/(\\w+)/.exec(String(u));
    if (!m) return window.__red ? window.__red(String(u), o, real) : real(u, o);
    const a = JSON.parse((o && o.body) || '[]');
    window.__cuerpos.push([m[1], ...a]);
    if (window.__trampa[m[1]]) return Response.json(await window.__trampa[m[1]](...a));
    const r = await real(u, o);
    if (!window.__retoca[m[1]] && !(m[1] === 'GetState' && window.__estado)) return r;
    const d = await r.json();
    if (d.ok) d.ok = (await (window.__retoca[m[1]] || window.__estado)(d.ok, ...a)) || d.ok;
    return Response.json(d);
  };
  const ES = window.EventSource;
  window.EventSource = class extends ES {
    set onmessage(f) { window.__llega = (nombre, ...datos) => f({ data: JSON.stringify({ nombre, datos }) }); super.onmessage = (m) => { const d = JSON.parse(m.data); if (d.nombre === 'state' && window.__estado) d.datos[0] = window.__estado(d.datos[0]) || d.datos[0]; f({ data: JSON.stringify(d) }); }; }
  };
  let rt; // si la página no pide las rutas de lo que se suelta, soltar no hace nada
  Object.defineProperty(window, 'runtime', { configurable: true, get: () => rt, set(v) { rt = v; v.OnFileDrop = () => { window.__pideRutas = true; }; } });
  const guarda = (k) => { try { return sessionStorage.getItem(k); } catch { return null; } };
  if (guarda('__sinapi')) window.__red = async (u, o, f) => { if (guarda('__sinapi')) throw new TypeError('Failed to fetch'); return f(u, o); };
  if (guarda('__directo')) window.__red = async (u, o, f) => { // como si el puerto estuviera abierto en el router
    const r = await f(u, o); if (!r.ok || !/\\/api\\/r\\/[^/]+(\\/poll.*|\\/join)?$/.test(u)) return r;
    const d = await r.json(); d.direct = guarda('__directo'); for (const e of d.events || []) if (e.name === 'hello') e.data.direct = d.direct;
    return Response.json(d);
  };
  const priv = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('guardado', { create: true });
  window.showDirectoryPicker = async () => { window.__qa.anota('elegir carpeta'); if (window.__noElige) throw new DOMException('', 'AbortError'); return priv(); };
  window.showSaveFilePicker = async (x) => { window.__qa.anota('guardar como'); if (window.__noElige) throw new DOMException('', 'AbortError'); return (await priv()).getFileHandle(x.suggestedName, { create: true }); };
  window.__guardado = async () => {
    const out = {};
    const anda = async (d, pre) => { for await (const [n, h] of d.entries()) { if (h.kind === 'directory') await anda(h, pre + n + '/'); else { const b = await (await h.getFile()).arrayBuffer(); out[pre + n] = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join(''); } } };
    await anda(await priv(), ''); return out;
  };
})();`;
INTERFACES.find((x) => x.id === 'turbosend').antes = DENTRO;

// ---------- el PC de quien envía, desde fuera de la ventana ----------
const raiz = (p) => p.fuente.srv.url;
async function go(p, metodo, ...a) {
  const r = await (await fetch(raiz(p) + '__go/' + metodo, { method: 'POST', body: JSON.stringify(a) })).json();
  if ('error' in r) throw new Error(`${metodo}: ${r.error}`);
  return r.ok;
}
const recibidos = (p, ...x) => join(p.fuente.srv.base, 'Recibidos', ...x);
const llamado = (p, m) => p.js(`window.__cuerpos.filter((x) => x[0] === ${JSON.stringify(m)}).map((x) => x.slice(1))`);
const trampa = (p, m, f = '() => ({ ok: null })') => p.js(`window.__trampa[${JSON.stringify(m)}] = ${f}; 0`);
/** Lo que Go cuenta a la ventana. */
const avisa = (p, evento, ...datos) => p.js(`window.__llega(${JSON.stringify(evento)}, ...${JSON.stringify(datos)}); 0`);
/** Una foto de un color, de verdad. */
function png(w, h, rgb) { const n = (x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x >>> 0); return b; }, t = (k, d) => { const c = Buffer.concat([Buffer.from(k), d]); return Buffer.concat([n(d.length), c, n(crc32(c))]); }; const fila = Buffer.concat([Buffer.from([0]), ...Array(w).fill(Buffer.from(rgb))]); return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), t('IHDR', Buffer.concat([n(w), n(h), Buffer.from([8, 2, 0, 0, 0])])), t('IDAT', deflateSync(Buffer.concat(Array(h).fill(fila)))), t('IEND', Buffer.alloc(0))]); }
/** Ctrl+V con esos archivos copiados (el portapapeles del PC no se toca). */
const pega = (p, ...l) => p.js(`(() => { const d = new DataTransfer(); for (const [n, t, b] of ${JSON.stringify(l.map(([n, t, b]) => [n, t, b.toString('base64')]))}) d.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { type: t })); return document.querySelector('#text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
const pegaTexto = (p, t) => p.js(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(t)}); d.items.add(new File(['x'], 'image.png', { type: 'image/png' })); return document.querySelector('#text').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
/** El color del centro de una imagen de la página: rojo, verde o azul (lo que más tenga). */
const color = (p, sel) => p.js(`(async () => { const i = document.querySelector(${JSON.stringify(sel)}); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 1, 1); const [r, g, b] = x.getImageData(0, 0, 1, 1).data; return r > g && r > b ? 'rojo' : g > b ? 'verde' : 'azul'; })()`);
const aviso = (p, t) => p.hasta(() => p.hay(`.toast:texto(${t})`), `no avisa «${t}»`);
let nChat = 0;
const unico = (n) => `${n} ${++nChat}`;
/** Un chat nuevo con su nombre. */
async function chat(p, nombre = 'Prueba') { const id = await go(p, 'NewRoom'); await go(p, 'RenameRoom', id, unico(nombre)); return id; }
async function abre(p, id) {
  await p.hasta(() => p.hay(`[data-room="${id}"]`), 'el chat no sale en la lista');
  await p.pulsa(`[data-room="${id}"]`);
  await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${id}' && !document.querySelector('#room').hidden`, 'no se abre el chat');
  await espera(80);
}
const nuevo = async (p, n) => { const id = await chat(p, n); await abre(p, id); return id; };
const sala = (p, id) => go(p, 'GetRoom', id);
const textos = async (p, id) => (await sala(p, id)).messages.filter((m) => m.kind === 'text').map((m) => m.text);
/** Deja la pantalla de inicio (la que sale sin chats). */
async function aInicio(p) { await nuevo(p, 'Se borra'); await p.pulsa('#r-menu'); await p.pulsa('[data-rm="delete"]'); await p.pulsa('[data-rm="delete"]'); await p.hasta(`!document.querySelector('#welcome').hidden`, 'no vuelve al inicio'); await p.olvida(); }

/** Alguien al otro lado, hablando con el programa como lo hace la página web. */
class Invitado {
  static n = 0;
  constructor(p, room, nombre = 'Luis') { Object.assign(this, { p, room, nombre, mid: randomBytes(24).toString('hex'), ip: `10.9.${Math.floor(++Invitado.n / 250)}.${Invitado.n % 250}` }); }
  async pide(ruta, o = {}) {
    this.base ??= `http://127.0.0.1:${(await go(this.p, 'GetState')).port}`;
    return fetch(`${this.base}/api/r/${this.room}${ruta}`, { ...o, headers: { 'X-Member': this.mid, 'Cf-Connecting-Ip': this.ip, ...(o.headers || {}) } });
  }
  async json(ruta, o) { const r = await this.pide(ruta, o), d = await r.json().catch(() => null); if (!r.ok) throw new Error(d?.error || 'HTTP ' + r.status); return d; }
  async entra() { const d = await this.json('/join', { method: 'POST', body: JSON.stringify({ mid: this.mid, name: this.nombre }) }); this.pid = d.me.pid; return this; }
  /** Como tener la página abierta un rato. */
  conecta() { return this.json('/poll?since=-1'); }
  escribe(text) { return this.json('/msg', { method: 'POST', body: JSON.stringify({ mid: this.mid, text }) }); }
  async ofrece(files) { this.files = files; return (await this.json('/offer', { method: 'POST', body: JSON.stringify({ mid: this.mid, files: files.map((f) => ({ rel: f.rel, size: f.datos.length })) }) })).bundle; }
  async trozo(b, i, off) { const d = this.files[i].datos.subarray(off, off + (16 << 20)); return this.pide(`/in/${b}/${i}?off=${off}`, { method: 'PUT', body: d, headers: { 'X-CRC32': crc32(d).toString(16) } }); }
  async sube(b) { for (let i = 0; i < this.files.length; i++) for (let o = 0; o < this.files[i].datos.length; o += 16 << 20) { const r = await this.trozo(b, i, o); if (r.status !== 204) throw new Error('subida: ' + (await r.text())); } }
}
const invitado = (p, room, n) => new Invitado(p, room, n).entra();
const tarjeta = (b) => `[data-in="${b}"]`;

// ---------- la página web ----------
/** Abre el chat en el navegador de alguien que ya había entrado (o de alguien nuevo, sin «yo»). */
async function web(p, room, yo, { host = '127.0.0.1' } = {}) {
  const st = await go(p, 'GetState');
  const u = `http://${host}:${st.port}/r/${room}`;
  if (yo) { await p.p.ir(`http://${host}:${st.port}/`); await p.js(`localStorage.setItem('env:mid:${room}', '${yo.mid}')`); }
  await p.p.ir(u);
  if (yo) await p.hasta(`!document.querySelector('#text').disabled`, 'no entra en el chat');
  await espera(150);
  p.n0 = 0; await p.olvida();
}
/** Una segunda pantalla a la vez (la web del otro lado mientras se mira la ventana, o al revés). */
async function otra(p, hace) {
  const q = await p.fuente.nav.pagina({ aislada: true, ancho: 1100, alto: 760, inicio: p.p.inicio });
  const m = new Mano(q); m.fuente = p.fuente;
  try { return await hace(m); } finally { await q.cerrar(); }
}
/** Lo elegido en «Archivos» o «Carpeta» (el cuadro de Windows no se abre nunca). */
async function elegidos(p, sel, rutas) {
  const { result } = await p.p.pide('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(sel)})` });
  await p.p.pide('DOM.setFileInputFiles', { objectId: result.objectId, files: rutas });
}
/** Las descargas del navegador, a una carpeta de usar y tirar. */
async function descargas(p) {
  const dir = mkdtempSync(join(cosas, 'bajado-'));
  await p.fuente.nav.pide('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, ...(p.p.ctx ? { browserContextId: p.p.ctx } : {}), eventsEnabled: false });
  return { dir, llega: async (n, ms = 8000) => { for (const t = Date.now(); Date.now() - t < ms; await espera(60)) if (existsSync(join(dir, n))) { await espera(80); return readFileSync(join(dir, n)); } throw new Error(`no se descarga «${n}» (hay: ${readdirSync(dir).join(', ') || 'nada'})`); } };
}
/** Corta la conexión de la página, o la devuelve. La consulta que estaba esperando se suelta con un «escribiendo…». */
async function sinRed(p, off, room) {
  await p.js(`(() => {
    if (!window.__cortes) { window.__cortes = 1; const s = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (x) { if (window.__corta) { setTimeout(() => this.onerror(), 5); return; } s.call(this, x); }; window.__red = async (u, o, f) => { if (window.__corta) throw new TypeError('Failed to fetch'); return f(u, o); }; }
    window.__corta = ${!!off};
  })()`);
  if (off) await go(p, 'Typing', room);
}
/** Bajar despacio (en megas por segundo), para que dé tiempo a pulsar; sin número, normal. */
async function lenta(p, baja) { await p.p.pide('Network.enable'); await p.p.pide('Network.emulateNetworkConditions', { offline: false, latency: 5, downloadThroughput: baja ? baja * 1048576 : -1, uploadThroughput: -1 }); }
const deprisa = (p, n = 25) => p.js(`(() => { const s = window.setTimeout; window.setTimeout = (f, ms, ...a) => s(f, (ms || 0) / ${n}, ...a); })()`);
/** Envía rutas del PC al chat y devuelve el envío. */
async function envia(p, room, ...rutas) {
  const antes = Object.keys((await sala(p, room)).out);
  await go(p, 'SendByPath', room, rutas.join('\n'));
  let b; await p.hasta(async () => (b = Object.keys((await sala(p, room)).out).find((x) => !antes.includes(x))), 'no aparece el envío');
  await espera(250); // que la tarjeta se pinte donde esté abierta
  return b;
}
/** Lo que hay dentro de un ZIP sin comprimir. */
function deZip(b) { const o = {}; for (let i = 0; b.readUInt32LE(i) === 0x04034b50;) { const n = b.readUInt16LE(i + 26), nom = b.toString('utf8', i + 30, i + 30 + n); let f = i + 30 + n; const ini = f; while (b.readUInt32LE(f) !== 0x08074b50 || b.readUInt32LE(f + 8) !== f - ini) f++; o[nom] = b.subarray(ini, f); i = f + 16; } return o; }

const casos = [], enWeb = [];
const v = (donde, boton, debe, prueba, mas = {}) => casos.push({ donde, boton, debe, prueba, ...mas });
const w = (donde, boton, debe, prueba, mas = {}) => enWeb.push({ donde: 'Web · ' + donde, boton, debe, prueba, ...mas });

const ajustes = async (p) => { await p.pulsa('#wb-settings'); await p.hasta(() => p.hay('#settings .modal-card'), 'no se abren los ajustes'); };
/** Lo que poca gente toca va plegado en «Más opciones». */
const desplegado = (p) => p.js(`document.querySelector('#s-port').checkVisibility({ contentVisibilityAuto: true })`);
const masAjustes = async (p) => { await ajustes(p); await p.pulsa('#s-mas>summary'); await p.hasta(() => desplegado(p), 'no se despliega'); };
async function conAjustes(p, cambios, hace) { const s = (await go(p, 'GetState')).settings; await go(p, 'SaveSettings', { ...s, ...cambios }); await espera(650); try { return await hace(s); } finally { await go(p, 'SaveSettings', s); await espera(650); } }
/** Pasa archivos por encima sin soltarlos. */
async function arrastraEncima(p, sel, rutas = [PDF]) { const c = await p.punto(sel), data = { items: [], files: rutas, dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver']) { await p.p.pide('Input.dispatchDragEvent', { type, x: c.x, y: c.y, data }); await espera(40); } return { c, data }; }

// ===================================================================== barra de arriba
v('Barra de arriba', 'Minimizar', 'minimiza la ventana', async (p) => { await p.pulsa('#wb-min'); cierto(await p.llamo('ventana.WindowMinimise'), 'no minimiza'); });
v('Barra de arriba', 'Maximizar', 'maximiza la ventana', async (p) => { await p.pulsa('#wb-max'); cierto(await p.llamo('ventana.WindowToggleMaximise'), 'no maximiza'); });
v('Barra de arriba', 'Cerrar', 'la primera vez pregunta si se queda junto al reloj o se cierra del todo', async (p) => {
  await trampa(p, 'CloseAs'); const pregunta = async () => { await p.pulsa('#wb-close'); cierto(await p.hay('#closem:texto(junto al reloj)'), 'no pregunta'); cierto(!(await p.llamo('ventana.Quit')), 'cierra sin preguntar'); };
  await pregunta(); await p.pulsa('#c-tray'); igual(await llamado(p, 'CloseAs'), [['tray']], 'quedarse'); cierto(!(await p.hay('#closem')), 'la pregunta se queda puesta');
  await pregunta(); await p.pulsa('#c-quit'); igual((await llamado(p, 'CloseAs')).at(-1), ['quit'], 'cerrar del todo');
  for (const f of [() => p.pulsa('#closem [data-close]'), () => p.tecla('Escape'), () => p.p.clic(12, 300)]) { await pregunta(); await f(); await espera(60); cierto(!(await p.hay('#closem')), 'no se puede dejar para luego'); } igual((await llamado(p, 'CloseAs')).length, 2, 'veces que se ha hecho algo');
});
v('Barra de arriba', 'Cerrar', 'cuando ya se ha elegido, lo hace sin preguntar', async (p) => { for (const onClose of ['quit', 'tray']) await conAjustes(p, { onClose }, async () => { await p.olvida(); await p.pulsa('#wb-close'); cierto(await p.llamo('ventana.Quit'), 'no cierra con ' + onClose); cierto(!(await p.hay('#closem')), 'vuelve a preguntar'); }); });
v('Barra de arriba', 'Cerrar con Alt+F4', 'también pregunta la primera vez', async (p) => { await avisa(p, 'closing'); await p.hasta(() => p.hay('#closem'), 'no pregunta'); });
v('Junto al reloj', 'Nuevo chat', 'desde el icono se crea y se abre', async (p) => { const n = (await go(p, 'GetState')).rooms.length; await avisa(p, 'newroom'); await p.hasta(() => p.hay('.empty-room'), 'no se abre'); igual((await go(p, 'GetState')).rooms.length, n + 1, 'chats'); });
v('Junto al reloj', 'Aviso de Windows', 'si ya ha avisado Windows, la ventana no suena otra vez', async (p) => conAjustes(p, { sounds: true }, async () => {
  const id = await chat(p, 'Avisa'); await p.js(`window.__dings = 0; window.AudioContext = class { constructor() { window.__dings++; throw 0; } }; 0`);
  await avisa(p, 'notify', { room: id, kind: 'msg', text: 'Luis: hola', win: true }); await espera(200); igual(await p.js('window.__dings'), 0, 'con aviso de Windows'); await avisa(p, 'notify', { room: id, kind: 'msg', text: 'Luis: hola', win: false }); await p.hasta('window.__dings === 1', 'sin él tampoco suena');
}));
v('Barra de arriba', 'Doble clic en la barra', 'maximiza; sobre un botón no', async (p) => {
  await p.doble('.titlebar .brand'); cierto(await p.llamo('ventana.WindowToggleMaximise'), 'no maximiza');
  await p.olvida(); await p.doble('#wb-act'); cierto(!(await p.llamo('ventana.WindowToggleMaximise')), 'maximiza al pulsar dos veces un botón');
});
v('Barra de arriba', 'Actividad y conexión', 'esconde el panel y lo vuelve a enseñar', async (p) => {
  cierto(await p.hay('#act'), 'no sale con la ventana ancha');
  await p.pulsa('#wb-act'); cierto(!(await p.hay('#act')), 'no se esconde');
  await p.pulsa('#wb-act'); cierto(await p.hay('#act'), 'no vuelve');
});
v('Barra de arriba', 'Actividad y conexión', 'con la ventana estrecha empieza escondido y el botón lo saca', async (p) => {
  await p.p.pide('Emulation.setDeviceMetricsOverride', { width: 960, height: 640, deviceScaleFactor: 1, mobile: false }); await p.p.ir(raiz(p)); await lista(p); cierto(!(await p.hay('#act')), 'sale y deja el chat sin sitio'); await p.pulsa('#wb-act'); cierto(await p.hay('#act'), 'no sale'); cierto(await p.hay('#text'), 'tapa el chat');
});
v('Barra de arriba', 'Actividad y conexión', 'sigue como lo dejaste al volver a abrir', async (p) => {
  await p.pulsa('#wb-act'); await p.p.ir(raiz(p)); await lista(p); cierto(!(await p.hay('#act')), 'vuelve a salir el panel que habías escondido');
});
v('Barra de arriba', 'Ajustes', 'se abre con lo que hay guardado', async (p) => {
  const s = (await go(p, 'GetState')).settings;
  await ajustes(p); igual([await p.valor('#s-name'), await p.valor('#s-port'), await p.valor('#s-conns'), await p.texto('#s-recv'), await p.valor('#s-tunnel')], [s.hostName, String(s.port), String(s.connections), s.recvDir, s.tunnel], 'ajustes');
});
v('Barra de arriba', 'Estado de la conexión', 'dice lo que hay: Cloudflare listo, puerto abierto y red local', async (p) => {
  await p.js(`window.__estado = (s) => { s.tunnel = { ...s.tunnel, status: 'online', url: 'https://a-b.trycloudflare.com' }; s.direct = { ...s.direct, status: 'ok' }; s.lan = 'http://192.168.1.5:47831'; }; 0`);
  await p.hasta(async () => (await p.texto('#pills')) === 'Cloudflare Listo Directo Puerto abierto Red local Activa' || (await p.texto('#pills')).replace(/\s/g, '') === 'CloudflareListoDirectoPuertoabiertoRedlocalActiva', 'no se actualiza');
});
v('Barra de arriba', 'Estado de la conexión', 'si has apagado el directo, sale «Apagado» y no como un fallo', async (p) => {
  await go(p, 'RetryDirect'); // en esta prueba UPnP está apagado en Ajustes
  await p.hasta(async () => (await go(p, 'GetState')).direct.message === 'Apagado en Ajustes.', 'sigue buscando', 15000);
  await espera(700); cierto(/Directo\s*Apagado/.test(await p.texto('#pills')), 'sale: ' + (await p.texto('#pills')));
}, { plazo: 25000 });

// ===================================================================== lista de chats
v('Lista de chats', 'Un chat', 'se abre: su nombre arriba, sus mensajes y listo para escribir', async (p) => {
  const id = await chat(p, 'Boda'); await go(p, 'SendText', id, 'hola a todos'); await abre(p, id);
  igual(await p.texto('#r-name'), (await sala(p, id)).name, 'nombre'); cierto(await p.hay('#msgs .bub:texto(hola a todos)'), 'no sale el mensaje');
  igual(await p.js('document.activeElement.id'), 'text', 'dónde se escribe'); igual(await p.cuantos('.ritem.on'), 1, 'marcados');
});
v('Lista de chats', 'Un chat', 'si se pulsan dos seguidos se queda el último, aunque el primero tarde más en cargar', async (p) => {
  const a = await chat(p, 'Grande'), b = await chat(p, 'Pequeño');
  await go(p, 'SendText', a, 'soy el grande'); await go(p, 'SendText', b, 'soy el pequeño');
  await p.hasta(() => p.hay(`[data-room="${b}"]`)); await espera(600);
  await p.js(`window.__retoca.GetRoom = async (r, id) => { if (id === '${a}') await new Promise((ok) => setTimeout(ok, 500)); }; 0`);
  await p.pulsa(`[data-room="${a}"]`); await p.pulsa(`[data-room="${b}"]`); await espera(900);
  const marcado = await p.js(`document.querySelector('.ritem.on').dataset.room`), arriba = await p.texto('#r-name');
  await p.escribe('#text', 'esto va al que veo'); await p.tecla('Enter'); await espera(200);
  igual({ marcado: marcado === b, arriba: arriba.startsWith('Pequeño'), va: (await textos(p, b)).includes('esto va al que veo') }, { marcado: true, arriba: true, va: true }, 'chat abierto');
});
v('Lista de chats', 'Un chat', 'lo que estabas escribiendo se queda en su chat', async (p) => {
  const a = await chat(p, 'Uno'), b = await chat(p, 'Otro'); await abre(p, a);
  await p.escribe('#text', 'esto es para Uno'); await abre(p, b);
  igual(await p.valor('#text'), '', 'lo escrito en el otro chat');
  await abre(p, a); igual(await p.valor('#text'), 'esto es para Uno', 'lo escrito al volver');
});
v('Lista de chats', 'Un chat sin leer', 'enseña cuántos hay, y al abrirlo se quitan', async (p) => {
  const id = await chat(p, 'Con avisos'), otro = await chat(p, 'Otro'); await abre(p, otro);
  const l = await invitado(p, id); await l.escribe('uno'); await l.escribe('dos');
  await p.hasta(() => p.hay(`[data-room="${id}"] .badge:texto(2)`), 'no sale el número'); await p.hasta(`document.title.startsWith('(2)')`, 'no sale en el título');
  await abre(p, id); await p.hasta(async () => !(await p.hay(`[data-room="${id}"] .badge`)), 'el número no se va'); igual((await sala(p, id)).unread, 0, 'sin leer');
});
v('Lista de chats', 'Un chat sin leer', 'abrirlo no le cambia la hora ni lo mueve de sitio', async (p) => {
  const id = await chat(p, 'De antes'), l = await invitado(p, id); await l.escribe('de hace rato');
  const otro = await nuevo(p, 'El de ahora'); await go(p, 'SendText', otro, 'el último de todos'); await espera(700);
  const orden = async () => (await go(p, 'GetState')).rooms.map((r) => r.id).filter((x) => x === id || x === otro), hora = (await sala(p, id)).updated;
  igual(await orden(), [otro, id], 'orden antes'); await abre(p, id); await espera(300);
  igual({ hora: (await sala(p, id)).updated === hora, orden: await orden() }, { hora: true, orden: [otro, id] }, 'después de leerlo');
});
v('Lista de chats', 'Archivos esperando', 'el chat enseña cuántos hay por aceptar', async (p) => {
  const id = await chat(p, 'Esperan'), l = await invitado(p, id); await l.ofrece([{ rel: 'a.txt', datos: Buffer.from('a') }]);
  await p.hasta(() => p.hay(`[data-room="${id}"] .badge.pend`), 'no sale'); const b = Object.keys((await sala(p, id)).in)[0];
  await go(p, 'RejectBundle', id, b); await p.hasta(async () => !(await p.hay(`[data-room="${id}"] .badge.pend`)), 'no se quita al rechazarlo');
});
v('Lista de chats', 'Aviso de otro chat', 'pulsar el aviso lleva a ese chat', async (p) => {
  const id = await chat(p, 'El que avisa'); await nuevo(p, 'El abierto'); const l = await invitado(p, id, 'Marta'); await l.escribe('ven aquí');
  await aviso(p, 'Marta: ven aquí'); await p.pulsa('.toast.click:texto(ven aquí)'); await p.hasta(`document.querySelector('.ritem.on').dataset.room === '${id}'`, 'no va al chat');
});
v('Buscar chats', 'Buscar', 'deja solo los que coinciden, por nombre o por el último mensaje, y al borrar vuelven todos', async (p) => {
  const id = await chat(p, 'Zanahoria'), id2 = await chat(p, 'Otra cosa'); await go(p, 'SendText', id2, 'lo de la berenjena'); await espera(700);
  const todos = await p.cuantos('.ritem');
  await p.escribe('#q', 'ZANAHO'); igual(await p.js(`[...document.querySelectorAll('.ritem')].map((x) => x.dataset.room)`), [id], 'por nombre');
  await p.hasta(() => p.hay('.ritem .ri-name mark:texto(Zanaho)'), 'no señala lo encontrado');
  await p.escribe('#q', 'berenjena'); igual(await p.js(`[...document.querySelectorAll('.ritem')].map((x) => x.dataset.room)`), [id2], 'por mensaje');
  await p.escribe('#q', ''); igual(await p.cuantos('.ritem'), todos, 'al borrar');
});
v('Buscar chats', 'Buscar', 'sin resultados lo dice, y lo escrito no se ejecuta', async (p) => {
  await p.escribe('#q', '<img src=x onerror=window.__malo=1> no'); await p.hasta(async () => (await p.texto('#rooms')).includes('Nada coincide con «<img src=x'), 'no lo dice'); cierto(!(await p.js('window.__malo')), 'se ejecuta');
});
v('Buscar chats', 'Buscar', 'encuentra «Canción» escribiendo «cancion»', async (p) => {
  const id = await chat(p, 'Canción de cuna'); await espera(700); await p.escribe('#q', 'cancion'); cierto(await p.hay(`[data-room="${id}"]`), 'no la encuentra');
});
v('Buscar chats', 'Buscar', 'encuentra un mensaje aunque no sea el último', async (p) => {
  const id = await chat(p, 'Con historia'); await go(p, 'SendText', id, 'la clave es pistacho'); await go(p, 'SendText', id, 'vale'); await espera(700);
  await p.escribe('#q', 'pistacho'); await p.hasta(() => p.hay(`[data-room="${id}"] .hit:texto(la clave es pistacho)`), 'no lo encuentra o no enseña dónde'); igual(await p.texto(`[data-room="${id}"] mark`), 'pistacho', 'lo señalado');
});
v('Buscar chats', 'Un resultado', 'al pulsarlo lleva a ese mensaje, aunque quede muy arriba', async (p) => {
  const id = await chat(p, 'Muy largo'); await go(p, 'SendText', id, 'el código del portal es 4471'); for (let i = 0; i < 60; i++) await go(p, 'SendText', id, 'relleno ' + i); await espera(700);
  await p.escribe('#q', 'CODIGO del portal'); await p.hasta(() => p.hay(`[data-room="${id}"] .hit`)); await p.pulsa(`[data-room="${id}"]`);
  await p.hasta(`(() => { const b = [...document.querySelectorAll('#msgs .tx')].find((x) => x.innerText.includes('4471')); if (!b) return false; const r = b.getBoundingClientRect(); return r.top > 100 && r.bottom < innerHeight - 60; })()`, 'no se ve el mensaje'); cierto(await p.hay('#msgs .row.flash'), 'no lo señala');
});
// un chat de 520 mensajes: en la ventana solo están puestos los últimos
const LARGO = 520, puestos = (p) => p.js(`[...document.querySelectorAll('#msgs .tx')].map((x) => x.innerText)`);
async function largo(p, n) { const id = await chat(p, n); await go(p, 'SendText', id, 'el código del portal es 4471'); for (let i = 1; i < LARGO; i++) await go(p, 'SendText', id, 'línea ' + i); await espera(700); return id; }
v('Conversación', 'Un chat muy largo', 'se abre por el final y al subir van saliendo los de antes, sin perder el sitio, hasta el primero', async (p) => {
  const id = await largo(p, 'Larguísimo'); await abre(p, id); let l = await puestos(p);
  igual([l.length, l.at(-1)], [200, 'línea 519'], 'al abrir'); cierto(await p.js(`(() => { const b = document.querySelector('#msgs'); return b.scrollHeight - b.scrollTop - b.clientHeight < 4; })()`), 'no está abajo del todo');
  for (let i = 0; i < 6 && l[0] !== 'el código del portal es 4471'; i++) {
    const antes = l[0], salto = await p.js(`(async () => { const b = document.querySelector('#msgs'), a = b.querySelector('.tx'); b.scrollTop = 300; const y = a.getBoundingClientRect().top; await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60))); return Math.abs(a.getBoundingClientRect().top - y); })()`);
    cierto(salto < 2, `lo que se lee se mueve ${salto} px`); l = await puestos(p); cierto(l[0] !== antes, 'no salen más');
  }
  igual(l, ['el código del portal es 4471', ...Array.from({ length: LARGO - 1 }, (_, i) => 'línea ' + (i + 1))], 'los mensajes, en orden'); igual(await p.cuantos('#msgs .day'), 1, 'separadores de día');
});
v('Conversación', 'Un chat muy largo', 'la tecla Inicio lleva al primero de una vez, y escribiendo no', async (p) => {
  const id = await largo(p, 'Inicio'); await abre(p, id); const arriba = () => p.js(`document.querySelector('#msgs').scrollTop`);
  await p.js(`document.querySelector('#text').focus(); 0`); await p.tecla('Home'); await espera(200); igual((await puestos(p)).length, 200, 'escribiendo'); cierto((await arriba()) > 1000, 'escribiendo se ha ido arriba');
  await p.js(`document.activeElement.blur(); 0`); await p.tecla('Home'); await p.hasta(async () => (await puestos(p))[0] === 'el código del portal es 4471', 'no llega al primero'); igual(await arriba(), 0, 'sitio'); igual((await puestos(p)).length, LARGO, 'mensajes');
});
v('Conversación', 'Un chat muy largo', 'leyendo arriba, lo que llega no te mueve ni se pierde; al volver abajo está', async (p) => {
  const id = await largo(p, 'Leyendo'); await abre(p, id); await p.js(`document.querySelector('#msgs').scrollTop = 2000; 0`); await espera(100);
  const y = () => p.js(`[...document.querySelectorAll('#msgs .tx')].find((x) => x.innerText === 'línea 400').getBoundingClientRect().top`), y0 = await y();
  const luis = await invitado(p, id, 'Luis'); await luis.escribe('¿sigues ahí?'); await p.hasta(async () => (await puestos(p)).at(-1).includes('¿sigues ahí?'), 'no llega'); cierto(Math.abs((await y()) - y0) < 2, 'se mueve lo que se leía');
  await p.js(`{ const b = document.querySelector('#msgs'); b.scrollTop = b.scrollHeight; } 0`); await go(p, 'SendText', id, 'sí'); await p.hasta(async () => (await puestos(p)).at(-1) === 'sí', 'no sale'); cierto(await p.js(`(() => { const b = document.querySelector('#msgs'); return b.scrollHeight - b.scrollTop - b.clientHeight < 4; })()`), 'no baja solo');
});
v('Buscar chats', 'Un resultado', 'lleva a un mensaje que aún no estaba puesto, y de ahí se puede seguir bajando', async (p) => {
  const id = await largo(p, 'Hondo'); await abre(p, id); await p.escribe('#q', 'codigo del portal'); await p.hasta(() => p.hay(`[data-room="${id}"] .hit`)); await p.pulsa(`[data-room="${id}"]`);
  await p.hasta(`(() => { const b = [...document.querySelectorAll('#msgs .tx')].find((x) => x.innerText.includes('4471')); if (!b) return false; const r = b.getBoundingClientRect(); return r.top > 60 && r.bottom < innerHeight - 60; })()`, 'no se ve el mensaje'); cierto(await p.hay('#msgs .row.flash'), 'no lo señala'); igual((await puestos(p)).length, LARGO, 'mensajes desde ahí');
});
v('Conversación', 'Un mensaje nuevo', 'solo entra animado el que llega, no los que ya había al abrir', async (p) => {
  const id = await chat(p, 'Animado'); for (const t of ['uno', 'dos', 'tres']) await go(p, 'SendText', id, t); await p.hasta(() => p.hay(`[data-room="${id}"]`)); await p.js(`window.__nuevos = []; new MutationObserver((l) => { for (const x of l) for (const n of x.addedNodes) if (n.classList?.contains('nuevo')) window.__nuevos.push(n.innerText); }).observe(document.querySelector('#msgs'), { childList: true }); 0`);
  await abre(p, id); await p.hasta(async () => (await puestos(p)).length === 3); igual(await p.js('window.__nuevos.length'), 0, 'al abrir'); await go(p, 'SendText', id, 'cuatro'); await p.hasta(async () => (await puestos(p)).length === 4); igual(await p.js('window.__nuevos.length'), 1, 'al llegar uno');
});
v('Buscar chats', 'Buscar', 'encuentra un archivo por su nombre, enviado o recibido', async (p) => {
  const a = await chat(p, 'Manda'), b = await chat(p, 'Recibe'); await envia(p, a, FOTOS); const l = await invitado(p, b); await l.ofrece([{ rel: 'Papeles/Nómina enero.pdf', datos: Buffer.from('x') }]); await espera(700);
  await p.escribe('#q', 'tres.jpg'); await p.hasta(() => p.hay(`[data-room="${a}"] .hit:texto(tres.jpg)`), 'no encuentra el enviado'); await p.escribe('#q', 'nomina'); await p.hasta(() => p.hay(`[data-room="${b}"] .hit:texto(Nómina)`), 'no encuentra el recibido');
});
v('Lista de chats', 'Nuevo chat (+)', 'crea uno vacío, lo abre y se puede escribir ya', async (p) => {
  const n = (await go(p, 'GetState')).rooms.length; await p.pulsa('#new-room'); await p.hasta(() => p.hay('.empty-room'), 'no se abre'); igual((await go(p, 'GetState')).rooms.length, n + 1, 'chats');
  igual(await p.texto('#r-name'), 'Chat nuevo', 'nombre'); igual(await p.js('document.activeElement.id'), 'text', 'dónde se escribe'); cierto((await p.texto('#r-sub')).includes('Nadie ha entrado'), 'no dice que no hay nadie');
});
v('Lista de chats', 'Nuevo chat (+)', 'dos clics seguidos crean un chat, no dos', async (p) => {
  const n = (await go(p, 'GetState')).rooms.length; await p.doble('#new-room'); await espera(400); igual((await go(p, 'GetState')).rooms.length, n + 1, 'chats');
});

v('Lista de chats', 'Con el teclado', 'se llega con el tabulador, se elige con las flechas y se abre con Intro', async (p) => {
  const id = await chat(p, 'Teclado'), otro = await nuevo(p, 'Abierto'); await p.pulsa('#q'); let dentro = false; for (let i = 0; i < 4 && !dentro; i++) { await p.tecla('Tab'); dentro = await p.js(`document.activeElement.id === 'rooms'`); } cierto(dentro, 'el tabulador se salta la lista entera'); igual(await p.js(`document.querySelector('.ritem.cur')?.dataset.room`), otro, 'empieza en');
  await p.tecla('ArrowDown'); igual(await p.js(`document.querySelector('.ritem.cur').dataset.room`), id, 'la flecha lleva a'); await p.tecla('Enter'); await p.hasta(`document.querySelector('.ritem.on').dataset.room === '${id}'`, 'Intro no lo abre'); await p.hasta(`document.activeElement.id === 'text'`, 'no se puede escribir ya');
});
v('Lista de chats', 'Con el teclado', 'desde el buscador, Intro abre el primero que sale; Escape lo vacía', async (p) => {
  const id = await chat(p, 'Zanfoña'); await nuevo(p, 'Otro'); await p.tecla('f', { mods: 2 }); igual(await p.js('document.activeElement.id'), 'q', 'Ctrl+F lleva a'); await p.p.escribir('zanfon'); await p.hasta(async () => (await p.cuantos('.ritem')) === 1); await p.tecla('Enter'); await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${id}'`, 'no lo abre');
  await p.pulsa('#q'); await p.tecla('Escape'); igual(await p.valor('#q'), '', 'lo escrito'); cierto((await p.cuantos('.ritem')) > 1, 'no vuelven los demás');
});
const atajo = (p, key) => p.js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', ctrlKey: true, bubbles: true, cancelable: true }))`); // Chrome se queda estos dos para él; en la ventana del programa llegan
v('Lista de chats', 'Ctrl+N y Ctrl+Tab', 'crea un chat, y salta al siguiente sin leer', async (p) => {
  for (const r of (await go(p, 'GetState')).rooms) await go(p, 'MarkRead', r.id); const id = await chat(p, 'Sin leer'), l = await invitado(p, id); await l.escribe('hola'); const n = (await go(p, 'GetState')).rooms.length;
  await atajo(p, 'n'); await p.hasta(async () => (await go(p, 'GetState')).rooms.length === n + 1, 'Ctrl+N no crea'); await p.hasta(() => p.hay(`[data-room="${id}"] .badge`)); await atajo(p, 'Tab'); await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${id}'`, 'Ctrl+Tab no va al que está sin leer');
  await p.hasta(async () => !(await p.hay('.badge:not(.pend)'))); await atajo(p, 'Tab'); await aviso(p, 'No hay nada más sin leer');
});

// ===================================================================== inicio (sin ningún chat abierto)
v('Inicio', 'Nuevo chat', 'crea un chat y lo abre', async (p) => { await aInicio(p); await p.pulsa('#w-new'); await p.hasta(() => p.hay('#room .empty-room'), 'no se abre'); igual(await p.texto('#r-name'), 'Chat nuevo', 'nombre'); });
v('Inicio', 'Enviar archivos', 'crea un chat con el nombre del archivo y el envío dentro', async (p) => {
  await aInicio(p); await p.pulsa('#w-files'); await p.hasta(() => p.hay('#msgs .bub.file .fc-n:texto(informe final ñ.pdf)'), 'no sale el envío'); igual(await p.texto('#r-name'), 'informe final ñ.pdf', 'nombre del chat'); cierto((await p.texto('#msgs')).includes(PDF), 'no enseña la ruta');
});
v('Inicio', 'Enviar carpeta', 'crea un chat con el nombre de la carpeta y todo lo de dentro', async (p) => {
  await aInicio(p); await p.pulsa('#w-folder'); await p.hasta(() => p.hay('#msgs .bub.file .fc-n:texto(Fotos de Ibiza)'), 'no sale el envío'); igual(await p.texto('#r-name'), 'Fotos de Ibiza', 'nombre del chat'); cierto((await p.texto('#msgs .fc-m')).includes('4 archivos'), 'cuenta: ' + (await p.texto('#msgs .fc-m')));
});
v('Inicio', 'Enviar carpeta', 'una carpeta vacía lo dice y no deja un chat vacío', async (p) => {
  await aInicio(p); const n = (await go(p, 'GetState')).rooms.length; await go(p, 'SendByPath', '', VACIA); await aviso(p, 'no hay archivos que enviar'); await espera(300);
  igual((await go(p, 'GetState')).rooms.length, n, 'chats'); cierto(!(await p.js(`document.querySelector('#welcome').hidden`)), 'abre un chat vacío');
});
v('Inicio', 'Arrastrar archivos', 'el cartel dice que se crea un chat', async (p) => { await aInicio(p); await arrastraEncima(p, '#welcome'); igual(await p.texto('#veil-t'), 'Suelta para crear un chat', 'cartel'); });

// ===================================================================== cabecera del chat
v('Cabecera', 'Nombre (doble clic)', 'se cambia con Intro y sigue al volver a abrir', async (p) => {
  const id = await nuevo(p, 'Viejo'); await p.doble('#r-name'); await p.p.escribir('Cumple de Íñigo 🎂'); await p.tecla('Enter');
  await p.hasta(async () => (await sala(p, id)).name === 'Cumple de Íñigo 🎂', 'no se guarda'); await p.hasta(() => p.hay(`[data-room="${id}"] .ri-name:texto(Cumple de Íñigo)`), 'no cambia en la lista');
  await p.p.ir(raiz(p)); await lista(p); cierto(await p.hay(`[data-room="${id}"] .ri-name:texto(Cumple de Íñigo)`), 'se pierde al volver');
});
v('Cabecera', 'Nombre (doble clic)', 'Escape lo deja como estaba', async (p) => {
  const id = await nuevo(p, 'Quieto'), n = (await sala(p, id)).name; await p.doble('#r-name'); await p.p.escribir('NO'); await p.tecla('Escape'); await p.pulsa('#text'); await espera(200);
  igual([(await sala(p, id)).name, await p.texto('#r-name')], [n, n], 'nombre');
});
v('Cabecera', 'Nombre (doble clic)', 'vacío no lo borra, y pulsar fuera guarda', async (p) => {
  const id = await nuevo(p, 'Lleno'), n = (await sala(p, id)).name;
  await p.doble('#r-name'); await p.tecla('Delete'); await p.tecla('Enter'); await espera(150); igual([(await sala(p, id)).name, await p.texto('#r-name')], [n, n], 'vacío');
  await p.doble('#r-name'); await p.p.escribir('Guardado al salir'); await p.pulsa('#text'); await p.hasta(async () => (await sala(p, id)).name === 'Guardado al salir', 'pulsar fuera no guarda');
});
v('Cabecera', 'Nombre (doble clic)', 'un nombre largo se guarda entero o avisa de que no cabe', async (p) => {
  const id = await nuevo(p, 'Corto'), largo = 'Fotos de la boda de Marta y Luis en Sevilla'; await p.doble('#r-name'); await p.p.escribir(largo); await p.tecla('Enter'); await espera(500);
  cierto((await sala(p, id)).name === largo || (await p.hay('.toast')), `se queda en «${(await sala(p, id)).name}» sin decir nada`);
});
v('Cabecera', 'Inicial del chat', 'si el nombre empieza por un emoji, se ve el emoji', async (p) => {
  const id = await go(p, 'NewRoom'); await go(p, 'RenameRoom', id, '🎉 Fiesta'); await abre(p, id); igual(await p.texto('#r-av'), '🎉', 'inicial');
});
v('Cabecera', 'Quién está', 'dice quién hay y quién está conectado', async (p) => {
  const id = await nuevo(p, 'Gente'); await invitado(p, id, 'Luis'); const m = await invitado(p, id, 'Marta'); await m.conecta();
  await p.hasta(async () => (await p.texto('#r-sub')) === 'Marta está conectado', 'sale: ' + (await p.texto('#r-sub'))); igual(await p.cuantos('#r-members .av'), 2, 'personas');
  await p.pulsa('#r-members'); await p.hasta(() => p.hay('#accm .per:texto(Marta)'), 'al pulsar no sale quién puede entrar');
});

// ===================================================================== invitar
v('Invitar', 'Invitar', 'abre los enlaces; se cierra al repetir, con Escape y pulsando fuera', async (p) => {
  await nuevo(p, 'Invita'); const ver = () => p.hay('#invite');
  await p.pulsa('#r-invite'); await p.hasta(ver, 'no se abre'); igual(await p.cuantos('#inv-links .link'), 3, 'enlaces');
  await p.pulsa('#r-invite'); cierto(!(await ver()), 'no se cierra al repetir'); await p.pulsa('#r-invite'); await p.hasta(ver); await p.tecla('Escape'); cierto(!(await ver()), 'no se cierra con Escape');
  await p.pulsa('#r-invite'); await p.hasta(ver); await p.pulsa('#msgs'); cierto(!(await ver()), 'no se cierra al pulsar fuera');
});
v('Invitar', 'Invitar (chat vacío)', 'el botón del centro abre los mismos enlaces', async (p) => { await nuevo(p, 'Vacío'); await p.pulsa('#er-invite'); await p.hasta(() => p.hay('#invite'), 'no se abre'); });
const conEnlaces = (p, id, mas = '') => p.js(`window.__estado = (s) => { s.tunnel = { ...s.tunnel, status: 'online', mode: 'quick', url: 'https://a-b.trycloudflare.com' }; ${mas} }; window.__retoca.GetRoom = (r) => { r.links = { cloudflare: 'https://a-b.trycloudflare.com/r/${id}', direct: 'http://80.1.2.3:47831/r/${id}', lan: 'http://192.168.1.5:47831/r/${id}' }; }; 0`);
v('Invitar', 'Copiar (cada enlace)', 'copia ese enlace y dice «Copiado»', async (p) => {
  const id = await nuevo(p, 'Copia'); await conEnlaces(p, id); await espera(700); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite'));
  for (const [c, u] of [['direct', 'http://80.1.2.3:47831/r/'], ['cf', 'https://a-b.trycloudflare.com/r/'], ['lan', 'http://192.168.1.5:47831/r/']]) { await p.pulsa(`.link.${c} .copy`); await p.hasta(() => p.hay(`.link.${c} .copy:texto(Copiado)`), 'no dice Copiado'); igual((await llamado(p, 'CopyText')).at(-1), [u + id], c); }
  await espera(1600); igual(await p.texto('.link.lan .copy'), 'Copiar', 'vuelve a decir');
});
v('Invitar', 'Código QR', 'sale el de Cloudflare, cambia al pasar por cada enlace y es siempre oscuro sobre blanco', async (p) => {
  const id = await nuevo(p, 'QR'); await conEnlaces(p, id); await espera(700); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#qr svg'), 'no sale'); cierto((await p.texto('#qr-t')).includes('Cloudflare'), await p.texto('#qr-t'));
  const pinta = () => p.js(`document.querySelector('#qr-img').innerHTML`), uno = await pinta(); await p.encima('.link.direct .url'); await p.hasta(async () => (await p.texto('#qr-t')).includes('Directo') && (await pinta()) !== uno, 'no cambia'); await p.js(`document.querySelector('.link.lan .copy').focus()`); await p.hasta(async () => (await p.texto('#qr-t')).includes('Red local'), 'con el teclado no cambia');
  igual((await llamado(p, 'QR')).map((x) => x[0]), ['https://a-b.trycloudflare.com/r/' + id, 'http://80.1.2.3:47831/r/' + id, 'http://192.168.1.5:47831/r/' + id], 'de qué enlaces'); igual(await p.js(`[...document.querySelectorAll('#qr svg [fill]')].map((x) => x.getAttribute('fill')).sort()`), ['#111', '#fff'], 'colores');
  const c = await p.js(`(() => { const q = document.querySelector('#qr svg').getBoundingClientRect(), i = document.querySelector('#invite').getBoundingClientRect(); return [q.width, q.right <= i.right, i.left >= 0 && i.right <= innerWidth]; })()`); cierto(c[0] >= 180 && c[1] && c[2], 'pequeño o cortado: ' + c);
});
v('Invitar', 'Código QR', 'sin ningún enlace no sale', async (p) => { await nuevo(p, 'Sin QR'); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite')); await espera(200); cierto(!(await p.hay('#qr')), 'sale un código que no lleva a ningún sitio'); });
const conFranja = async (p, n) => { const id = await nuevo(p, n); await conEnlaces(p, id, `for (const r of s.rooms) r.oldLink = r.id === '${id}'`); await p.hasta(() => p.hay('#strip:texto(El enlace de antes ya no vale)'), 'no sale la franja'); return id; };
v('El enlace de antes', 'Copiar el nuevo', 'lo copia y la franja se va', async (p) => { const id = await conFranja(p, 'Franja'); await p.pulsa('#strip [data-strip="copy"]'); await aviso(p, 'Enlace nuevo copiado'); igual([(await llamado(p, 'CopyText')).at(-1), await llamado(p, 'LinkCopied')], [['https://a-b.trycloudflare.com/r/' + id], [[id]]], 'llamadas'); await espera(600); cierto(!(await p.hay('#strip')), 'la franja se queda'); });
v('El enlace de antes', 'Quitar el aviso', 'la X lo quita sin copiar nada; copiar la invitación también', async (p) => { await conFranja(p, 'Franja X'); await p.pulsa('#strip [data-strip="ok"]'); cierto(!(await p.hay('#strip')), 'la franja se queda'); igual(await llamado(p, 'CopyText'), [], 'copiado'); await conFranja(p, 'Franja 2'); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite')); await p.pulsa('#inv-msg'); await p.hasta(async () => !(await p.hay('#strip')), 'sigue después de copiar la invitación'); });
v('Invitar', 'Copiar (cada enlace)', 'lo que no hay sale apagado y dice por qué', async (p) => {
  await nuevo(p, 'Nada'); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite')); igual(await p.js(`[...document.querySelectorAll('.link .copy')].map((b) => b.disabled)`), [true, true, true], 'apagados'); cierto((await p.texto('.link.cf .url')) === 'Túnel desactivado', 'sale: ' + (await p.texto('.link.cf .url')));
});
v('Invitar', 'Copiar invitación', 'copia un mensaje con los enlaces que funcionan desde fuera', async (p) => {
  const id = await nuevo(p, 'Mensaje'); await conEnlaces(p, id); await espera(700); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite')); await p.pulsa('#inv-msg'); await aviso(p, 'Invitación copiada');
  const [t] = (await llamado(p, 'CopyText')).at(-1); cierto(t.includes('http://80.1.2.3:47831/r/' + id) && t.includes('https://a-b.trycloudflare.com/r/' + id), t); cierto(!t.includes('192.168'), 'lleva el de la red local, que fuera no funciona');
});
v('Invitar', 'Copiar invitación', 'sin ningún enlace listo no copia nada y lo dice', async (p) => {
  await nuevo(p, 'Sin enlace'); await p.pulsa('#r-invite'); await p.hasta(() => p.hay('#invite'));
  if (await p.js(`document.querySelector('#inv-msg').disabled`)) return;
  await p.pulsa('#inv-msg'); await espera(200); const c = await llamado(p, 'CopyText'); cierto(!c.length, 'copia una invitación sin ningún enlace y dice «copiada»: ' + JSON.stringify(c[0]));
});
v('Invitar', 'Enlaces', 'si Cloudflare acaba de conectar con la ventanita abierta, el enlace aparece solo', async (p) => {
  const id = await nuevo(p, 'Conecta'); await p.js(`window.__estado = (s) => { s.tunnel = { ...s.tunnel, status: 'starting' }; }; 0`); await espera(700);
  await p.pulsa('#r-invite'); await p.hasta(() => p.hay('.link.cf .url:texto(Conectando con Cloudflare)'), 'no dice que está conectando'); await conEnlaces(p, id); await espera(1500);
  cierto((await p.texto('.link.cf .url')).includes('a-b.trycloudflare.com'), 'sigue diciendo: ' + (await p.texto('.link.cf .url')));
});

// ===================================================================== menú del chat
const menu = async (p) => { await p.pulsa('#r-menu'); cierto(await p.hay('#rmenu'), 'no se abre el menú'); };
v('Menú ⋯', 'Opciones del chat', 'se abre, y se cierra al repetir, con Escape y pulsando fuera', async (p) => {
  await nuevo(p, 'Menú'); await menu(p); await p.pulsa('#r-menu'); cierto(!(await p.hay('#rmenu')), 'no se cierra al repetir'); await menu(p); await p.tecla('Escape'); cierto(!(await p.hay('#rmenu')), 'no se cierra con Escape'); await menu(p); await p.pulsa('#msgs'); cierto(!(await p.hay('#rmenu')), 'no se cierra pulsando fuera');
});
v('Menú ⋯', 'Recibir automáticamente', 'guarda la elección de ese chat y la enseña marcada', async (p) => {
  const id = await nuevo(p, 'Automático'); for (const x of ['on', 'off', '']) { await menu(p); await p.pulsa(`[data-auto="${x}"]`); await p.hasta(async () => (await sala(p, id)).auto === x, 'no se guarda «' + x + '»'); await menu(p); igual(await p.js(`[...document.querySelectorAll('#rmenu .sel')].map((b) => b.dataset.auto)`), [x], 'marcada'); await p.pulsa('#r-menu'); }
});
v('Menú ⋯', 'Siempre en este chat', 'lo que mandan se baja solo, sin preguntar', async (p) => {
  const id = await nuevo(p, 'Solo'); await menu(p); await p.pulsa('[data-auto="on"]'); const l = await invitado(p, id), d = randomBytes(5000), b = await l.ofrece([{ rel: 'solo.bin', datos: d }]);
  igual((await sala(p, id)).in[b].status, 'accepted', 'estado'); await l.sube(b); await p.hasta(() => p.hay(tarjeta(b) + ' .ok:texto(Recibido y verificado)'), 'no llega'); igual(huella(readFileSync((await sala(p, id)).in[b].root)), huella(d), 'contenido');
});
v('Menú ⋯', 'Nunca: preguntar siempre', 'manda sobre la descarga automática de Ajustes', async (p) => conAjustes(p, { autoAccept: true }, async () => {
  const id = await nuevo(p, 'Nunca'); await menu(p); cierto((await p.texto('#auto-def')).includes('sí'), 'no dice cómo está en Ajustes'); await p.pulsa('[data-auto="off"]'); await espera(100); const l = await invitado(p, id), b = await l.ofrece([{ rel: 'x', datos: Buffer.from('x') }]); igual((await sala(p, id)).in[b].status, 'offered', 'estado');
}));
v('Menú ⋯', 'Renombrar chat', 'deja el nombre listo para escribir', async (p) => {
  const id = await nuevo(p, 'Renómbrame'); await menu(p); await p.pulsa('[data-rm="rename"]'); await p.p.escribir('Desde el menú'); await p.tecla('Enter'); await p.hasta(async () => (await sala(p, id)).name === 'Desde el menú', 'no se cambia'); cierto(!(await p.hay('#rmenu')), 'el menú se queda abierto');
});
v('Menú ⋯', 'Abrir carpeta de recibidos', 'abre la carpeta de recepción', async (p) => { await nuevo(p, 'Carpeta'); await menu(p); await p.pulsa('[data-rm="recv"]'); igual(await llamado(p, 'OpenRecvDir'), [[await p.js(`document.querySelector('.ritem.on').dataset.room`)]], 'la de este chat'); cierto(!(await p.hay('#rmenu')), 'el menú se queda abierto'); });
v('Menú ⋯', 'Eliminar chat', 'pide confirmar; cerrar el menú lo olvida', async (p) => {
  const id = await nuevo(p, 'Casi'); await menu(p); await p.pulsa('[data-rm="delete"]'); cierto((await p.texto('[data-rm="delete"]')).startsWith('Pulsa otra vez'), 'no pide confirmar'); cierto(!(await p.llamo('go.DeleteRoom')), 'borra a la primera');
  await p.tecla('Escape'); await menu(p); igual(await p.texto('[data-rm="delete"]'), 'Eliminar chat', 'al volver a abrir'); cierto(await go(p, 'GetRoom', id), 'se ha borrado');
});
v('Menú ⋯', 'Eliminar chat', 'al confirmar se va de la lista, del disco y para quien estaba dentro', async (p) => {
  const id = await nuevo(p, 'Fuera'), l = await invitado(p, id), f = join(p.fuente.srv.base, 'AppData', 'Roaming', 'EnviadorV2', 'rooms', id + '.json'); const b = await envia(p, id, PDF); await l.conecta(); await p.hasta(() => existsSync(f), 'no llega a guardarse');
  await menu(p); await p.pulsa('[data-rm="delete"]'); await p.pulsa('[data-rm="delete"]'); await aviso(p, 'Chat eliminado'); await p.hasta(async () => !(await p.hay(`[data-room="${id}"]`)), 'sigue en la lista'); await espera(1300);
  cierto(!existsSync(f) && !existsSync(f + '.bak'), 'sigue en el disco'); igual((await l.pide('')).status, 404, 'el enlace'); igual((await fetch(`${l.base}/d/${b}/0`)).status, 410, 'lo que se enviaba'); cierto(existsSync(PDF), '¡borra el archivo original!');
});
v('Menú ⋯', 'Eliminar chat', 'si algo se estaba recibiendo, no deja el archivo a medias ocupando disco', async (p) => {
  const id = await nuevo(p, 'A medias'), l = await invitado(p, id), nom = (await sala(p, id)).name, b = await l.ofrece([{ rel: 'grande.iso', datos: Buffer.alloc(20 << 20, 1) }]); await go(p, 'AcceptBundle', id, b); igual((await l.trozo(b, 0, 0)).status, 204, 'primer trozo');
  igual(leeTodo(recibidos(p, nom)), ['grande.iso.turbosend-part'], 'a medias'); await menu(p); await p.pulsa('[data-rm="delete"]'); await p.pulsa('[data-rm="delete"]'); await espera(700); igual(leeTodo(recibidos(p, nom)), [], 'lo que queda en el disco');
});

// ===================================================================== escribir
v('Escribir', 'Intro y botón Enviar', 'manda el mensaje y vacía el campo', async (p) => {
  const id = await nuevo(p, 'Escribe'); await p.escribe('#text', 'con Intro, ñandú 🎉'); await p.tecla('Enter'); await p.hasta(() => p.hay('#msgs .row.me .tx:texto(con Intro, ñandú 🎉)'), 'no sale'); igual(await p.valor('#text'), '', 'campo');
  await p.escribe('#text', 'con el botón'); await p.pulsa('#send'); await p.hasta(async () => (await textos(p, id)).length === 2, 'no se manda'); igual(await textos(p, id), ['con Intro, ñandú 🎉', 'con el botón'], 'mensajes');
});
v('Escribir', 'Mayús + Intro', 'salta de línea sin mandar', async (p) => {
  const id = await nuevo(p, 'Líneas'); await p.escribe('#text', 'uno'); await p.tecla('Enter', { mods: 8 }); await p.p.escribir('dos'); igual(await textos(p, id), [], 'mandado antes de tiempo'); await p.tecla('Enter'); await p.hasta(async () => (await textos(p, id)).length === 1); igual(await textos(p, id), ['uno\ndos'], 'mensaje');
});
v('Escribir', 'Intro', 'vacío o con espacios no manda nada; dos veces seguidas manda uno', async (p) => {
  const id = await nuevo(p, 'Vacíos'); await p.pulsa('#text'); await p.tecla('Enter'); await p.escribe('#text', '   '); await p.tecla('Enter'); await p.pulsa('#send'); await p.escribe('#text', 'solo uno'); await p.tecla('Enter'); await p.tecla('Enter'); await espera(200); igual(await textos(p, id), ['solo uno'], 'mensajes');
});
v('Escribir', 'Mensaje con HTML', 'se ve tal cual y no se ejecuta', async (p) => { await nuevo(p, 'Html'); await p.escribe('#text', '<b>x</b><img src=x onerror="window.__malo=1">'); await p.tecla('Enter'); await p.hasta(() => p.hay('#msgs .tx:texto(<b>x</b>)'), 'no sale tal cual'); cierto(!(await p.js('window.__malo')), 'se ejecuta'); });
v('Escribir', 'Campo de texto', 'crece con el texto y vuelve a su tamaño al mandar', async (p) => {
  await nuevo(p, 'Crece'); const alto = () => p.js(`document.querySelector('#text').offsetHeight`), a = await alto(); await p.escribe('#text', 'a\nb\nc\nd\ne'); cierto((await alto()) > a + 40, 'no crece'); await p.tecla('Enter'); await espera(80); igual(await alto(), a, 'alto después');
});
v('Escribir', 'Escribiendo…', 'el otro lado se entera, y aquí se ve cuando escribe él', async (p) => {
  const id = await nuevo(p, 'Teclea'), l = await invitado(p, id); await p.escribe('#text', 'h'); cierto(await p.llamo('go.Typing'), 'no avisa'); const ev = (await l.conecta()).events[0].data.room; cierto(ev.typing.length === 1, 'no le llega');
  await l.pide('/typing', { method: 'POST', body: JSON.stringify({ mid: l.mid }) }); await p.hasta(() => p.hay('#typing:texto(Luis está escribiendo)'), 'no se ve');
});
v('Conversación', 'Un enlace', 'se abre en el navegador sin mover la ventana', async (p) => {
  await nuevo(p, 'Enlaces'); await p.escribe('#text', 'mira https://ejemplo.es/a?b=1&c=2, está bien'); await p.tecla('Enter'); await p.hasta(() => p.hay('#msgs a')); await p.pulsa('#msgs a'); igual(await llamado(p, 'OpenURL'), [['https://ejemplo.es/a?b=1&c=2']], 'dirección'); cierto((await p.js('location.pathname')) === '/' && !(await p.js('location.hash')), 'se mueve la ventana');
});
v('Conversación', 'Un enlace entre comillas', 'abre la dirección buena', async (p) => {
  await nuevo(p, 'Comillas'); await p.escribe('#text', 'entra en "https://ejemplo.es/a" y ya'); await p.tecla('Enter'); await p.hasta(() => p.hay('#msgs a')); await p.pulsa('#msgs a'); igual(await llamado(p, 'OpenURL'), [['https://ejemplo.es/a']], 'dirección');
});
v('Conversación', 'Mensajes nuevos', 'si estás leyendo arriba no te bajan; si estás abajo, sí', async (p) => {
  const id = await chat(p, 'Largo'); for (let i = 0; i < 60; i++) await go(p, 'SendText', id, 'línea ' + i); await abre(p, id); await espera(200); const pos = () => p.js(`(() => { const m = document.querySelector('#msgs'); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight); })()`);
  cierto((await pos()) < 5, 'no empieza abajo'); const l = await invitado(p, id); await l.escribe('uno nuevo'); await p.hasta(() => p.js(`document.querySelector('#msgs').innerText.includes('uno nuevo')`)); await espera(150); cierto((await pos()) < 5, 'no baja');
  await p.js(`document.querySelector('#msgs').scrollTop = 0`); await l.escribe('otro nuevo'); await p.hasta(() => p.js(`document.querySelector('#msgs').innerText.includes('otro nuevo')`)); await espera(150); igual(await p.js(`document.querySelector('#msgs').scrollTop`), 0, 'te mueve mientras lees');
});

// ===================================================================== lo que envías
v('Lo que envías', 'Mostrar', 'enseña ese archivo en su carpeta', async (p) => { const id = await nuevo(p, 'Muestra'), b = await envia(p, id, PDF); await p.pulsa('#msgs [data-act="reveal-out"]'); igual(await llamado(p, 'RevealOut'), [[b]], 'qué enseña'); });
v('Lo que envías', 'Retirar (papelera)', 'pide otra pulsación, y a los 3 segundos se olvida', async (p) => {
  const id = await nuevo(p, 'Retira'), b = await envia(p, id, PDF); await p.pulsa('#msgs [data-act="retire"]'); cierto(await p.hay('#msgs [data-act="retire"]:texto(¿Seguro?)'), 'no pregunta en el botón'); cierto(!(await p.hay('.toast.error')), 'sale un aviso rojo'); await espera(3700); await p.pulsa('#msgs [data-act="retire"]'); await espera(200); igual(await llamado(p, 'DeleteBundle'), [], 'retirado sin confirmar'); cierto(!(await sala(p, id)).out[b].gone, 'se ha retirado');
});
v('Lo que envías', 'Retirar (papelera)', 'al confirmar ya no se puede bajar, y tu archivo sigue en su sitio', async (p) => {
  const id = await nuevo(p, 'Retira ya'), b = await envia(p, id, PDF); await p.pulsa('#msgs [data-act="retire"]'); await p.pulsa('#msgs [data-act="retire"]'); await p.hasta(() => p.hay('#msgs .fc-n:texto(Envío retirado)'), 'no cambia la tarjeta'); igual((await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/d/${b}/0`)).status, 410, 'la descarga'); cierto(existsSync(PDF), '¡borra el archivo!');
});
v('Lo que envías', 'La tarjeta', 'dice quién lo baja y cuenta la descarga', async (p) => {
  const id = await nuevo(p, 'Cuenta'), b = await envia(p, id, PDF), l = await invitado(p, id, 'Marta'); const r = await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/d/${b}/0?m=${l.pid}`); igual(huella(Buffer.from(await r.arrayBuffer())), huella(readFileSync(PDF)), 'contenido');
  await p.hasta(() => p.hay('#msgs .livetx:texto(Marta)'), 'no dice quién'); await p.hasta(() => p.hay('#msgs .fc-m:texto(1 descarga)'), 'no la cuenta'); await p.hasta(() => p.hay('#transfers .tx.done:texto(Marta)'), 'no sale en Actividad');
});

// ===================================================================== lo que te envían
const oferta = async (p, files, n = 'Recibe') => { const id = await nuevo(p, n), l = await invitado(p, id), b = await l.ofrece(files); await p.hasta(() => p.hay(tarjeta(b)), 'no sale la oferta'); return { id, l, b, nombre: (await sala(p, id)).name }; };
v('Lo que te envían', 'Descargar', 'llega entero a su carpeta, marcado como de Internet', async (p) => {
  const datos = randomBytes(18 << 20), { id, l, b, nombre } = await oferta(p, [{ rel: 'vídeo ñ 🎉.mp4', datos }]); cierto(await p.hay(tarjeta(b) + ':texto(Luis quiere enviarte esto)'), 'no dice quién');
  await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted', 'no se acepta'); await l.sube(b); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Recibido y verificado)'), 'no acaba');
  igual(leeTodo(recibidos(p, nombre)), ['vídeo ñ 🎉.mp4'], 'carpeta'); igual(huella(readFileSync(recibidos(p, nombre, 'vídeo ñ 🎉.mp4'))), huella(datos), 'contenido'); cierto(readFileSync(recibidos(p, nombre, 'vídeo ñ 🎉.mp4') + ':Zone.Identifier', 'utf8').includes('ZoneId=3'), 'sin marca');
});
v('Lo que te envían', 'Descargar', 'una carpeta llega con sus subcarpetas y sus archivos vacíos', async (p) => {
  const { id, l, b, nombre } = await oferta(p, [{ rel: 'Viaje/a.txt', datos: Buffer.from('a') }, { rel: 'Viaje/dentro/b.txt', datos: Buffer.from('bb') }, { rel: 'Viaje/vacío.txt', datos: Buffer.alloc(0) }]); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.sube(b); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Recibido)')); igual(leeTodo(recibidos(p, nombre)).sort(), ['Viaje/a.txt', 'Viaje/dentro/b.txt', 'Viaje/vacío.txt'], 'carpeta');
});
v('Lo que te envían', 'Descargar', 'dos envíos con el mismo nombre no se pisan', async (p) => {
  const id = await nuevo(p, 'Repite'), l = await invitado(p, id), nombre = (await sala(p, id)).name; for (const t of ['primero', 'segundo']) { const b = await l.ofrece([{ rel: 'nota.txt', datos: Buffer.from(t) }]); await p.hasta(() => p.hay(tarjeta(b) + ' [data-act="accept"]')); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.sube(b); }
  igual([readFileSync(recibidos(p, nombre, 'nota.txt'), 'utf8'), readFileSync(recibidos(p, nombre, 'nota (2).txt'), 'utf8')], ['primero', 'segundo'], 'contenidos');
});
v('Lo que te envían', 'Rechazar', 'no se guarda nada y quien lo manda se entera', async (p) => {
  const { l, b, nombre } = await oferta(p, [{ rel: 'no.txt', datos: Buffer.from('no') }]); await p.pulsa(tarjeta(b) + ' [data-act="reject"]'); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Lo rechazaste)'), 'no cambia'); igual((await l.trozo(b, 0, 0)).status, 409, 'subir de todas formas'); cierto(!existsSync(recibidos(p, nombre)), 'crea la carpeta'); igual((await l.conecta()).events[0].data.room.in[b].status, 'rejected', 'lo que ve Luis');
});
v('Lo que te envían', 'Rechazar', 'si te equivocas, se puede aceptar después', async (p) => {
  const { b } = await oferta(p, [{ rel: 'si.txt', datos: Buffer.from('si') }]); await p.pulsa(tarjeta(b) + ' [data-act="reject"]'); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Lo rechazaste)')); cierto(!(await p.hay(tarjeta(b) + ' [data-act="accept"]')), 'ofrece aceptarlo aunque Luis no esté');
  const { id, l, b: c } = await oferta(p, [{ rel: 'si.txt', datos: Buffer.from('si') }], 'Me arrepiento'); await l.conecta(); await p.pulsa(tarjeta(c) + ' [data-act="reject"]'); await p.hasta(() => p.hay(tarjeta(c) + ' [data-act="accept"]:texto(Aceptar de todas formas)'), 'no hay vuelta atrás'); await p.pulsa(tarjeta(c) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[c].status === 'accepted', 'no se acepta'); await l.sube(c); await p.hasta(() => p.hay(tarjeta(c) + ':texto(Recibido y verificado)'), 'no llega');
});
v('Lo que te envían', 'Cancelar', 'pide otra pulsación y borra lo que había llegado', async (p) => {
  const { id, l, b, nombre } = await oferta(p, [{ rel: 'grande.iso', datos: Buffer.alloc(20 << 20, 1) }]); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.trozo(b, 0, 0); await p.hasta(() => p.hay(tarjeta(b) + ' [data-r]:texto(80%)'), 'no enseña cuánto lleva');
  await p.pulsa(tarjeta(b) + ' [data-act="cancel-in"]'); cierto(await p.hay(tarjeta(b) + ':texto(¿Seguro?)'), 'no pregunta'); igual((await sala(p, id)).in[b].status, 'transferring', 'cancela a la primera'); await p.pulsa(tarjeta(b) + ' [data-act="cancel-in"]'); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Lo cancelaste)'), 'no se cancela'); igual(leeTodo(recibidos(p, nombre)), [], 'lo que queda'); igual((await l.trozo(b, 0, 16 << 20)).status, 409, 'sigue aceptando trozos');
});
v('Lo que te envían', 'Abrir y Mostrar en carpeta', 'son para ese envío', async (p) => {
  const { id, l, b } = await oferta(p, [{ rel: 'abre.txt', datos: Buffer.from('x') }]); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.sube(b); await p.hasta(() => p.hay(tarjeta(b) + ' [data-act="open-in"]')); await p.pulsa(tarjeta(b) + ' [data-act="open-in"]'); await p.pulsa(tarjeta(b) + ' [data-act="reveal-in"]'); igual([await llamado(p, 'OpenBundle'), await llamado(p, 'RevealBundle')], [[[id, b]], [[id, b]]], 'llamadas');
});
v('Lo que te envían', 'Descargar', 'dos archivos con el mismo nombre en un envío llegan los dos y enteros', async (p) => {
  const A = randomBytes(5000), B = randomBytes(3000), { id, l, b, nombre } = await oferta(p, [{ rel: 'image.jpg', datos: A }, { rel: 'image.jpg', datos: B }]); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.sube(b); await espera(600);
  for (let i = 0; i < 3 && (await sala(p, id)).in[b].status !== 'done'; i++) { const st = await l.json(`/in/${b}`); for (const f of st.files) for (const c of f.missing || []) await l.trozo(b, f.i, c * (16 << 20)); await espera(300); }
  const hay = leeTodo(recibidos(p, nombre)).map((f) => huella(readFileSync(recibidos(p, nombre, f)))).sort(); igual({ dice: (await sala(p, id)).in[b].status, llegan: hay }, { dice: 'done', llegan: [huella(A), huella(B)].sort() }, 'lo recibido');
});
v('Lo que te envían', 'Reintentar', 'si no se pudo guardar, lo vuelve a pedir', async (p) => {
  await p.p.ir(raiz(p)); await lista(p); await abre(p, 'sala1'); await trampa(p, 'AcceptBundle'); await p.pulsa(tarjeta('rec4') + ' button:texto(Reintentar)'); igual(await llamado(p, 'AcceptBundle'), [['sala1', 'rec4']], 'llamada'); await trampa(p, 'AcceptBundle', '() => ({ error: "no hay espacio suficiente en el disco (hacen falta 3 GB)" })'); await p.pulsa(tarjeta('rec4') + ' button:texto(Reintentar)'); await aviso(p, 'no hay espacio suficiente');
});

v('Lo que te envían', 'La tarjeta', 'si quien lo manda cierra la página, lo dice', async (p) => {
  const { id, l, b } = await oferta(p, [{ rel: 'luego.txt', datos: Buffer.from('x') }]); await l.conecta(); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Luis ha cerrado la página. Cuando vuelva tendrá que elegir otra vez el archivo)'), 'no lo dice', 22000);
}, { plazo: 40000 });
v('Lo que te envían', 'Cancelar', 'de una carpeta a medias no deja carpetas vacías', async (p) => {
  const { id, l, b, nombre } = await oferta(p, [{ rel: 'Viaje/dentro/a.bin', datos: Buffer.alloc(20 << 20, 1) }, { rel: 'Viaje/b.txt', datos: Buffer.from('b') }]); await go(p, 'AcceptBundle', id, b); await l.trozo(b, 0, 0); await p.hasta(() => p.hay(tarjeta(b) + ' [data-act="cancel-in"]')); await p.pulsa(tarjeta(b) + ' [data-act="cancel-in"]'); await p.pulsa(tarjeta(b) + ' [data-act="cancel-in"]'); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Lo cancelaste)')); igual(leeTodo(recibidos(p, nombre)), [], 'archivos'); cierto(!existsSync(recibidos(p, nombre, 'Viaje')), 'queda la carpeta «Viaje» vacía');
});
v('Lo que te envían', 'Descargar', 'un nombre con trampa no se sale de la carpeta', async (p) => {
  const { id, l, b, nombre } = await oferta(p, [{ rel: '../../../fuera.txt', datos: Buffer.from('1') }, { rel: 'C:\\Windows\\malo.txt', datos: Buffer.from('2') }, { rel: 'CON.txt', datos: Buffer.from('3') }, { rel: 'raro<>:"|?*. ', datos: Buffer.from('4') }]); await p.pulsa(tarjeta(b) + ' [data-act="accept"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted'); await l.sube(b); await p.hasta(async () => (await sala(p, id)).in[b].status === 'done', 'no acaba'); igual(leeTodo(recibidos(p, nombre)).length, 4, 'archivos en su carpeta'); cierto(!existsSync(join(p.fuente.srv.base, 'fuera.txt')) && !existsSync(recibidos(p, 'fuera.txt')), 'se sale');
});

// ===================================================================== adjuntar
v('Adjuntar', 'Clip', 'abre el menú; se cierra al repetir, con Escape y pulsando fuera', async (p) => {
  await nuevo(p, 'Clip'); await p.pulsa('#att'); igual(await p.js(`[...document.querySelectorAll('#att-menu button')].map((b) => b.innerText.trim())`), ['Archivos', 'Carpeta', 'Por su ruta'], 'opciones'); await p.pulsa('#att'); cierto(!(await p.hay('#att-menu')), 'no se cierra al repetir'); await p.pulsa('#att'); await p.tecla('Escape'); cierto(!(await p.hay('#att-menu')), 'no se cierra con Escape'); await p.pulsa('#att'); await p.pulsa('#msgs'); cierto(!(await p.hay('#att-menu')), 'no se cierra pulsando fuera');
});
v('Adjuntar', 'Archivos', 'lo elegido sale en este chat, desde donde está', async (p) => { const id = await nuevo(p, 'Elige'); await p.pulsa('#att'); await p.pulsa('[data-pick="files"]'); await p.hasta(() => p.hay('#msgs .fc-n:texto(informe final ñ.pdf)'), 'no sale'); igual(Object.values((await sala(p, id)).out)[0].path, PDF, 'ruta'); cierto(!(await p.hay('#att-menu')), 'el menú se queda abierto'); });
v('Adjuntar', 'Carpeta', 'sale en este chat con todo lo de dentro', async (p) => { const id = await nuevo(p, 'Elige carpeta'); await p.pulsa('#att'); await p.pulsa('[data-pick="folder"]'); await p.hasta(() => p.hay('#msgs .fc-n:texto(Fotos de Ibiza)'), 'no sale'); const o = Object.values((await sala(p, id)).out)[0]; igual([o.kind, o.count, o.total], ['multi', 4, 150000], 'envío'); });
const ruta = async (p) => { await p.pulsa('#att'); await p.pulsa('[data-pick="path"]'); cierto(await p.hay('#pathm'), 'no se abre'); igual(await p.js('document.activeElement.id'), 'p-text', 'dónde se escribe'); };
v('Por su ruta', 'Enviar', 'manda lo de esa ruta, con comillas o sin ellas, y cierra', async (p) => {
  const id = await nuevo(p, 'Ruta'); await ruta(p); await p.p.escribir(`"${PDF}"`); await p.pulsa('#p-send'); await p.hasta(() => p.hay('#msgs .fc-n:texto(informe final ñ.pdf)'), 'no sale'); cierto(!(await p.hay('#pathm')), 'no se cierra'); igual((await sala(p, id)).messages.length, 1, 'envíos');
});
v('Por su ruta', 'Intro y Ctrl+Intro', 'Intro salta de línea; Ctrl+Intro manda todas en un mismo envío', async (p) => { const id = await nuevo(p, 'Rutas'); await ruta(p); await p.p.escribir(PDF); await p.tecla('Enter'); await espera(200); cierto(await p.hay('#pathm'), 'Intro manda antes de acabar'); await p.p.escribir(FOTOS); igual(await p.valor('#p-text'), PDF + '\n' + FOTOS, 'lo escrito'); cierto(await p.hay('#pathm:texto(Ctrl+Intro)'), 'no dice cómo se envía'); await p.tecla('Enter', { mods: 2 }); await p.hasta(async () => (await sala(p, id)).messages.length === 1, 'no se manda'); const o = Object.values((await sala(p, id)).out)[0]; igual([o.name, o.count], ['5 archivos', 5], 'envío'); });
v('Por su ruta', 'Enviar', 'si algo no vale lo dice, no cierra y no borra lo escrito', async (p) => {
  const id = await nuevo(p, 'Ruta mala'); await ruta(p); await p.pulsa('#p-send'); await p.hasta(() => p.hay('#p-err:texto(Escribe o pega la ruta)'), 'vacío: no lo dice'); await p.p.escribir('fotos\\playa.jpg'); await p.pulsa('#p-send'); await p.hasta(() => p.hay('#p-err:texto(con la letra del disco)'), 'a medias: no lo dice'); await p.escribe('#p-text', PDF + 'x'); await p.tecla('Enter', { mods: 2 }); await p.hasta(() => p.hay('#p-err:texto(No encuentro esto en tu PC)'), 'no existe: no lo dice'); igual(await p.valor('#p-text'), PDF + 'x', 'lo escrito'); igual((await sala(p, id)).messages.length, 0, 'envíos');
  await p.pulsa('#pathm [data-close]'); await ruta(p); igual([await p.valor('#p-text'), await p.hay('#p-err')], ['', false], 'al volver a abrir');
});
v('Por su ruta', 'Cerrar', 'con la X, con Escape y pulsando fuera, sin mandar nada', async (p) => { const id = await nuevo(p, 'Cierra'); for (const f of [() => p.pulsa('#pathm [data-close]'), () => p.tecla('Escape'), () => p.p.clic(12, 300)]) { await ruta(p); await p.p.escribir(PDF); await f(); await espera(60); cierto(!(await p.hay('#pathm')), 'no se cierra'); } igual((await sala(p, id)).messages.length, 0, 'envíos'); });
v('Por su ruta', 'Enviar', 'dos clics seguidos mandan una vez', async (p) => { const id = await nuevo(p, 'Doble'); await ruta(p); await p.p.escribir(PDF); await p.doble('#p-send'); await espera(500); igual((await sala(p, id)).messages.length, 1, 'envíos'); });

// ===================================================================== pegar
const ROJA = png(300, 200, [200, 30, 30]), VERDE = png(300, 200, [30, 180, 30]), AZUL = png(300, 200, [30, 30, 200]);
v('Pegar (Ctrl+V)', 'Una captura', 'sale encima del campo con su miniatura; Enviar la manda y la quita de ahí', async (p) => {
  const id = await nuevo(p, 'Captura'); cierto(!(await p.hay('#pasted')), 'el hueco sale sin haber pegado nada'); await pega(p, ['image.png', 'image/png', ROJA]); await p.hasta(() => p.hay('#pasted .pitem:texto(Captura)'), 'no sale'); igual(await color(p, '#pasted img'), 'rojo', 'miniatura'); igual((await sala(p, id)).messages.length, 0, 'se envía sola');
  await p.pulsa('#pasted-send'); await p.hasta(async () => (await sala(p, id)).messages.length === 1, 'no se envía'); cierto(!(await p.hay('#pasted')), 'se queda puesta'); const o = Object.values((await sala(p, id)).out)[0]; igual(huella(readFileSync(o.path)), huella(ROJA), 'contenido'); cierto(o.path.startsWith(p.fuente.srv.base) && /Captura .+\.png$/.test(o.name), 'dónde: ' + o.path);
  await p.hasta(() => p.hay('#msgs [data-act="retire"]'), 'no sale en el chat'); await espera(400); await p.pulsa('#msgs [data-act="retire"]'); await p.pulsa('#msgs [data-act="retire"]'); await p.hasta(() => !existsSync(o.path), 'al retirar el envío, la captura se queda guardada');
});
v('Pegar (Ctrl+V)', 'Quitar', 'la X la quita y no se envía ni se queda guardada', async (p) => {
  const id = await nuevo(p, 'Quita'); await pega(p, ['image.png', 'image/png', ROJA]); await p.hasta(() => p.hay('#pasted .pitem')); const dir = join(p.fuente.srv.base, 'AppData', 'Roaming', 'EnviadorV2'), hay = () => leeTodo(dir).filter((f) => /Captura/.test(f)).length, n = hay(); cierto(n > 0, 'no se guarda'); await p.pulsa('#pasted [data-quita]'); cierto(!(await p.hay('#pasted')), 'no se quita'); await p.hasta(() => hay() < n, 'se queda guardada'); await p.tecla('Enter'); await espera(200); igual((await sala(p, id)).messages.length, 0, 'enviados');
});
v('Pegar (Ctrl+V)', 'Intro', 'manda lo pegado y lo escrito, y cada chat guarda lo suyo', async (p) => {
  const a = await chat(p, 'Otro chat'), id = await nuevo(p, 'Con texto'); await pega(p, ['image.png', 'image/png', ROJA]); await p.hasta(() => p.hay('#pasted .pitem')); await abre(p, a); cierto(!(await p.hay('#pasted')), 'sale en el otro chat'); await abre(p, id); await p.hasta(() => p.hay('#pasted .pitem'), 'se pierde al cambiar de chat');
  await p.escribe('#text', 'mira esto'); await p.tecla('Enter'); await p.hasta(async () => (await sala(p, id)).messages.length === 2, 'no van los dos'); igual((await sala(p, a)).messages.length, 0, 'en el otro chat');
});
v('Pegar (Ctrl+V)', 'Archivos del Explorador', 'van por su ruta, sin copiarse', async (p) => {
  const id = await nuevo(p, 'Copiados'); await p.js(`window.__trampa.ClipboardFiles = () => ({ ok: ${JSON.stringify([{ path: PDF, name: 'informe final ñ.pdf', size: 90000, dir: false }, { path: FOTOS, name: 'Fotos de Ibiza', size: 0, dir: true }])} }); 0`); await pega(p, ['informe final ñ.pdf', 'application/pdf', Buffer.from('x')]); await p.hasta(async () => (await p.cuantos('#pasted .pitem')) === 2, 'no salen los dos'); cierto(await p.hay('#pasted .pitem:texto(Carpeta)'), 'no dice que es una carpeta'); igual(await llamado(p, 'SavePasted'), [], 'copiados'); await p.pulsa('#pasted-send'); await p.hasta(async () => (await sala(p, id)).messages.length === 1, 'no se envía'); igual(await llamado(p, 'SendPasted'), [[id, [PDF, FOTOS]]], 'lo que se manda');
});
v('Pegar (Ctrl+V)', 'Texto', 'se pega como siempre, aunque venga con una imagen', async (p) => { await nuevo(p, 'Texto'); igual(await pegaTexto(p, 'hola'), true, 'se deja pegar'); await espera(200); cierto(!(await p.hay('#pasted')), 'sale como archivo'); });
v('Pegar (Ctrl+V)', 'Algo que no se puede', 'lo dice', async (p) => { await nuevo(p, 'No vale'); await pega(p, ['raro.bin', 'application/octet-stream', Buffer.from('x')]); await aviso(p, 'Eso no se puede pegar aquí'); });

// ===================================================================== ver los archivos y las fotos
const MIL = (() => { for (let i = 0; i < 340; i++) crea(`Muchos/${i % 2 ? 'pares' : 'nones'}/archivo ${String(i).padStart(3, '0')}.txt`, 'soy ' + i); return join(cosas, 'Muchos'); })();
v('Ver los archivos', 'Ver los 340 archivos', 'salen por partes, se buscan y se cierra', async (p) => {
  const id = await nuevo(p, 'Lista'); await envia(p, id, MIL); await p.pulsa('#msgs [data-act="files"]:texto(Ver los 340 archivos)'); await p.hasta(() => p.hay('#filesm .fi:texto(archivo 000.txt)'), 'no se abre'); const n = () => p.js(`document.querySelectorAll('#fl .fi').length`); cierto((await n()) < 340, 'los pinta todos de golpe'); cierto(!(await p.hay('#fl-get')), 'ofrece descargar lo que ya es tuyo');
  for (let i = 0; i < 12 && (await n()) < 340; i++) { await p.js(`document.querySelector('#fl').scrollTop = 1e6`); await espera(150); } igual(await n(), 340, 'al llegar abajo'); await p.escribe('#fl-q', 'ARCHIVO 12'); await p.hasta(async () => (await n()) === 10, 'no busca'); await p.escribe('#fl-q', 'nada de nada'); await p.hasta(() => p.hay('#fl:texto(Ningún archivo se llama así)'), 'no dice que no hay'); await p.tecla('Escape'); cierto(!(await p.hay('#filesm')), 'no se cierra');
});
v('Ver los archivos', 'Descargar unos cuantos', 'llegan solo los marcados, y luego se pueden pedir los demás', async (p) => {
  const { id, l, b, nombre } = await oferta(p, ['uno', 'dos', 'tres', 'cuatro'].map((x) => ({ rel: `Papeles/${x}.txt`, datos: Buffer.from(x) }))); await l.conecta(); await p.pulsa(tarjeta(b) + ' [data-act="files"]'); await p.hasta(() => p.hay('#fl .fi:texto(uno.txt)')); cierto(await p.js(`document.querySelector('#fl-get').disabled`), 'deja descargar sin marcar nada');
  await p.pulsa('#fl .fi:texto(uno.txt)'); await p.pulsa('#fl .fi:texto(cuatro.txt)'); igual(await p.texto('#fl-get'), 'Descargar 2 (9 B)', 'botón'); await p.pulsa('#fl-get'); cierto(!(await p.hay('#filesm')), 'no se cierra'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted', 'no se acepta');
  const quiere = (await l.json(`/in/${b}`)).files.map((f) => f.i); igual(quiere, [0, 3], 'lo que se pide'); for (const i of quiere) await l.trozo(b, i, 0); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Recibidos 2 de 4)'), 'no lo dice'); igual(leeTodo(recibidos(p, nombre)).sort(), ['Papeles/cuatro.txt', 'Papeles/uno.txt'], 'carpeta');
  await p.pulsa(tarjeta(b) + ' [data-act="files"]'); await p.hasta(() => p.hay('#fl .fi .ok:texto(✓)'), 'no señala los que ya están'); igual(await p.cuantos('#fl .fi input'), 2, 'los que faltan'); await p.pulsa('#fl-all'); igual(await p.texto('#fl-get'), 'Descargar 2 (7 B)', 'botón'); await p.pulsa('#fl-get'); await p.hasta(async () => (await l.json(`/in/${b}`)).files.length === 2, 'no los pide'); for (const i of (await l.json(`/in/${b}`)).files.map((f) => f.i)) await l.trozo(b, i, 0); await p.hasta(() => p.hay(tarjeta(b) + ':texto(Recibido y verificado)'), 'no acaba'); igual(leeTodo(recibidos(p, nombre)).length, 4, 'al final');
});
v('Ver los archivos', 'Marcar todos', 'marca también los que aún no se han cargado, y se puede quitar alguno', async (p) => {
  const { b } = await oferta(p, Array.from({ length: 300 }, (_, i) => ({ rel: `Lote/${String(i).padStart(3, '0')}.txt`, datos: Buffer.from('12345') }))); await p.pulsa(tarjeta(b) + ' [data-act="files"]'); await p.hasta(() => p.hay('#fl .fi input')); await p.pulsa('#fl-all'); igual(await p.texto('#fl-get'), 'Descargar 300 (1,5 KB)', 'todos'); await p.pulsa('#fl .fi:texto(001.txt)'); igual(await p.texto('#fl-get'), 'Descargar 299 (1,5 KB)', 'menos uno'); await trampa(p, 'AcceptSome'); await p.pulsa('#fl-get'); igual((await llamado(p, 'AcceptSome'))[0][2], '0,2-299', 'lo que se pide');
});
v('Ver los archivos', 'Marcar estos', 'buscando, marca solo los que salen (también los que no se ven aún), y los desmarca', async (p) => {
  const { b } = await oferta(p, Array.from({ length: 1400 }, (_, i) => ({ rel: `Lote/${i % 2 ? 'foto' : 'nota'} ${String(i).padStart(4, '0')}.txt`, datos: Buffer.from('12345') }))); await p.pulsa(tarjeta(b) + ' [data-act="files"]'); await p.hasta(() => p.hay('#fl .fi input')); await p.escribe('#fl-q', 'foto'); await p.hasta(() => p.hay('#fl-all:texto(Marcar estos)'), 'sigue diciendo «todos»'); await p.hasta(async () => !(await p.hay('#fl .fi:texto(nota)')), 'no busca');
  await p.pulsa('#fl-all'); await p.hasta(async () => (await p.texto('#fl-get')) === 'Descargar 700 (3,4 KB)', 'marca otros: ' + (await p.texto('#fl-get'))); await p.pulsa('#fl-all:texto(Desmarcar estos)'); await p.hasta(() => p.js(`document.querySelector('#fl-get').disabled`), 'no los desmarca'); await p.pulsa('#fl-all'); await p.hasta(async () => (await p.texto('#fl-get')).startsWith('Descargar 700')); await p.escribe('#fl-q', ''); await p.hasta(() => p.hay('#fl-all:texto(Marcar todos)'), 'al quitar la búsqueda'); await p.pulsa('#fl .fi:texto(nota 0000)'); await trampa(p, 'AcceptSome'); await p.pulsa('#fl-get'); const r = (await llamado(p, 'AcceptSome'))[0][2]; cierto(r.startsWith('0-1,3,5,') && r.endsWith(',1399'), 'lo que se pide: ' + r.slice(0, 40));
});
const COLORES = (() => { crea('Colores/a rojo.png', ROJA); crea('Colores/b verde.png', VERDE); crea('Colores/c azul.png', AZUL); crea('Colores/d notas.txt', 'x'); return join(cosas, 'Colores'); })();
v('Miniaturas', 'En la tarjeta', 'salen las fotos de lo que envías, y se ven en grande con las flechas', async (p) => {
  const id = await nuevo(p, 'Fotos'); await envia(p, id, COLORES); await p.hasta(async () => (await p.js(`[...document.querySelectorAll('#msgs .foto img')].filter((i) => i.naturalWidth).length`)) === 3, 'no salen las tres'); igual([await color(p, '#msgs .foto:nth-child(1) img'), await color(p, '#msgs .foto:nth-child(3) img')], ['rojo', 'azul'], 'colores');
  await p.pulsa('#msgs .foto', { n: 1 }); await p.hasta(() => p.hay('#zoomm:texto(b verde.png)'), 'no se abre o no dice cuál es'); await p.hasta(`document.querySelector('#z-img').naturalWidth === 300`, 'no se ve entera'); igual(await color(p, '#z-img'), 'verde', 'en grande'); cierto(!(await p.hay('#z-act')), 'ofrece descargar lo tuyo');
  await p.tecla('ArrowRight'); await p.hasta(() => p.hay('#zoomm:texto(c azul.png)'), 'la flecha no pasa'); cierto(!(await p.hay('#z-next')), 'hay siguiente en la última'); await p.pulsa('#z-prev'); await p.pulsa('#z-prev'); await p.hasta(() => p.hay('#zoomm:texto(a rojo.png)'), 'no vuelve'); await p.tecla('Escape'); cierto(!(await p.hay('#zoomm')), 'no se cierra');
});
v('Miniaturas', 'Descargar', 'de lo que te mandan se ven antes de aceptar, y baja solo esa', async (p) => {
  const { id, l, b } = await oferta(p, [{ rel: 'Playa/uno.png', datos: ROJA }, { rel: 'Playa/dos.png', datos: AZUL }]); cierto(!(await p.hay(tarjeta(b) + ' .foto')), 'sale un hueco sin foto');
  for (const [i, d] of [[0, ROJA], [1, AZUL]]) igual((await l.pide(`/in/${b}/mini/${i}`, { method: 'PUT', body: d })).status, 204, 'la manda'); await p.hasta(async () => (await p.js(`[...document.querySelectorAll('${tarjeta(b)} .foto img')].filter((x) => x.naturalWidth).length`)) === 2, 'no salen'); await p.pulsa(tarjeta(b) + ' .foto', { n: 1 }); await p.hasta(() => p.hay('#zoomm:texto(dos.png)')); igual(await color(p, '#z-img'), 'azul', 'en grande'); await p.pulsa('#z-act:texto(Descargar)'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'accepted', 'no la pide'); igual((await l.json(`/in/${b}`)).files.map((f) => f.i), [1], 'lo que se pide');
});
v('Miniaturas', 'Una foto rota', 'se queda con su icono, sin hueco vacío', async (p) => { const id = await nuevo(p, 'Rota'); await envia(p, id, FOTO_A); await p.hasta(async () => !(await p.hay('#msgs .foto')), 'queda el hueco'); cierto(await p.hay('#msgs .fc-n:texto(foto.jpg)'), 'no sale el archivo'); });

// ===================================================================== a quién le ha llegado
v('«2 descargas»', 'Pulsar', 'despliega a quién se le ha enviado, y quién falta', async (p) => {
  const id = await nuevo(p, 'Quiénes'), b = await envia(p, id, PDF), l = await invitado(p, id, 'Marta'); await invitado(p, id, 'Pablo'); const r = await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/d/${b}/0?m=${l.pid}`); await r.arrayBuffer(); await p.hasta(() => p.hay('#msgs [data-act="who"]:texto(1 descarga)'), 'no la cuenta'); cierto(!(await p.hay('.quien')), 'sale sin pedirlo');
  await p.pulsa('#msgs [data-act="who"]'); await p.hasta(() => p.hay('.quien:texto(Marta)'), 'no se despliega'); const t = await p.texto('.quien'); cierto(/Marta.*enviado/i.test(t) && /Pablo.*todavía no/i.test(t), 'dice: ' + t); cierto(!/guardad/i.test(t), 'dice «guardado», y eso no se sabe'); await p.pulsa('#msgs [data-act="who"]'); cierto(!(await p.hay('.quien')), 'no se recoge');
});

// ===================================================================== quién puede entrar
const acceso = async (p, n) => { const id = await nuevo(p, n); await menu(p); await p.pulsa('[data-rm="access"]'); await p.hasta(() => p.hay('#accm'), 'no se abre'); return id; };
v('Quién puede entrar', 'Quitar', 'pregunta, y esa persona se queda fuera al momento', async (p) => {
  const id = await nuevo(p, 'Fuera'), l = await invitado(p, id, 'Luis'), b = await envia(p, id, PDF); await p.pulsa('#r-members'); await p.hasta(() => p.hay('#accm .per:texto(Luis)'), 'no sale'); const espera1 = l.conecta().then((d) => l.pide('/poll?since=' + d.seq)); await espera(200); await p.pulsa('#accm [data-ac="kick"]'); await espera(100); igual((await sala(p, id)).members.length, 1, 'lo quita a la primera'); await p.pulsa('#accm [data-ac="kick"]:texto(¿Seguro?)'); await p.hasta(() => p.hay('#accm .nota:texto(Luis ya no ve el chat)'), 'no lo cuenta'); cierto(!(await p.hay('#accm .per')), 'sigue en la lista');
  const r = await Promise.race([espera1, espera(3000)]); cierto(r, 'su página no se entera'); igual((await l.pide('')).status, 403, 'ver el chat'); igual((await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/d/${b}/0?m=${l.pid}`)).status, 403, 'bajar'); igual((await l.pide('/join', { method: 'POST', body: JSON.stringify({ mid: l.mid, name: 'Luis' }) })).status, 403, 'volver a entrar');
});
v('Quién puede entrar', 'Cambiar el enlace', 'el de antes ya no vale para gente nueva; quien estaba sigue', async (p) => {
  const id = await acceso(p, 'Cambia'), l = await invitado(p, id, 'Luis'); await p.hasta(() => p.hay('#accm .per:texto(Luis)'), 'quien entra no sale solo'); await espera(300); await p.pulsa('#accm [data-ac="link"]'); await p.pulsa('#accm [data-ac="link"]:texto(¿Seguro?)'); await p.hasta(() => p.hay('#accm .nota:texto(Enlace cambiado)'), 'no lo cuenta'); igual((await l.pide('')).status, 200, 'quien estaba'); const n = new Invitado(p, id, 'Nadie'); igual((await n.pide('')).status, 404, 'gente nueva con el de antes');
});
v('Quién puede entrar', 'Poner clave', 'corta no vale; puesta, hay que saberla; y se quita', async (p) => {
  const id = await acceso(p, 'Clave'); await p.pulsa('#accm [data-ac="key"]'); igual(await p.js('document.activeElement.id'), 'ac-key', 'dónde se escribe'); await p.p.escribir('ab'); await p.tecla('Enter'); await p.hasta(() => p.hay('.toast.error'), 'corta: no lo dice'); await p.escribe('#ac-key', 'patata frita'); await p.pulsa('#accm [data-ac="savekey"]'); await p.hasta(() => p.hay('#accm .nota:texto(Clave puesta)'), 'no lo cuenta'); const n = new Invitado(p, id, 'Nadie'); igual((await n.pide('/join', { method: 'POST', body: JSON.stringify({ mid: n.mid, name: 'Nadie' }) })).status, 403, 'entrar sin ella');
  const dir = join(p.fuente.srv.base, 'AppData', 'Roaming', 'EnviadorV2'); await espera(600); cierto(!leeTodo(dir).some((f) => readFileSync(join(dir, f)).includes('patata frita')), 'se guarda en claro'); await p.pulsa('#accm [data-ac="nokey"]'); await p.pulsa('#accm [data-ac="nokey"]'); await p.hasta(() => p.hay('#accm .nota:texto(Ya no pide clave)'), 'no se quita'); await n.entra();
});
v('Quién puede entrar', 'Cerrar el chat', 'con un día no deja entrar a partir de ahí, y se vuelve a abrir desde la franja', async (p) => {
  const id = await acceso(p, 'Cierra'), l = await invitado(p, id, 'Luis'); await p.elige('#ac-end', '7'); await p.hasta(() => p.hay('#accm:texto(Se cierra solo el)'), 'no lo dice'); igual((await l.pide('')).status, 200, 'antes de ese día'); await p.elige('#ac-end', 'd'); await p.hasta(() => p.hay('#ac-day'), 'no deja elegir el día'); await p.pulsa('#accm [data-ac="undo"]'); cierto(!(await p.hay('#ac-day')), 'no se cancela'); await p.pulsa('#accm [data-close]');
  await go(p, 'SetRoomEnd', id, Date.now() + 700); await p.hasta(() => p.hay('#strip:texto(cerr)'), 'cerrado: no sale la franja', 6000); igual((await l.pide('')).status, 404, 'después'); await p.pulsa('#strip [data-strip="reopen"]'); await p.hasta(async () => !(await p.hay('#strip')), 'no se reabre'); igual((await l.pide('')).status, 200, 'al reabrirlo');
});

v('Quién puede entrar', 'Cambiar de chat con algo abierto', 'se cierra: no puede acabar haciéndose en el otro', async (p) => {
  const otro = await chat(p, 'Otro'), id = await acceso(p, 'Uno'); await avisa(p, 'open', otro); await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${otro}'`, 'no cambia de chat'); cierto(!(await p.hay('#accm')), '«Quién puede entrar» se queda abierto');
  await abre(p, id); await menu(p); await p.pulsa('[data-rm="delete"]'); await avisa(p, 'open', otro); await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${otro}'`, 'no vuelve a cambiar'); cierto(!(await p.hay('#rmenu')), 'el menú se queda con «Eliminar chat» a medias');
  await p.pulsa('#att'); await p.pulsa('[data-pick="path"]'); await p.p.escribir(PDF); await avisa(p, 'open', id); await p.hasta(`document.querySelector('.ritem.on')?.dataset.room === '${id}'`); cierto(!(await p.hay('#pathm')), 'la ruta se mandaría a otra persona'); igual((await go(p, 'GetState')).rooms.filter((r) => [id, otro].includes(r.id)).length, 2, 'chats');
});
v('Cabecera', 'Cambiar de chat mientras le cambias el nombre', 'el nombre se queda en el suyo', async (p) => {
  const otro = await chat(p, 'Otro'), id = await nuevo(p, 'Uno'), deOtro = (await sala(p, otro)).name; await menu(p); await p.pulsa('[data-rm="rename"]'); await p.p.escribir('Renombrado'); await avisa(p, 'open', otro); await p.hasta(async () => (await sala(p, id)).name === 'Renombrado', 'no se guarda'); await p.hasta(async () => (await p.texto('#r-name')) === deOtro, 'arriba sale el nombre del otro'); igual((await sala(p, otro)).name, deOtro, 'el otro');
});

// ===================================================================== preparar una carpeta enorme
v('Contando archivos', 'Cancelar', 'dice por cuántos va y se puede parar', async (p) => { await nuevo(p, 'Enorme'); cierto(!(await p.hay('#busy')), 'sale sin motivo'); await avisa(p, 'busy', { on: true, n: 12400 }); await p.hasta(() => p.hay('#busy:texto(Contando archivos: 12.400)'), 'no lo dice'); await trampa(p, 'CancelPrepare'); await p.pulsa('#busy-x'); igual((await llamado(p, 'CancelPrepare')).length, 1, 'llamadas'); await avisa(p, 'busy', { on: false, n: 0 }); await p.hasta(async () => !(await p.hay('#busy')), 'no se va'); });

// ===================================================================== arrastrar
v('Arrastrar', 'Encima de un chat de la lista', 'se ilumina y pone «Enviar a»; el cartel grande no sale', async (p) => {
  const a = await chat(p, 'Luis'), id = await nuevo(p, 'Abierto'); await p.hasta(() => p.hay(`[data-room="${a}"]`)); const { data } = await arrastraEncima(p, `[data-room="${a}"]`); await p.hasta(`document.querySelector('[data-room="${a}"]').classList.contains('aqui')`, 'no se ilumina'); igual(await p.js(`JSON.parse(getComputedStyle(document.querySelector('[data-room="${a}"] .ri-bot'), '::after').content)`), 'Enviar a ' + (await sala(p, a)).name, 'dice'); cierto(!(await p.js(`document.querySelector('#veil').classList.contains('on')`)), 'sale el cartel del chat abierto'); igual((await llamado(p, 'SetDropTarget')).at(-1), [a], 'dónde caería');
  const c = await p.punto('#msgs'); await p.p.pide('Input.dispatchDragEvent', { type: 'dragOver', x: c.x, y: c.y, data }); await p.hasta(`document.querySelector('#veil').classList.contains('on') && !document.querySelector('.ritem.aqui')`, 'al pasar al centro no cambia'); igual((await llamado(p, 'SetDropTarget')).at(-1), [''], 'en el centro'); await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data }); await espera(300); void id;
});
v('Arrastrar', 'Dos veces seguidas', 'lo que se suelta después en el centro no va a la persona de antes', async (p) => {
  const a = await chat(p, 'Luis'); await nuevo(p, 'Abierto'); await p.hasta(() => p.hay(`[data-room="${a}"]`)); const { c, data } = await arrastraEncima(p, `[data-room="${a}"]`); await p.hasta(async () => (await llamado(p, 'SetDropTarget')).at(-1)?.[0] === a, 'no apunta a Luis'); await p.p.pide('Input.dispatchDragEvent', { type: 'drop', x: c.x, y: c.y, data }); await espera(60);
  const n = (await llamado(p, 'SetDropTarget')).length; await arrastraEncima(p, '#msgs'); await p.hasta(async () => (await llamado(p, 'SetDropTarget')).length > n, 'no le dice a Go que ahora es el chat abierto'); igual((await llamado(p, 'SetDropTarget')).at(-1), [''], 'dónde caería'); await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data });
});
v('Arrastrar', 'Encima de +', 'dice que va a un chat nuevo', async (p) => { await nuevo(p, 'Más'); const { data } = await arrastraEncima(p, '#new-room'); await p.hasta(async () => (await llamado(p, 'SetDropTarget')).at(-1)?.[0] === '+', 'no apunta al chat nuevo'); cierto(await p.js(`document.querySelector('#new-room').classList.contains('aqui')`), 'no se ilumina'); await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data }); await p.hasta(`!document.querySelector('.aqui')`, 'se queda iluminado'); });
v('Arrastrar', 'Archivos encima de la ventana', 'el cartel dice a qué chat van, y se quita al salir', async (p) => {
  const id = await nuevo(p, 'Destino'), n = (await sala(p, id)).name; for (const sel of ['#msgs', '#q', '#text', '#act']) { const { data } = await arrastraEncima(p, sel); cierto(await p.js(`document.querySelector('#veil').classList.contains('on')`), 'no sale sobre ' + sel); igual(await p.texto('#veil-t'), `Suelta para enviar a «${n}»`, 'cartel'); await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data }); await p.hasta(`!document.querySelector('#veil').classList.contains('on')`, 'el cartel se queda puesto'); }
});
v('Arrastrar', 'Soltar archivos', 'se quita el cartel, la ventana no se va al archivo y Windows da la ruta', async (p) => {
  await nuevo(p, 'Suelta'); await p.sueltaArchivos('#msgs', [PDF]); cierto(!(await p.js(`document.querySelector('#veil').classList.contains('on')`)), 'el cartel se queda'); igual(await p.js('location.pathname'), '/', 'dirección'); cierto(await p.js(`window.__pideRutas === true`), 'la página no pide las rutas: soltar no haría nada');
});
v('Arrastrar', 'Soltar con el chat redibujándose', 'el cartel no se queda puesto', async (p) => {
  const id = await nuevo(p, 'Redibuja'); await go(p, 'SendText', id, 'uno'); await espera(300); const { data } = await arrastraEncima(p, '#msgs .bub'); await p.js(`document.querySelector('#msgs').firstElementChild.remove()`); await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data }); await p.hasta(`!document.querySelector('#veil').classList.contains('on')`, 'el cartel se queda puesto');
});
v('Arrastrar', 'Soltar algo sin archivo detrás (de una web o un correo)', 'explica qué hacer y no manda nada', async (p) => { const id = await nuevo(p, 'Sin archivo'); await fetch(raiz(p) + '__emite/wails:file-drop', { method: 'POST', body: JSON.stringify([10, 10, []]) }); await aviso(p, 'Eso no está guardado en una carpeta del PC'); igual((await sala(p, id)).messages.length, 0, 'envíos'); });
v('Arrastrar', 'Texto', 'arrastrar texto no enseña el cartel', async (p) => { await nuevo(p, 'Texto'); const c = await p.punto('#msgs'), data = { items: [{ mimeType: 'text/plain', data: 'hola' }], dragOperationsMask: 1 }; for (const type of ['dragEnter', 'dragOver']) await p.p.pide('Input.dispatchDragEvent', { type, x: c.x, y: c.y, data }); cierto(!(await p.js(`document.querySelector('#veil').classList.contains('on')`)), 'sale el cartel'); });

// ===================================================================== actividad
v('Actividad', 'Transferencias', 'enseña lo que entra con su velocidad y quién', async (p) => { await p.js(`window.__estado = (s) => { s.speedIn = 5 * 1048576; s.transfers = [{ id: 'x', shareId: 'x', label: 'Nuria', via: 'cloudflare', ip: '', total: 1000, bytes: 250, speed: 2048, status: 'active', dir: 'in', who: 'Nuria' }]; }; 0`); await p.hasta(() => p.hay('#transfers .tx:texto(De Nuria)'), 'no sale'); const t = await p.texto('#transfers'); cierto(t.includes('2 KB/s') && /250 B \/ 1\.?000 B/.test(t), t); igual(await p.js(`document.querySelector('#transfers .tx-bar i').style.width`), '25%', 'barra'); igual([await p.texto('#sp-down'), await p.texto('#sp-down-u'), await p.texto('#tx-count')], ['5', 'MB/s', '1 activa'], 'cabecera'); });
v('Actividad', 'Registro (Cloudflare)', 'abre el registro y se cierra con la X', async (p) => { await p.pulsa('[data-net="log"]'); await p.hasta(() => p.hay('#logm'), 'no se abre'); igual(await p.texto('#log'), 'Sin registro todavía.', 'registro'); await p.pulsa('#logm [data-close]'); cierto(!(await p.hay('#logm')), 'no se cierra'); });
v('Actividad', 'Reiniciar (Cloudflare)', 'con el túnel encendido, lo reinicia', async (p) => { await p.js(`window.__estado = (s) => { s.settings.tunnel = true; s.tunnel.status = 'online'; s.tunnel.url = 'https://a-b.trycloudflare.com'; }; 0`); await espera(600); await trampa(p, 'RestartTunnel'); await p.pulsa('[data-net="tunnel"]'); igual((await llamado(p, 'RestartTunnel')).length, 1, 'llamadas'); await aviso(p, 'Reiniciando el túnel'); });
v('Actividad', 'Reiniciar (Cloudflare)', 'con el túnel apagado no dice que lo está reiniciando', async (p) => { if (!(await p.hay('[data-net="tunnel"]')) || (await p.js(`document.querySelector('[data-net="tunnel"]').disabled`))) return; await p.pulsa('[data-net="tunnel"]'); await espera(200); cierto(!(await p.hay('.toast:texto(Reiniciando el túnel)')), 'dice «Reiniciando el túnel…» y no hace nada'); });
v('Actividad', 'Activar (Cloudflare y directo)', 'apagados en Ajustes, se encienden desde ahí', async (p) => { await trampa(p, 'SaveSettings'); await p.pulsa('[data-net="tunnel-on"]'); await p.pulsa('[data-net="direct-on"]'); const l = await llamado(p, 'SaveSettings'); igual([l[0][0].tunnel, l[0][0].upnp, l[1][0].tunnel, l[1][0].upnp], [true, false, false, true], 'lo que se guarda'); });
v('Actividad', 'Reintentar (directo)', 'vuelve a buscar el router', async (p) => { await p.js(`window.__estado = (s) => { s.settings = { ...s.settings, upnp: true }; s.direct = { ...s.direct, status: 'noupnp' }; }; 0`); await p.hasta(() => p.hay('[data-net="direct"]')); await trampa(p, 'RetryDirect'); await p.pulsa('[data-net="direct"]'); igual((await llamado(p, 'RetryDirect')).length, 1, 'llamadas'); await aviso(p, 'Buscando el router otra vez'); });

// ===================================================================== ajustes
const guarda = async (p) => { await p.pulsa('#s-save'); await p.hasta(async () => !(await p.hay('#settings')), 'no se cierra al guardar'); };
const puesto = async (p) => (await go(p, 'GetState')).settings;
/** Cambia algo, guarda, y mira que Go lo tiene y que al volver a abrir sigue. Lo deja como estaba. */
async function cambia(p, hace, campo, vale, mira) { const s0 = await puesto(p); try { await masAjustes(p); await hace(); await guarda(p); igual((await puesto(p))[campo], vale, campo); await espera(600); await masAjustes(p); igual(await mira(), vale, 'al volver a abrir'); } finally { await go(p, 'SaveSettings', s0); } }
v('Ajustes', 'Tu nombre', 'se guarda, y es el que ve el otro lado', async (p) => { const id = await chat(p, 'Nombre'); await cambia(p, () => p.escribe('#s-name', 'Íñigo 🚀'), 'hostName', 'Íñigo 🚀', async () => { igual((await sala(p, id)).hostName, 'Íñigo 🚀', 'en el chat'); return p.valor('#s-name'); }); });
v('Ajustes', 'Sonidos', 'se guarda', (p) => cambia(p, () => p.pulsa('.toggle:texto(Sonidos)'), 'sounds', true, () => p.valor('#s-sounds')));
v('Ajustes', 'Descargar automáticamente', 'se guarda, y lo que mandan se acepta solo hasta el límite', async (p) => { await conAjustes(p, { autoAccept: true, autoLimitGB: 0.00001 }, async () => { const id = await chat(p, 'Límite'), l = await invitado(p, id), a = await l.ofrece([{ rel: 'cabe', datos: Buffer.alloc(100) }]), b = await l.ofrece([{ rel: 'no cabe', datos: Buffer.alloc(20000) }]); const r = await sala(p, id); igual([r.in[a].status, r.in[b].status], ['accepted', 'offered'], 'estados'); }); await cambia(p, () => p.pulsa('.toggle:texto(Descargar automáticamente)'), 'autoAccept', true, () => p.valor('#s-auto')); });
v('Ajustes', 'Límite de la descarga automática', 'se guarda, también con decimales', (p) => cambia(p, () => p.escribe('#s-limit', '2.5'), 'autoLimitGB', 2.5, async () => +(await p.valor('#s-limit'))));
v('Ajustes', 'Límite de la descarga automática', 'un número negativo no se convierte en «sin límite» sin decirlo', async (p) => { const s0 = await puesto(p); try { await ajustes(p); await p.escribe('#s-limit', '-5'); await p.pulsa('#s-save'); await espera(250); cierto((await p.hay('#settings')) || (await puesto(p)).autoLimitGB !== 0, 'dice «Ajustes guardados» y queda en 0, que es sin límite'); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Cambiar carpeta de recepción', 'se guarda la elegida; sin Guardar no cambia', async (p) => { const antes = (await puesto(p)).recvDir; await ajustes(p); await p.pulsa('#s-recv-pick'); await p.hasta(async () => (await p.texto('#s-recv')) === FOTOS, 'no se enseña'); await p.pulsa('#settings [data-close]'); await p.pulsa('#s-drop'); igual((await puesto(p)).recvDir, antes, 'sin guardar'); await cambia(p, async () => { igual(await p.texto('#s-recv'), antes, 'al reabrir'); await p.pulsa('#s-recv-pick'); await p.hasta(async () => (await p.texto('#s-recv')) === FOTOS); }, 'recvDir', FOTOS, () => p.texto('#s-recv')); });
v('Ajustes', 'Abrir carpeta de recepción', 'la abre', async (p) => { await ajustes(p); await p.pulsa('#s-recv-open'); igual(await llamado(p, 'OpenRecvDir'), [['']], 'la de todos'); });
for (const [n, id, campo] of [['Túnel de Cloudflare', 's-tunnel', 'tunnel'], ['Abrir puerto con UPnP', 's-upnp', 'upnp'], ['Enlace de red local', 's-lan', 'lanLink'], ['Forzar enlace directo', 's-force', 'forceDirect']])
  v('Ajustes', n, 'se manda al guardar (aquí no se enciende de verdad)', async (p) => { const s0 = await puesto(p); await trampa(p, 'SaveSettings'); await masAjustes(p); await p.pulsa(`.toggle:texto(${n})`); await guarda(p); const [[s]] = await llamado(p, 'SaveSettings'); igual(s[campo], !s0[campo], campo); for (const k of ['tunnel', 'upnp', 'lanLink', 'forceDirect', 'showDirectOnTunnel', 'sounds', 'autoAccept', 'port', 'recvDir', 'hostName', 'connections']) if (k !== campo) igual(s[k], s0[k], k); });
v('Ajustes', 'Ofrecer el enlace directo', 'se guarda', (p) => cambia(p, () => p.pulsa('.toggle:texto(Ofrecer el enlace directo)'), 'showDirectOnTunnel', true, () => p.valor('#s-showdirect')));
v('Ajustes', 'Conexiones turbo', 'el número sigue a la barra y se guarda', (p) => cambia(p, async () => { await p.js(`document.querySelector('#s-conns').focus()`); for (let i = 0; i < 3; i++) await p.tecla('ArrowRight'); igual(await p.texto('#s-conns-v'), '7', 'número'); }, 'connections', 7, async () => +(await p.valor('#s-conns'))));
v('Ajustes', 'Puerto', 'se guarda y avisa de que hace falta reiniciar', async (p) => cambia(p, () => p.escribe('#s-port', '50123'), 'port', 50123, async () => { await aviso(p, 'al reiniciar'); return +(await p.valor('#s-port')); }));
v('Ajustes', 'Puerto', 'un puerto que no vale (80) no se da por guardado', async (p) => { const s0 = await puesto(p); try { await masAjustes(p); await p.escribe('#s-port', '80'); await p.pulsa('#s-save'); await espera(250); cierto(!(await p.hay('.toast:texto(El puerto nuevo se usará)')), `dice que usará el puerto nuevo, pero guarda ${(await puesto(p)).port}`); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Dirección pública', 'quita el «https://» que sobra y lo guarda', async (p) => { const s0 = await puesto(p); try { await masAjustes(p); await p.escribe('#s-host', ' https://enviar.ejemplo.com/ '); await p.escribe('#s-token', 'token-de-muestra'); await guarda(p); await aviso(p, 'Reconectando el túnel'); const s = await puesto(p); igual([s.tunnelHost, s.tunnelToken], ['enviar.ejemplo.com', 'token-de-muestra'], 'guardado'); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Dirección pública', 'si falta el token, avisa de que tu dominio no se va a usar', async (p) => { const s0 = await puesto(p); try { await masAjustes(p); await p.escribe('#s-host', 'enviar.ejemplo.com'); await p.pulsa('#s-save'); await espera(300); const t = await p.texto('#toasts') + (await p.hay('#settings') ? await p.texto('#settings') : ''); cierto(/falta.*token|token.*falta/i.test(t), 'dice: ' + (await p.texto('#toasts'))); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Ver (token)', 'lo enseña y lo vuelve a tapar; al reabrir sale tapado', async (p) => { await masAjustes(p); const t = () => p.atributo('#s-token', 'type'); igual(await t(), 'password', 'al abrir'); await p.pulsa('#s-token-show'); igual(await t(), 'text', 'tras Ver'); await p.pulsa('#s-token-show'); igual(await t(), 'password', 'otra vez'); await p.pulsa('#s-token-show'); await p.tecla('Escape'); cierto(!(await p.hay('#settings')), 'mirar el token cuenta como un cambio'); await masAjustes(p); igual(await t(), 'password', 'al reabrir'); });
v('Ajustes', 'Cómo conseguir el token', 'despliega los pasos, con el puerto de verdad', async (p) => { await masAjustes(p); await p.pulsa('.howto-dom summary'); cierto(await p.hay('.howto-dom ol'), 'no se despliega'); igual(await p.texto('#s-svc'), 'localhost:' + (await go(p, 'GetState')).port, 'puerto'); });
v('Ajustes', 'Más opciones', 'salen plegadas; si algo de dentro está mal, se despliegan y lo señalan', async (p) => { const s0 = await puesto(p); try { await ajustes(p); cierto(!(await desplegado(p)), 'salen desplegadas'); await p.pulsa('#s-mas>summary'); await p.escribe('#s-port', '80'); await p.pulsa('#s-mas>summary'); cierto(!(await desplegado(p)), 'no se pliegan'); await p.pulsa('#s-save'); await p.hasta(async () => (await p.hay('#s-port.bad')) && desplegado(p), 'no enseña el puerto que está mal'); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Ver registro del túnel', 'lo abre encima', async (p) => { await masAjustes(p); await p.pulsa('#s-log'); await p.hasta(() => p.hay('#logm'), 'no se abre'); });
v('Ajustes', 'Ver registro del túnel', 'Escape cierra solo el registro y no tira lo que estabas cambiando', async (p) => { await masAjustes(p); await p.escribe('#s-name', 'A medias'); await p.pulsa('#s-log'); await p.hasta(() => p.hay('#logm')); await p.tecla('Escape'); cierto(!(await p.hay('#logm')), 'no se cierra el registro'); cierto(await p.hay('#settings'), 'se cierran también los ajustes y se pierde lo cambiado'); });
v('Ajustes', 'Abrir carpeta de datos', 'la abre', async (p) => { await masAjustes(p); await p.pulsa('#s-data'); cierto(await p.llamo('go.OpenDataDir'), 'no la abre'); });
const salidas = (p) => [() => p.pulsa('#settings [data-close]'), () => p.tecla('Escape'), () => p.p.clic(12, 300)];
v('Ajustes', 'Cerrar (X, Escape, fuera)', 'si no se ha cambiado nada, se cierra sin preguntar', async (p) => { for (const f of salidas(p)) { await ajustes(p); await f(); await espera(60); cierto(!(await p.hay('#settings')), 'no se cierra'); } });
v('Ajustes', 'Cerrar con algo cambiado', 'pregunta «¿Guardar los cambios?»; «No guardar» lo deja como estaba', async (p) => { const s0 = await puesto(p); for (const f of salidas(p)) { await ajustes(p); igual(await p.valor('#s-name'), s0.hostName, 'nombre al abrir'); cierto(!(await p.hay('#s-ask')), 'pregunta sin motivo'); await p.escribe('#s-name', 'NO'); await f(); await espera(60); cierto(await p.hay('#s-ask:texto(¿Guardar los cambios?)'), 'no pregunta'); await p.pulsa('#s-drop'); cierto(!(await p.hay('#settings')), 'no se cierra'); } igual((await puesto(p)).hostName, s0.hostName, 'nombre'); });
v('Ajustes', 'Cerrar con algo cambiado', 'desde la pregunta también se guarda', (p) => cambia(p, async () => { await p.escribe('#s-name', 'Guardado'); await p.tecla('Escape'); await p.hasta(() => p.hay('#s-ask')); }, 'hostName', 'Guardado', () => p.valor('#s-name')));
v('Ajustes', 'Intro en un campo', 'guarda', async (p) => { const s0 = await puesto(p); try { await ajustes(p); await p.escribe('#s-name', 'Con Intro'); await p.tecla('Enter'); await p.hasta(async () => !(await p.hay('#settings')), 'no se cierra'); igual((await puesto(p)).hostName, 'Con Intro', 'nombre'); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Seguir funcionando al cerrar', 'viene apagado y se guarda; apagarlo después es «cerrar del todo»', async (p) => { const s0 = await puesto(p); try { await ajustes(p); igual(await p.valor('#s-tray'), false, 'de entrada'); await p.pulsa('.toggle:texto(Seguir funcionando)'); await guarda(p); igual((await puesto(p)).onClose, 'tray', 'encendido'); await espera(600); await ajustes(p); igual(await p.valor('#s-tray'), true, 'al volver a abrir'); await p.pulsa('.toggle:texto(Seguir funcionando)'); await guarda(p); igual((await puesto(p)).onClose, 'quit', 'apagado'); } finally { await go(p, 'SaveSettings', s0); } });
v('Ajustes', 'Abrir con Windows', 'viene apagado y se guarda', async (p) => { igual((await puesto(p)).autoStart, false, 'de entrada'); await cambia(p, () => p.pulsa('.toggle:texto(Abrir con Windows)'), 'autoStart', true, () => p.valor('#s-start')); });
v('Ajustes', 'Miniaturas', 'apagadas, las fotos se quedan con su icono en los dos lados', async (p) => {
  const id = await nuevo(p, 'Apagadas'), b = await envia(p, id, crea('Color/rojo.png', png(300, 200, [200, 30, 30]))); await p.hasta(() => p.hay('#msgs .foto'), 'no sale de entrada'); await cambia(p, () => p.pulsa('.toggle:texto(Miniaturas)'), 'minis', false, async () => { cierto(!(await p.hay('#msgs .foto')), 'siguen saliendo'); igual((await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/t/${b}/0`)).status, 404, 'la web las sigue dando'); return p.valor('#s-minis'); });
});
v('Ajustes', 'Seleccionar texto con el ratón', 'si sueltas fuera del recuadro, no se cierran ni se pierde lo escrito', async (p) => { await ajustes(p); await p.escribe('#s-name', 'Nombre nuevo'); const c = await p.punto('#s-name'); await p.arrastra({ x: c.x, y: c.y }, { x: 20, y: c.y }); cierto(await p.hay('#settings'), 'se cierran los ajustes y se pierde lo cambiado'); });
v('Ajustes', 'Guardar', 'si no se puede guardar lo dice y no cierra', async (p) => { await ajustes(p); await trampa(p, 'SaveSettings', '() => ({ error: "el disco está lleno" })'); await p.pulsa('#s-save'); await aviso(p, 'el disco está lleno'); cierto(await p.hay('#settings'), 'se cierra como si nada'); });
v('Ajustes', 'Tu nombre', 'vacío vuelve al del PC, y no deja de haber nombre', async (p) => { const s0 = await puesto(p); try { await ajustes(p); await p.escribe('#s-name', ''); await guarda(p); cierto((await puesto(p)).hostName.length > 0, 'se queda sin nombre'); } finally { await go(p, 'SaveSettings', s0); } });

// ########################################################################## la página web
const NO = /404|410|409|429|403|Failed to load|net::ERR/; // lo que Chrome apunta cuando un enlace no vale o se corta
const yaDentro = async (p, n = 'Web', quien = 'Luis') => { const id = await chat(p, n), yo = await invitado(p, id, quien); await web(p, id, yo); return { id, yo, nombre: (await sala(p, id)).name }; };
const enviado = (p, id) => p.hasta(async () => Object.keys((await sala(p, id)).in).length > 0, 'no llega la oferta').then(async () => Object.keys((await sala(p, id)).in).at(-1));
const elige = async (p, ...rutas) => { await p.pulsa('#att'); await p.pulsa('[data-pick="files"]'); cierto(await p.llamo('elegir archivo'), 'no abre el cuadro'); await elegidos(p, '#f-files', rutas); };

w('Portada', 'Sin enlace', 'explica que hace falta el enlace entero', async (p) => { const st = await go(p, 'GetState'); await p.p.ir(`http://127.0.0.1:${st.port}/`); cierto((await p.texto()).includes('necesitas el enlace completo'), await p.texto()); });
w('Portada', 'Enlace que ya no vale', 'lo explica y no se queda cargando', async (p) => { const st = await go(p, 'GetState'); await p.p.ir(`http://127.0.0.1:${st.port}/r/no-existe`); cierto((await p.texto()).includes('Este enlace ya no funciona'), await p.texto()); }, { errores: NO });
w('Entrar', 'Entrar', 'con tu nombre entras, y en el PC sale que te has unido', async (p) => { const id = await chat(p, 'Entrar'); await web(p, id); cierto((await p.texto('#join-t')).includes('Ana te invita a un chat'), await p.texto('#join-t')); await p.escribe('#join-name', 'José 🎸'); await p.pulsa('#join-form button'); await p.hasta(`!document.querySelector('#text').disabled`, 'no entra'); cierto(!(await p.hay('#join')), 'sigue el cartel'); cierto((await sala(p, id)).messages.at(-1).text === 'José 🎸 se ha unido al chat', 'no lo dice en el PC'); });
w('Entrar', 'Intro', 'también vale, y el nombre se recuerda para el siguiente chat', async (p) => { const a = await chat(p, 'Uno'), b = await chat(p, 'Dos'); await web(p, a); await p.escribe('#join-name', 'Marta'); await p.tecla('Enter'); await p.hasta(`!document.querySelector('#text').disabled`, 'no entra'); await web(p, b); igual(await p.valor('#join-name'), 'Marta', 'nombre'); await web(p, a); await p.hasta(`!document.querySelector('#text').disabled`, 'pide el nombre otra vez en el mismo chat'); igual((await sala(p, a)).members.length, 1, 'personas'); });
w('Entrar', 'Entrar', 'con el nombre en blanco (espacios) dice qué falta', async (p) => { const id = await chat(p, 'Blanco'); await web(p, id); await p.escribe('#join-name', '   '); await p.pulsa('#join-form button'); await espera(300); cierto(await p.hay('.toast'), 'el botón no hace nada y no dice por qué'); });
w('Entrar', 'Conexión directa', 'pasas al enlace directo siendo la misma persona', async (p) => {
  const { id, yo } = await yaDentro(p, 'Directa'); const directo = `http://localhost:${(await go(p, 'GetState')).port}/r/${id}`; await p.js(`sessionStorage.setItem('__directo', '${directo}')`); await web(p, id, yo);
  await p.hasta(() => p.hay('#boost'), 'no sale el botón'); await p.pulsa('#boost'); await p.hasta(`location.host.startsWith('localhost')`, 'no va al enlace directo'); await p.hasta(`document.readyState === 'complete' && (!document.querySelector('#text').disabled || !document.querySelector('#join').hidden)`, 'no carga'); cierto(!(await p.hay('#join')), 'te pide otra vez el nombre: para el PC eres otra persona, y lo que tenías a medias no sigue');
});
w('Entrar', 'Conexión directa', 'apagada en Ajustes (como viene), el botón no sale', async (p) => { const { id, yo } = await yaDentro(p); cierto(await p.hay('#sub:texto(conectado)'), 'no dice conectado'); cierto(!(await p.hay('#boost')), 'sale, y no lleva a ningún sitio'); await go(p, 'Kick', id, yo.pid); await p.hasta(() => p.hay('#msgs:texto(Ya no estás en este chat)'), 'no se entera'); await p.js(`document.dispatchEvent(new Event('visibilitychange'))`); cierto(!(await p.hay('#boost')) && !(await p.hay('#sub')) && (await p.texto('#title')) === 'TurboSEND', 'fuera del chat, al volver a la página la cabecera dice que sigues'); }, { errores: NO });
w('Entrar', 'Reintentar', 'si el PC no contesta al abrir el enlace, lo dice, y el botón vuelve a probar', async (p) => {
  const { id } = await yaDentro(p, 'Reintenta'); await p.js(`sessionStorage.setItem('__sinapi', '1')`); await web(p, id); await p.hasta(() => p.hay('#rt:texto(Reintentar)'), 'no lo dice'); await p.pulsa('#rt'); await espera(200); cierto(await p.hay('#rt'), 'se queda en blanco'); await p.js(`sessionStorage.removeItem('__sinapi')`); await p.pulsa('#rt'); await p.hasta(`!document.querySelector('#text').disabled`, 'no entra al volver');
});

w('Entrar', 'Con clave', 'la pide, dice si está mal y con la buena entra', async (p) => {
  const id = await chat(p, 'Con clave'); await go(p, 'SetRoomKey', id, 'patata frita'); await web(p, id); await p.hasta(() => p.hay('#join-key'), 'no la pide'); await p.escribe('#join-name', 'Nuria'); await p.pulsa('#join-go'); await aviso(p, 'Escribe la clave'); await p.js(`window.__mandado = []; const f = window.fetch; window.fetch = (u, o) => { if (/join/.test(u)) window.__mandado.push(o.body); return f(u, o); }; 0`);
  await p.escribe('#join-key', 'otra cosa'); await p.tecla('Enter'); await p.hasta(() => p.hay('.toast:texto(clave)'), 'mal: no lo dice'); await p.hasta(async () => (await p.texto('#join-go')) === 'Entrar', 'se queda comprobando'); await p.escribe('#join-key', 'patata frita'); await p.tecla('Enter'); await p.hasta(`!document.querySelector('#text').disabled`, 'con la buena no entra', 8000); cierto(!(await p.js('window.__mandado.join()')).includes('patata'), 'la clave viaja en claro'); await web(p, id); await p.hasta(`!document.querySelector('#text').disabled`, 'la pide otra vez a quien ya entró');
}, { errores: NO });
w('Entrar', 'Con clave, por un enlace sin cifrar', 'también se entra, y avisa de que no protege igual', async (p) => { // http con otro nombre: ahí el navegador no presta sus cuentas de cifrado
  const id = await chat(p, 'Directo'); await go(p, 'SetRoomKey', id, 'ñandú 123'); await web(p, id); await p.js(`Object.defineProperty(crypto, 'subtle', { value: undefined }); 0`); cierto(await p.hay('#join-h:texto(no va cifrada)'), 'no avisa: ' + (await p.texto('#join-h'))); await p.escribe('#join-name', 'Nuria'); await p.escribe('#join-key', 'ñandú 123'); const t = Date.now(); await p.tecla('Enter'); await p.hasta(`!document.querySelector('#text').disabled`, 'no entra', 15000); cierto(Date.now() - t < 6000, `tarda ${Date.now() - t} ms`);
}, { errores: NO, plazo: 30000 });
w('Entrar', 'Enlace cambiado', 'con el de antes lo explica; quien ya estaba sigue dentro', async (p) => { const { id } = await yaDentro(p); await go(p, 'ChangeLink', id); await go(p, 'SendText', id, 'sigues aquí'); await p.hasta(() => p.hay('#msgs .tx:texto(sigues aquí)'), 'corta a quien estaba'); await web(p, id); await p.hasta(`!document.querySelector('#text').disabled`, 'al recargar no entra'); await otra(p, async (q) => { await web(q, id); await q.hasta(() => q.hay('#msgs:texto(Este enlace ya no vale)'), 'no lo explica: ' + (await q.texto())); cierto(!(await q.hay('#join')), 'pide el nombre'); q.sacaErrores(); }); }, { errores: NO });
w('Entrar', 'Te quitan', 'la página lo dice al momento y no deja escribir', async (p) => { const { id, yo } = await yaDentro(p); await espera(300); await go(p, 'Kick', id, yo.pid); await p.hasta(() => p.hay('#msgs:texto(Ya no estás en este chat)'), 'no se entera', 3000); cierto(!(await p.hay('#composer')), 'deja escribir'); await web(p, id); await p.hasta(() => p.hay('#msgs:texto(Ya no estás en este chat)'), 'al recargar vuelve a entrar'); }, { errores: NO });
w('Entrar', 'Chat cerrado', 'lo dice al momento', async (p) => { const { id } = await yaDentro(p); await espera(300); await go(p, 'SetRoomEnd', id, Date.now() + 700); await p.hasta(() => p.hay('#msgs:texto(Este chat está cerrado)'), 'no se entera', 6000); }, { errores: NO });

// ---------- pegar en la web
w('Pegar (Ctrl+V)', 'Una captura', 'sale encima del campo, y al enviarla se ofrece con su miniatura', async (p) => {
  const { id } = await yaDentro(p); await pega(p, ['image.png', 'image/png', ROJA]); await p.hasta(() => p.hay('#pasted .pitem:texto(Captura)'), 'no sale'); igual(Object.keys((await sala(p, id)).in).length, 0, 'se envía sola'); await p.pulsa('#pasted-send'); const b = await enviado(p, id); cierto(!(await p.hay('#pasted')), 'se queda puesta'); cierto(/^Captura .+\.png$/.test((await sala(p, id)).in[b].name), (await sala(p, id)).in[b].name); await p.hasta(async () => ((await sala(p, id)).in[b].minis || []).length === 1, 'el PC no recibe la miniatura'); await p.hasta(() => p.hay('#msgs .foto img'), 'no sale en tu tarjeta');
});
w('Pegar (Ctrl+V)', 'Quitar', 'la X la quita y no se envía', async (p) => { const { id } = await yaDentro(p); await pega(p, ['uno.txt', 'text/x', Buffer.from('1')], ['dos.txt', 'text/x', Buffer.from('2')]); await p.hasta(async () => (await p.cuantos('#pasted .pitem')) === 2, 'no salen'); await p.pulsa('#pasted [data-quita="0"]'); igual(await p.cuantos('#pasted .pitem'), 1, 'quedan'); await p.pulsa('#text'); await p.tecla('Enter'); const b = await enviado(p, id); igual((await sala(p, id)).in[b].name, 'dos.txt', 'lo que va'); });
w('Pegar (Ctrl+V)', 'Texto', 'se pega como siempre', async (p) => { await yaDentro(p); igual(await pegaTexto(p, 'hola'), true, 'se deja pegar'); cierto(!(await p.hay('#pasted')), 'sale como archivo'); });

w('Escribir', 'Intro, Mayús + Intro y botón', 'manda, salta de línea y manda', async (p) => { const { id } = await yaDentro(p); await p.escribe('#text', 'a'); await p.tecla('Enter', { mods: 8 }); await p.p.escribir('b'); await p.tecla('Enter'); await p.hasta(async () => (await textos(p, id)).length === 1); await p.escribe('#text', 'con botón'); await p.pulsa('#send'); await p.hasta(async () => (await textos(p, id)).length === 2, 'el botón no manda'); await p.tecla('Enter'); await p.escribe('#text', '   '); await p.tecla('Enter'); await espera(150); igual(await textos(p, id), ['a\nb', 'con botón'], 'mensajes'); igual(await p.cuantos('#msgs .row.me'), 2, 'en pantalla'); });
w('Escribir', 'Enviar', 'si no se puede mandar, el texto no se pierde', async (p) => { const { id } = await yaDentro(p); await sinRed(p, true, id); await p.escribe('#text', 'no me pierdas'); await p.tecla('Enter'); await p.hasta(() => p.hay('.toast'), 'no avisa'); igual(await p.valor('#text'), 'no me pierdas', 'campo'); await sinRed(p, false); }, { errores: NO });
w('Conversación', 'Mensajes del PC', 'llegan solos, sin ejecutar HTML, y los enlaces abren aparte', async (p) => { const { id } = await yaDentro(p); await go(p, 'SendText', id, '<img src=x onerror=window.__malo=1> https://ejemplo.es/x'); await p.hasta(() => p.hay('#msgs .tx a'), 'no llega'); igual([await p.js('window.__malo'), await p.atributo('#msgs .tx a', 'target'), await p.atributo('#msgs .tx a', 'href')], [undefined, '_blank', 'https://ejemplo.es/x'], 'mensaje'); });
w('Conversación', 'Ver mensajes anteriores', 'trae los de antes sin mover lo que lees', async (p) => {
  const id = await chat(p, 'Antiguos'); for (let i = 0; i < 200; i++) await go(p, 'SendText', id, 'n' + i); const yo = await invitado(p, id); await web(p, id, yo); const n = () => p.cuantos('#msgs .row'); igual(await n(), 149, 'al entrar'); await p.js(`document.querySelector('#msgs').scrollTop = 0`); const y = () => p.js(`Math.round([...document.querySelectorAll('#msgs .tx')].find((x) => x.innerText === 'n51').getBoundingClientRect().y)`), y0 = await y();
  await p.pulsa('[data-act="older"]'); await p.hasta(async () => (await n()) === 200, 'no llegan'); cierto(Math.abs((await y()) - y0) < 60, `salta ${(await y()) - y0} px`); cierto(!(await p.hay('[data-act="older"]')), 'sigue el botón');
});
w('Conversación', 'Escribiendo…', 'se ve cuando escribe el PC, y el PC se entera de ti', async (p) => { const { id } = await yaDentro(p); await go(p, 'Typing', id); await p.hasta(() => p.hay('#typing:texto(Ana está escribiendo)'), 'no se ve'); await p.escribe('#text', 'h'); await p.hasta(async () => (await sala(p, id)).typing.includes('Luis'), 'el PC no se entera'); });
w('Conversación', 'Nombre de quien invita', 'si lo cambia en Ajustes, lo ves cambiar', async (p) => { await yaDentro(p); await conAjustes(p, { hostName: 'Ana María' }, async () => { await espera(1200); igual(await p.texto('#title'), 'Ana María', 'nombre'); }); });
w('Conversación', 'El chat se borra en el PC', 'lo dice y no deja escribir', async (p) => { const { id } = await yaDentro(p); await go(p, 'DeleteRoom', id); await p.hasta(() => p.hay('#msgs:texto(Este chat se ha cerrado)'), 'no lo dice'); cierto(!(await p.hay('#composer')), 'deja escribir'); }, { errores: NO });
w('Conversación', 'Se va la conexión', 'avisa arriba, y al volver sigue solo', async (p) => { const { id } = await yaDentro(p); await sinRed(p, true, id); await p.hasta(() => p.hay('#banner:texto(está desconectado)'), 'no avisa', 12000); await go(p, 'SendText', id, 'durante el corte'); await sinRed(p, false); await p.hasta(async () => !(await p.hay('#banner')), 'no vuelve', 12000); await go(p, 'SendText', id, 'ya estás'); await p.hasta(() => p.hay('#msgs .tx:texto(ya estás)'), 'no llegan mensajes'); cierto(await p.hay('#msgs .tx:texto(durante el corte)'), 'se pierde lo que se dijo durante el corte'); }, { errores: NO, plazo: 40000 });
w('Conversación', 'Vuelve la conexión', 'lo dice en unos segundos, aunque nadie escriba', async (p) => { const { id } = await yaDentro(p); await sinRed(p, true, id); await p.hasta(() => p.hay('#banner:texto(está desconectado)'), 'no avisa', 12000); await espera(4500); await sinRed(p, false); await espera(8000); cierto(!(await p.hay('#banner')), 'ocho segundos después de volver sigue diciendo que está desconectado'); }, { errores: NO, plazo: 45000 });

// ---------- enviar desde la web
w('Enviar', 'Clip › Archivos', 'se ofrece al PC, y al aceptarlo llega igual', async (p) => { const { id, nombre } = await yaDentro(p); await elige(p, PDF, FOTO_A); const b = await enviado(p, id); await p.hasta(() => p.hay('#msgs:texto(Esperando a que Ana lo acepte)'), 'no dice que espera'); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado a Ana)'), 'no acaba', 10000); igual([huella(readFileSync(recibidos(p, nombre, 'foto.jpg'))), huella(readFileSync(recibidos(p, nombre, 'informe final ñ.pdf')))], [huella(readFileSync(FOTO_A)), huella(readFileSync(PDF))], 'contenido'); });
w('Enviar', 'Clip › Carpeta', 'abre el cuadro de carpetas y el menú se cierra', async (p) => { await yaDentro(p); await p.pulsa('#att'); igual(await p.js(`[...document.querySelectorAll('#att-menu button')].map((b) => b.innerText.trim())`), ['Archivos', 'Carpeta'], 'opciones'); await p.pulsa('[data-pick="dir"]'); cierto(await p.llamo('elegir archivo'), 'no abre el cuadro'); cierto(!(await p.hay('#att-menu')), 'el menú se queda abierto'); });
w('Enviar', 'Lo que espera a que lo acepten', 'avisa de que no cierres la página, porque sale de aquí', async (p) => { const { id } = await yaDentro(p); await elige(p, PDF); await enviado(p, id); await p.hasta(() => p.hay('#msgs:texto(Esperando a que Ana)')); cierto(await p.hay('#msgs:texto(Mantén esta página abierta)'), 'no lo dice: quien manda algo cierra la página y no llega nunca'); });
w('Enviar', 'Cancelar', 'antes de que lo acepten, se retira para los dos', async (p) => { const { id } = await yaDentro(p); await elige(p, PDF); const b = await enviado(p, id); await p.hasta(() => p.hay('[data-act="up-cancel"]'), 'no sale el botón'); await p.pulsa('[data-act="up-cancel"]'); await p.hasta(() => p.hay('#msgs:texto(Cancelado)'), 'no lo dice'); igual((await sala(p, id)).in[b].status, 'cancelled', 'en el PC'); });
w('Enviar', 'Cancelar', 'a medias pide confirmar, como en el PC', async (p) => { const { id } = await yaDentro(p); await elige(p, crea('grande.bin', randomBytes(20 << 20))); const b = await enviado(p, id); await p.js(`(() => { let n = 0; const s = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (x) { if (++n > 1) return; s.call(this, x); }; })()`); await go(p, 'AcceptBundle', id, b); await p.hasta(async () => (await sala(p, id)).in[b].status === 'transferring', 'no avanza', 15000); await p.pulsa('[data-act="up-cancel"]'); await espera(400); igual((await sala(p, id)).in[b].status, 'transferring', 'tras una sola pulsación, con 16 MB ya enviados'); cierto(await p.hay('[data-act="up-cancel"]:texto(¿Seguro?)'), 'no pregunta'); await p.pulsa('[data-act="up-cancel"]'); await p.hasta(async () => (await sala(p, id)).in[b].status === 'cancelled', 'no se cancela'); });
w('Enviar', 'El PC lo rechaza', 'lo dice, y cerrar la página ya no pregunta', async (p) => { const { id } = await yaDentro(p); await elige(p, PDF); const b = await enviado(p, id); const pregunta = () => p.js(`!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`); await espera(200); cierto(await pregunta(), 'esperando: no pregunta al cerrar'); await go(p, 'RejectBundle', id, b); await p.hasta(() => p.hay('#msgs:texto(Ana no lo ha aceptado)'), 'no lo dice'); cierto(!(await pregunta()), 'sigue preguntando «¿Salir del sitio?» aunque no hay nada a medias'); });
w('Enviar', 'El PC lo rechaza y luego se arrepiente', 'se envía solo, sin volver a elegir nada', async (p) => { const { id, nombre } = await yaDentro(p); await elige(p, PDF); const b = await enviado(p, id); await go(p, 'RejectBundle', id, b); await p.hasta(() => p.hay('#msgs:texto(Si cambia de idea, se enviará solo)'), 'no lo dice'); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado a Ana)'), 'no se envía', 10000); igual(huella(readFileSync(recibidos(p, nombre, 'informe final ñ.pdf'))), huella(readFileSync(PDF)), 'contenido'); });
w('Enviar', 'Recargar cuando solo ha pedido unos', 'al volver a elegirlos no dice que falten los demás', async (p) => { const { id } = await yaDentro(p); await elige(p, FOTO_A, PDF); const b = await enviado(p, id); await p.p.ir('about:blank'); const i = (await go(p, 'ListFiles', 'in', id, b, 0, '')).files.find((f) => f.rel.includes('informe')).i; await go(p, 'AcceptSome', id, b, String(i)); await web(p, id); await p.hasta(() => p.hay('[data-act="reselect"]'), 'no pide elegirlo'); await p.pulsa('[data-act="reselect"]'); await elegidos(p, '#f-files', [PDF]); await p.hasta(async () => (await sala(p, id)).in[b].status === 'done', 'no acaba'); cierto(!(await p.hay('.toast:texto(Falta)')), 'dice que falta uno que no se ha pedido'); });
w('Enviar', 'Recargar con algo aceptado', 'pide volver a elegir el archivo, rechaza otro y con el bueno acaba', async (p) => { const { id, nombre } = await yaDentro(p); await elige(p, PDF); const b = await enviado(p, id); await p.p.ir('about:blank'); await go(p, 'AcceptBundle', id, b); await web(p, id); await p.hasta(() => p.hay('[data-act="reselect"]'), 'no pide elegirlo'); await p.pulsa('[data-act="reselect"]'); await elegidos(p, '#f-files', [FOTO_A]); await p.hasta(() => p.hay('.toast:texto(no son los archivos)'), 'acepta otro archivo'); await p.pulsa('[data-act="reselect"]'); await elegidos(p, '#f-files', [PDF]); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado)'), 'no acaba'); igual(huella(readFileSync(recibidos(p, nombre, 'informe final ñ.pdf'))), huella(readFileSync(PDF)), 'contenido'); });
w('Enviar', 'Corte largo mientras sube', '«Reintentar» sigue donde iba y llega entero', async (p) => { const { id, nombre } = await yaDentro(p); const g = crea('corte.bin', randomBytes(36 << 20)); await elige(p, g); const b = await enviado(p, id); await deprisa(p); let n = 0; await p.js(`window.__corta = 1; const s = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (x) { if (window.__corta && ++window.__n > 1) { setTimeout(() => this.onerror(), 5); return; } window.__n = window.__n || 1; s.call(this, x); }; window.__n = 0; 0`); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('[data-act="up-retry"]'), 'no dice que ha fallado', 15000); const van = (await sala(p, id)).in[b].received; cierto(van > 0, 'no había llegado nada'); await p.js('window.__corta = 0'); await p.pulsa('[data-act="up-retry"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado)'), 'no acaba', 10000); igual(huella(readFileSync(recibidos(p, nombre, 'corte.bin'))), huella(readFileSync(g)), 'contenido'); }, { errores: NO, plazo: 40000 });
w('Enviar', 'Corte largo mientras sube', 'al volver la conexión sigue solo', async (p) => { const { id } = await yaDentro(p); await elige(p, PDF); const b = await enviado(p, id); await deprisa(p); await p.js(`const s = XMLHttpRequest.prototype.send; XMLHttpRequest.prototype.send = function (x) { if (window.__corte) { setTimeout(() => this.onerror(), 5); return; } s.call(this, x); }; window.__corte = 1; 0`); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('[data-act="up-retry"]'), 'no dice que ha fallado', 15000); await sinRed(p, true, id); await p.hasta(`document.querySelector('#sub-txt').textContent === 'desconectado'`, 'no se entera del corte'); await p.js('window.__corte = 0'); await sinRed(p, false); await go(p, 'SendText', id, 'ya he vuelto'); await p.hasta(`document.querySelector('#sub-txt').textContent === 'conectado'`, 'no vuelve', 9000); await espera(2500); igual((await sala(p, id)).in[b].status, 'done', 'envío después de volver'); }, { errores: NO, plazo: 40000 });

w('Arrastrar', 'Un archivo', 'el cartel dice a quién va, y al soltar se ofrece', async (p) => { const { id } = await yaDentro(p); const { c, data } = await arrastraEncima(p, '#msgs'); cierto(await p.js(`document.querySelector('#veil').classList.contains('on')`), 'no sale el cartel'); igual(await p.texto('#veil-t'), 'Suelta para enviárselo a Ana', 'cartel'); await p.p.pide('Input.dispatchDragEvent', { type: 'drop', x: c.x, y: c.y, data }); const b = await enviado(p, id); igual((await sala(p, id)).in[b].name, 'informe final ñ.pdf', 'envío'); cierto(!(await p.js(`document.querySelector('#veil').classList.contains('on')`)), 'el cartel se queda'); });
w('Arrastrar', 'Una carpeta', 'va entera, con sus subcarpetas', async (p) => { const { id, nombre } = await yaDentro(p); await p.sueltaArchivos('#msgs', [FOTOS]); const b = await enviado(p, id), e = (await sala(p, id)).in[b]; igual([e.name, e.count, e.total], ['Fotos de Ibiza', 4, 150000], 'oferta'); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado)'), 'no acaba'); igual(leeTodo(recibidos(p, nombre)).sort(), ['Fotos de Ibiza/dos.jpg', 'Fotos de Ibiza/notas.txt', 'Fotos de Ibiza/sub/tres.jpg', 'Fotos de Ibiza/uno.jpg'], 'carpeta'); });
w('Arrastrar', 'Una carpeta vacía', 'dice que no hay nada que mandar', async (p) => { await yaDentro(p); await p.sueltaArchivos('#msgs', [VACIA]); await espera(500); cierto(await p.hay('.toast'), 'no pasa nada y no lo dice'); });
w('Arrastrar', 'Dos archivos con el mismo nombre', 'llegan los dos enteros', async (p) => { const { id, nombre } = await yaDentro(p); await p.sueltaArchivos('#msgs', [FOTO_A, FOTO_B]); const b = await enviado(p, id); await go(p, 'AcceptBundle', id, b); await p.hasta(async () => (await sala(p, id)).in[b].status === 'done', 'no acaba', 9000); igual(leeTodo(recibidos(p, nombre)).map((f) => huella(readFileSync(recibidos(p, nombre, f)))).sort(), [FOTO_A, FOTO_B].map((f) => huella(readFileSync(f))).sort(), 'contenidos'); }, { errores: NO });
w('Arrastrar', 'Salir sin soltar', 'el cartel se quita, aunque el chat cambie mientras tanto', async (p) => { const { id } = await yaDentro(p); const b = await envia(p, id, PDF); await p.hasta(() => p.hay('#msgs [data-out] .fc-n')); const { data } = await arrastraEncima(p, '#msgs [data-out] .fc-n'); await go(p, 'DeleteBundle', id, b); await p.hasta(() => p.hay('#msgs .fc-n:texto(Envío retirado)')); for (const [x, y] of [[500, 300], [300, 200]]) { await p.p.pide('Input.dispatchDragEvent', { type: 'dragOver', x, y, data }); await espera(40); } await p.p.pide('Input.dispatchDragEvent', { type: 'dragCancel', x: 1, y: 1, data }); await espera(2200); cierto(!(await p.js(`document.querySelector('#veil').classList.contains('on')`)), 'el cartel tapa el chat para siempre'); });

w('Enviar', 'Dos archivos con el mismo nombre', 'llegan los dos enteros', async (p) => { const { id, nombre } = await yaDentro(p); await elige(p, FOTO_A, FOTO_B); const b = await enviado(p, id); igual((await sala(p, id)).in[b].count, 2, 'ofrecidos'); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado)'), 'no acaba', 9000); igual(leeTodo(recibidos(p, nombre)).map((f) => huella(readFileSync(recibidos(p, nombre, f)))).sort(), [FOTO_A, FOTO_B].map((f) => huella(readFileSync(f))).sort(), 'lo que llega'); }, { errores: NO });
w('Enviar', 'Un archivo vacío', 'también llega', async (p) => { const { id, nombre } = await yaDentro(p); await elige(p, crea('vacío.txt', '')); const b = await enviado(p, id); await go(p, 'AcceptBundle', id, b); await p.hasta(() => p.hay('#msgs .ok:texto(Entregado)'), 'no acaba'); igual(readFileSync(recibidos(p, nombre, 'vacío.txt')).length, 0, 'tamaño'); });
w('Enviar', 'Menú del clip', 'se cierra con Escape, como en el PC', async (p) => { await yaDentro(p); await p.pulsa('#att'); await p.tecla('Escape'); cierto(!(await p.hay('#att-menu')), 'se queda abierto'); });

// ---------- bajar en la web
w('Bajar', 'Descargar (navegador)', 'baja el archivo igual que el original', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); await envia(p, id, PDF); await p.hasta(() => p.hay('[data-act="dl-normal"]'), 'no sale el botón'); await p.pulsa('[data-act="dl-normal"]'); igual(huella(await d.llega('informe final ñ.pdf')), huella(readFileSync(PDF)), 'contenido'); });
w('Bajar', 'Descargar (navegador)', 'se puede volver a bajar sin recargar la página', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); await envia(p, id, PDF); await p.hasta(() => p.hay('[data-act="dl-normal"]')); await p.pulsa('[data-act="dl-normal"]'); await d.llega('informe final ñ.pdf'); await espera(1500); cierto(await p.hay('#msgs [data-act^="dl-"]'), 'ya no hay botón: dice «Descargando con tu navegador» para siempre'); });
w('Bajar', 'ZIP', 'trae todo, con subcarpetas', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); await envia(p, id, FOTOS); await p.hasta(() => p.hay('a[data-act="dl-normal"]:texto(ZIP)'), 'no sale'); await p.pulsa('a[data-act="dl-normal"]:texto(ZIP)'); const z = deZip(await d.llega('Fotos de Ibiza.zip')); igual(Object.fromEntries(Object.entries(z).map(([k, x]) => [k, huella(x)])), Object.fromEntries(leeTodo(FOTOS).map((f) => ['Fotos de Ibiza/' + f, huella(readFileSync(join(FOTOS, f)))]).sort((a, b) => (a[0].toLowerCase() < b[0].toLowerCase() ? -1 : 1))), 'contenido'); });
w('Bajar', 'Descargar en carpeta', 'guarda todo con su estructura y lo comprueba', async (p) => { const { id } = await yaDentro(p); await envia(p, id, FOTOS); await p.hasta(() => p.hay('[data-act="dl-turbo"]:texto(Descargar en carpeta)'), 'no sale'); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Descargado y verificado)'), 'no acaba', 10000); const g = await p.js('window.__guardado()'); igual(Object.keys(g).sort(), ['Fotos de Ibiza/dos.jpg', 'Fotos de Ibiza/notas.txt', 'Fotos de Ibiza/sub/tres.jpg', 'Fotos de Ibiza/uno.jpg'], 'archivos'); for (const f of leeTodo(FOTOS)) igual(g['Fotos de Ibiza/' + f], huella(readFileSync(join(FOTOS, f))), f); await p.hasta(async () => Object.values((await sala(p, id)).out)[0].downloads === 1, 'el PC no la cuenta'); });
const abreLista = async (p) => { await p.hasta(() => p.hay('#msgs [data-act="files"]'), 'no sale «Ver los archivos»'); await p.pulsa('#msgs [data-act="files"]'); await p.hasta(() => p.hay('#files .fi'), 'no se abre'); };
w('Bajar', 'Ver los 340 archivos', 'salen por partes, se buscan, y se bajan en una carpeta solo los marcados', async (p) => {
  const { id } = await yaDentro(p); await envia(p, id, MIL); await abreLista(p); igual(await p.texto('#msgs [data-act="files"]'), 'Ver los 340 archivos', 'botón'); const n = () => p.js(`document.querySelectorAll('#fl .fi').length`); cierto((await n()) < 340, 'los pinta todos de golpe'); await p.escribe('#fl-q', 'archivo 33'); await p.hasta(async () => (await n()) === 10, 'no busca'); await p.pulsa('#fl .fi:texto(archivo 330.txt)'); await p.escribe('#fl-q', 'archivo 007'); await p.hasta(async () => (await n()) === 1); await p.pulsa('#fl .fi'); igual(await p.texto('#fl-get'), 'Descargar 2 (12 B)', 'botón de bajar'); await p.pulsa('#fl-get'); await p.hasta(() => p.hay('#msgs .ok:texto(2 archivos descargados y verificados)'), 'no acaba', 10000);
  igual(Object.entries(await p.js('window.__guardado()')).sort(), [['Muchos/nones/archivo 330.txt', huella('soy 330')], ['Muchos/pares/archivo 007.txt', huella('soy 7')]], 'lo guardado');
});
w('Bajar', 'Ver los archivos › Marcar estos', 'buscando, baja solo los que salen', async (p) => { const { id } = await yaDentro(p); await envia(p, id, MIL); await abreLista(p); await p.escribe('#fl-q', 'archivo 01'); await p.hasta(() => p.hay('#fl-all:texto(Marcar estos)'), 'sigue diciendo «todos»'); await p.pulsa('#fl-all'); await p.hasta(async () => (await p.texto('#fl-get')).startsWith('Descargar 10 '), 'marca otros'); await p.pulsa('#fl-get'); await p.hasta(() => p.hay('#msgs .ok'), 'no acaba'); const g = Object.keys(await p.js('window.__guardado()')); cierto(g.length === 10 && g.every((x) => x.includes('archivo 01')), 'guarda ' + g.join(', ')); });
w('Bajar', 'Ver los archivos › uno', 'uno solo lo baja el navegador, sin ZIP', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); await envia(p, id, COLORES); await abreLista(p); await p.pulsa('#fl .fi:texto(d notas.txt)'); await p.pulsa('#fl-get'); igual((await d.llega('d notas.txt')).toString(), 'x', 'contenido'); cierto(!(await p.hay('#files')), 'la lista se queda abierta'); });
w('Bajar', 'Ver los archivos › en un móvil (sin guardar en carpeta)', 'van en un ZIP solo con lo marcado', async (p) => {
  const id = await chat(p, 'Móvil'), yo = await invitado(p, id); await envia(p, id, MIL); await p.p.pide('Page.addScriptToEvaluateOnNewDocument', { source: 'delete window.showDirectoryPicker; delete Window.prototype.showDirectoryPicker; delete window.showSaveFilePicker; delete Window.prototype.showSaveFilePicker;' }); await web(p, id, yo); const d = await descargas(p); cierto(!(await p.hay('[data-act="dl-turbo"]')), 'ofrece guardar en carpeta y aquí no se puede');
  await abreLista(p); await p.pulsa('#fl-all'); cierto((await p.texto('#fl-get')).startsWith('Descargar 340'), 'todos: ' + (await p.texto('#fl-get'))); await p.pulsa('#fl-all'); cierto(await p.js(`document.querySelector('#fl-get').disabled`), 'sin marcar nada deja bajar'); await p.pulsa('#fl .fi:texto(archivo 000.txt)'); await p.pulsa('#fl .fi:texto(archivo 004.txt)'); await p.pulsa('#fl-get'); const z = deZip(await d.llega('Muchos.zip')); igual(Object.fromEntries(Object.entries(z).map(([k, x]) => [k, x.toString()])), { 'Muchos/nones/archivo 000.txt': 'soy 0', 'Muchos/nones/archivo 004.txt': 'soy 4' }, 'el ZIP');
});
w('Bajar', 'Miniaturas', 'salen sin pesar, y al pulsar se ve en grande con «Descargar» debajo', async (p) => {
  const { id } = await yaDentro(p), d = await descargas(p); const b = await envia(p, id, COLORES); await p.hasta(async () => (await p.js(`[...document.querySelectorAll('#msgs .foto img')].filter((i) => i.naturalWidth).length`)) === 3, 'no salen'); const r = await fetch(`http://127.0.0.1:${(await go(p, 'GetState')).port}/t/${b}/0?s=p`); cierto((await r.arrayBuffer()).byteLength < 30000, 'pesa demasiado');
  await p.pulsa('#msgs .foto', { n: 1 }); await p.hasta(() => p.hay('#zoom:texto(b verde.png)'), 'no se abre'); await p.hasta(`document.querySelector('#z-img').naturalWidth === 300`, 'no se ve en grande'); igual(await color(p, '#z-img'), 'verde', 'color'); await p.pulsa('#z-next'); await p.hasta(() => p.hay('#zoom:texto(c azul.png)'), 'no pasa'); await p.pulsa('#z-get'); igual(huella(await d.llega('c azul.png')), huella(AZUL), 'lo que baja'); await p.tecla('Escape'); cierto(!(await p.hay('#zoom')), 'no se cierra');
});
w('Bajar', 'Miniaturas', 'con el ahorro de datos puesto no se pide ninguna', async (p) => { const id = await chat(p, 'Ahorro'), yo = await invitado(p, id); await envia(p, id, COLORES); await p.p.pide('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'connection', { value: { saveData: true } })` }); await web(p, id, yo); await espera(500); cierto(await p.hay('#msgs .preview'), 'no salen los nombres'); igual(await p.js(`performance.getEntriesByType('resource').filter((x) => /\\/t\\//.test(x.name)).length`), 0, 'pedidas'); });
w('Bajar', 'Descargar (turbo)', 'uno grande llega entero, y si no eliges dónde no pasa nada', async (p) => { const { id } = await yaDentro(p); const g = crea('turbo.bin', randomBytes(30 << 20)); await envia(p, id, g); await p.hasta(() => p.hay('[data-act="dl-turbo"]'), 'no sale'); await p.js('window.__noElige = 1'); await p.pulsa('[data-act="dl-turbo"]'); await espera(200); cierto(await p.hay('[data-act="dl-turbo"]'), 'al no elegir se queda a medias'); await p.js('window.__noElige = 0'); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Descargado y verificado)'), 'no acaba', 15000); igual((await p.js('window.__guardado()'))['turbo.bin'], huella(readFileSync(g)), 'contenido'); }, { plazo: 40000 });
w('Bajar', 'Cancelar', 'para la descarga y deja volver a empezar', async (p) => { const { id } = await yaDentro(p); await envia(p, id, crea('cancela.bin', randomBytes(30 << 20))); await p.hasta(() => p.hay('[data-act="dl-turbo"]')); await lenta(p, 5); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('[data-act="dl-cancel"]'), 'no sale Cancelar'); await p.pulsa('[data-act="dl-cancel"]'); await espera(200); cierto(await p.hay('[data-act="dl-cancel"]:texto(¿Seguro?)'), 'la corta a la primera'); await p.pulsa('[data-act="dl-cancel"]'); await p.hasta(() => p.hay('[data-act="dl-turbo"]'), 'no vuelve el botón'); cierto((await p.js('window.__guardado()'))['cancela.bin'] !== huella(readFileSync(join(cosas, 'cancela.bin'))), 'la acaba igual'); await lenta(p); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Descargado y verificado)'), 'la segunda vez no acaba', 15000); }, { plazo: 40000, errores: NO });
w('Bajar', 'Reanudar', 'tras un corte sigue donde iba y llega entero', async (p) => { const { id } = await yaDentro(p); const g = crea('reanuda.bin', randomBytes(30 << 20)); await envia(p, id, g); await p.hasta(() => p.hay('[data-act="dl-turbo"]')); await p.js(`window.__n = 0; window.__pedido = 0; window.__red = async (u, o, f) => { if (/^\\/c\\//.test(u)) { if (window.__corta && window.__n++ > 0) throw new TypeError('Failed to fetch'); window.__pedido += +new URL(u, location.href).searchParams.get('len'); } return f(u, o); }; window.__corta = 1; 0`); await deprisa(p, 40); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('[data-act="dl-resume"]'), 'no ofrece reanudar', 15000); await p.js('window.__corta = 0; window.__pedido = 0'); await p.pulsa('[data-act="dl-resume"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Descargado y verificado)'), 'no acaba', 15000); cierto((await p.js('window.__pedido')) < 30 << 20, 'empieza de cero'); igual((await p.js('window.__guardado()'))['reanuda.bin'], huella(readFileSync(g)), 'contenido'); }, { plazo: 45000, errores: NO });
w('Bajar', 'Reanudar', 'si se llenó el disco y haces sitio, sigue', async (p) => { const { id } = await yaDentro(p); const g = crea('lleno.bin', randomBytes(30 << 20)); await envia(p, id, g); await p.hasta(() => p.hay('[data-act="dl-turbo"]')); const cuota = (n) => p.p.pide('Storage.overrideQuotaForOrigin', { origin: new URL(origen).origin, ...(n ? { quotaSize: n } : {}) }); const origen = await p.js('location.origin'); await cuota(12 << 20); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('[data-act="dl-resume"]'), 'no falla con el disco lleno', 15000); await cuota(0); await p.pulsa('[data-act="dl-resume"]'); await espera(4000); cierto(await p.hay('#msgs .ok:texto(Descargado y verificado)'), 'vuelve a fallar siempre: ' + (await p.texto('#msgs .bad'))); }, { plazo: 45000, errores: NO });
w('Bajar', 'Un archivo que cambió después de mandarlo', 'llega la versión nueva entera, o avisa', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); crea('Proyecto/memoria.docx', 'versión 1'); const b = await envia(p, id, join(cosas, 'Proyecto')); void b; await espera(1100); const nueva = 'versión 2, con dos páginas más de texto'; crea('Proyecto/memoria.docx', nueva); await p.hasta(() => p.hay('a[data-act="dl-normal"]:texto(ZIP)')); await p.pulsa('a[data-act="dl-normal"]:texto(ZIP)'); const z = deZip(await d.llega('Proyecto.zip')); igual(z['Proyecto/memoria.docx'].toString('utf8'), nueva, 'el documento'); });
w('Bajar', 'Un archivo que ya no está en el PC', 'lo explica con una página normal', async (p) => { const { id } = await yaDentro(p); const f = crea('efímero.txt', 'x'); await envia(p, id, f); rmSync(f); await p.hasta(() => p.hay('[data-act="dl-normal"]')); await p.pulsa('[data-act="dl-normal"]'); await p.hasta(async () => (await p.texto()).includes('El archivo ya no está'), 'no lo explica'); }, { errores: NO });
w('Bajar', 'Una carpeta a la que le falta un archivo', 'dice cuál falta, no que falla la conexión', async (p) => { const { id } = await yaDentro(p); crea('Faltan/a.txt', 'a'); const f = crea('Faltan/b.txt', 'b'); await envia(p, id, join(cosas, 'Faltan')); rmSync(f); await p.hasta(() => p.hay('[data-act="dl-turbo"]')); await deprisa(p, 40); await p.pulsa('[data-act="dl-turbo"]'); await p.hasta(() => p.hay('#msgs .fc-st.bad'), 'no dice nada', 15000); cierto(/b\.txt|ya no est/.test(await p.texto('#msgs .fc-st.bad')), 'dice: ' + (await p.texto('#msgs .fc-st.bad'))); }, { plazo: 40000, errores: NO });
w('Bajar', 'Un archivo vacío', 'también se baja', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); await envia(p, id, crea('nada.txt', '')); await p.hasta(() => p.hay('[data-act="dl-normal"]')); await p.pulsa('[data-act="dl-normal"]'); igual((await d.llega('nada.txt')).length, 0, 'tamaño'); });
w('Bajar', 'Tres archivos con nombres que chocan', 'el ZIP trae los tres con nombres distintos', async (p) => { const { id } = await yaDentro(p), d = await descargas(p); const r = ['X/a.txt', 'Y/a (2).txt', 'Z/a.txt'].map((n, i) => crea('choca/' + n, 'soy ' + i)); await envia(p, id, ...r); await p.hasta(() => p.hay('a[data-act="dl-normal"]:texto(ZIP)')); await p.pulsa('a[data-act="dl-normal"]:texto(ZIP)'); await espera(800); const [zip] = readdirSync(d.dir).filter((x) => /\.zip$/.test(x)); igual(Object.values(deZip(readFileSync(join(d.dir, zip)))).map((x) => x.toString()).sort(), ['soy 0', 'soy 1', 'soy 2'], 'archivos'); });
w('Bajar', 'Envío retirado', 'la tarjeta lo dice y ya no hay botón', async (p) => { const { id } = await yaDentro(p); const b = await envia(p, id, PDF); await p.hasta(() => p.hay('[data-act="dl-normal"]')); await go(p, 'DeleteBundle', id, b); await p.hasta(() => p.hay('#msgs .fc-n:texto(Envío retirado)'), 'no lo dice'); cierto(!(await p.hay('[data-act="dl-normal"]')), 'sigue el botón'); });
w('Los dos lados a la vez', 'Enviar desde la web y descargar en la ventana', 'se ve en los dos sitios', async (p) => { const id = await nuevo(p, 'Los dos'), yo = await invitado(p, id, 'Marta'), nombre = (await sala(p, id)).name; await otra(p, async (q) => { await web(q, id, yo); await q.sueltaArchivos('#msgs', [PDF]); await p.hasta(() => p.hay('#msgs [data-act="accept"]'), 'no llega a la ventana'); cierto((await p.texto('#r-sub')).includes('Marta está conectado'), await p.texto('#r-sub')); await p.pulsa('#msgs [data-act="accept"]'); await p.hasta(() => p.hay('#msgs .ok:texto(Recibido y verificado)'), 'no acaba en la ventana', 8000); await q.hasta(() => q.hay('#msgs .ok:texto(Entregado a Ana)'), 'no acaba en la web'); }); igual(huella(readFileSync(recibidos(p, nombre, 'informe final ñ.pdf'))), huella(readFileSync(PDF)), 'contenido'); });

const lista = (p) => p.hasta(`document.querySelectorAll('.ritem').length > 0 && !document.querySelector('#room').hidden`, 'no sale la lista de chats');
await correr('turbosend', [
  { en: ventana('turbosend', { preparar: lista }), casos },
  { en: ventana('turbosend', { preparar: lista, tam: [1100, 760] }), casos: enWeb },
], { obreros: 1 });
