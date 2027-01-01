// TurboDL botón a botón: la ventanita, el gestor y lo que hace la extensión por detrás.
//
// Hay dos formas de probar, según el caso:
//   - Con el motor de mentira de qa/extensiones/turbodl.js (no baja nada) y un espía delante, que apunta
//     cada orden que le llega al motor y a Chrome con sus datos. Aquí se mira que cada botón pida lo que toca.
//   - Con el motor de verdad de esta carpeta (se compila) bajando archivos pequeños de un servidor de este
//     PC a una carpeta temporal. Aquí se mira que el archivo quede entero y que no sobre nada.
// Nada sale a Internet ni se guarda en Descargas.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXTENSIONES, lee } from '../extensiones.mjs';
import { aislado, go } from '../lib/puente.mjs';
import { cierto, correr, espera, extension, igual } from './_base.mjs';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MB = 1024 * 1024, GRANDE = 734003200; // 700 MB: lo que dicen pesar los archivos de muestra

// ================================================================= servidor de archivos
// /ok/nombre       dice que pesa 700 MB y que se puede bajar por partes
// /real/nombre     bytes de verdad (?mb=  ?ritmo= MB/s por conexión  ?sinpartes  ?v= otra versión)
//                  (?sinetag en cualquiera de las dos: no dice qué versión del archivo es)
// /lento/nombre    tarda 4 s en contestar     /web, /entrar/informe.pdf   una página en vez de un archivo
// /disp/…          el nombre viene en la cabecera    /codigo/404/nombre   contesta ese error
// Con srv.sinRed puesto corta todo lo que le llega, como si se cayera la conexión.
const BYTES = (() => { const b = Buffer.alloc(24 * MB); for (let i = 0, x = 7; i < b.length; i += 4) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; b.writeUInt32LE(x, i); } return b; })();
const huella = (b) => createHash('sha256').update(b).digest('hex');
const pedidos = []; // lo que ha llegado: {ruta, rango, referer}
const srv = createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), [, tipo, ...resto] = u.pathname.split('/');
  pedidos.push({ ruta: req.url, rango: req.headers.range || '', referer: req.headers.referer || '' });
  if (motor.atiende(req, res, u)) return;
  if (srv.sinRed) return void req.socket.destroy();
  const web = () => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<h1>Entra con tu cuenta</h1>'); };
  const uno = (nombre, extra = {}) => { res.writeHead(206, { 'content-type': 'application/octet-stream', 'content-range': `bytes 0-0/${GRANDE}`, 'content-length': 1, ...(u.searchParams.has('sinetag') ? {} : { etag: `"${encodeURIComponent(nombre)}"` }), ...extra }); res.end('x'); };
  if (tipo === 'ok') return uno(resto.join('/'));
  if (tipo === 'lento') return void setTimeout(() => uno(resto.join('/')), 4000);
  if (tipo === 'disp') return uno('disp', { 'content-disposition': Buffer.from(u.searchParams.get('c'), 'utf8').toString('latin1') });
  if (tipo === 'codigo') { res.writeHead(+resto[0], { 'content-type': 'text/plain' }); return res.end('no'); }
  if (tipo === 'web' || tipo === 'entrar') return web();
  if (tipo !== 'real') { res.writeHead(404); return res.end(); }
  const n = Math.round((+u.searchParams.get('mb') || 1) * MB), ritmo = +u.searchParams.get('ritmo') || 0;
  const marca = u.searchParams.has('sinetag') ? '' : `"v${u.searchParams.get('v') || 1}"`, otro = req.headers['if-range'] && req.headers['if-range'] !== marca; // ya no es el mismo archivo: se manda entero
  const m = !u.searchParams.has('sinpartes') && !otro && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (m && +m[1] >= n) { res.writeHead(416, { 'content-range': `bytes */${n}` }); return res.end(); }
  let a = m ? +m[1] : 0; const z = m ? Math.min(n - 1, m[2] ? +m[2] : n - 1) : n - 1;
  res.writeHead(m ? 206 : 200, { 'content-type': 'application/octet-stream', ...(marca ? { etag: marca } : {}), 'content-length': z - a + 1, ...(m ? { 'content-range': `bytes ${a}-${z}/${n}` } : {}) });
  const manda = () => {
    if (srv.sinRed) req.socket.destroy();
    if (res.destroyed) return;
    const b = Math.min(z + 1, a + 65536);
    res.write(BYTES.subarray(a, b)); a = b;
    if (a > z) return res.end();
    if (ritmo) setTimeout(manda, 65536 / (ritmo * MB) * 1000); else setImmediate(manda);
  };
  manda();
});

// ================================================================= motor de verdad
// El TurboDL.exe de esta copia, hablando por su entrada y su salida igual que con Chrome. La extensión le llega
// por este servidor (Chrome solo deja hablar con lo que está en el registro, y el registro no se toca).
const motor = {
  hijos: new Map(), exe: '', base: '',
  compila() { return (this.compilando ??= this.compilar()); },
  async compilar() {
    this.base = mkdtempSync(join(tmpdir(), 'turboqa-datos-'));
    const exe = join(this.base, 'turbodl-qa.exe'), r = await go(['build', '-o', exe, '.'], { cwd: join(RAIZ, 'turbodl', 'native') });
    if (r.codigo) throw new Error('No compila el motor de TurboDL:\n' + r.salida.slice(-1500));
    this.exe = exe;
  },
  atiende(req, res, u) {
    if (!u.pathname.startsWith('/motor/')) return false;
    const n = u.searchParams.get('n'); // cada vez que la extensión abre el motor es un proceso nuevo
    if (u.pathname === '/motor/abre') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      this.compila().then(() => {
        const p = spawn(this.exe, ['chrome-extension://loafabaafjgjbfobghcldnkofbjjficn/'], { cwd: this.base, windowsHide: true, env: { ...aislado(this.base), TURBOQA_CARPETA: join(this.base, 'elegida') }, stdio: ['pipe', 'pipe', 'ignore'] });
        this.hijos.set(n, p); this.actual = p;
        let buf = Buffer.alloc(0);
        p.stdout.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32LE(0)) { const n = buf.readUInt32LE(0); res.write(buf.subarray(4, 4 + n) + '\n'); buf = buf.subarray(4 + n); } });
        p.stdin.on('error', () => {});
        p.on('exit', () => res.end());
        res.on('close', () => p.stdin.end());
      }, (e) => { console.log(e.message); res.end(); });
      return true;
    }
    let txt = ''; req.setEncoding('utf8'); req.on('data', (d) => { txt += d; });
    req.on('end', async () => {
      for (let i = 0; i < 400 && !this.hijos.has(n); i++) await espera(50);
      const b = Buffer.from(txt), largo = Buffer.alloc(4); largo.writeUInt32LE(b.length);
      this.hijos.get(n)?.stdin.write(Buffer.concat([largo, b])); res.end();
    });
    return true;
  },
  cierra() { for (const p of this.hijos.values()) p.kill(); if (this.base) try { rmSync(this.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows aún lo tiene cogido */ } },
};
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
srv.unref();
const SRV = `http://127.0.0.1:${srv.address().port}`;
const ok = (n) => `${SRV}/ok/${encodeURIComponent(n)}`;

// ================================================================= espía del programa de fondo
const ESPIA = `
{
  const D = globalThis.__dl = { ordenes: [], avisos: [], chrome: [], responde: {}, sinMotor: false };
  const deMentira = chrome.runtime.connectNative;
  const deVerdad = () => { // el motor compilado, al otro lado de PUENTE
    const oye = [], cae = [], n = '?n=' + crypto.randomUUID(); let cola = Promise.resolve();
    fetch(PUENTE + '/motor/abre' + n).then(async (r) => {
      const l = r.body.pipeThrough(new TextDecoderStream()).getReader(); let t = '';
      for (;;) { const { done, value } = await l.read(); if (done) break; t += value; for (let i; (i = t.indexOf('\\n')) >= 0; t = t.slice(i + 1)) { const m = JSON.parse(t.slice(0, i)); oye.forEach((f) => f(m)); } }
    }).catch(() => {}).then(() => cae.forEach((f) => f()));
    return { postMessage(m) { cola = cola.then(() => fetch(PUENTE + '/motor/orden' + n, { method: 'POST', body: JSON.stringify(m) })).catch(() => {}); }, disconnect() {}, onMessage: { addListener: (f) => oye.push(f) }, onDisconnect: { addListener: (f) => cae.push(f) } };
  };
  chrome.runtime.connectNative = (h) => {
    const port = PUENTE ? deVerdad() : deMentira(h), envia = port.postMessage, oye = [], cae = [], add = port.onMessage.addListener, addCae = port.onDisconnect.addListener;
    port.onMessage = { addListener: (f) => { oye.push(f); add(f); } };
    port.onDisconnect = { addListener: (f) => { cae.push(f); addCae(f); } };
    D.manda = (m) => oye.forEach((f) => f(m)); // un aviso del motor
    D.corta = () => cae.forEach((f) => f());   // el motor se cierra de golpe
    port.postMessage = (m) => {
      D.ordenes.push(m);
      if (m.cmd === 'hello') { chrome.storage.local.get('qaSinMotor').then((x) => { D.sinMotor = !!x.qaSinMotor; if (D.sinMotor) D.corta(); else envia(m); }); return; }
      if (D.sinMotor) { setTimeout(D.corta, 5); return; }
      if (D.responde[m.cmd]) { setTimeout(() => D.manda({ type: 'reply', reqId: m.reqId, ok: false, error: D.responde[m.cmd] }), 5); return; }
      envia(m);
    };
    return port;
  };
  // Nada de lo que se le pide a Chrome llega a hacerse: se apunta.
  let n = 500; D.items = {};
  chrome.notifications.create = (id, o, f) => { D.avisos.push({ id, titulo: o.title, texto: o.message, botones: (o.buttons || []).map((b) => b.title) }); f?.(id); return Promise.resolve(id); };
  chrome.downloads.download = async (o) => { D.chrome.push(['download', o]); if (D.responde.download) throw new Error(D.responde.download); D.items[++n] = o; return n; };
  chrome.downloads.cancel = async (id) => { D.chrome.push(['cancel', id]); };
  chrome.downloads.erase = async (q) => { D.chrome.push(['erase', q.id]); return [q.id]; };
  chrome.downloads.search = async (q) => (D.items[q.id] ? [{ id: q.id, state: 'complete', exists: true, filename: 'C:\\\\Users\\\\Ejemplo\\\\Downloads\\\\' + D.items[q.id].filename, fileSize: 1 * 1048576 }] : []);
  chrome.tabs.create = async (o) => { D.chrome.push(['pestaña', o.url]); return { id: 1 }; };
  // Para llamar a lo que Chrome llamaría (una descarga nueva, el menú, el atajo, un clic en un aviso).
  for (const [ns, ev] of [['downloads', 'onDeterminingFilename'], ['downloads', 'onChanged'], ['contextMenus', 'onClicked'], ['commands', 'onCommand'], ['notifications', 'onClicked'], ['notifications', 'onButtonClicked'], ['runtime', 'onStartup']]) {
    const e = chrome[ns][ev], add = e.addListener.bind(e);
    e.addListener = (f) => { D[ns + '.' + ev] = f; add(f); };
  }
}
`;
const INFORME = join(RAIZ, 'qa', 'informe');
mkdirSync(INFORME, { recursive: true });
// Con el puerto en el nombre: varias tandas a la vez (--parte) no se pisan.
const FALSOS = ['mentira', 'verdad'].map((n) => join(INFORME, `turbodl-${n}-${srv.address().port}.js`));
for (const [i, puente] of ['', SRV].entries()) writeFileSync(FALSOS[i], `const PUENTE = ${JSON.stringify(puente)};\n${lee('turbodl.js')}\n${ESPIA}`);
for (const [id, nuevo, falso] of [['turbodl-ventanita', 'dl-ventanita', 'mentira'], ['turbodl-gestor', 'dl-gestor', 'mentira'], ['turbodl-gestor', 'dl-motor', 'verdad']]) {
  EXTENSIONES.push({ ...EXTENSIONES.find((x) => x.id === id), id: nuevo, falso: `../informe/turbodl-${falso}-${srv.address().port}.js` });
}

// ================================================================= ayudas
/** Ejecuta algo en el programa de fondo de la extensión. */
async function fondo(p, expr) {
  const f = p.fuente, nav = f.nav;
  for (let i = 0; ; i++) {
    const { targetInfos } = await nav.pide('Target.getTargets');
    const t = targetInfos.find((x) => x.type === 'service_worker' && x.url.startsWith(f.url));
    if (!t) { if (i > 40) throw new Error('El programa de fondo no arranca'); await p.js("chrome.runtime.sendMessage({ target: 'background', cmd: 'nada' }).catch(() => {}), 1"); await espera(150); continue; }
    if (f.swId !== t.targetId) { f.sw = (await nav.pide('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId; f.swId = t.targetId; }
    const r = await nav.pide('Runtime.evaluate', { expression: `(async () => { for (let i = 0; !self.turbodl && i < 100; i++) await new Promise((r) => setTimeout(r, 50)); return (${expr}); })()`, awaitPromise: true, returnByValue: true }, f.sw);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
}
const lista = (p) => fondo(p, 'turbodl.list()');
const baja = async (p, nombre) => (await lista(p)).downloads.find((d) => d.filename.startsWith(nombre));
const hecha = async (p, nombre) => (await lista(p)).history.find((d) => d.filename.startsWith(nombre));
const ajustes = (p) => fondo(p, 'turbodl.getSettings()');
// Sin contar la pregunta del aspecto, que sale sola al abrir.
const ordenes = async (p, cmd) => (await fondo(p, '__dl.ordenes')).filter((o) => (cmd ? o.cmd === cmd : o.cmd !== 'aspecto'));
const aChrome = async (p, que) => (await fondo(p, '__dl.chrome')).filter((x) => !que || x[0] === que).map((x) => x[1]);
const avisos = (p) => fondo(p, '__dl.avisos');
const anade = (p, url) => fondo(p, `turbodl.addUrl(${JSON.stringify(url)})`);
const pon = (p, a) => fondo(p, `turbodl.setSettings(${JSON.stringify(a)})`);
const motorDice = (p, m) => fondo(p, `(__dl.manda(${JSON.stringify(m)}), 1)`);
/** Cambia algo guardado de una descarga, como lo haría la extensión. */
const retoca = (p, tienda, id, v) => p.js(`(async () => { const db = await import(chrome.runtime.getURL('lib/db.js')); ${tienda === 'history' ? `await db.put('history', ${JSON.stringify(v)})` : `await db.patch('${tienda}', ${id}, ${JSON.stringify(v)})`}; const c = new BroadcastChannel('turbodl'); c.postMessage({ type: 'changed' }); c.close(); })()`);
const hastaQue = async (p, f, que, ms) => p.hasta(f, que, ms);
const estado = async (p, nombre, e, ms) => {
  await hastaQue(p, async () => (await baja(p, nombre))?.status === e, `«${nombre}» no llega a «${e}»`, ms);
  // La tarjeta se redibuja un momento después: sin esperarla, el siguiente clic caería en los botones viejos.
  await p.hasta(`(() => { const c = [...document.querySelectorAll('.card')].find((x) => x.querySelector('.name').textContent.startsWith(${JSON.stringify(nombre)})); return !c || c.dataset.status === '${e}'; })()`, '', 1500).catch(() => {});
};

const SEMILLAS = ['informe trimestral.pdf', 'informe de gastos.xlsx', 'copia de seguridad.zip', 'película de las vacaciones.mkv', 'instalador.exe'];
/** Deja la extensión como al principio, con estas descargas (por el nombre, el motor de mentira
 *  termina los «informe», pausa las «pel…», da error en «instalador» y sigue bajando las demás). */
const con = ({ semillas = SEMILLAS, pone, url, espera: ms = 250, luego } = {}) => ({
  siembra: false, ...(url ? { url } : {}),
  async preparar(p, pag) {
    await fondo(p, `(async () => {
      const t = turbodl; __dl.responde = {}; __dl.sinMotor = false; __qa.faltan.clear();
      await t.pumpNative();
      for (const d of (await t.list()).downloads) await t.cancel(d.id).catch(() => {});
      await t.setSettings(${JSON.stringify({ enabled: true, minSizeMB: 10, connections: 6, maxTotalConnections: 12, excludedDomains: [], engine: 'auto', nativeConnections: 16, nativeMaxActive: 4, nativeDir: '', dirs: {}, notify: true, limit: 'off', limitSoft: 0, limitMB: 5, ...pone })});
      return 1;
    })()`);
    await p.js("localStorage.clear(); chrome.runtime.sendMessage({ target: 'background', cmd: 'clearHistory' })");
    for (const s of semillas) await anade(p, /^https?:/.test(s) ? s : ok(s));
    await espera(semillas.length ? 120 : 20);
    if (luego) await luego(p);
    await fondo(p, '(__dl.ordenes.length = __dl.avisos.length = __dl.chrome.length = 0, 1)');
    const u = await pag.js('location.href');
    await pag.ir(u); await espera(ms);
  },
});
/** Un botón de la tarjeta (gestor) o de la fila (ventanita) de esa descarga. */
async function en(p, nombre, boton) {
  const n = JSON.stringify(nombre);
  await p.hasta(`[...document.querySelectorAll('.card .name, .dl .dl-name')].some((e) => e.textContent.startsWith(${n}))`, `no sale «${nombre}»`);
  await p.js(`(() => { document.querySelectorAll('[data-qa]').forEach((e) => e.removeAttribute('data-qa')); [...document.querySelectorAll('.card, .dl')].find((e) => e.querySelector('.name, .dl-name').textContent.startsWith(${n})).setAttribute('data-qa', '1'); })()`);
  const sel = `[data-qa]${boton ? ` button[title="${boton}"]` : ''}`;
  // Al cambiar de estado, los botones tardan un momento en salir y otro en hacer caso (por los dobles clics).
  if (boton) for (let i = 0; i < 25 && (!(await p.hay(sel)) || await p.hay('[data-qa][data-nuevo], [data-qa] [data-nuevo]')); i++) await espera(40);
  return sel;
}
async function pulsaEn(p, nombre, boton, o) {
  for (let i = 0; ; i++) {
    try { return await p.pulsa(await en(p, nombre, boton), o); } catch (e) { // la tarjeta se estaba volviendo a dibujar
      if (i > 3 || !/lo tapa|no está/.test(e.message)) throw e;
      await espera(120);
    }
  }
}
const nombres = (p, sel) => p.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((e) => e.textContent)`);
/** Una descarga que empieza en Chrome. Devuelve si TurboDL se la queda. */
async function bajaChrome(p, url, o = {}) {
  const item = { id: 900, url, finalUrl: url, referrer: '', totalBytes: GRANDE, mime: 'application/octet-stream', filename: decodeURIComponent(new URL(url).pathname.split('/').pop()), incognito: false, ...o };
  const r = await fondo(p, `(async () => {
    const antes = (await turbodl.list()).downloads.length; let n = 0;
    await new Promise((ok) => { __dl['downloads.onDeterminingFilename'](${JSON.stringify(item)}, () => { n++; ok(); }); setTimeout(ok, 9000); });
    await new Promise((r) => setTimeout(r, 60));
    return { soltadas: n, cancelada: __dl.chrome.some((x) => x[0] === 'cancel' && x[1] === 900), nuevas: (await turbodl.list()).downloads.length - antes };
  })()`);
  igual(r.soltadas, 1, 'veces que se le contesta a Chrome');
  return r;
}
const escribeAjuste = async (p, campo, v) => { await p.escribe(`[name="${campo}"]`, String(v)); await p.tecla('Tab'); await espera(80); };
/** Un clic con Ctrl (2) o Mayús (8) apretado. */
async function clicCon(p, sel, mods) {
  const c = await p.punto(sel);
  for (const type of ['mousePressed', 'mouseReleased']) await p.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, modifiers: mods });
  await espera(60);
}
/** El nombre de la tarjeta: un sitio donde pulsarla sin darle a ningún botón. */
const tarjeta = async (p, nombre) => `${await en(p, nombre)} :is(.name, .dl-name)`;
/** Una opción del menú ⋮ (o del botón derecho, que es el mismo). */
async function opcion(p, nombre, texto, { derecho = false } = {}) {
  for (let i = 0; ; i++) { // si la lista cambia de alto justo entonces, el menú se cierra
    if (derecho) await p.derecho(await tarjeta(p, nombre)); else await pulsaEn(p, nombre, 'Más opciones');
    await p.hasta(() => p.hay('.menu[role=menu]'), 'no sale el menú');
    const hay = await opciones(p);
    try { return await p.pulsa(`.menu button:texto(${texto})`); } catch (e) { if (i > 1) throw new Error(`${e.message} (había: ${hay.join(', ')})`); await espera(300); }
  }
}
const opciones = (p) => p.js("[...document.querySelectorAll('.menu[role=menu] button')].map((b) => b.querySelector('span').textContent)");
const aviso = (p, t) => p.hasta(async () => (t instanceof RegExp ? t.test(await p.texto('.toast span')) : (await p.texto('.toast span')) === t), `no sale el aviso «${t}»`);
const diceTarjeta = (p, nombre, re, ms) => p.hasta(async () => re.test(await p.texto(await en(p, nombre))), `la tarjeta de «${nombre}» no dice ${re}`, ms);
/** El foco, a una tarjeta o fila. */
const enfoca = async (p, nombre) => p.js(`document.querySelector(${JSON.stringify(await en(p, nombre))}).focus()`);
/** Lo mismo que Ctrl+V, sin tocar el portapapeles de Windows. */
const pega = async (p, texto, html = '') => { await p.js(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(texto)}); ${html ? `d.setData('text/html', ${JSON.stringify(html)});` : ''} (document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await espera(80); };
/** Un TurboDL.exe de los de antes de que supiera mover archivos, elegir carpeta o limitar la velocidad. */
async function motorDeAntes(p, si = true) {
  await fondo(p, `(__qa.viejo = ${si}, __dl.corta?.(), 1)`);
  await p.js("chrome.runtime.sendMessage({ target: 'background', cmd: 'detectNative' })");
  await p.hasta(async () => !!(await p.js("chrome.storage.local.get('engine').then((s) => s.engine?.features?.includes('move'))")) === !si, 'no se entera del motor que hay');
}
const conMotorDeAntes = (o) => ({ siembra: false, async preparar(p, pag) { await motorDeAntes(p); await con({ semillas: [], ...o }).preparar(p, pag); } });
const TERMINADAS = (n) => (p) => p.js(`import(chrome.runtime.getURL('lib/db.js')).then((db) => db.change('history', { del: [], put: Array.from({ length: ${n} }, (_, i) => ({ id: 20000 + i, filename: 'archivo ' + i + '.zip', path: 'C:\\\\x\\\\' + i + '.zip', size: 5e7, url: 'https://web.example/' + i, native: true, createdAt: 1, completedAt: 1000 + i, activeMs: 2000 })) }))`);
const DIA = 86_400_000;
/** Terminadas de varias clases y fechas, para buscar y filtrar. */
const VARIADAS = (p) => p.js(`import(chrome.runtime.getURL('lib/db.js')).then((db) => db.change('history', { del: [], put: [
  ['Película de verano.mkv', 4e9, 0], ['canción.mp3', 8e6, 2], ['Factura enero.pdf', 2e5, 3], ['copia vieja.zip', 9e8, 40], ['foto playa.jpg', 3e6, 1], ['programa.exe', 7e7, 90], ['factura febrero.pdf', 3e5, 0],
].map(([filename, size, dias], i) => ({ id: 9200 + i, filename, size, path: 'C:\\\\x\\\\' + filename, url: 'https://web.example/' + i, native: true, createdAt: 1, completedAt: Date.now() - dias * ${DIA} - i * 1000, activeMs: 2000 })) }))`);

// ================================================================= la ventanita
const ventanita = [
  { donde: 'Ventanita', boton: 'Interruptor', debe: 'apagarlo lo guarda, lo dice y pone OFF en el icono; encenderlo lo deja como estaba',
    async prueba(p) {
      igual(await p.valor('#enabled'), true, 'empieza encendido');
      await p.pulsa('.switch');
      await p.hasta(async () => (await ajustes(p)).enabled === false, 'no se guarda apagado');
      igual(await p.texto('#state-text'), 'Apagado: ahora descarga Chrome', 'texto');
      await fondo(p, 'turbodl.list().then(async () => { for (const d of (await turbodl.list()).downloads) await turbodl.cancel(d.id); })');
      await p.hasta(async () => (await fondo(p, 'chrome.action.getBadgeText({})')) === 'OFF', 'el icono no pone OFF');
      await p.pulsa('.switch');
      await p.hasta(async () => (await ajustes(p)).enabled === true, 'no se vuelve a encender');
      await p.hasta(async () => (await p.texto('#state-text')) === 'Encendido', 'no dice que está encendido');
    } },
  { donde: 'Ventanita', boton: 'Cuántas bajan', debe: 'cuenta las que están bajando de todas las que hay, no las pausadas ni las que han fallado', async prueba(p) { igual(await p.texto('#state-text'), 'Bajando 1 de 3', 'texto'); await pulsaEn(p, 'copia', 'Pausar'); await p.hasta(async () => (await p.texto('#state-text')) === '3 sin terminar', 'al pausarla no cambia'); } },
  { donde: 'Ventanita', boton: 'Velocidad', debe: 'enseña la velocidad que manda el motor y se apaga sola cuando deja de llegar',
    async prueba(p) {
      const d = await baja(p, 'copia');
      await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: 1e8, size: GRANDE, speed: 48e6, eta: 12, connections: 16, segments: [] } });
      await p.hasta(async () => (await p.texto('#speed')) === '45,8 MB/s', 'no sale la velocidad');
      cierto(/13 % · 45,8 MB\/s · quedan 12 s/.test(await p.texto(await en(p, 'copia'))), 'la fila no dice porcentaje, velocidad y lo que queda: ' + await p.texto(await en(p, 'copia')));
      await p.hasta(async () => (await p.texto('#speed')) === '—', 'la velocidad se queda puesta', 5000);
    } },
  { donde: 'Ventanita', boton: 'Lista', debe: 'enseña tres: primero la que baja, luego la que ha fallado y la pausada', async prueba(p) { igual(await nombres(p, '.dl-name'), ['copia de seguridad.zip', 'instalador.exe', 'película de las vacaciones.mkv'], 'lista'); } },
  { donde: 'Ventanita', boton: 'Lista', debe: 'sin nada en marcha enseña las últimas terminadas con lo que pesan, y nada de velocidad', en: con({ semillas: SEMILLAS.slice(0, 2) }), async prueba(p) { igual(await nombres(p, '.dl-name'), ['informe de gastos.xlsx', 'informe trimestral.pdf'], 'lista'); cierto((await p.texto('.dl-meta')).includes('700 MB'), 'no dice lo que pesa'); cierto(!(await p.hay('#now')), 'sale la velocidad sin nada bajando'); } },
  { donde: 'Ventanita', boton: 'Lista vacía', debe: 'dice que aún no hay descargas y cómo empezar', en: con({ semillas: [] }), async prueba(p) { cierto(/^Aún no hay descargas\. .*clic derecho/.test(await p.texto('#recent-empty')), 'aviso: ' + await p.texto('#recent-empty')); } },
  { donde: 'Ventanita', boton: 'Una fila', debe: 'abre el gestor y se cierra', async prueba(p) { await p.pulsa(await tarjeta(p, 'copia')); await p.hasta(() => p.llamo('window.close'), 'no se cierra'); cierto((await aChrome(p, 'pestaña'))[0]?.endsWith('/manager.html'), 'no abre el gestor'); } },
  { donde: 'Ventanita', boton: 'Una fila, con el teclado', debe: 'se llega con el tabulador y Enter la abre', async prueba(p) { await p.js("document.querySelector('#all-btn').focus()"); await p.tecla('Tab'); cierto(await p.js("document.activeElement.classList.contains('dl')"), 'el tabulador no llega a la fila'); await p.tecla('Enter'); await p.hasta(() => p.llamo('window.close'), 'Enter no la abre'); igual((await aChrome(p, 'pestaña')).length, 1, 'pestañas'); } },
  { donde: 'Ventanita', boton: 'Abrir gestor', debe: 'abre el gestor en una pestaña y se cierra', async prueba(p) { await p.pulsa('#open-manager'); await p.hasta(() => p.llamo('window.close'), 'no se cierra'); igual((await aChrome(p, 'pestaña')).length, 1, 'pestañas abiertas'); } },
  { donde: 'Ventanita', boton: 'Ajustes', debe: 'abre el gestor por los ajustes', async prueba(p) { await p.pulsa('#open-settings'); await p.hasta(() => p.llamo('window.close'), 'no se cierra'); cierto((await aChrome(p, 'pestaña'))[0]?.endsWith('/manager.html#ajustes'), 'abre: ' + (await aChrome(p, 'pestaña'))[0]); } },
  { donde: 'Ventanita', boton: 'Pausar', debe: 'le dice al motor que pare esa y el botón pasa a Reanudar',
    async prueba(p) {
      const d = await baja(p, 'copia');
      await pulsaEn(p, 'copia', 'Pausar');
      await estado(p, 'copia', 'paused');
      igual((await ordenes(p, 'pause')).map((o) => o.id), [d.id], 'órdenes de pausa');
      await p.hasta(async () => p.hay(await en(p, 'copia', 'Reanudar')), 'no sale Reanudar');
      igual((await aChrome(p, 'pestaña')).length, 0, 'además abre el gestor');
    } },
  { donde: 'Ventanita', boton: 'Pausar una que no se puede seguir a medias', debe: 'avisa de que empieza de cero y pide otro clic', en: con({ semillas: ['entero.zip'] }),
    async prueba(p) {
      await pulsaEn(p, 'entero', 'Pausar');
      cierto(/Si la pausas, empieza de cero/.test(await p.texto(await en(p, 'entero'))), 'no avisa');
      igual((await ordenes(p, 'pause')).length, 0, 'la ha pausado sin preguntar');
      await espera(400); await p.pulsa('[data-qa] .confirm'); await estado(p, 'entero', 'paused');
    } },
  { donde: 'Ventanita', boton: 'Reanudar', debe: 'sigue con lo que ya había, no de cero',
    async prueba(p) {
      const d = await baja(p, 'película');
      await pulsaEn(p, 'película', 'Reanudar');
      await p.hasta(async () => (await ordenes(p, 'start')).length > 0, 'no se le pide al motor');
      const o = (await ordenes(p, 'start'))[0];
      igual([o.id, o.partPath, o.url], [d.id, d.nativePartPath, d.url], 'orden');
      cierto(o.partPath.endsWith('.part'), 'no manda el archivo a medias');
    } },
  { donde: 'Ventanita', boton: 'Pausar todo y Reanudar todo', debe: 'para todas las que bajan y luego las sigue', en: con({ semillas: ['una.zip', 'dos.zip'] }),
    async prueba(p) {
      igual(await p.texto('#all-btn'), 'Pausar todo', 'botón'); await p.pulsa('#all-btn');
      await estado(p, 'una', 'paused'); await estado(p, 'dos', 'paused');
      await p.hasta(async () => (await p.texto('#all-btn')) === 'Reanudar todo', 'el botón no cambia'); await p.pulsa('#all-btn');
      await estado(p, 'una', 'downloading'); await estado(p, 'dos', 'downloading');
    } },
  { donde: 'Ventanita', boton: 'Límite de velocidad', debe: 'se pulsa la velocidad, se elige y le llega al motor; «Sin límite» lo quita',
    async prueba(p) {
      await p.pulsa('#speed-btn'); cierto(await p.hay('#limit'), 'no se abre');
      await p.pulsa('#limit label:texto(Hasta)'); await p.escribe('#limit-mb', '3'); await p.tecla('Enter');
      await p.hasta(async () => (await ordenes(p, 'setLimit')).at(-1)?.limit === 3 * MB, 'no le llega al motor');
      cierto(!(await p.hay('#limit')), 'Enter no lo cierra'); await p.hasta(async () => (await p.texto('#speed-cap')) === 'límite 3,00 MB/s', 'no dice el límite: ' + await p.texto('#speed-cap'));
      await p.pulsa('#speed-btn'); igual(await nombres(p, '#limit label.on input:checked + span'), ['Hasta  MB/s'], 'la que está puesta, marcada'); await p.pulsa('#limit label:texto(Sin límite)'); igual(await nombres(p, '#limit label.on'), ['Sin límite'], 'la marca no cambia');
      await p.hasta(async () => (await ordenes(p, 'setLimit')).at(-1)?.limit === 0, 'no se quita'); await p.hasta(async () => !/límite/.test(await p.texto('#speed-cap')), 'sigue diciendo que hay límite');
    } },
  { donde: 'Ventanita', boton: 'Reintentar', debe: 'lo vuelve a pedir y, si falla otra vez, vuelve a decirlo',
    async prueba(p) {
      const d = await baja(p, 'instalador');
      cierto((await p.texto(await en(p, 'instalador'))).includes('El archivo ya no existe en el servidor (404).'), 'no dice el error');
      await pulsaEn(p, 'instalador', 'Reintentar');
      await p.hasta(async () => (await ordenes(p, 'start')).some((o) => o.id === d.id), 'no se reintenta');
      await estado(p, 'instalador', 'error');
      await p.hasta(async () => p.hay(await en(p, 'instalador', 'Reintentar')), 'se queda sin botón para reintentar');
    } },
  { donde: 'Ventanita', boton: 'Descargar con Chrome', debe: 'dice lo que se pierde, pide otro clic y se la pasa a Chrome',
    async prueba(p) {
      await pulsaEn(p, 'instalador', 'Descargar con Chrome');
      cierto(/Empieza de cero y se pierden 294 MB/.test(await p.texto(await en(p, 'instalador'))), 'no dice lo que se pierde');
      igual((await aChrome(p, 'download')).length, 0, 'se la ha pasado sin preguntar');
      await espera(400); await p.pulsa('[data-qa] .confirm');
      await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no se la pasa'); cierto(!(await baja(p, 'instalador')), 'sigue en TurboDL');
    } },
  { donde: 'Ventanita', boton: 'Cancelar (un clic, o un doble clic)', debe: 'no borra: se pone rojo, dice lo que se pierde y a los 4 s se olvida',
    async prueba(p) {
      await p.pulsa(await en(p, 'copia', 'Cancelar'), { veces: 2 });
      cierto(await p.js("!!document.querySelector('[data-qa] .danger.confirm')"), 'no se pone rojo');
      cierto((await p.texto(await en(p, 'copia'))).includes('¿Cancelar y borrar 294 MB?'), 'no dice lo que se pierde');
      await espera(4300);
      cierto(await p.js("!document.querySelector('[data-qa] .danger.confirm')"), 'se queda armado');
      cierto(!(await p.texto(await en(p, 'copia'))).includes('¿Cancelar'), 'la pregunta se queda puesta');
      cierto(await baja(p, 'copia'), 'se ha borrado');
      igual((await ordenes(p, 'cancel')).length, 0, 'órdenes de cancelar');
    } },
  { donde: 'Ventanita', boton: 'Cancelar (y confirmarlo)', debe: 'le dice al motor que borre lo suyo y desaparece',
    async prueba(p) {
      const d = await baja(p, 'copia');
      await p.pulsa(await en(p, 'copia', 'Cancelar')); await espera(400); await p.pulsa('[data-qa] .danger');
      await p.hasta(async () => !(await baja(p, 'copia')), 'no se cancela');
      const o = (await ordenes(p, 'cancel'))[0];
      igual([o.id, o.partPath], [d.id, d.nativePartPath], 'orden');
      await p.hasta(async () => !(await nombres(p, '.dl-name')).includes('copia de seguridad.zip'), 'sigue en la lista');
    } },
  { donde: 'Ventanita', boton: 'Copiar enlace', debe: 'sale al pasar por la fila, lo copia, lo confirma y no abre el gestor',
    async prueba(p) {
      await p.encima(await tarjeta(p, 'copia')); await pulsaEn(p, 'copia', 'Copiar enlace de descarga');
      igual(await p.js('navigator.clipboard.readText()'), ok('copia de seguridad.zip'), 'portapapeles');
      igual(await p.atributo('[data-qa] .copy', 'title'), '¡Copiado!', 'confirmación');
      igual((await aChrome(p, 'pestaña')).length, 0, 'además abre el gestor');
    } },
  { donde: 'Ventanita', boton: 'Botón derecho en una fila', debe: 'saca las mismas opciones, con su nombre', async prueba(p) { await p.derecho(await tarjeta(p, 'película')); igual(await opciones(p), ['Copiar enlace', 'Reanudar', 'Cancelar'], 'opciones'); await p.pulsa('.menu button:texto(Reanudar)'); await p.hasta(async () => (await ordenes(p, 'start')).length > 0, 'no hace nada'); } },
  { donde: 'Ventanita', boton: 'Abrir y Mostrar en carpeta', debe: 'en las terminadas, le pide al motor ese archivo', en: con({ semillas: SEMILLAS.slice(0, 1) }),
    async prueba(p) {
      const h = await hecha(p, 'informe'); await pulsaEn(p, 'informe', 'Abrir'); await p.hasta(async () => (await ordenes(p, 'open'))[0]?.path === h.path, 'no se abre');
      await pulsaEn(p, 'informe', 'Mostrar en carpeta'); await p.hasta(async () => (await ordenes(p, 'show'))[0]?.path === h.path, 'no se enseña'); igual((await aChrome(p, 'pestaña')).length, 0, 'además abre el gestor');
    } },
  { donde: 'Ventanita', boton: 'Volver a bajar', debe: 'sale en vez de Abrir si el archivo ya no está, y la baja otra vez', en: con({ semillas: ['informe viejo.pdf'], luego: async (p) => { const h = await hecha(p, 'informe'); await fondo(p, `(__qa.faltan.add(${JSON.stringify(h.path)}), 1)`); } }),
    async prueba(p) { cierto(/Ya no está en su carpeta/.test(await p.texto(await en(p, 'informe'))), 'no lo dice'); cierto(!(await p.hay(await en(p, 'informe', 'Abrir'))), 'sigue Abrir'); await pulsaEn(p, 'informe', 'Volver a bajar'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no la baja'); } },
  { donde: 'Ventanita', boton: 'Si algo falla', debe: 'dice qué ha pasado y deja volver a pulsar',
    async prueba(p) {
      await fondo(p, "(__dl.responde.pause = 'TurboDL.exe no contesta. Prueba otra vez.', 1)");
      const s = await en(p, 'copia', 'Pausar');
      await p.pulsa(s);
      await p.hasta(async () => (await p.texto('#aviso')) === 'TurboDL.exe no contesta. Prueba otra vez.', 'no lo dice');
      igual(await p.js(`document.querySelector(${JSON.stringify(s)}).disabled`), false, 'botón apagado');
    } },
  { donde: 'Ventanita', boton: 'Atajo de teclado', debe: 'al pasar por el interruptor se ve el que hay puesto', async prueba(p) { const k = await p.js("chrome.commands.getAll().then((l) => l.find((c) => c.name === 'toggle-interception').shortcut)"); cierto((await p.atributo('#enabled-label', 'title')).includes(k.replace('Shift', 'Mayús')), 'texto: ' + await p.atributo('#enabled-label', 'title')); } },
  { donde: 'Ventanita', boton: 'Con un TurboDL.exe de antes', debe: 'todo sigue igual y el límite dice qué falta', en: conMotorDeAntes({ semillas: ['copia.zip'] }),
    async prueba(p) { try { await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused'); await p.pulsa('#speed-btn'); cierto(/Actualízalo con TurboSETUP/.test(await p.texto('#limit')), 'no lo dice'); igual(await p.js("[...document.querySelectorAll('#limit input')].every((i) => i.disabled)"), true, 'se puede elegir aunque no valga'); } finally { await motorDeAntes(p, false); } } },
];
// ================================================================= el gestor
const tarjetas = [
  { donde: 'Gestor › En curso', boton: 'Lista', debe: 'en el orden en que bajan, la nueva al final, con su estado y lo que lleva',
    async prueba(p) {
      igual(await nombres(p, '#active-list .name'), ['copia de seguridad.zip', 'película de las vacaciones.mkv', 'instalador.exe'], 'orden');
      igual(await nombres(p, '#active-list .pill'), ['Descargando', 'En pausa', 'Error'], 'estados');
      const t = await p.texto(await en(p, 'copia'));
      cierto(/42 %/.test(t) && /294 MB de 700 MB/.test(t) && /127\.0\.0\.1/.test(t), 'faltan datos: ' + t);
      cierto(!/motor|nativo|conexi/i.test(await p.texto('#active-list')), 'hay jerga en las tarjetas');
    } },
  { donde: 'Gestor › En curso', boton: 'Pausar', debe: 'le dice al motor que pare esa, guarda lo bajado y pasa a Reanudar',
    async prueba(p) {
      const d = await baja(p, 'copia'); await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused');
      igual((await ordenes(p, 'pause')).map((o) => o.id), [d.id], 'órdenes'); await p.hasta(async () => p.hay(await en(p, 'copia', 'Reanudar')), 'no sale Reanudar');
      cierto(/42 %/.test(await p.texto(await en(p, 'copia'))), 'pierde el porcentaje');
    } },
  { donde: 'Gestor › En curso', boton: 'Pausar una que no se puede seguir a medias', debe: 'lo avisa desde el principio y, si ya lleva bastante, pregunta', en: con({ semillas: ['entero.zip'] }),
    async prueba(p) {
      await diceTarjeta(p, 'entero', /si la pausas, empieza de cero/);
      await pulsaEn(p, 'entero', 'Pausar'); await p.hasta(async () => /Lleva 294 MB/.test(await p.texto('.ask-in')), 'no pregunta'); igual((await ordenes(p, 'pause')).length, 0, 'la ha pausado sin esperar');
      await p.pulsa('.ask-in button:texto(Seguir bajando)'); await p.hasta(async () => !(await p.hay('.ask-in')), 'la pregunta sigue'); igual((await baja(p, 'entero')).status, 'downloading', 'estado');
      await pulsaEn(p, 'entero', 'Pausar'); await p.pulsa('.ask-in button:texto(Pausar igual)'); await estado(p, 'entero', 'paused');
    } },
  { donde: 'Gestor › En curso', boton: 'Reanudar', debe: 'sigue con el archivo a medias y con las conexiones de los ajustes',
    async prueba(p) {
      await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused');
      const d = await baja(p, 'copia');
      await pulsaEn(p, 'copia', 'Reanudar'); await estado(p, 'copia', 'downloading');
      const o = (await ordenes(p, 'start'))[0];
      igual([o.id, o.partPath, o.connections, o.filename], [d.id, d.nativePartPath, 16, 'copia de seguridad.zip'], 'orden');
      cierto(/Mozilla/.test(o.headers['User-Agent']), 'no se presenta como el navegador');
    } },
  { donde: 'Gestor › En curso', boton: 'Reanudar, pulsado dos veces', debe: 'la reanuda y no la vuelve a parar',
    async prueba(p) {
      await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused');
      const c = await p.punto(await en(p, 'copia', 'Reanudar'));
      await p.p.clic(c.x, c.y); await espera(180); await p.p.clic(c.x, c.y); await espera(500);
      igual((await baja(p, 'copia')).status, 'downloading', 'estado');
    } },
  { donde: 'Gestor › En curso', boton: 'Reintentar', debe: 'vuelve a pedirla al motor con lo que ya tenía',
    async prueba(p) {
      const d = await baja(p, 'instalador'); cierto((await p.texto('.card.is-error .err-msg')).includes('El archivo ya no existe en el servidor (404).'), 'no dice el error');
      await pulsaEn(p, 'instalador', 'Reintentar');
      await p.hasta(async () => (await ordenes(p, 'start')).some((o) => o.id === d.id && o.partPath === d.nativePartPath), 'no se reintenta');
    } },
  { donde: 'Gestor › En curso', boton: 'Descargar con Chrome', debe: 'antes de tirar lo bajado, pregunta; si dices que no, todo sigue igual',
    async prueba(p) {
      await pulsaEn(p, 'instalador', 'Descargar con Chrome');
      await p.hasta(async () => /Se empezará de cero en Chrome y se perderán 294 MB\. ¿Seguir\?/.test(await p.texto('.ask-in')), 'no pregunta');
      await p.pulsa('.ask-in button:texto(No)'); await espera(200);
      cierto(await baja(p, 'instalador'), 'ha borrado lo que llevaba'); igual((await aChrome(p, 'download')).length, 0, 'se la ha pasado a Chrome');
      cierto(!(await p.hay('.ask-in')), 'la pregunta se queda');
    } },
  { donde: 'Gestor › En curso', boton: 'Descargar con Chrome', debe: 'al decir que sí, se la pasa a Chrome con su enlace y su nombre y la quita de aquí',
    async prueba(p) {
      await pulsaEn(p, 'instalador', 'Descargar con Chrome'); await p.pulsa('.ask-in button:texto(Bajar con Chrome)');
      await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no se la pasa');
      const o = (await aChrome(p, 'download'))[0];
      igual([o.url, o.filename, o.conflictAction], [ok('instalador.exe'), 'instalador.exe', 'uniquify'], 'lo que se le pide a Chrome');
      cierto(!(await baja(p, 'instalador')), 'sigue en TurboDL');
    } },
  { donde: 'Gestor › En curso', boton: 'Descargar con Chrome, si Chrome no puede', debe: 'la descarga sigue en la lista y lo dice en su tarjeta',
    async prueba(p) {
      await fondo(p, "(__dl.responde.download = 'Chrome no ha querido', 1)"); await pulsaEn(p, 'instalador', 'Descargar con Chrome'); await p.pulsa('.ask-in button:texto(Bajar con Chrome)');
      await diceTarjeta(p, 'instalador', /Chrome no ha querido/); cierto(await baja(p, 'instalador'), 'ha desaparecido de TurboDL y Chrome tampoco la baja');
    } },
  { donde: 'Gestor › En curso', boton: 'Cancelar', debe: 'el botón dice lo que se borra y espera otro clic; un doble clic no cuenta y a los 5 s se olvida',
    async prueba(p) {
      const s = await en(p, 'copia', 'Cancelar'); await p.pulsa(s, { veces: 2 });
      igual(await p.texto('[data-qa] .cancel'), 'Cancelar y borrar 294 MB', 'botón');
      igual((await baja(p, 'copia')).status, 'downloading', 'estado'); igual((await ordenes(p, 'cancel')).length, 0, 'órdenes');
      await espera(5300); igual(await p.atributo('[data-qa] .cancel', 'title'), 'Cancelar', 'sigue armado');
    } },
  { donde: 'Gestor › En curso', boton: 'Cancelar', debe: 'al confirmarlo, el motor borra lo suyo y desaparece solo esa',
    async prueba(p) {
      const d = await baja(p, 'película'); await pulsaEn(p, 'película', 'Cancelar'); await espera(400); await p.pulsa('[data-qa] .cancel');
      await p.hasta(async () => !(await baja(p, 'película')), 'no se cancela');
      igual((await ordenes(p, 'cancel')).map((o) => [o.id, o.partPath]), [[d.id, d.nativePartPath]], 'orden');
      await p.hasta(async () => (await nombres(p, '#active-list .name')).join() === 'copia de seguridad.zip,instalador.exe', 'la lista no queda bien');
    } },
  { donde: 'Gestor › En curso', boton: 'Copiar enlace', debe: 'copia el enlace que se pulsó, no el de la redirección', async prueba(p) { await p.encima(await tarjeta(p, 'película')); await pulsaEn(p, 'película', 'Copiar enlace de descarga'); igual(await p.js('navigator.clipboard.readText()'), ok('película de las vacaciones.mkv'), 'portapapeles'); } },
  { donde: 'Gestor › En curso', boton: 'Más opciones', debe: 'salen las que tocan y se maneja con el teclado',
    async prueba(p) {
      await pulsaEn(p, 'película', 'Más opciones'); igual(await opciones(p), ['Reanudar', 'Subir', 'Bajar', 'Copiar enlace', 'Poner enlace nuevo', 'Descargar con Chrome', 'Cancelar'], 'en pausa');
      igual(await p.js('document.activeElement.textContent'), 'Reanudar', 'foco'); await p.tecla('ArrowDown'); cierto((await p.js('document.activeElement.textContent')).startsWith('Subir'), 'la flecha no baja');
      await p.tecla('Escape'); cierto(!(await p.hay('.menu[role=menu]')), 'Escape no lo cierra'); igual(await p.js('document.activeElement.title'), 'Más opciones', 'el foco no vuelve al botón');
    } },
  { donde: 'Gestor › En curso', boton: 'Botón derecho', debe: 'saca las mismas opciones y funcionan', async prueba(p) { await opcion(p, 'película', 'Copiar enlace', { derecho: true }); await p.hasta(async () => (await p.js('navigator.clipboard.readText()')) === ok('película de las vacaciones.mkv'), 'no copia'); await aviso(p, 'Enlace copiado'); await opcion(p, 'copia', 'Pausar', { derecho: true }); await estado(p, 'copia', 'paused'); } },
  { donde: 'Gestor › En curso', boton: 'Si algo falla', debe: 'lo dice en la tarjeta y el botón se puede volver a pulsar',
    async prueba(p) {
      await fondo(p, "(__dl.responde.pause = 'TurboDL.exe no contesta. Prueba otra vez.', 1)"); await pulsaEn(p, 'copia', 'Pausar');
      await diceTarjeta(p, 'copia', /TurboDL\.exe no contesta\. Prueba otra vez\./); igual(p.p.dialogos.length, 0, 'sale una ventana de Chrome');
      igual(await p.js(`document.querySelector(${JSON.stringify(await en(p, 'copia', 'Pausar'))}).disabled`), false, 'botón apagado');
    } },
  { donde: 'Gestor › En curso', boton: 'Pausar, con el teclado', debe: 'Enter la pausa y el foco se queda en la misma tarjeta para poder reanudar',
    async prueba(p) {
      await p.js(`document.querySelector(${JSON.stringify(await en(p, 'copia', 'Pausar'))}).focus()`); await p.tecla('Enter'); await estado(p, 'copia', 'paused');
      await p.hasta(async () => p.hay(await en(p, 'copia', 'Reanudar')), 'no sale Reanudar'); await espera(150);
      cierto(await p.js("!!document.activeElement.closest('[data-qa]')"), 'el foco se pierde: hay que volver a recorrer toda la página con el tabulador');
    } },
  { donde: 'Gestor › En curso', boton: 'Progreso', debe: 'velocidad y lo que queda en la tarjeta; la velocidad, también arriba y en el título de la pestaña',
    async prueba(p) {
      const d = await baja(p, 'copia');
      await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: GRANDE / 2, size: GRANDE, speed: 10 * MB, eta: 35, connections: 16, segments: [[0, GRANDE, GRANDE / 2, 1]] } });
      const s = await en(p, 'copia');
      await p.hasta(async () => /50 % 350 MB de 700 MB 10,0 MB\/s quedan 35 s/.test(await p.texto(s)), 'no sale');
      igual(await p.atributo('[data-qa] .figures', 'title'), '16 conexiones a la vez', 'al pasar por encima');
      igual(await p.texto('#total-speed'), '10,0 MB/s', 'velocidad total'); igual(await p.js('document.title'), '10,0 MB/s · TurboDL', 'título');
    } },
  { donde: 'Gestor › En curso', boton: 'Sin nada en marcha', debe: 'explica qué hacer', en: con({ semillas: [] }), async prueba(p) { cierto((await p.texto('#active-empty')).startsWith('No hay descargas en curso.'), 'no lo explica'); cierto(!(await p.hay('#history-section')), 'sale «Terminadas» sin nada'); cierto(!(await p.hay('#pause-all')), 'sale «Pausar todo» sin nada'); } },
  // --- seguir sola
  { donde: 'Gestor › En curso', boton: 'Si se corta la conexión', debe: 'no es un error: espera y la sigue sola', en: con({ semillas: ['corte.zip'] }), plazo: 40_000,
    async prueba(p) {
      const d = await baja(p, 'corte'); igual([d.status, !!d.auto], ['paused', true], 'estado'); await diceTarjeta(p, 'corte', /Esperando.*lo vuelve a intentar sola en \d s/);
      cierto(await p.hay(await en(p, 'corte', 'Pausar')), 'no se puede parar'); igual((await avisos(p)).length, 0, 'avisos de Windows');
      await p.hasta(async () => (await ordenes(p, 'start')).some((o) => o.id === d.id && o.partPath === d.nativePartPath), 'no lo intenta sola', 9000);
      await p.hasta(async () => (await baja(p, 'corte')).auto?.n === 2, 'no cuenta los intentos'); const a = (await baja(p, 'corte')).auto; cierto(a.at - Date.now() > 9000, 'no espacia los intentos');
    } },
  { donde: 'Gestor › En curso', boton: 'Si se corta la conexión y se pausa', debe: '«Pausar» manda: ya no sigue sola', en: con({ semillas: ['corte.zip'] }), plazo: 40_000, async prueba(p) { await pulsaEn(p, 'corte', 'Pausar'); await p.hasta(async () => !(await baja(p, 'corte')).auto, 'sigue esperando'); await diceTarjeta(p, 'corte', /En pausa/); await p.hasta(async () => p.hay(await en(p, 'corte', 'Reanudar')), 'no sale Reanudar'); await espera(6500); igual((await ordenes(p, 'start')).length, 0, 'la ha vuelto a pedir'); } },
  { donde: 'Gestor › En curso', boton: 'Al volver Internet', debe: 'sigue al momento, sin esperar al intento que tocaba', en: con({ semillas: ['corte.zip'], luego: async (p) => { const d = await baja(p, 'corte'); await retoca(p, 'downloads', d.id, { auto: { ...d.auto, at: Date.now() + 9e5 } }); } }), async prueba(p) { await fondo(p, 'turbodl.wake(true).then(() => 1)'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no sigue'); } },
  { donde: 'Gestor › En curso', boton: 'Probar ahora', debe: 'está en el menú de la que espera y no aguarda más', en: con({ semillas: ['corte.zip'] }), async prueba(p) { await opcion(p, 'corte', 'Probar ahora'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no lo intenta', 1500); } },
  // --- enlace caducado
  { donde: 'Gestor › En curso', boton: 'Poner enlace nuevo', debe: 'en una con el enlace caducado, se pega y sigue donde iba', en: con({ semillas: ['caducado.zip'] }),
    async prueba(p) {
      const d = await baja(p, 'caducado'); await diceTarjeta(p, 'caducado', /El enlace ha caducado/);
      await pulsaEn(p, 'caducado', 'Poner enlace nuevo'); igual(await p.js('document.activeElement.getAttribute("aria-label")'), 'Enlace nuevo', 'foco');
      const nuevo = ok('caducado.zip') + '?firma=nueva'; await p.p.escribir(nuevo); await p.tecla('Enter');
      await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no sigue'); const o = (await ordenes(p, 'start'))[0];
      igual([o.id, o.url, o.partPath], [d.id, nuevo, d.nativePartPath], 'orden'); await p.hasta(async () => !(await p.hay('.relink')), 'la casilla se queda');
    } },
  { donde: 'Gestor › En curso', boton: 'Poner enlace nuevo, de otro archivo', debe: 'avisa antes de tirar lo bajado; si dices que no, no se pierde nada', en: con({ semillas: ['caducado.zip'] }),
    async prueba(p) {
      const d = await baja(p, 'caducado'); await pulsaEn(p, 'caducado', 'Poner enlace nuevo'); await p.p.escribir(SRV + '/real/caducado.zip?mb=3'); await p.tecla('Enter');
      await p.hasta(async () => /es de otro archivo: pesa 3,00 MB y este, 700 MB.*se perderían 294 MB/.test(await p.texto('.ask-in')), 'no avisa');
      await p.pulsa('.ask-in button:texto(Dejarlo como estaba)'); await espera(200); igual([(await baja(p, 'caducado')).id, (await ordenes(p, 'cancel')).length], [d.id, 0], 'sigue la misma');
      await p.pulsa('.relink [type=submit]'); await p.pulsa('.ask-in button:texto(Empezar de cero)'); await p.hasta(async () => (await ordenes(p, 'start')).at(-1)?.url.endsWith('mb=3'), 'no empieza con el nuevo'); igual((await ordenes(p, 'cancel')).map((o) => o.id), [d.id], 'lo anterior se borra');
    } },
  { donde: 'Gestor › En curso', boton: 'Poner enlace nuevo, y empezar de cero', debe: 'la nueva se queda en el sitio de la que había', en: con({ semillas: ['a.zip', 'caducado.zip', 'c.zip'] }),
    async prueba(p) {
      await pulsaEn(p, 'caducado', 'Poner enlace nuevo'); await p.p.escribir(SRV + '/real/caducado.zip?mb=3'); await p.tecla('Enter'); await p.pulsa('.ask-in button:texto(Empezar de cero)');
      await p.hasta(async () => (await ordenes(p, 'start')).at(-1)?.url.endsWith('mb=3'), 'no empieza'); await p.hasta(async () => (await nombres(p, '#active-list .name')).join() === 'a.zip,caducado.zip,c.zip', 'se va de su sitio: ' + await nombres(p, '#active-list .name'));
    } },
  { donde: 'Gestor › En curso', boton: 'Poner enlace nuevo, que no vale', debe: 'dice por qué y deja corregirlo', en: con({ semillas: ['caducado.zip'] }), async prueba(p) { await pulsaEn(p, 'caducado', 'Poner enlace nuevo'); await p.p.escribir('esto no es nada'); await p.tecla('Enter'); await p.hasta(async () => /no parece un enlace/.test(await p.texto('.relink-msg')), 'no lo dice'); await p.escribe('.relink input', SRV + '/web/descargar'); await p.tecla('Enter'); await p.hasta(async () => /lleva a una página/.test(await p.texto('.relink-msg')), 'no dice que es una página'); await p.tecla('Escape'); cierto(!(await p.hay('.relink')), 'Escape no la cierra'); } },
  // --- varias a la vez
  { donde: 'Gestor › Varias', boton: 'Ctrl+clic y Mayús+clic', debe: 'eligen sueltas o seguidas, y abajo dice cuántas y cuánto pesan',
    async prueba(p) {
      await clicCon(p, await tarjeta(p, 'copia'), 2); igual(await p.texto('#picked-text'), '1 elegida · 700 MB', 'una');
      await clicCon(p, await tarjeta(p, 'instalador'), 2); igual(await nombres(p, '.picked-card .name'), ['copia de seguridad.zip', 'instalador.exe'], 'sueltas');
      await clicCon(p, await tarjeta(p, 'copia'), 2); await clicCon(p, await tarjeta(p, 'copia'), 2); await clicCon(p, await tarjeta(p, 'instalador'), 8); igual(await p.texto('#picked-text'), '3 elegidas · 2,05 GB', 'seguidas');
      await p.pulsa(await tarjeta(p, 'copia')); cierto(!(await p.hay('#picked')), 'un clic normal no las suelta');
    } },
  { donde: 'Gestor › Varias', boton: 'Opciones', debe: 'pausa, reanuda y copia los enlaces de todas las elegidas', en: con({ semillas: ['una.zip', 'dos.zip', 'tres.zip'] }),
    async prueba(p) {
      await clicCon(p, await tarjeta(p, 'una'), 2); await clicCon(p, await tarjeta(p, 'dos'), 2);
      await p.pulsa('#picked-menu'); await p.pulsa('.menu button:texto(Pausar)'); await estado(p, 'una', 'paused'); await estado(p, 'dos', 'paused'); igual((await baja(p, 'tres')).status, 'downloading', 'la otra');
      await p.derecho(await tarjeta(p, 'una')); await p.pulsa('.menu button:texto(Copiar los enlaces)'); await p.hasta(async () => (await p.js('navigator.clipboard.readText()')) === [ok('una.zip'), ok('dos.zip')].join('\n'), 'no copia los dos');
      await p.pulsa('#picked-menu'); await p.pulsa('.menu button:texto(Reanudar)'); await estado(p, 'una', 'downloading'); await estado(p, 'dos', 'downloading');
      await p.pulsa('#picked-none'); cierto(!(await p.hay('#picked')), 'siguen elegidas');
    } },
  { donde: 'Gestor › Varias', boton: 'Supr con varias', debe: 'pregunta una sola vez, con cuántas son y cuánto se pierde', en: con({ semillas: ['una.zip', 'dos.zip', 'tres.zip'] }),
    async prueba(p) {
      await clicCon(p, await tarjeta(p, 'una'), 2); await clicCon(p, await tarjeta(p, 'dos'), 2); await p.tecla('Delete');
      cierto(/^¿Cancelar 2 descargas\? Se borran los 588 MB que ya llevaban\./.test(await p.texto('dialog.ask')), 'pregunta: ' + await p.texto('dialog.ask'));
      await p.pulsa('dialog.ask button:texto(No)'); igual((await lista(p)).downloads.length, 3, 'al decir que no');
      await p.tecla('Delete'); await p.pulsa('dialog.ask button:texto(Cancelar las 2)'); await p.hasta(async () => (await lista(p)).downloads.map((d) => d.filename).join() === 'tres.zip', 'no quedan bien');
    } },
  { donde: 'Gestor › Varias', boton: 'Supr en una', debe: 'arma el botón de cancelar; otra vez, la cancela', async prueba(p) { await enfoca(p, 'copia'); await p.tecla('Delete'); igual(await p.texto('[data-qa] .cancel'), 'Cancelar y borrar 294 MB', 'botón'); await espera(400); await p.tecla('Enter'); await p.hasta(async () => !(await baja(p, 'copia')), 'no se cancela'); } },
  { donde: 'Gestor › Varias', boton: 'Ctrl+A, espacio y flechas', debe: 'se eligen con el teclado y Escape las suelta',
    async prueba(p) {
      await enfoca(p, 'copia'); await p.tecla(' '); igual(await p.cuantos('.picked-card'), 1, 'espacio'); await p.tecla('ArrowDown', { mods: 8 }); igual(await p.cuantos('.picked-card'), 2, 'Mayús y flecha');
      await p.tecla('a', { mods: 2 }); igual(await p.cuantos('.picked-card'), 3, 'Ctrl+A'); await p.tecla('Escape'); igual(await p.cuantos('.picked-card'), 0, 'Escape');
    } },
  { donde: 'Gestor › Varias', boton: 'Pausar todo y Reanudar todo', debe: 'paran y siguen todas', en: con({ semillas: ['una.zip', 'dos.zip', 'tres.zip'], pone: { nativeMaxActive: 2 } }),
    async prueba(p) {
      await p.pulsa('#pause-all'); for (const n of ['una', 'dos', 'tres']) await estado(p, n, 'paused'); await p.hasta(async () => !(await p.hay('#pause-all')) && await p.hay('#resume-all'), 'los botones no cambian');
      await p.pulsa('#resume-all'); await estado(p, 'una', 'downloading'); await estado(p, 'dos', 'downloading'); igual((await baja(p, 'tres')).status, 'queued', 'la que no cabe');
    } },
  { donde: 'Gestor › Varias', boton: 'Pausar todo, con una que empezaría de cero', debe: 'lo pregunta y deja pausar solo las demás', en: con({ semillas: ['entero.zip', 'otra.zip'] }), async prueba(p) { await p.pulsa('#pause-all'); cierto(/«entero\.zip» no se puede seguir a medias.*294 MB/.test(await p.texto('dialog.ask')), 'pregunta: ' + await p.texto('dialog.ask')); await p.pulsa('dialog.ask button:texto(Pausar solo las demás)'); await estado(p, 'otra', 'paused'); igual((await baja(p, 'entero')).status, 'downloading', 'la otra'); } },
  // --- el orden
  { donde: 'Gestor › Cola', boton: 'Arrastrar una tarjeta', debe: 'cambia el orden, se guarda y la cola lo sigue', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip'], pone: { nativeMaxActive: 1 } }),
    async prueba(p) {
      const de = await p.punto(`${await en(p, 'c.zip')} .file-icon`), a = await p.punto(`${await en(p, 'b.zip')} .file-icon`);
      await p.arrastra(de, { x: a.x, y: a.y - 30 }); await p.hasta(async () => (await nombres(p, '#active-list .name')).join() === 'a.zip,c.zip,b.zip', 'orden: ' + await nombres(p, '#active-list .name'));
      cierto(!(await p.js("!!document.querySelector('.dragged')")), 'se queda levantada'); await p.p.ir(p.fuente.url + 'manager.html'); await espera(300); igual(await nombres(p, '#active-list .name'), ['a.zip', 'c.zip', 'b.zip'], 'al volver');
      const d = await baja(p, 'a.zip'); await motorDice(p, { type: 'status', id: d.id, status: 'done', path: 'C:\\x\\a.zip', size: 1 }); await estado(p, 'c.zip', 'downloading'); igual((await baja(p, 'b.zip')).status, 'queued', 'la que se quedó detrás');
    } },
  { donde: 'Gestor › Cola', boton: 'Subir y Bajar', debe: 'mueven la tarjeta un sitio; con el teclado, Alt y flecha', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip'] }),
    async prueba(p) {
      await opcion(p, 'c.zip', 'Subir'); await p.hasta(async () => (await nombres(p, '#active-list .name')).join() === 'a.zip,c.zip,b.zip', 'Subir no la mueve');
      await enfoca(p, 'a.zip'); await p.tecla('ArrowDown', { mods: 1 }); await p.hasta(async () => (await nombres(p, '#active-list .name')).join() === 'c.zip,a.zip,b.zip', 'Alt y flecha no la mueve'); cierto(await p.js("document.activeElement.querySelector('.name')?.textContent === 'a.zip'"), 'el foco no la sigue');
      await pulsaEn(p, 'b.zip', 'Más opciones'); cierto(await p.js("[...document.querySelectorAll('.menu button')].find((b) => b.textContent.startsWith('Bajar')).disabled"), 'deja bajar la última');
    } },
  { donde: 'Gestor › Cola', boton: 'Empezar ya', debe: 'entra al momento y la última que empezó le deja el sitio, sin perder nada', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip'], pone: { nativeMaxActive: 2 } }),
    async prueba(p) {
      await p.hasta(async () => /Empezar ya/.test(await p.texto(await en(p, 'c.zip'))), 'no sale el botón'); await pulsaEn(p, 'c.zip', 'Empezar ya'); await estado(p, 'c.zip', 'downloading'); await estado(p, 'b.zip', 'queued');
      await diceTarjeta(p, 'b.zip', /Ha dejado sitio a otra: sigue en cuanto haya un hueco/); igual((await baja(p, 'a.zip')).status, 'downloading', 'la primera');
      const c = await baja(p, 'c.zip'), b = await baja(p, 'b.zip'); await motorDice(p, { type: 'status', id: c.id, status: 'done', path: 'C:\\x\\c.zip', size: 1 }); await p.hasta(async () => (await ordenes(p, 'start')).some((o) => o.id === b.id && o.partPath === b.nativePartPath), 'la que dejó sitio no sigue');
    } },
  // --- límite
  { donde: 'Gestor', boton: 'Límite de velocidad', debe: '«Suave» es la mitad de lo que baja ahora, llega al motor y se ve arriba; se queda puesto al volver',
    async prueba(p) {
      const d = await baja(p, 'copia'); await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: 1e8, size: GRANDE, speed: 40 * MB, eta: 12, connections: 16, segments: [] } }); await p.hasta(async () => (await p.texto('#total-speed')) === '40,0 MB/s', 'no sale la velocidad');
      await p.pulsa('#speed-btn'); cierto(await p.hay('#limit'), 'no se abre'); await p.pulsa('#limit label:texto(Suave)'); await p.hasta(async () => (await ordenes(p, 'setLimit')).at(-1)?.limit === 20 * MB, 'al motor le llega: ' + JSON.stringify(await ordenes(p, 'setLimit')));
      await p.tecla('Escape'); cierto(!(await p.hay('#limit')), 'Escape no lo cierra'); igual(await p.js('document.activeElement.id'), 'speed-btn', 'foco'); await p.hasta(async () => (await p.texto('#speed-cap')) === 'límite 20,0 MB/s', 'no se ve arriba');
      await p.p.ir(p.fuente.url + 'manager.html'); await espera(300); igual(await p.texto('#speed-cap'), 'límite 20,0 MB/s', 'al volver');
    } },
  { donde: 'Gestor', boton: 'Límite de velocidad, con número', debe: 'se escribe en MB/s, no acepta 0 y se puede quitar',
    async prueba(p) { await p.pulsa('#speed-btn'); await p.escribe('#limit-mb', '2,5'.replace(',', '.')); await p.tecla('Enter'); await p.hasta(async () => (await ordenes(p, 'setLimit')).at(-1)?.limit === 2.5 * MB, 'no llega'); await p.pulsa('#speed-btn'); await p.escribe('#limit-mb', '0'); await p.tecla('Enter'); await p.hasta(async () => (await ajustes(p)).limitMB > 0, 'se guarda un 0, que lo dejaría parado'); await p.pulsa('#speed-btn'); await p.pulsa('#limit label:texto(Sin límite)'); await p.hasta(async () => (await ordenes(p, 'setLimit')).at(-1)?.limit === 0, 'no se quita'); } },
  // --- terminadas
  { donde: 'Gestor › Terminadas', boton: 'Abrir', debe: 'le pide al motor que abra ese archivo', async prueba(p) { const h = await hecha(p, 'informe trimestral'); await pulsaEn(p, 'informe trimestral', 'Abrir'); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'no se abre'); igual((await ordenes(p, 'open'))[0].path, h.path, 'ruta'); } },
  { donde: 'Gestor › Terminadas', boton: 'Doble clic, y Enter', debe: 'la abren', async prueba(p) { const h = await hecha(p, 'informe trimestral'); await p.doble(await tarjeta(p, 'informe trimestral')); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'el doble clic no la abre'); igual((await ordenes(p, 'open'))[0].path, h.path, 'ruta'); await enfoca(p, 'informe de gastos'); await p.tecla('Enter'); await p.hasta(async () => (await ordenes(p, 'open')).length === 2, 'Enter no la abre'); } },
  { donde: 'Gestor › Terminadas', boton: 'Abrir, si no se puede', debe: 'dice por qué en su tarjeta', async prueba(p) { await fondo(p, "(__dl.responde.open = 'No hay ningún programa para abrirlo', 1)"); await pulsaEn(p, 'informe trimestral', 'Abrir'); await diceTarjeta(p, 'informe trimestral', /No hay ningún programa para abrirlo/); igual(p.p.dialogos.length, 0, 'sale una ventana de Chrome'); } },
  { donde: 'Gestor › Terminadas', boton: 'Mostrar en carpeta', debe: 'le pide al motor que enseñe ese archivo', async prueba(p) { const h = await hecha(p, 'informe de gastos'); await pulsaEn(p, 'informe de gastos', 'Mostrar en carpeta'); await p.hasta(async () => (await ordenes(p, 'show')).length === 1, 'no se enseña'); igual((await ordenes(p, 'show'))[0].path, h.path, 'ruta'); } },
  { donde: 'Gestor › Terminadas', boton: 'Copiar enlace', debe: 'copia de dónde salió', async prueba(p) { await p.encima(await tarjeta(p, 'informe trimestral')); await pulsaEn(p, 'informe trimestral', 'Copiar enlace de descarga'); igual(await p.js('navigator.clipboard.readText()'), ok('informe trimestral.pdf'), 'portapapeles'); } },
  { donde: 'Gestor › Terminadas', boton: 'Mover a…', debe: 'la lleva a la carpeta que se elige, se abre desde allí y se puede deshacer',
    async prueba(p) {
      const h = await hecha(p, 'informe trimestral'); await opcion(p, 'informe trimestral', 'Mover a'); await aviso(p, 'Movida a «Descargas grandes»');
      igual((await ordenes(p, 'move')).map((o) => [o.path, o.dir]), [[h.path, 'D:\\Descargas grandes']], 'orden'); igual((await hecha(p, 'informe trimestral')).path, 'D:\\Descargas grandes\\informe trimestral.pdf', 'ruta guardada');
      await pulsaEn(p, 'informe trimestral', 'Abrir'); await p.hasta(async () => (await ordenes(p, 'open'))[0]?.path.startsWith('D:\\Descargas grandes'), 'la abre donde estaba antes');
      await p.pulsa('.toast button:texto(Deshacer)'); await p.hasta(async () => (await hecha(p, 'informe trimestral')).path === h.path, 'no vuelve a su sitio');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Mover a…, varias', debe: 'pregunta la carpeta una vez y las lleva todas', async prueba(p) { await enfoca(p, 'informe trimestral'); await p.tecla('a', { mods: 2 }); igual(await p.cuantos('.picked-card'), 2, 'Ctrl+A elige las terminadas'); await p.pulsa('#picked-menu'); await p.pulsa('.menu button:texto(Mover a)'); await aviso(p, '2 movidas a «Descargas grandes»'); igual([(await ordenes(p, 'pickFolder')).length, (await ordenes(p, 'move')).length], [1, 2], 'órdenes'); } },
  { donde: 'Gestor › Terminadas', boton: 'Mover a…, y cerrar sin elegir', debe: 'no hace nada', async prueba(p) { await fondo(p, "(__qa.carpeta = '', 1)"); try { await opcion(p, 'informe trimestral', 'Mover a'); await espera(300); igual((await ordenes(p, 'move')).length, 0, 'órdenes'); cierto(!(await p.hay('.toast')), 'sale un aviso'); } finally { await fondo(p, "(__qa.carpeta = 'D:\\\\Descargas grandes', 1)"); } } },
  { donde: 'Gestor › Terminadas', boton: 'Mover a…, si no se puede', debe: 'dice por qué y se queda donde estaba', async prueba(p) { const h = await hecha(p, 'informe trimestral'); await fondo(p, "(__dl.responde.move = 'El archivo está abierto en otro programa. Ciérralo y prueba otra vez.', 1)"); await opcion(p, 'informe trimestral', 'Mover a'); await diceTarjeta(p, 'informe trimestral', /está abierto en otro programa/); igual((await hecha(p, 'informe trimestral')).path, h.path, 'ruta'); } },
  { donde: 'Gestor › Terminadas', boton: 'Borrar el archivo', debe: 'lo manda a la Papelera, lo dice y deja volver a bajarlo',
    async prueba(p) {
      const h = await hecha(p, 'informe trimestral'); await opcion(p, 'informe trimestral', 'Borrar el archivo'); await aviso(p, '«informe trimestral.pdf» está en la Papelera');
      igual((await ordenes(p, 'trash')).map((o) => o.path), [h.path], 'orden'); await p.hasta(async () => p.hay(await en(p, 'informe trimestral', 'Volver a bajar')), 'no ofrece volver a bajarla'); cierto(!(await p.hay(await en(p, 'informe trimestral', 'Abrir'))), 'sigue Abrir');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Borrar varios archivos', debe: 'pregunta antes diciendo cuántos', async prueba(p) { await enfoca(p, 'informe trimestral'); await p.tecla('a', { mods: 2 }); await p.pulsa('#picked-menu'); await p.pulsa('.menu button:texto(Borrar los 2)'); cierto(/¿Mandar 2 archivos a la Papelera\?/.test(await p.texto('dialog.ask')), 'no pregunta'); await p.pulsa('dialog.ask button:texto(No)'); igual((await ordenes(p, 'trash')).length, 0, 'al decir que no'); await p.pulsa('#picked-menu'); await p.pulsa('.menu button:texto(Borrar los 2)'); await p.pulsa('dialog.ask button:texto(A la Papelera)'); await aviso(p, '2 archivos en la Papelera'); } },
  { donde: 'Gestor › Terminadas', boton: 'Con un TurboDL.exe de antes', debe: 'mover o borrar dice que hay que actualizarlo; lo demás funciona', en: conMotorDeAntes({ semillas: ['informe trimestral.pdf', 'copia.zip'] }),
    async prueba(p) { try { await opcion(p, 'informe trimestral', 'Mover a'); await diceTarjeta(p, 'informe trimestral', /es de antes y no sabe elegir carpeta\. Actualízalo con TurboSETUP/); await opcion(p, 'informe trimestral', 'Borrar el archivo'); await diceTarjeta(p, 'informe trimestral', /no sabe mandar archivos a la Papelera/); await pulsaEn(p, 'informe trimestral', 'Abrir'); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'Abrir ya no va'); await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused'); } finally { await motorDeAntes(p, false); } } },
  { donde: 'Gestor › Terminadas', boton: 'Quitar de la lista', debe: 'quita solo esa, no toca el archivo y se puede deshacer', async prueba(p) { await pulsaEn(p, 'informe trimestral', 'Quitar de la lista'); await p.hasta(async () => (await nombres(p, '#history-list .name')).join() === 'informe de gastos.xlsx', 'no se quita'); igual((await ordenes(p)).filter((o) => o.cmd !== 'stat').length, 0, 'órdenes al motor'); await p.pulsa('.toast button:texto(Deshacer)'); await p.hasta(async () => (await nombres(p, '#history-list .name')).join() === 'informe de gastos.xlsx,informe trimestral.pdf', 'no vuelve a su sitio'); } },
  { donde: 'Gestor › Terminadas', boton: 'Supr en una terminada', debe: 'la quita y Ctrl+Z la devuelve', async prueba(p) { await enfoca(p, 'informe trimestral'); await p.tecla('Delete'); await p.hasta(async () => (await lista(p)).history.length === 1, 'no se quita'); await aviso(p, '«informe trimestral.pdf» quitada de la lista'); await p.tecla('z', { mods: 2 }); await p.hasta(async () => (await lista(p)).history.length === 2, 'Ctrl+Z no la devuelve'); } },
  { donde: 'Gestor › Terminadas', boton: 'Vaciar lista', debe: 'las quita todas, deja las que están en marcha y se puede deshacer',
    async prueba(p) {
      const antes = (await lista(p)).history; await p.pulsa('#clear-history'); await p.hasta(async () => (await lista(p)).history.length === 0, 'no se vacía'); await p.hasta(async () => !(await p.hay('#history-section')), 'sigue el apartado'); igual((await lista(p)).downloads.length, 3, 'en marcha');
      await aviso(p, 'Lista vaciada'); await p.pulsa('.toast button:texto(Deshacer)'); await p.hasta(async () => (await lista(p)).history.length === 2, 'no se deshace'); igual((await lista(p)).history, antes, 'lo que vuelve');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Si el archivo ya no está', debe: 'lo dice y el botón pasa a ser «Volver a bajar»; la nueva ocupa su sitio', en: con({ semillas: ['informe viejo.pdf'], luego: async (p) => { const h = await hecha(p, 'informe'); await fondo(p, `(__qa.faltan.add(${JSON.stringify(h.path)}), 1)`); } }),
    async prueba(p) {
      await diceTarjeta(p, 'informe viejo', /ya no está en su carpeta/); igual(await p.js("[...document.querySelectorAll('[data-qa] .actions button:not(.copy)')].map((b) => b.title)"), ['Volver a bajar', 'Más opciones', 'Quitar de la lista'], 'botones');
      const h = await hecha(p, 'informe viejo'); await pulsaEn(p, 'informe viejo', 'Volver a bajar'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no la baja'); await p.hasta(async () => (await lista(p)).history.every((x) => x.id !== h.id), 'queda repetida');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Una lista de 1500', debe: 'se abre al momento, salen más al bajar y nada se queda parado', en: con({ semillas: ['copia.zip'], luego: TERMINADAS(1500) }), plazo: 60_000,
    async prueba(p) {
      await p.hasta(async () => (await p.cuantos('#history-list .card')) >= 50, 'no sale', 8000); cierto((await p.cuantos('#history-list .card')) < 400, 'las dibuja todas de golpe');
      const t = await p.js("new Promise((ok) => { let peor = 0; const o = new PerformanceObserver((l) => { for (const e of l.getEntries()) peor = Math.max(peor, e.duration); }); o.observe({ type: 'longtask', buffered: true }); setTimeout(() => ok(Math.round(peor)), 3500); })"); cierto(t < 600, `se queda parada ${t} ms`);
      const antes = await p.cuantos('#history-list .card'); await p.js('scrollTo(0, document.body.scrollHeight)'); await p.hasta(async () => (await p.cuantos('#history-list .card')) > antes, 'al bajar no salen más');
      await p.js('scrollTo(0, 0)'); const c = await p.js("(() => { const t = performance.now(); document.querySelector('#search').value = 'archivo 1499'; document.querySelector('#search').dispatchEvent(new Event('input', { bubbles: true })); document.body.offsetHeight; return Math.round(performance.now() - t); })()"); cierto(c < 200, `buscar tarda ${c} ms`); igual(await nombres(p, '#history-list .name'), ['archivo 1499.zip'], 'lo que encuentra');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Orden', debe: 'la última que ha acabado, arriba, con lo que tardó y la media', en: con({ semillas: [], luego: async (p) => { for (const [i, n] of ['primera.zip', 'última.zip'].entries()) await retoca(p, 'history', 0, { id: 9100 + i, filename: n, path: 'C:\\x\\' + n, size: 100 * MB, url: ok(n), native: true, createdAt: 1, completedAt: 1000 + i, activeMs: 20000 }); } }),
    async prueba(p) { igual(await nombres(p, '#history-list .name'), ['última.zip', 'primera.zip'], 'orden'); cierto((await p.texto(await en(p, 'última'))).includes('100 MB en 20 s · media 5,00 MB/s'), 'faltan los datos'); cierto(!(await p.hay('#finder')), 'con dos, la búsqueda estorba'); } },
  { donde: 'Gestor › Terminadas', boton: 'Buscar', debe: 'encuentra sin mirar tildes ni mayúsculas, y si no hay lo dice', en: con({ semillas: [], luego: VARIADAS }),
    async prueba(p) { await p.escribe('#search', 'FACTURA'); await p.hasta(async () => (await nombres(p, '#history-list .name')).join() === 'factura febrero.pdf,Factura enero.pdf', 'facturas'); await p.escribe('#search', 'cancion'); await p.hasta(async () => (await nombres(p, '#history-list .name')).join() === 'canción.mp3', 'sin tilde'); await p.escribe('#search', 'zzz'); await p.hasta(async () => (await p.texto('#history-none')) === 'No hay ninguna con «zzz».', 'no lo dice'); cierto(!(await p.hay('#clear-history')), 'sale «Vaciar lista» sin nada que quitar'); await p.escribe('#search', ''); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 7, 'no vuelven todas'); } },
  { donde: 'Gestor › Terminadas', boton: 'Filtrar, y quedarse con pocas', debe: 'con un filtro puesto, el buscador sigue ahí para poder quitarlo', en: con({ semillas: [], luego: VARIADAS }),
    async prueba(p) {
      await p.pulsa('#filter-btn'); await p.elige('#by-type', 'doc'); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 2, 'no filtra'); await p.tecla('Escape'); cierto(!(await p.hay('#filters')), 'Escape no cierra el panel');
      for (const [i, n] of ['factura febrero', 'Factura enero'].entries()) { await pulsaEn(p, n, 'Quitar de la lista'); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 1 - i, `no quita ${n}`); }
      cierto(await p.hay('#finder'), 'desaparece con el filtro puesto'); await p.pulsa('#filter-btn'); await p.pulsa('#no-filters'); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 5, 'no vuelven las demás');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Filtrar', debe: 'por tipo, por fecha y cambiando el orden; dice cuántos filtros hay y se quitan de una vez', en: con({ semillas: [], luego: VARIADAS }),
    async prueba(p) {
      cierto(!(await p.hay('#filters')), 'sale abierto'); await p.pulsa('#filter-btn'); await p.elige('#by-type', 'doc'); await p.hasta(async () => (await nombres(p, '#history-list .name')).join() === 'factura febrero.pdf,Factura enero.pdf', 'documentos'); igual(await p.texto('#filter-btn'), 'Filtrar (1)', 'botón');
      await p.elige('#by-type', ''); await p.elige('#by-date', '7'); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 5, 'última semana'); await p.elige('#by-order', 'size'); await p.hasta(async () => (await nombres(p, '#history-list .name'))[0] === 'Película de verano.mkv', 'por tamaño'); await p.elige('#by-order', 'name'); await p.hasta(async () => (await nombres(p, '#history-list .name'))[0] === 'canción.mp3', 'por nombre');
      await p.pulsa('#no-filters'); await p.hasta(async () => (await p.cuantos('#history-list .card')) === 7, 'no se quitan'); igual(await p.texto('#filter-btn'), 'Filtrar', 'botón al quitarlos'); igual(await p.js("[...document.querySelectorAll('#by-type option')].map((o) => o.textContent)"), ['Todos', 'Vídeos', 'Música', 'Imágenes', 'Documentos', 'Comprimidos', 'Programas'], 'solo los tipos que hay');
    } },
  { donde: 'Gestor › Terminadas', boton: 'Quitar las filtradas', debe: 'con una búsqueda puesta quita solo esas', en: con({ semillas: [], luego: VARIADAS }), async prueba(p) { await p.escribe('#search', 'factura'); await p.hasta(async () => (await p.texto('#clear-history')) === 'Quitar estas 2', 'botón: ' + await p.texto('#clear-history')); await p.pulsa('#clear-history'); await p.hasta(async () => (await lista(p)).history.length === 5, 'quita otras'); await p.pulsa('.toast button:texto(Deshacer)'); await p.hasta(async () => (await lista(p)).history.length === 7, 'no se deshace'); } },
];

const anadir = [
  { donde: 'Gestor › Añadir', boton: 'Descargar', debe: 'empieza la descarga, vacía la casilla y no saca avisos de Windows', en: con({ semillas: [] }),
    async prueba(p) {
      await p.escribe('#add-url', ok('juego nuevo.zip')); await p.pulsa('#add-form button'); await estado(p, 'juego nuevo.zip', 'downloading');
      await p.hasta(async () => (await p.valor('#add-url')) === '', 'casilla sin vaciar'); igual(await p.texto('#add-msg'), '', 'mensaje');
      const o = (await ordenes(p, 'start'))[0]; igual([o.url, o.filename, o.connections], [ok('juego nuevo.zip'), 'juego nuevo.zip', 16], 'orden');
      igual((await avisos(p)).length, 0, 'avisos al empezar');
    } },
  { donde: 'Gestor › Añadir', boton: 'Enter en la casilla', debe: 'hace lo mismo que el botón, sin contar los espacios de los lados', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', `  ${ok('con-enter.zip')}  `); await p.tecla('Enter'); await estado(p, 'con-enter.zip', 'downloading'); } },
  { donde: 'Gestor › Añadir', boton: 'Casilla vacía', debe: 'dice qué hacer y no pide nada', en: con({ semillas: [] }), async prueba(p) { await p.pulsa('#add-form button'); await espera(200); igual(await p.texto('#add-msg'), 'Pega primero un enlace.', 'mensaje'); igual((await lista(p)).downloads.length, 0, 'descargas'); } },
  { donde: 'Gestor › Añadir', boton: 'Enlace que no vale (ftp)', debe: 'dice qué enlaces valen y deja lo escrito para corregirlo', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', 'ftp://servidor.example/x.zip'); await p.tecla('Enter'); await p.hasta(async () => (await p.texto('#add-msg')) === 'TurboDL solo baja enlaces de webs, los que empiezan por http:// o https://.', 'no lo dice'); igual(await p.valor('#add-url'), 'ftp://servidor.example/x.zip', 'casilla'); } },
  { donde: 'Gestor › Añadir', boton: 'Algo que no es un enlace', debe: 'lo dice con el estilo del programa, sin el globo de Chrome', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', 'descargar juego'); await p.tecla('Enter'); await p.hasta(async () => /^Eso no parece un enlace/.test(await p.texto('#add-msg')), 'no lo dice'); cierto(await p.js("document.querySelector('#add-url').validity.valid"), 'sale el globo de Chrome'); } },
  { donde: 'Gestor › Añadir', boton: 'Enlace que ya no existe', debe: 'dice que no se puede y no deja nada en la lista', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', SRV + '/codigo/404/x.zip'); await p.tecla('Enter'); await p.hasta(async () => (await p.texto('#add-msg')) === 'Ese archivo ya no está en la web (404).', 'no lo dice'); igual((await lista(p)).downloads.length, 0, 'descargas'); igual(await fondo(p, 'turbodl.rules().then((r) => r.length)'), 0, 'reglas de red sin quitar'); } },
  { donde: 'Gestor › Añadir', boton: 'Enlace sin https delante', debe: 'lo entiende igual', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', ok('sin-http.zip').replace('http://', '')); await p.tecla('Enter'); await estado(p, 'sin-http.zip', 'downloading', 3000); } },
  { donde: 'Gestor › Añadir', boton: 'Una que ya se tiene', debe: 'lo dice y deja abrirla, volver a bajarla o dejarlo', en: con({ semillas: ['informe repetido.pdf'] }),
    async prueba(p) {
      const pide = async () => { await p.escribe('#add-url', ok('informe repetido.pdf')); await p.tecla('Enter'); await p.hasta(async () => /^Ya la tienes: «informe repetido\.pdf» \(700 MB, de hoy\)/.test(await p.texto('#add-msg')), 'no lo dice: ' + await p.texto('#add-msg')); };
      await pide(); igual((await ordenes(p, 'start')).length, 0, 'la baja sin preguntar'); await p.pulsa('#add-msg button:texto(Abrir)'); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'no la abre'); await p.hasta(async () => (await p.texto('#add-msg')) === '', 'el mensaje se queda');
      await pide(); await p.pulsa('#add-msg button:texto(Dejarlo)'); igual([await p.texto('#add-msg'), await p.valor('#add-url')], ['', ''], 'al dejarlo');
      await pide(); await p.pulsa('#add-msg button:texto(Volver a bajar)'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no la vuelve a bajar');
    } },
  { donde: 'Gestor › Añadir', boton: 'El mismo nombre, pero otro tamaño', debe: 'no dice que ya se tiene: es otro archivo', en: con({ semillas: ['informe repetido.pdf'] }), async prueba(p) { await p.escribe('#add-url', SRV + '/real/' + encodeURIComponent('informe repetido.pdf') + '?mb=2'); await p.tecla('Enter'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no la baja: ' + await p.texto('#add-msg')); } },
  { donde: 'Gestor › Añadir', boton: 'Servidor que tarda 4 segundos', debe: 'espera a que conteste', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', SRV + '/lento/pesado.zip'); await p.tecla('Enter'); await p.hasta(async () => (await p.texto('#add-msg')) !== 'Mirando el enlace…', 'no contesta', 8000); await espera(150); cierto(await baja(p, 'pesado.zip'), 'dice: ' + await p.texto('#add-msg')); } },
  { donde: 'Gestor › Añadir', boton: 'La página de descarga en vez del archivo', debe: 'avisa de que eso es una web', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', SRV + '/web/descargar-programa'); await p.tecla('Enter'); await espera(900); cierto(!(await baja(p, 'descargar-programa')) || /web|página/i.test(await p.texto('main')), 'se baja «descargar-programa» sin decir que es una página web'); } },
  { donde: 'Gestor › Añadir', boton: 'Archivo que pide iniciar sesión', debe: 'no guarda la página de entrada con el nombre del archivo', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', SRV + '/entrar/informe.pdf'); await p.tecla('Enter'); await espera(900); cierto(!(await hecha(p, 'informe.pdf')), 'ha guardado la página de entrada como informe.pdf'); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre con tildes, eñes y emojis', debe: 'se conserva', en: con({ semillas: [] }), async prueba(p) { await anade(p, ok('Año nuevo 🎉 canción (final).zip')); cierto(await baja(p, 'Año nuevo 🎉 canción (final).zip'), 'nombre: ' + (await lista(p)).downloads[0]?.filename); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre con cosas que Windows no admite', debe: 'se cambian por guiones bajos', en: con({ semillas: [] }), async prueba(p) { await anade(p, `${SRV}/disp/?c=${encodeURIComponent('attachment; filename="a<b>:c?*|.zip"')}`); await anade(p, ok('con.txt')); igual((await lista(p)).downloads.map((d) => d.filename), ['a_b__c___.zip', '_con.txt'], 'nombres'); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre que intenta salirse de la carpeta', debe: 'se queda en el nombre, sin la ruta', en: con({ semillas: [] }), async prueba(p) { await anade(p, `${SRV}/disp/?c=${encodeURIComponent('attachment; filename="..\\\\..\\\\Inicio\\\\malo.exe"')}`); await anade(p, `${SRV}/disp/?c=${encodeURIComponent("attachment; filename*=UTF-8''..%2F..%2Fotro.exe")}`); const l = (await ordenes(p, 'start')).map((o) => o.filename); igual(l.length, 2, 'descargas'); cierto(l.every((n) => !/[\\/]/.test(n) && !n.startsWith('..')), 'nombres: ' + l); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre larguísimo', debe: 'se recorta sin perder la extensión', en: con({ semillas: [] }), async prueba(p) { await anade(p, ok('x'.repeat(400) + '.zip')); const n = (await lista(p)).downloads[0].filename; cierto(n.length <= 200 && n.endsWith('x.zip'), `queda en ${n.length} letras: …${n.slice(-10)}`); } },
  { donde: 'Gestor › Añadir', boton: 'Enlace de una web antigua (espa%F1a.zip)', debe: 'conserva el nombre o, al menos, la extensión', en: con({ semillas: [] }), async prueba(p) { await anade(p, SRV + '/ok/espa%F1a.zip'); cierto(/\.zip$/.test((await lista(p)).downloads[0].filename), 'se guarda como «' + (await lista(p)).downloads[0].filename + '»'); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre con tildes puesto por el servidor', debe: 'se lee bien', en: con({ semillas: [] }), async prueba(p) { await anade(p, `${SRV}/disp/?c=${encodeURIComponent('attachment; filename="canción.zip"')}`); igual((await lista(p)).downloads[0].filename, 'canción.zip', 'nombre'); } },
  { donde: 'Gestor › Añadir', boton: 'Nombre moderno del servidor (filename*)', debe: 'manda sobre el del enlace', en: con({ semillas: [] }), async prueba(p) { await anade(p, `${SRV}/disp/?c=${encodeURIComponent("attachment; filename=\"x.zip\"; filename*=UTF-8''canci%C3%B3n%20nueva.zip")}`); igual((await lista(p)).downloads[0].filename, 'canción nueva.zip', 'nombre'); } },
  // --- varios enlaces
  { donde: 'Gestor › Varios enlaces', boton: 'Pegar en cualquier parte', debe: 'sale la lista con nombre y tamaño; se quita el que no se quiere y se bajan los demás, en su orden', en: con({ semillas: [] }),
    async prueba(p) {
      await pega(p, `mira:\n${ok('uno.zip')}\n${ok('dos.zip')}\ny este ${ok('tres.pdf')}.\n${ok('uno.zip')}`);
      await p.hasta(async () => (await p.texto('#links-go')) === 'Descargar 3 · 2,05 GB', 'botón: ' + await p.texto('#links-go')); igual(await nombres(p, '.link-name'), ['uno.zip', 'dos.zip', 'tres.pdf'], 'nombres'); igual(await p.texto('.link-info'), '700 MB', 'tamaño');
      await p.pulsa('.link:texto(dos.zip)'); await p.hasta(async () => (await p.texto('#links-go')) === 'Descargar 2 · 1,37 GB', 'al quitar uno: ' + await p.texto('#links-go')); igual((await ordenes(p, 'start')).length, 0, 'baja algo antes de decir que sí');
      await p.pulsa('#links-go'); await p.hasta(async () => (await ordenes(p, 'start')).length === 2, 'no los baja'); igual((await ordenes(p, 'start')).map((o) => o.filename), ['uno.zip', 'tres.pdf'], 'los que baja'); await p.hasta(async () => !(await p.hay('#links')), 'la lista se queda');
    } },
  { donde: 'Gestor › Varios enlaces', boton: 'Descargar, con otra que llega mientras se mira la lista', debe: 'cada una es la suya: ninguna pisa a otra', en: con({ semillas: [] }),
    async prueba(p) {
      await pega(p, `${ok('uno.zip')}\n${ok('dos.zip')}`); await p.hasta(async () => (await p.texto('#links-go')) === 'Descargar 2 · 1,37 GB', 'no los mira');
      await bajaChrome(p, ok('web.zip')); await p.pulsa('#links-go'); await p.hasta(async () => (await ordenes(p, 'start')).length === 3, 'no baja las tres');
      igual((await lista(p)).downloads.map((d) => d.filename).sort(), ['dos.zip', 'uno.zip', 'web.zip'], 'las que hay'); igual(new Set((await ordenes(p, 'start')).map((o) => o.id)).size, 3, 'números distintos');
    } },
  { donde: 'Gestor › Varios enlaces', boton: 'Pegar varios en la casilla', debe: 'también saca la lista', en: con({ semillas: [] }), async prueba(p) { await p.pulsa('#add-url'); await pega(p, `${ok('uno.zip')}\n${ok('dos.zip')}`); await p.hasta(async () => (await p.cuantos('.link')) === 2, 'no sale'); igual(await p.valor('#add-url'), '', 'casilla'); } },
  { donde: 'Gestor › Varios enlaces', boton: 'Pegar uno solo fuera de la casilla', debe: 'empieza a bajarse, sin lista', en: con({ semillas: [] }), async prueba(p) { await pega(p, ok('suelto.zip')); await estado(p, 'suelto.zip', 'downloading'); cierto(!(await p.hay('#links')), 'sale la lista para uno solo'); } },
  { donde: 'Gestor › Varios enlaces', boton: 'Pegar algo que no son enlaces', debe: 'no hace nada', en: con({ semillas: [] }), async prueba(p) { await pega(p, 'una nota cualquiera'); await espera(200); cierto(!(await p.hay('#links')) && !(await p.hay('.toast')), 'sale algo'); } },
  { donde: 'Gestor › Varios enlaces', boton: 'Los que no valen', debe: 'salen sin marcar y dicen por qué: ya la tienes, se está bajando, es una página o no existe', en: con({ semillas: ['informe viejo.pdf', 'bajando.zip'] }),
    async prueba(p) {
      await pega(p, [ok('nuevo.zip'), ok('informe viejo.pdf'), ok('bajando.zip'), SRV + '/web/pagina', SRV + '/codigo/404/x.zip'].join('\n')); await p.hasta(async () => !(await nombres(p, '.link-info')).includes('mirando…'), 'no acaba de mirarlos', 8000);
      const info = await nombres(p, '.link-info'); cierto(info[0] === '700 MB' && /^ya la tienes, de hoy/.test(info[1]) && info[2] === 'ya se está bajando' && /es una página/.test(info[3]) && /ya no está en la web \(404\)/.test(info[4]), 'dicen: ' + info.join(' | '));
      igual(await p.js("[...document.querySelectorAll('.link input')].map((i) => [i.checked, i.disabled])"), [[true, false], [false, false], [false, true], [false, false], [false, false]], 'marcados'); igual(await p.texto('#links-go'), 'Descargar 1 · 700 MB', 'botón');
    } },
  { donde: 'Gestor › Varios enlaces', boton: 'De pocos en pocos', debe: 'no le pide más de 3 a la vez al servidor', en: con({ semillas: [] }), plazo: 30_000, async prueba(p) { const n = pedidos.length; await pega(p, Array.from({ length: 8 }, (_, i) => `${SRV}/lento/t${i}.zip`).join('\n')); await espera(1500); igual(pedidos.slice(n).filter((x) => x.ruta.startsWith('/lento/')).length, 3, 'pedidos a la vez'); await p.pulsa('#links-no'); cierto(!(await p.hay('#links')), 'no se cierra a medias'); } },
  { donde: 'Gestor › Varios enlaces', boton: 'Marcar todos y Dejarlo', debe: 'la casilla de arriba los marca o los quita todos; «Dejarlo» no baja nada', en: con({ semillas: [] }), async prueba(p) { await pega(p, `${ok('uno.zip')}\n${ok('dos.zip')}`); await p.pulsa('#links-all'); igual(await p.texto('#links-go'), 'Descargar 0', 'al quitarlos'); igual(await p.js("document.querySelector('#links-go').disabled"), true, 'botón'); await p.pulsa('#links-all'); await p.hasta(async () => /^Descargar 2/.test(await p.texto('#links-go')), 'no vuelven'); await p.pulsa('#links-no'); await espera(150); cierto(!(await p.hay('#links')), 'la lista se queda'); igual((await lista(p)).downloads.length, 0, 'descargas'); } },
  { donde: 'Gestor › Varios enlaces', boton: 'Pegar un trozo de una web', debe: 'saca los enlaces que lleva por debajo', en: con({ semillas: [] }), async prueba(p) { await pega(p, 'Parte 1 Parte 2', `<a href="${ok('parte1.rar')}">Parte 1</a> <a href="${ok('parte2.rar')}">Parte 2</a> <a href="#x">arriba</a>`); await p.hasta(async () => (await nombres(p, '.link-name')).join() === 'parte1.rar,parte2.rar', 'enlaces: ' + await nombres(p, '.link-name')); } },
  { donde: 'Gestor › Arrastrar', boton: 'Soltar un enlace en la casilla', debe: 'queda escrito, listo para descargar', en: con({ semillas: [] }), async prueba(p) { await sueltaEnlace(p, '#add-url', ok('soltado.zip')); igual(await p.valor('#add-url'), ok('soltado.zip'), 'casilla'); } },
  { donde: 'Gestor › Arrastrar', boton: 'Soltar un enlace en el gestor', debe: 'lo añade a la lista', en: con({ semillas: [] }), async prueba(p) { await sueltaEnlace(p, '#active-empty', ok('soltado.zip')); await estado(p, 'soltado.zip', 'downloading', 2500); cierto(!(await p.hay('#drop')), 'el cartel de soltar se queda'); } },
  { donde: 'Gestor › Arrastrar', boton: 'Soltar un texto con varios', debe: 'avisa mientras se arrastra y luego saca la lista', en: con({ semillas: [] }), async prueba(p) { await sueltaEnlace(p, '#active-empty', `${ok('uno.zip')}\n${ok('dos.zip')}`, async () => cierto(await p.hay('#drop'), 'no dice que se puede soltar')); await p.hasta(async () => (await p.cuantos('.link')) === 2, 'no sale la lista'); } },
];
/** Un enlace (o un texto) arrastrado desde otra pestaña. */
async function sueltaEnlace(p, sel, texto, encima) {
  const c = await p.punto(sel), data = { items: [...(/\n/.test(texto) ? [] : [{ mimeType: 'text/uri-list', data: texto }]), { mimeType: 'text/plain', data: texto }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) { await p.p.pide('Input.dispatchDragEvent', { type, x: c.x, y: c.y, data }); await espera(40); if (type === 'dragOver') await encima?.(); }
  await espera(200);
}

/** Con los ajustes abiertos, también lo que va plegado. */
const enAjustes = (o) => ({ siembra: false, async preparar(p, pag) { await con({ semillas: [], ...o }).preparar(p, pag); await p.pulsa('#settings-btn'); await p.js("document.querySelectorAll('#settings details').forEach((d) => { d.open = true; })"); await espera(60); } });
const dirFila = (k) => `.folder[data-dir="${k}"]`;
const cajon = [
  { donde: 'Gestor', boton: 'Ajustes', debe: 'abre y cierra el panel, con lo difícil plegado', async prueba(p) { cierto(!(await p.hay('#settings-panel')), 'sale abierto'); await p.pulsa('#settings-btn'); cierto(await p.hay('#settings-panel'), 'no se abre'); igual(await p.atributo('#settings-btn', 'aria-expanded'), 'true', 'aria-expanded'); igual(await p.cuantos('#settings details[open]'), 0, 'desplegables abiertos'); await p.pulsa('#more-settings summary'); cierto(await p.hay('#more-settings[open] [name="nativeConnections"]'), 'Avanzado no se abre'); await p.pulsa('#settings-btn'); cierto(!(await p.hay('#settings-panel')), 'no se cierra'); } },
  { donde: 'Gestor', boton: 'Ajustes, desde la ventanita', debe: 'se abre por ahí, también si ya estaba abierto', async prueba(p) { await p.js("location.hash = '#ajustes'"); await p.hasta(() => p.hay('#settings-panel'), 'no se abre'); igual(await p.js('location.hash'), '', 'al recargar se volvería a abrir'); } },
  { donde: 'Gestor › Ajustes', boton: 'Bajar con TurboDL lo que descargue en Chrome', debe: 'apagado, las descargas se quedan en Chrome y se dice arriba; encendido, las coge TurboDL', en: enAjustes(),
    async prueba(p) {
      await p.pulsa('#settings .switch'); await p.hasta(async () => (await ajustes(p)).enabled === false, 'no se guarda');
      await p.hasta(() => p.hay('#off-note'), 'no dice que está apagado'); igual((await bajaChrome(p, ok('a.zip'))).cancelada, false, 'apagado, se la quita a Chrome');
      await p.pulsa('#turn-on'); await p.hasta(async () => (await ajustes(p)).enabled === true, '«Encender» no lo enciende'); await p.hasta(async () => !(await p.hay('#off-note')) && (await p.valor('#enabled')) === true, 'sigue diciendo que está apagado');
      const r = await bajaChrome(p, ok('b.zip')); igual([r.cancelada, r.nuevas], [true, 1], 'encendido: quitada a Chrome y puesta en TurboDL');
    } },
  { donde: 'Gestor › Ajustes', boton: 'Avisar cuando termine una descarga', debe: 'apagado no sale ningún aviso de Windows', en: enAjustes({ semillas: ['nueva.zip'] }), async prueba(p) { await p.pulsa('#settings .switch', { n: 1 }); await p.hasta(async () => (await ajustes(p)).notify === false, 'no se guarda'); const d = await baja(p, 'nueva.zip'); await motorDice(p, { type: 'status', id: d.id, status: 'done', path: 'C:\\x\\nueva.zip', size: GRANDE }); await p.hasta(async () => !!(await hecha(p, 'nueva.zip')), 'no termina'); await espera(200); igual((await avisos(p)).length, 0, 'avisos'); } },
  { donde: 'Gestor › Ajustes', boton: 'Guardar en… › Cambiar', debe: 'se elige la carpeta, lo nuevo va allí y se puede volver a Descargas', en: enAjustes(),
    async prueba(p) {
      igual(await p.texto(dirFila('') + ' .path'), 'C:\\Users\\Ejemplo\\Downloads', 'al principio'); await p.pulsa(dirFila('') + ' .change'); await p.hasta(async () => (await p.texto(dirFila('') + ' .path')) === 'D:\\Descargas grandes', 'no cambia'); igual((await ajustes(p)).nativeDir, 'D:\\Descargas grandes', 'guardado');
      await anade(p, ok('a.zip')); igual((await ordenes(p, 'start'))[0].dir, 'D:\\Descargas grandes', 'carpeta de la orden');
      await p.pulsa(dirFila('') + ' .back'); await p.hasta(async () => (await ajustes(p)).nativeDir === '', 'no vuelve'); cierto(!(await p.hay(dirFila('') + ' .back')), 'sigue «Volver a Descargas»');
    } },
  { donde: 'Gestor › Ajustes', boton: 'Carpetas por tipo', debe: 'cada clase de archivo va a la suya y las demás, a la de siempre', en: enAjustes({ pone: { nativeDir: 'D:\\Todo' } }),
    async prueba(p) {
      await fondo(p, "(__qa.carpeta = 'E:\\\\Vídeos', 1)"); try { await p.pulsa(dirFila('video') + ' .change'); await p.hasta(async () => (await ajustes(p)).dirs.video === 'E:\\Vídeos', 'no se guarda'); } finally { await fondo(p, "(__qa.carpeta = 'D:\\\\Descargas grandes', 1)"); }
      igual(await p.texto('#by-kind-sum'), 'vídeos en la suya', 'resumen'); await anade(p, ok('boda.mp4')); await anade(p, ok('copia.zip')); igual((await ordenes(p, 'start')).map((o) => o.dir), ['E:\\Vídeos', 'D:\\Todo'], 'carpetas');
      await p.pulsa(dirFila('video') + ' .back'); await p.hasta(async () => !(await ajustes(p)).dirs.video, 'no se quita'); igual(await p.texto(dirFila('video') + ' .path'), 'Como las demás', 'texto');
    } },
  { donde: 'Gestor › Ajustes', boton: 'Guardar en…, si la carpeta ya no está', debe: 'lo dice ahí mismo, con lo que va a pasar', en: enAjustes({ pone: { nativeDir: 'F:\\Disco quitado' }, luego: (p) => fondo(p, "(__qa.faltan.add('F:\\\\Disco quitado'), 1)") }), async prueba(p) { await p.hasta(async () => (await p.texto(dirFila('') + ' .path')) === 'F:\\Disco quitado · ya no está: se guarda en Descargas', 'dice: ' + await p.texto(dirFila('') + ' .path')); } },
  { donde: 'Gestor › Ajustes', boton: 'Con un TurboDL.exe de antes', debe: 'dice qué falta y no deja elegir carpeta; lo demás se puede cambiar', en: conMotorDeAntes(),
    async prueba(p) { try { await p.pulsa('#settings-btn'); cierto(/es de antes.*actualízalo con TurboSETUP/.test(await p.texto('.engine-status')), 'dice: ' + await p.texto('.engine-status')); igual(await p.js(`document.querySelector('${dirFila('')} .change').disabled`), true, '«Cambiar…» encendido'); await escribeAjuste(p, 'nativeMaxActive', 7); igual((await ajustes(p)).nativeMaxActive, 7, 'otro ajuste'); await anade(p, ok('a.zip')); await estado(p, 'a.zip', 'downloading'); } finally { await motorDeAntes(p, false); } } },
  { donde: 'Gestor › Ajustes', boton: 'Tamaño mínimo', debe: 'lo que pesa menos se queda en Chrome, y dice «Guardado»', en: enAjustes(), async prueba(p) { await escribeAjuste(p, 'minSizeMB', 800); igual((await ajustes(p)).minSizeMB, 800, 'guardado'); cierto(await p.js("document.querySelector('.saved').classList.contains('show')"), 'no dice Guardado'); igual((await bajaChrome(p, ok('a.zip'))).nuevas, 0, 'la coge aunque pesa menos'); await escribeAjuste(p, 'minSizeMB', 600); igual((await bajaChrome(p, ok('a.zip'))).nuevas, 1, 'no la coge aunque pesa más'); } },
  { donde: 'Gestor › Ajustes', boton: 'Tamaño mínimo negativo', debe: 'se queda en 0', en: enAjustes(), async prueba(p) { await escribeAjuste(p, 'minSizeMB', -5); igual([(await ajustes(p)).minSizeMB, await p.valor('[name="minSizeMB"]')], [0, '0'], 'guardado y escrito'); } },
  { donde: 'Gestor › Ajustes', boton: 'Cómo se baja', debe: 'con «Solo Chrome» cambia los ajustes que se ven y las descargas nuevas dejan de ir a TurboDL.exe', en: enAjustes(),
    async prueba(p) {
      cierto(await p.hay('[name="nativeMaxActive"]') && await p.hay(dirFila('')) && !(await p.hay('[name="connections"]')), 'con «Rápido» no salen los suyos');
      await p.elige('[name="engine"]', 'browser'); await p.hasta(async () => (await ajustes(p)).engine === 'browser', 'no se guarda');
      cierto(await p.hay('[name="connections"]') && await p.hay('[name="maxTotalConnections"]') && !(await p.hay('[name="nativeMaxActive"]')) && !(await p.hay(dirFila(''))), 'con «Solo Chrome» no salen los suyos'); cierto(/carpeta de descargas de Chrome/.test(await p.texto('#folder-why')), 'no dice dónde se guarda');
      await anade(p, SRV + '/real/chico.bin?mb=1'); igual((await ordenes(p, 'start')).length, 0, 'sigue yendo a TurboDL.exe');
    } },
  { donde: 'Gestor › Ajustes', boton: 'Conexiones (nativo)', debe: 'se guardan, no pasan de 64 ni bajan de 1 y llegan a lo que ya está bajando', en: enAjustes({ semillas: ['copia.zip'] }),
    async prueba(p) {
      await escribeAjuste(p, 'nativeConnections', 32); igual((await ajustes(p)).nativeConnections, 32, 'guardado');
      await p.hasta(async () => (await ordenes(p, 'setConnections')).at(-1)?.n === 32, 'no se le dice al motor');
      await escribeAjuste(p, 'nativeConnections', 999); igual(await p.valor('[name="nativeConnections"]'), '64', 'al pasarse');
      await escribeAjuste(p, 'nativeConnections', -3); igual(await p.valor('[name="nativeConnections"]'), '1', 'negativo');
    } },
  { donde: 'Gestor › Ajustes', boton: 'Conexiones, al dejarlo vacío', debe: 'vuelve a lo de fábrica (16)', en: enAjustes({ semillas: ['copia.zip'] }), async prueba(p) { await p.escribe('[name="nativeConnections"]', ''); await espera(600); const n = (await ordenes(p, 'setConnections')).map((o) => o.n); await p.tecla('Tab'); await espera(80); igual([await p.valor('[name="nativeConnections"]'), n.includes(1)], ['16', false], 'casilla, y si el motor ha recibido un 1'); } },
  { donde: 'Gestor › Ajustes', boton: 'Descargas a la vez', debe: 'las que no caben esperan en cola y lo dicen', en: con({ semillas: ['una.zip', 'dos.zip'], pone: { nativeMaxActive: 1 } }), async prueba(p) { igual((await lista(p)).downloads.map((d) => d.status), ['downloading', 'queued'], 'estados'); const t = async () => p.texto(await en(p, 'dos.zip')); cierto(/En cola/.test(await t()), 'no lo dice'); await pulsaEn(p, 'una.zip', 'Pausar'); await estado(p, 'dos.zip', 'downloading'); await p.hasta(async () => /Descargando/.test(await t()) && !/En cola/.test(await t()), 'sigue diciendo que está en cola'); } },
  { donde: 'Gestor › Ajustes', boton: 'Descargas a la vez, al subirlo', debe: 'empiezan las que estaban en cola', en: enAjustes({ semillas: ['una.zip', 'dos.zip'], pone: { nativeMaxActive: 1 } }), async prueba(p) { await escribeAjuste(p, 'nativeMaxActive', 4); igual((await ajustes(p)).nativeMaxActive, 4, 'guardado'); await estado(p, 'dos.zip', 'downloading', 2000); } },
  { donde: 'Gestor › Ajustes', boton: 'Webs que se quedan en Chrome', debe: 'esas webs y sus subdominios se quedan en Chrome, con espacios, comas o mayúsculas', en: enAjustes(), async prueba(p) { await p.escribe('[name="excludedDomains"]', 'Otra.com, localhost\n*.ejemplo.com'); await p.tecla('Tab'); await espera(100); igual((await ajustes(p)).excludedDomains, ['otra.com', 'localhost', '*.ejemplo.com'], 'guardado'); const l = ok('a.zip').replace('127.0.0.1', 'localhost'); igual((await bajaChrome(p, l)).nuevas, 0, 'coge una de una web excluida'); igual((await bajaChrome(p, ok('a.zip'))).nuevas, 1, 'no coge una de otra web'); igual(await p.js("import('/lib/util.js').then((u) => [u.domainMatches('cdn.ejemplo.com', '*.ejemplo.com'), u.domainMatches('miejemplo.com', 'ejemplo.com')])"), [true, false], 'subdominio y otro que acaba igual'); } },
  { donde: 'Gestor › Ajustes', boton: 'Webs que se quedan en Chrome, pegando la dirección', debe: 'vale igual que el dominio solo, o avisa', en: enAjustes(), async prueba(p) { await p.escribe('[name="excludedDomains"]', 'http://localhost/descargas/'); await p.tecla('Tab'); await espera(100); igual((await bajaChrome(p, ok('a.zip').replace('127.0.0.1', 'localhost'))).nuevas, 0, 'coge una de la web excluida'); } },
  { donde: 'Gestor › Ajustes', boton: 'Conexiones por descarga (navegador)', debe: 'la barra enseña el número y lo guarda', en: enAjustes({ pone: { engine: 'browser' } }), async prueba(p) { await p.pulsa('[name="connections"]'); for (let i = 0; i < 6; i++) await p.tecla('ArrowLeft'); await p.tecla('ArrowRight'); await p.hasta(async () => (await ajustes(p)).connections === 2, 'no se guarda'); igual(await p.texto('output[for="connections"]'), '2', 'número'); } },
  { donde: 'Gestor › Ajustes', boton: 'Conexiones entre todas (navegador)', debe: 'se guardan y no pasan de 64', en: enAjustes({ pone: { engine: 'browser' } }), async prueba(p) { await escribeAjuste(p, 'maxTotalConnections', 100); igual([(await ajustes(p)).maxTotalConnections, await p.valor('[name="maxTotalConnections"]')], [64, '64'], 'guardado y escrito'); } },
  { donde: 'Gestor › Ajustes', boton: 'Todos, al volver', debe: 'siguen como se dejaron', en: enAjustes(), async prueba(p) { await escribeAjuste(p, 'minSizeMB', 33); await escribeAjuste(p, 'nativeMaxActive', 7); await p.escribe('[name="excludedDomains"]', 'a.com'); await p.tecla('Tab'); await espera(100); await p.p.ir(p.fuente.url + 'manager.html'); await espera(300); igual([await p.valor('[name="minSizeMB"]'), await p.valor('[name="nativeMaxActive"]'), await p.valor('[name="excludedDomains"]')], ['33', '7', 'a.com'], 'al volver'); } },
  { donde: 'Gestor › Ajustes', boton: 'Aviso de que falta TurboDL.exe', debe: 'dice qué programa falta y dónde se guarda mientras', en: enAjustes(), async prueba(p) { await fondo(p, 'chrome.storage.local.set({ engine: { native: false } }).then(() => 1)'); await espera(200); const t = await p.texto('.engine-status') + ' / ' + await p.texto('#folder-why'); await motorDeAntes(p, false); cierto(/Falta TurboDL\.exe/.test(t) && /carpeta de descargas de Chrome/.test(t), 'dice: ' + t); } },
];

// ================================================================= lo que hace por detrás
const porDetras = [
  { donde: 'Descarga en una web', boton: 'Un archivo grande', debe: 'la coge TurboDL, con la página de donde sale y el nombre de Chrome, y se la quita a Chrome', en: con({ semillas: [] }),
    async prueba(p) {
      const r = await bajaChrome(p, ok('enlace.php'), { filename: 'C:\\Users\\x\\Downloads\\juego (1).zip', referrer: SRV + '/pagina' });
      igual([r.cancelada, r.nuevas], [true, 1], 'quitada a Chrome y puesta en TurboDL');
      const o = (await ordenes(p, 'start'))[0]; igual([o.filename, o.headers.Referer], ['juego (1).zip', SRV + '/pagina'], 'nombre y página');
      igual((await aChrome(p, 'erase')), [900], 'se borra de la lista de Chrome');
    } },
  { donde: 'Descarga en una web', boton: 'Pulsar dos veces en Descargar', debe: 'baja una sola y dice que ya se está bajando', en: con({ semillas: [] }),
    async prueba(p) {
      const n = await fondo(p, `(async () => { const item = { finalUrl: ${JSON.stringify(ok('doble.zip'))}, url: ${JSON.stringify(ok('doble.zip'))}, referrer: '', totalBytes: ${GRANDE}, mime: '', filename: 'doble.zip', incognito: false }; let n = 0; await Promise.all([901, 902].map((id) => new Promise((ok) => __dl['downloads.onDeterminingFilename']({ id, ...item }, () => { n++; ok(); })))); return n; })()`);
      igual(n, 2, 'respuestas a Chrome'); await p.hasta(async () => (await aChrome(p, 'cancel')).length === 2, 'alguna se queda también en Chrome'); igual([(await lista(p)).downloads.length, (await ordenes(p, 'start')).length], [1, 1], 'descargas'); igual((await avisos(p)).map((a) => a.titulo), ['Ya se está bajando'], 'avisos');
      const r = await bajaChrome(p, ok('doble.zip')); igual([r.cancelada, r.nuevas], [true, 0], 'un rato después');
    } },
  { donde: 'Descarga en una web', boton: 'Una que ya se tiene', debe: 'la baja, pero lo dice y deja abrir la que hay o no bajarla otra vez', en: con({ semillas: ['informe.pdf'] }),
    async prueba(p) {
      igual((await bajaChrome(p, ok('informe.pdf'), { filename: 'nuevo informe.pdf' })).cancelada, true, 'se la quita a Chrome'); await p.hasta(async () => (await avisos(p)).some((x) => x.titulo === 'Esta ya la tenías'), 'no lo dice'); const a = (await avisos(p)).find((x) => x.titulo === 'Esta ya la tenías'); igual([a?.texto, a?.botones], ['informe.pdf\n700 MB, de hoy. Se está bajando otra vez.', ['Abrir la que tengo', 'No bajarla otra vez']], 'aviso');
      const boton = (i) => fondo(p, `(__dl['notifications.onButtonClicked'](${JSON.stringify(a.id)}, ${i}), 1)`); await boton(0); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'no abre la que hay');
      await pon(p, { notify: false }); igual((await bajaChrome(p, ok('informe.pdf'))).cancelada, true, 'sin avisos, la baja igual'); igual((await avisos(p)).filter((x) => x.titulo === 'Esta ya la tenías').length, 1, 'avisa aunque se hayan quitado');
    } },
  { donde: 'Descarga en una web', boton: 'Una que ya se tiene, y no bajarla', debe: 'el botón del aviso quita la nueva y deja la que había', en: con({ semillas: [], luego: (p) => p.js(`import(chrome.runtime.getURL('lib/db.js')).then((db) => db.put('history', { id: 9100, filename: 'copia.zip', path: 'C:\\\\x\\\\copia.zip', size: ${GRANDE}, url: ${JSON.stringify(ok('copia.zip'))}, native: true, createdAt: 1, completedAt: Date.now(), activeMs: 2000 })).then(() => 1)`) }),
    async prueba(p) { igual((await bajaChrome(p, ok('copia.zip'))).nuevas, 1, 'nuevas'); const a = (await avisos(p)).find((x) => x.titulo === 'Esta ya la tenías'); cierto(a, 'no lo dice'); await fondo(p, `(__dl['notifications.onButtonClicked'](${JSON.stringify(a.id)}, 1), 1)`); await p.hasta(async () => (await lista(p)).downloads.length === 0, 'sigue bajando'); igual((await lista(p)).history.length, 1, 'terminadas'); } },
  { donde: 'Descarga en una web', boton: 'Lo que no se toca', debe: 'incógnito, blob:, páginas, archivos sin partes y los de otras extensiones se quedan en Chrome', en: con({ semillas: [] }),
    async prueba(p) {
      igual((await bajaChrome(p, ok('a.zip'), { incognito: true })).nuevas, 0, 'incógnito');
      igual((await bajaChrome(p, 'blob:http://x/1', { filename: 'a.zip' })).nuevas, 0, 'blob:');
      igual((await bajaChrome(p, ok('a.zip'), { mime: 'text/html' })).nuevas, 0, 'página');
      igual((await bajaChrome(p, SRV + '/real/a.bin?mb=20&sinpartes', { totalBytes: 20 * MB })).nuevas, 0, 'sin partes');
      igual((await bajaChrome(p, ok('a.zip'), { byExtensionId: 'otraextension' })).nuevas, 0, 'de otra extensión');
      igual((await bajaChrome(p, SRV + '/entrar/a.zip', { totalBytes: 0 })).nuevas, 0, 'el servidor contesta una página');
    } },
  { donde: 'Descarga en una web', boton: 'Si el motor no arranca', debe: 'la sigue bajando Chrome', en: con({ semillas: [] }), async prueba(p) { await fondo(p, "(__dl.responde.start = 'no arranca', 1)"); await bajaChrome(p, ok('a.zip')); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'nadie la baja'); igual((await lista(p)).downloads.length, 0, 'se queda en TurboDL'); } },
  { donde: 'Descarga en una web', boton: 'Enlace caducado y vuelto a pulsar', debe: 'sigue la que estaba a medias con el enlace nuevo, sin empezar otra', en: con({ semillas: ['grande.zip'] }),
    async prueba(p) {
      const d = await baja(p, 'grande.zip');
      await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: 5e7, size: GRANDE, speed: 1, eta: 1, connections: 1, segments: [[0, GRANDE, 5e7, 1]] } });
      await motorDice(p, { type: 'status', id: d.id, status: 'error', error: 'El servidor denegó el acceso (403).', httpStatus: 403 }); await estado(p, 'grande.zip', 'error');
      await p.hasta(async () => /Vuelve a pulsar Descargar en la web/.test(await p.texto(await en(p, 'grande.zip'))), 'no dice qué hacer');
      const r = await bajaChrome(p, ok('grande.zip') + '?firma=nueva'); igual([r.nuevas, r.cancelada], [0, true], 'nuevas y quitada a Chrome');
      const o = (await ordenes(p, 'start')).at(-1); igual([o.id, o.url, o.partPath], [d.id, ok('grande.zip') + '?firma=nueva', d.nativePartPath], 'orden');
    } },
  { donde: 'Descarga en una web', boton: 'La misma, guardada con número', debe: 'aunque se guardara como «grande (1).zip», sabe que es la misma: ni la baja dos veces ni empieza de cero', en: con({ semillas: ['grande.zip'] }),
    async prueba(p) {
      const d = await baja(p, 'grande.zip');
      await p.js(`import(chrome.runtime.getURL('lib/db.js')).then((db) => db.patch('downloads', ${d.id}, { filename: 'grande (1).zip', nativeFinalPath: 'C:\\\\x\\\\grande (1).zip' })).then(() => 1)`);
      const r = await bajaChrome(p, ok('grande.zip') + '?firma=otra'); igual([r.nuevas, r.cancelada, (await avisos(p)).at(-1)?.titulo], [0, true, 'Ya se está bajando'], 'mientras baja');
      await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: 5e7, size: GRANDE, speed: 1, eta: 1, connections: 1, segments: [[0, GRANDE, 5e7, 1]] } });
      await motorDice(p, { type: 'status', id: d.id, status: 'error', error: 'El servidor denegó el acceso (403).', httpStatus: 403 }); await estado(p, 'grande (1).zip', 'error');
      igual((await bajaChrome(p, ok('grande.zip') + '?firma=nueva')).nuevas, 0, 'nuevas, con el enlace caducado'); const o = (await ordenes(p, 'start')).at(-1); igual([o.id, o.url], [d.id, ok('grande.zip') + '?firma=nueva'], 'sigue la misma');
    } },
  { donde: 'Descarga en una web', boton: 'Sin permiso nada más empezar', debe: 'se la devuelve a Chrome y lo dice', en: con({ semillas: ['privado.zip'], luego: async (p) => { const d = await baja(p, 'privado'); await p.js(`import('/lib/db.js').then((db) => db.del('segments', ${d.id}))`); } }), async prueba(p) { const d = await baja(p, 'privado'); await motorDice(p, { type: 'status', id: d.id, status: 'error', error: 'x', httpStatus: 403 }); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no se la devuelve'); await p.hasta(async () => (await avisos(p)).some((a) => a.titulo === 'TurboDL pasa la descarga a Chrome'), 'no lo dice'); } },
  { donde: 'Menú del botón derecho', boton: 'Descargar con TurboDL', debe: 'baja ese enlace aunque pese poco, con la página de donde sale', en: con({ semillas: [], pone: { minSizeMB: 5000 } }), async prueba(p) { await fondo(p, `(__dl['contextMenus.onClicked']({ menuItemId: 'turbodl-link', linkUrl: ${JSON.stringify(ok('derecho.zip'))}, pageUrl: 'https://web.example/p' }, {}), 1)`); await estado(p, 'derecho.zip', 'downloading'); igual((await ordenes(p, 'start'))[0].headers.Referer, 'https://web.example/p', 'página'); } },
  { donde: 'Menú del botón derecho', boton: 'Descargar con TurboDL, si no se puede', debe: 'lo dice con un aviso de Windows', en: con({ semillas: [] }), async prueba(p) { await fondo(p, `(__dl['contextMenus.onClicked']({ menuItemId: 'turbodl-link', linkUrl: 'magnet:?xt=1', pageUrl: '' }, {}), 1)`); await p.hasta(async () => (await avisos(p)).some((a) => a.titulo === 'No se ha podido descargar' && /^TurboDL solo baja enlaces de webs/.test(a.texto)), 'no dice nada'); } },
  { donde: 'Menú del botón derecho', boton: 'Descargar con TurboDL, una que ya se tiene', debe: 'lo avisa con «Abrir» y «Volver a bajar», y los dos funcionan', en: con({ semillas: ['informe.pdf'] }), async prueba(p) { const pide = () => fondo(p, `(__dl['contextMenus.onClicked']({ menuItemId: 'turbodl-link', linkUrl: ${JSON.stringify(ok('informe.pdf'))}, pageUrl: '' }, {}), 1)`), boton = (a, i) => fondo(p, `(__dl['notifications.onButtonClicked'](${JSON.stringify(a.id)}, ${i}), 1)`); await pide(); await p.hasta(async () => (await avisos(p)).length === 1, 'no avisa'); const a = (await avisos(p))[0]; igual([a.titulo, a.botones], ['Ya la tienes', ['Abrir', 'Volver a bajar']], 'aviso'); igual((await ordenes(p, 'start')).length, 0, 'la baja sin preguntar'); await boton(a, 0); await p.hasta(async () => (await ordenes(p, 'open')).length === 1, 'Abrir no la abre'); await boton(a, 1); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'Volver a bajar no la baja'); } },
  { donde: 'Atajo de teclado', boton: 'Alt+Mayús+T', debe: 'apaga y enciende TurboDL, y las ventanas abiertas se enteran', async prueba(p) { await fondo(p, "(__dl['commands.onCommand']('toggle-interception'), 1)"); await p.hasta(async () => (await p.valor('#enabled')) === false, 'el gestor no se entera'); await fondo(p, "(__dl['commands.onCommand']('toggle-interception'), 1)"); await p.hasta(async () => (await p.valor('#enabled')) === true, 'no se vuelve a encender'); } },
  { donde: 'Avisos', boton: 'Clic en un aviso', debe: 'abre el gestor (o vuelve al que ya estaba abierto) sin duplicarlo', async prueba(p) { await fondo(p, "(__dl['notifications.onClicked']('turbodl-done-1'), 1)"); await espera(300); igual((await aChrome(p, 'pestaña')).length, 0, 'gestores nuevos teniendo uno abierto'); } },
  { donde: 'Icono', boton: 'Número', debe: 'dice cuántas están bajando y se quita al parar', en: con({ semillas: ['una.zip', 'dos.zip'] }), async prueba(p) { const n = () => fondo(p, 'chrome.action.getBadgeText({})'); await p.hasta(async () => (await n()) === '2', 'no pone 2'); await pulsaEn(p, 'una.zip', 'Pausar'); await p.hasta(async () => (await n()) === '1', 'no baja a 1'); await pulsaEn(p, 'dos.zip', 'Pausar'); await p.hasta(async () => (await n()) === '', 'se queda puesto: ' + await n()); } },
  { donde: 'Avisos', boton: 'Descarga terminada', debe: 'un solo aviso, con el nombre, lo que pesa, lo que tardó y los botones Abrir y Mostrar en carpeta', en: con({ semillas: ['nueva.zip'] }), plazo: 45_000, async prueba(p) { await espera(20_100); /* a las que acaban seguidas les sale un aviso para todas */ const d = await baja(p, 'nueva.zip'); await motorDice(p, { type: 'status', id: d.id, status: 'done', path: 'C:\\x\\nueva.zip', size: GRANDE }); await p.hasta(async () => !!(await hecha(p, 'nueva.zip')), 'no pasa a terminadas'); igual((await avisos(p)).length, 1, 'avisos'); const a = (await avisos(p))[0]; igual([a.titulo, a.texto.split('\n')[0], a.botones], ['Descarga terminada', 'nueva.zip', ['Abrir', 'Mostrar en carpeta']], 'aviso'); await fondo(p, `(__dl['notifications.onButtonClicked'](${JSON.stringify(a.id)}, 0), __dl['notifications.onButtonClicked'](${JSON.stringify(a.id)}, 1), 1)`); await p.hasta(async () => (await ordenes(p, 'open')).length === 1 && (await ordenes(p, 'show')).length === 1, 'los botones no hacen nada'); cierto(/^700 MB en /.test(a.texto.split('\n')[1]), 'segunda línea: ' + a.texto); await p.hasta(async () => (await nombres(p, '#history-list .name')).includes('nueva.zip'), 'el gestor no se entera'); } },
  { donde: 'Avisos', boton: 'Muchas que acaban seguidas', debe: 'no sale un aviso por cada una', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip', 'd.zip'], pone: { nativeMaxActive: 4 } }), async prueba(p) { for (const n of ['a', 'b', 'c', 'd']) { const d = await baja(p, n + '.zip'); await motorDice(p, { type: 'status', id: d.id, status: 'done', path: `C:\\x\\${n}.zip`, size: 1 }); await p.hasta(async () => !!(await hecha(p, n + '.zip')), 'no acaba'); } await espera(150); igual([...new Set((await avisos(p)).map((a) => a.id))].at(-1), 'turbodl-many', 'último aviso'); cierto(/^Han terminado [4-9] descargas$/.test((await avisos(p)).at(-1).titulo), 'dice: ' + (await avisos(p)).at(-1).titulo); } },
  { donde: 'Avisos', boton: 'Si una falla', debe: 'lo dice, con el motivo', en: con({ semillas: ['a.zip'] }), async prueba(p) { const d = await baja(p, 'a.zip'); await motorDice(p, { type: 'status', id: d.id, status: 'error', error: 'El disco está lleno.' }); await p.hasta(async () => (await avisos(p)).length === 1, 'no avisa'); const a = (await avisos(p))[0]; igual([a.titulo, a.texto], ['Una descarga ha fallado', 'a.zip\nEl disco está lleno.'], 'aviso'); } },
  { donde: 'Cola', boton: 'Orden', debe: 'al acabar una entra la que más lleva esperando', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip'], pone: { nativeMaxActive: 1 } }), async prueba(p) { const a = await baja(p, 'a.zip'); await motorDice(p, { type: 'status', id: a.id, status: 'done', path: 'C:\\x\\a.zip', size: 1 }); await estado(p, 'b.zip', 'downloading'); igual((await baja(p, 'c.zip')).status, 'queued', 'la tercera'); } },
  { donde: 'Cola', boton: 'Pausar una que espera', debe: 'no dice que va a empezar sola', en: con({ semillas: ['a.zip', 'b.zip'], pone: { nativeMaxActive: 1 } }), async prueba(p) { await pulsaEn(p, 'b.zip', 'Pausar'); await estado(p, 'b.zip', 'paused'); await espera(200); const t = await p.texto(await en(p, 'b.zip')); cierto(!/En cola|Empieza en cuanto/.test(t), 'dice: ' + t); } },
  { donde: 'Motor', boton: 'Si se cierra de golpe', debe: 'pausa lo que bajaba y dice cómo seguir', en: con({ semillas: ['a.zip'] }), async prueba(p) { await fondo(p, '(__dl.corta(), 1)'); await estado(p, 'a.zip', 'paused'); cierto(/TurboDL\.exe se ha cerrado: pulsa Reanudar/.test((await espera(200), await p.texto(await en(p, 'a.zip')))), 'no lo dice'); } },
  { donde: 'Motor', boton: 'Reanudar después de que se cierre', debe: 'el aviso de «pulsa Reanudar» se quita', en: con({ semillas: ['a.zip'] }), async prueba(p) { await fondo(p, '(__dl.corta(), 1)'); await estado(p, 'a.zip', 'paused'); await pulsaEn(p, 'a.zip', 'Reanudar'); await estado(p, 'a.zip', 'downloading'); await espera(200); const t = await p.texto(await en(p, 'a.zip')); cierto(!/pulsa Reanudar/.test(t), 'dice: ' + t); } },
  { donde: 'Motor', boton: 'Cerrar Chrome y volver a abrirlo', debe: 'lo que se estaba bajando sigue solo, con lo que ya tenía', en: con({ semillas: ['a.zip', 'película.mkv'] }),
    async prueba(p) { const d = await baja(p, 'a.zip'); await reabreChrome(p, true); await estado(p, 'a.zip', 'downloading'); igual((await ordenes(p, 'start')).map((o) => [o.id, o.partPath]), [[d.id, d.nativePartPath]], 'órdenes'); igual((await baja(p, 'película')).status, 'paused', 'la que estaba en pausa'); } },
  { donde: 'Motor', boton: 'Abrir Chrome y que el motor no esté', debe: 'lo que se estaba bajando queda en pausa o con error, no «Descargando»', en: con({ semillas: ['a.zip'] }), plazo: 40_000,
    async prueba(p) { await reabreChrome(p, false); try { await espera(3500); const t = await p.texto(await en(p, 'a.zip')); igual((await nombres(p, '#active-list .pill'))[0] === 'Descargando', false, `pone «Descargando» (${t})`); } finally { await reabreChrome(p, true); } } },
  { donde: 'Motor', boton: 'Reanudar sin motor', debe: 'ofrece de verdad lo que dice: bajarla con Chrome', en: con({ semillas: ['a.zip'] }), plazo: 40_000,
    async prueba(p) {
      await pulsaEn(p, 'a.zip', 'Pausar'); await estado(p, 'a.zip', 'paused'); await reabreChrome(p, false);
      try { await pulsaEn(p, 'a.zip', 'Reanudar'); await diceTarjeta(p, 'a.zip', /TurboDL\.exe no contesta.*«Descargar con Chrome»/); await p.hasta(async () => p.hay(await en(p, 'a.zip', 'Descargar con Chrome')), 'el botón que recomienda no está'); } finally { await reabreChrome(p, true); }
    } },
  { donde: 'Motor del navegador', boton: 'Una descarga entera', debe: 'baja el archivo por partes, idéntico, y lo entrega con su nombre', en: con({ semillas: [], pone: { engine: 'browser' } }),
    async prueba(p) {
      await anade(p, SRV + '/real/datos%20con%20tilde%20á.bin?mb=6'); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no se entrega', 15000);
      const o = (await aChrome(p, 'download'))[0]; igual(o.filename, 'datos con tilde á.bin', 'nombre');
      igual(await p.js(`fetch(${JSON.stringify(o.url)}).then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((h) => [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''))`), huella(BYTES.subarray(0, 6 * MB)), 'contenido');
      cierto(pedidos.filter((x) => x.ruta.startsWith('/real/datos') && x.rango).length >= 4, 'no la baja por partes');
      await estado(p, 'datos', 'delivering'); const d = await baja(p, 'datos');
      await fondo(p, `__dl['downloads.onChanged']({ id: ${d.deliveryId}, state: { current: 'complete' } }).then(() => 1)`);
      cierto(await hecha(p, 'datos'), 'no pasa a terminadas');
    } },
  { donde: 'Motor del navegador', boton: 'Pausar y reanudar', debe: 'para de verdad y sigue por donde iba', en: con({ semillas: [], pone: { engine: 'browser' } }),
    async prueba(p) {
      await anade(p, SRV + '/real/pausa.bin?mb=8&ritmo=0.8'); await p.hasta(async () => ((await lista(p)).segs[0]?.bytesDone || 0) > MB, 'no baja', 10000);
      await pulsaEn(p, 'pausa.bin', 'Pausar'); await estado(p, 'pausa.bin', 'paused'); const a = (await lista(p)).segs[0].bytesDone; await espera(1200); igual((await lista(p)).segs[0].bytesDone, a, 'sigue bajando en pausa');
      await pulsaEn(p, 'pausa.bin', 'Reanudar'); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no acaba', 20000);
      const o = (await aChrome(p, 'download'))[0]; igual(await p.js(`fetch(${JSON.stringify(o.url)}).then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((h) => [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''))`), huella(BYTES.subarray(0, 8 * MB)), 'contenido');
    } },
];
porDetras.push(
  { donde: 'Motor del navegador', boton: 'Límite de velocidad', debe: 'se nota en lo que ya baja, y al quitarlo acaba enseguida', en: con({ semillas: [], pone: { engine: 'browser' } }), plazo: 40_000,
    async prueba(p) {
      const va = async () => (await lista(p)).segs[0]?.bytesDone || 0;
      await anade(p, SRV + '/real/tope.bin?mb=20&ritmo=0.4'); await p.hasta(async () => (await va()) > MB, 'no baja', 10000); await pon(p, { limit: 'custom', limitMB: 0.5 }); await espera(1500);
      const a = await va(); await espera(4000); const porSegundo = ((await va()) - a) / 4 / MB; cierto(porSegundo > 0.1 && porSegundo < 0.9, `con un tope de 0,5 MB/s va a ${porSegundo.toFixed(2)}`);
      await pon(p, { limit: 'off' }); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'al quitarlo no acaba', 15000);
    } },
  { donde: 'Motor del navegador', boton: 'Si se corta la conexión', debe: 'espera, sigue sola al volver y el archivo queda idéntico', en: con({ semillas: [], pone: { engine: 'browser' } }), plazo: 90_000,
    async prueba(p) {
      await anade(p, SRV + '/real/red.bin?mb=10&ritmo=0.5'); await p.hasta(async () => ((await lista(p)).segs[0]?.bytesDone || 0) > MB, 'no baja', 10000);
      try { srv.sinRed = true; await p.hasta(async () => !!(await baja(p, 'red.bin')).auto, 'no se queda esperando: ' + (await baja(p, 'red.bin')).status, 50000); await diceTarjeta(p, 'red.bin', /vuelve a intentar sola|está volviendo a intentar/); } finally { srv.sinRed = false; }
      await fondo(p, 'turbodl.wake(true).then(() => 1)'); await p.hasta(async () => (await aChrome(p, 'download')).length === 1, 'no acaba', 25000);
      const o = (await aChrome(p, 'download'))[0]; igual(await p.js(`fetch(${JSON.stringify(o.url)}).then((r) => r.arrayBuffer()).then((b) => crypto.subtle.digest('SHA-256', b)).then((h) => [...new Uint8Array(h)].map((x) => x.toString(16).padStart(2, '0')).join(''))`), huella(BYTES.subarray(0, 10 * MB)), 'contenido');
    } },
);
/** Chrome se cierra y se vuelve a abrir, y el motor no está (desinstalado, o no contesta a tiempo). */
async function reabreChrome(p, motorEsta) {
  const f = p.fuente;
  await p.js(`chrome.storage.local.set({ qaSinMotor: ${!motorEsta} })`);
  await fondo(p, '(__dl.vieja = 1)');
  await f.nav.pide('Target.closeTarget', { targetId: f.swId });
  f.swId = '';
  for (let i = 0; ; i++) { // hay que despertarlo antes de preguntarle nada
    await espera(250);
    await p.js("chrome.runtime.sendMessage({ target: 'background', cmd: 'detectNative' }).then(() => 1, () => 0)");
    if (!(await Promise.race([fondo(p, '!!__dl.vieja'), espera(2000).then(() => true)]))) break;
    f.swId = ''; if (i > 8) throw new Error('El programa de fondo no se reinicia');
  }
  await fondo(p, "__dl['runtime.onStartup']().then(() => 1)");
  await espera(200);
}

// ================================================================= con el motor de verdad
/** Una carpeta temporal donde baja el motor. */
const carpeta = () => { const d = join(motor.base, 'bajadas-' + Math.random().toString(36).slice(2, 8)); mkdirSync(d, { recursive: true }); return d; };
let dir = '';
/** Recién compilado, el antivirus lo mira antes de dejarlo arrancar y la extensión se cansa de esperarlo. */
async function motorListo(p) {
  for (let i = 0; i < 20; i++) { if (await p.js("chrome.runtime.sendMessage({ target: 'background', cmd: 'detectNative' }).then((r) => !!r?.result, () => false)")) return; await espera(300); }
  throw new Error('El motor de verdad no contesta');
}
const real = (o = {}) => ({ siembra: false, async preparar(p, pag) { await motor.compila(); await motorListo(p); dir = carpeta(); await con({ semillas: [], ...o, pone: { nativeDir: dir, nativeConnections: 4, ...o.pone } }).preparar(p, pag); } });
const R = (n, q) => `${SRV}/real/${encodeURIComponent(n)}?${q}`;
const entero = (f, mb) => existsSync(join(dir, f)) && huella(readFileSync(join(dir, f))) === huella(BYTES.subarray(0, mb * MB));
const conDatos = (p, nombre, mb) => p.hasta(async () => ((await lista(p)).segs.find((s) => s.bytesDone > mb * MB)), `«${nombre}» no baja`, 12000);
/** Cancelar pide un segundo clic. */
const cancela = async (p, n) => { await pulsaEn(p, n, 'Cancelar'); await espera(400); await p.pulsa('[data-qa] .cancel'); };
const deVerdad = [
  { donde: 'Motor de verdad', boton: 'Una descarga entera', debe: 'queda idéntica, con su nombre y sin restos', en: real(), async prueba(p) { await anade(p, R('Año 2026 🎉.bin', 'mb=12')); await p.hasta(async () => !!(await hecha(p, 'Año')), 'no acaba', 15000); cierto(entero('Año 2026 🎉.bin', 12), 'no está o no es igual: ' + readdirSync(dir)); igual(readdirSync(dir), ['Año 2026 🎉.bin'], 'carpeta'); cierto(/ZoneId=3/.test(readFileSync(join(dir, 'Año 2026 🎉.bin:Zone.Identifier'), 'utf8')), 'no queda marcado como bajado de Internet'); } },
  { donde: 'Motor de verdad', boton: 'Pausar y reanudar', debe: 'sigue por donde iba y queda idéntica', en: real(), async prueba(p) { await anade(p, R('pausa.bin', 'mb=16&ritmo=0.6')); await conDatos(p, 'pausa.bin', 3); await pulsaEn(p, 'pausa.bin', 'Pausar'); await estado(p, 'pausa.bin', 'paused'); igual(readdirSync(dir).sort(), ['pausa.bin.turbodl', 'pausa.bin.turbodl.json'], 'carpeta en pausa'); const n = pedidos.length; await pulsaEn(p, 'pausa.bin', 'Reanudar'); await p.hasta(async () => !!(await hecha(p, 'pausa.bin')), 'no acaba', 20000); cierto(entero('pausa.bin', 16), 'no es igual'); cierto(!pedidos.slice(n).some((x) => x.rango.startsWith('bytes=0-')), 'ha empezado de cero'); igual(readdirSync(dir), ['pausa.bin'], 'carpeta'); } },
  { donde: 'Motor de verdad', boton: 'Cancelar', debe: 'no deja nada en la carpeta', en: real(), async prueba(p) { await anade(p, R('fuera.bin', 'mb=16&ritmo=1')); await conDatos(p, 'fuera.bin', 1); await cancela(p, 'fuera.bin'); await p.hasta(async () => !(await baja(p, 'fuera.bin')), 'no se cancela'); await p.hasta(() => readdirSync(dir).length === 0, 'quedan restos'); } },
  { donde: 'Motor de verdad', boton: 'Cancelar una en pausa', debe: 'borra también lo que había a medias', en: real(), async prueba(p) { await anade(p, R('fuera.bin', 'mb=16&ritmo=1')); await conDatos(p, 'fuera.bin', 1); await pulsaEn(p, 'fuera.bin', 'Pausar'); await estado(p, 'fuera.bin', 'paused'); await cancela(p, 'fuera.bin'); await p.hasta(() => readdirSync(dir).length === 0, 'quedan restos: ' + readdirSync(dir)); } },
  { donde: 'Motor de verdad', boton: 'Pausar y reanudar una que no va por partes', debe: 'empieza de cero, pero con su nombre y sin dejar basura', en: real(), plazo: 40_000,
    async prueba(p) {
      await anade(p, R('peli.mkv', 'mb=6&ritmo=2&sinpartes')); await conDatos(p, 'peli.mkv', 0.5); await pulsaEn(p, 'peli.mkv', 'Pausar'); await estado(p, 'peli.mkv', 'paused');
      await pulsaEn(p, 'peli', 'Reanudar'); await p.hasta(async () => !!(await hecha(p, 'peli')), 'no acaba', 20000);
      igual(readdirSync(dir), ['peli.mkv'], 'carpeta');
    } },
  { donde: 'Motor de verdad', boton: 'El mismo enlace dos veces', debe: 'las dos acaban bien (o avisa de que ya se está bajando)', en: real(), plazo: 45_000,
    async prueba(p) {
      await anade(p, R('doble.zip', 'mb=16&ritmo=0.6')); await conDatos(p, 'doble.zip', 1); await anade(p, R('doble.zip', 'mb=16&ritmo=0.6')).catch(() => {});
      await p.hasta(async () => (await lista(p)).downloads.every((d) => d.status === 'error'), 'no acaban', 35000);
      const l = await lista(p); igual(l.downloads.map((d) => d.error), [], 'errores');
    } },
  { donde: 'Motor de verdad', boton: 'El mismo enlace con el primero en pausa', debe: 'sigue el que había, sin dejar dos tarjetas', en: real(), plazo: 45_000,
    async prueba(p) {
      await anade(p, R('repe.zip', 'mb=12&ritmo=0.6')); await conDatos(p, 'repe.zip', 1); await pulsaEn(p, 'repe.zip', 'Pausar'); await estado(p, 'repe.zip', 'paused');
      await anade(p, R('repe.zip', 'mb=12&ritmo=0.6')); await p.hasta(async () => (await lista(p)).history.length === 1, 'no acaba', 25000);
      igual((await lista(p)).downloads.map((d) => `${d.filename}: ${d.status}`), [], 'lo que queda en curso cuando ya está bajado');
    } },
  { donde: 'Motor de verdad', boton: 'Dos archivos distintos con el mismo nombre', debe: 'el segundo se guarda como «(1)» y los dos quedan bien', en: real(), async prueba(p) { await anade(p, R('igual.zip', 'mb=2')); await anade(p, R('igual.zip', 'mb=3')); await p.hasta(async () => (await lista(p)).history.length === 2, 'no acaban', 15000); igual(readdirSync(dir).filter((f) => !f.endsWith('.json')).sort(), ['igual (1).zip', 'igual.zip'], 'carpeta'); /* los .json que se quedan, en el caso siguiente */ cierto(entero('igual.zip', 2) !== entero('igual (1).zip', 2), 'mezclados'); } },
  { donde: 'Motor de verdad', boton: 'Una tanda de archivos pequeños', debe: 'quedan los archivos y nada más', en: real(), plazo: 60_000,
    async prueba(p) {
      await fondo(p, `(async () => { for (let i = 0; i < 80; i++) await turbodl.addUrl(${JSON.stringify(SRV)} + '/real/tanda' + i + '.zip?mb=0.3'); return 1; })()`);
      await p.hasta(async () => (await lista(p)).history.length === 80, 'no acaban', 40000); await espera(300);
      const l = readdirSync(dir); igual(l.filter((f) => f.endsWith('.zip')).length, 80, 'archivos'); igual(l.filter((f) => !f.endsWith('.zip')).length, 0, 'archivos que sobran');
    } },
  { donde: 'Motor de verdad', boton: 'El archivo cambia en el servidor durante la pausa', debe: 'lo dice y baja el nuevo entero', en: real(), async prueba(p) { await anade(p, R('cambia.bin', 'mb=12&ritmo=0.6')); await conDatos(p, 'cambia.bin', 2); await pulsaEn(p, 'cambia.bin', 'Pausar'); await estado(p, 'cambia.bin', 'paused'); const d = await baja(p, 'cambia.bin'); await retoca(p, 'downloads', d.id, { url: R('cambia.bin', 'mb=9&v=2') }); await pulsaEn(p, 'cambia.bin', 'Reanudar'); await p.hasta(async () => !!(await hecha(p, 'cambia.bin')), 'no acaba', 15000); cierto(entero('cambia.bin', 9), 'no es el nuevo'); igual(readdirSync(dir), ['cambia.bin'], 'carpeta'); } },
  { donde: 'Motor de verdad', boton: 'Si se cierra a mitad', debe: 'queda en pausa y Reanudar sigue por donde iba', en: real(), plazo: 40_000, async prueba(p) { await anade(p, R('corte.bin', 'mb=16&ritmo=0.4')); await conDatos(p, 'corte.bin', 4); motor.actual.kill(); await estado(p, 'corte.bin', 'paused', 8000); const n = pedidos.length; await pulsaEn(p, 'corte.bin', 'Reanudar'); await p.hasta(async () => !!(await hecha(p, 'corte.bin')), 'no acaba', 25000); cierto(entero('corte.bin', 16), 'no es igual'); cierto(!pedidos.slice(n).some((x) => x.rango.startsWith('bytes=0-')), 'ha empezado de cero'); } },
  { donde: 'Motor de verdad', boton: 'Si se corta la conexión', debe: 'espera sin dar error, sigue sola al volver y queda idéntica', en: real(), plazo: 100_000,
    async prueba(p) {
      await anade(p, R('red.bin', 'mb=16&ritmo=0.5&clave=secreta')); await conDatos(p, 'red.bin', 2);
      try { srv.sinRed = true; await p.hasta(async () => !!(await baja(p, 'red.bin')).auto, 'no se queda esperando', 60000); const d = await baja(p, 'red.bin'); igual([d.status, d.error], ['paused', null], 'estado'); igual((await avisos(p)).length, 0, 'avisos'); } finally { srv.sinRed = false; }
      const n = pedidos.length; await fondo(p, 'turbodl.wake(true).then(() => 1)'); await p.hasta(async () => !!(await hecha(p, 'red.bin')), 'no acaba', 25000); cierto(entero('red.bin', 16), 'no es igual'); cierto(!pedidos.slice(n).some((x) => x.rango.startsWith('bytes=0-')), 'ha empezado de cero');
    } },
  { donde: 'Motor de verdad', boton: 'Límite de velocidad', debe: 'se reparte entre las que bajan, se nota al momento y al quitarlo van a tope', en: real(), plazo: 45_000,
    async prueba(p) {
      const va = async () => (await lista(p)).segs.reduce((n, x) => n + x.bytesDone, 0), ritmo = async (s) => { const a = await va(), t = Date.now(); await espera(s * 1000); return ((await va()) - a) / MB / ((Date.now() - t) / 1000); };
      await anade(p, R('t1.bin', 'mb=24&ritmo=1')); await anade(p, R('t2.bin', 'mb=24&ritmo=1')); await conDatos(p, 't2.bin', 1); await pon(p, { limit: 'custom', limitMB: 1 }); await espera(2500);
      const r = await ritmo(6); cierto(r > 0.5 && r < 1.5, `con un tope de 1 MB/s van a ${r.toFixed(2)}`); const s = (await lista(p)).segs.map((x) => x.bytesDone); cierto(s.length === 2 && Math.min(...s) > MB, 'una se queda sin nada');
      await pon(p, { limit: 'off' }); await p.hasta(async () => (await lista(p)).history.length === 2, 'al quitarlo no acaban', 20000); cierto(entero('t1.bin', 24) && entero('t2.bin', 24), 'no son iguales');
    } },
  { donde: 'Motor de verdad', boton: 'Mover a… y Deshacer', debe: 'el archivo cambia de carpeta y vuelve, entero', en: real(),
    async prueba(p) {
      const otra = join(motor.base, 'elegida'); mkdirSync(otra, { recursive: true }); await anade(p, R('mueve.bin', 'mb=3')); await p.hasta(async () => !!(await hecha(p, 'mueve.bin')), 'no acaba', 15000);
      await opcion(p, 'mueve.bin', 'Mover a'); await aviso(p, 'Movida a «elegida»'); igual(readdirSync(dir), [], 'donde estaba'); igual(huella(readFileSync(join(otra, 'mueve.bin'))), huella(BYTES.subarray(0, 3 * MB)), 'contenido');
      await p.pulsa('.toast button:texto(Deshacer)'); await p.hasta(() => entero('mueve.bin', 3), 'no vuelve'); igual(readdirSync(otra), [], 'en la otra no queda nada');
    } },
  { donde: 'Motor de verdad', boton: 'Borrar el archivo', debe: 'va a la Papelera (aquí, una de mentira), nunca se borra del todo', en: real(), async prueba(p) { await anade(p, R('tirar.bin', 'mb=2')); await p.hasta(async () => !!(await hecha(p, 'tirar.bin')), 'no acaba', 15000); await opcion(p, 'tirar.bin', 'Borrar el archivo'); await aviso(p, '«tirar.bin» está en la Papelera'); igual(readdirSync(dir), [], 'carpeta'); igual(huella(readFileSync(join(motor.base, 'Papelera', 'tirar.bin'))), huella(BYTES.subarray(0, 2 * MB)), 'en la papelera'); await pulsaEn(p, 'tirar.bin', 'Volver a bajar'); await p.hasta(() => entero('tirar.bin', 2), 'no la vuelve a bajar', 15000); } },
  { donde: 'Motor de verdad', boton: 'Carpetas por tipo', debe: 'cada archivo acaba en la suya', en: real(), async prueba(p) { const v = carpeta(); await pon(p, { dirs: { video: v } }); await anade(p, R('boda.mp4', 'mb=1')); await anade(p, R('otra.bin', 'mb=1')); await p.hasta(async () => (await lista(p)).history.length === 2, 'no acaban', 15000); igual([readdirSync(v), readdirSync(dir)], [['boda.mp4'], ['otra.bin']], 'carpetas'); } },
  { donde: 'Motor de verdad', boton: 'Si la carpeta elegida ya no está', debe: 'se guarda en Descargas (aquí, de mentira) y lo dice', en: real(), async prueba(p) { await pon(p, { nativeDir: 'Q:\\no existe\\nada' }); await anade(p, R('sitio.bin', 'mb=1')); await p.hasta(async () => !!(await hecha(p, 'sitio')), 'no acaba', 15000); cierto(existsSync(join(motor.base, 'Descargas', 'sitio.bin')), 'no está en Descargas: ' + (await hecha(p, 'sitio')).path); await diceTarjeta(p, 'sitio', /está en Descargas/); } },
  { donde: 'Motor de verdad', boton: 'Si la carpeta elegida se ha borrado', debe: 'no la vuelve a crear, y lo dice mientras baja y al acabar aunque el servidor no deje ir por partes', en: real(), async prueba(p) {
    const borrada = join(dir, 'borrada'); await pon(p, { nativeDir: borrada }); await anade(p, R('otrositio.bin', 'mb=5&ritmo=2&sinpartes')); await diceTarjeta(p, 'otrositio', /No se puede guardar en «.*borrada»: se guarda en Descargas/);
    await p.hasta(async () => !!(await hecha(p, 'otrositio')), 'no acaba', 15000); cierto(existsSync(join(motor.base, 'Descargas', 'otrositio.bin')) && !existsSync(borrada), 'no está en Descargas, o ha vuelto a crear la carpeta'); await diceTarjeta(p, 'otrositio', /No se podía guardar en «.*borrada»: está en Descargas/);
  } },
  { donde: 'Motor de verdad', boton: 'Poner enlace nuevo, sin saber si es el mismo archivo', debe: 'pregunta antes de empezar de cero; si dices que no, lo bajado sigue ahí', en: real(), plazo: 40_000, async prueba(p) {
    await anade(p, R('vieja.bin', 'mb=16&ritmo=0.6')); await conDatos(p, 'vieja.bin', 3); await pulsaEn(p, 'vieja.bin', 'Pausar'); await estado(p, 'vieja.bin', 'paused');
    await opcion(p, 'vieja.bin', 'Poner enlace nuevo'); await p.p.escribir(R('vieja.bin', 'mb=16&sinetag')); await p.tecla('Enter'); await p.hasta(async () => /parece de otra versión del archivo.*se perderían/.test(await p.texto('.ask-in')), 'no avisa');
    await p.pulsa('.ask-in button:texto(Dejarlo como estaba)'); await p.tecla('Escape'); const n = pedidos.length; await pulsaEn(p, 'vieja.bin', 'Reanudar'); await p.hasta(async () => !!(await hecha(p, 'vieja.bin')), 'no acaba', 20000); cierto(entero('vieja.bin', 16), 'no es igual'); cierto(!pedidos.slice(n).some((x) => x.rango.startsWith('bytes=0-')), 'ha empezado de cero');
  } },
  { donde: 'Motor de verdad', boton: 'Empezar ya', debe: 'la que deja el sitio sigue después por donde iba', en: real({ pone: { nativeMaxActive: 1 } }), plazo: 45_000, async prueba(p) { await anade(p, R('larga.bin', 'mb=12&ritmo=0.5')); await conDatos(p, 'larga.bin', 2); await anade(p, R('prisa.bin', 'mb=4')); await p.hasta(async () => p.hay(await en(p, 'prisa.bin', 'Empezar ya')), 'no sale el botón'); const n = pedidos.length; await pulsaEn(p, 'prisa.bin', 'Empezar ya'); await p.hasta(async () => (await lista(p)).history.length === 2, 'no acaban', 30000); igual((await lista(p)).history.sort((a, b) => a.completedAt - b.completedAt).map((h) => h.filename), ['prisa.bin', 'larga.bin'], 'orden'); cierto(entero('larga.bin', 12) && entero('prisa.bin', 4), 'no son iguales'); cierto(!pedidos.slice(n).some((x) => x.ruta.includes('larga') && x.rango.startsWith('bytes=0-')), 'ha empezado de cero'); } },
];

// ================================================================= lo que se arregló en el repaso
const estrecha = (p) => p.p.pide('Emulation.setDeviceMetricsOverride', { width: 480, height: 760, deviceScaleFactor: 1, mobile: false });
const repaso = [
  { donde: 'Gestor › Añadir', boton: 'Varios enlaces, con nombres largos', debe: 'se ve de cada uno lo que pesa o por qué no se puede, también con la ventana estrecha', en: con({ semillas: [] }), async prueba(p) {
    await pega(p, [ok('un nombre larguísimo que no cabe '.repeat(6) + '.zip'), SRV + '/codigo/403/privado.zip', ok('corto.zip')].join('\n')); await p.hasta(async () => (await p.cuantos('.link-info.bad')) === 1 && (await nombres(p, '.link-info')).every((t) => !/mirando/.test(t)), 'no los mira');
    for (const como of ['normal', 'estrecha']) {
      if (como === 'estrecha') { await estrecha(p); await espera(150); }
      igual(await p.js("[...document.querySelectorAll('.links-list, .link-info')].filter((e) => { const l = document.querySelector('.links-list').getBoundingClientRect(), r = e.getBoundingClientRect(); return e.scrollWidth > e.clientWidth + 1 || r.right > l.right + 1 || r.width < 30; }).map((e) => e.textContent.slice(0, 40))"), [], `se sale, ventana ${como}`);
    }
  } },
  { donde: 'Gestor › En curso', boton: 'Flecha arriba en una lista larga', debe: 'la tarjeta a la que se llega se ve entera, no debajo de la barra', en: con({ semillas: ['a.zip', 'b.zip', 'c.zip', 'd.zip', 'e.zip', 'f.zip', 'g.zip', 'h.zip'] }), async prueba(p) {
    await enfoca(p, 'h.zip'); for (const k of ['ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp']) await p.tecla(k); await espera(100);
    const [arriba, barra] = await p.js("[document.activeElement.getBoundingClientRect().top, document.querySelector('.bar').getBoundingClientRect().bottom]"); cierto(await p.js("document.activeElement.classList.contains('card') && scrollY > 0"), 'no se ha movido'); cierto(arriba >= barra, `la tarjeta empieza en ${arriba} y la barra acaba en ${barra}`);
  } },
  { donde: 'Gestor › En curso', boton: 'Ventana estrecha', debe: 'las tarjetas no dejan un hueco debajo de los botones', en: con({ semillas: ['instalador.exe'] }), async prueba(p) { await estrecha(p); await espera(150); const [c, b] = await p.js("[document.querySelector('.card').getBoundingClientRect().bottom, Math.max(...[...document.querySelectorAll('.card .actions button')].map((x) => x.getBoundingClientRect().bottom))]"); cierto(c - b < 24, `quedan ${c - b} px vacíos`); } },
  { donde: 'Gestor › En curso', boton: 'Volver a pulsar Descargar, si no se sabe que es el mismo archivo', debe: 'baja el otro aparte, sin tirar lo que había', en: con({ semillas: ['caducado.zip'] }), async prueba(p) { const d = await baja(p, 'caducado'); await anade(p, ok('caducado.zip') + '?sinetag'); await p.hasta(async () => (await lista(p)).downloads.length === 2, 'no sale aparte'); igual((await lista(p)).downloads.find((x) => x.id === d.id)?.url, d.url, 'la de antes'); } },
  { donde: 'Gestor › En curso', boton: 'Las cifras de la tarjeta', debe: 'van todas en la misma línea', en: con({ semillas: ['copia.zip'] }), async prueba(p) { const d = await baja(p, 'copia'); await motorDice(p, { type: 'progress', id: d.id, progress: { bytesDone: 1e8, size: GRANDE, speed: 48e6, eta: 12, connections: 16, segments: [] } }); await p.hasta(async () => /45,8 MB\/s/.test(await p.texto('.figures')), 'no sale la velocidad'); const y = await p.js("[...document.querySelectorAll('.figures span')].filter((e) => e.textContent).map((e) => Math.round(e.getBoundingClientRect().bottom))"); cierto(y.length >= 4 && new Set(y).size === 1, 'no están a la misma altura: ' + y); } },
  { donde: 'Gestor › Terminadas', boton: 'Mover a…, mientras ya se mueve', debe: 'lo dice y no la mueve dos veces', en: con({ semillas: ['informe.pdf'] }), async prueba(p) { const h = await hecha(p, 'informe'); await retoca(p, 'history', h.id, { ...h, moving: 'E:\\Copia' }); await diceTarjeta(p, 'informe', /Moviendo…/); await opcion(p, 'informe', 'Mover a'); await diceTarjeta(p, 'informe', /Ya se está moviendo/); igual((await ordenes(p, 'move')).length, 0, 'órdenes'); } },
  { donde: 'Gestor › Terminadas', boton: 'Si Chrome se cierra mientras se mueve', debe: 'al volver se queda con la que se ha movido, no con otra del mismo nombre', en: con({ semillas: ['informe.pdf'] }), async prueba(p) {
    const h = await hecha(p, 'informe'), vuelve = async (size) => { await retoca(p, 'history', h.id, { ...h, size, moving: 'E:\\Copia' }); await fondo(p, `(__qa.faltan.add(${JSON.stringify(h.path)}), turbodl.boot().then(() => 1))`); const x = await hecha(p, 'informe'); return [x.path, x.moving]; };
    igual(await vuelve(5), [h.path, null], 'la que hay allí pesa otra cosa'); igual(await vuelve(GRANDE), ['E:\\Copia\\informe.pdf', null], 'la que hay allí es la suya');
  } },
  { donde: 'Menú del botón derecho', boton: 'Descargar con TurboDL, una que ya se está bajando', debe: 'el aviso dice eso, no que haya fallado', en: con({ semillas: ['copia.zip'] }), async prueba(p) { await fondo(p, `(__dl['contextMenus.onClicked']({ menuItemId: 'turbodl-link', linkUrl: ${JSON.stringify(ok('copia.zip'))}, pageUrl: '' }, {}), 1)`); await p.hasta(async () => (await avisos(p)).length === 1, 'no dice nada'); const a = (await avisos(p))[0]; igual([a.titulo, a.texto], ['Ya se está bajando', 'copia.zip'], 'aviso'); } },
  { donde: 'Motor de Chrome', boton: 'Si tarda en arrancar', debe: 'lo vuelve a intentar en vez de dar error', en: con({ semillas: [] }), async prueba(p) { igual(await fondo(p, `(async () => { const de = chrome.runtime.sendMessage; let n = 0; chrome.runtime.sendMessage = (...a) => (a[0]?.target === 'offscreen' && n++ < 2 ? Promise.resolve(undefined) : de.apply(chrome.runtime, a)); try { await turbodl.jobs(); return n; } finally { chrome.runtime.sendMessage = de; } })()`), 3, 'veces que se le pregunta'); } },
  { donde: 'Gestor › Añadir', boton: 'Un enlace que ya se está bajando', debe: 'lo dice y no lo baja dos veces', en: con({ semillas: ['copia.zip'] }), async prueba(p) { await p.escribe('#add-url', ok('copia.zip')); await p.tecla('Enter'); await p.hasta(async () => (await p.texto('#add-msg')) === 'Ya se está bajando: «copia.zip».', 'no lo dice'); igual((await lista(p)).downloads.length, 1, 'descargas'); } },
  { donde: 'Gestor › Añadir', boton: 'Guardar la página igual', debe: 'la guarda como página web (.html)', en: con({ semillas: [] }), async prueba(p) { await p.escribe('#add-url', SRV + '/entrar/informe.pdf'); await p.tecla('Enter'); await p.hasta(async () => /Eso es una página web, no un archivo/.test(await p.texto('#add-msg')), 'no avisa'); igual((await lista(p)).downloads.length, 0, 'descargas antes de decir que sí'); await p.pulsa('#add-msg button:texto(Guardar la página igual)'); await p.hasta(async () => (await ordenes(p, 'start')).length === 1, 'no la baja'); igual((await ordenes(p, 'start'))[0].filename, 'informe.pdf.html', 'nombre'); igual(await p.texto('#add-msg'), '', 'aviso al acabar'); } },
  { donde: 'Gestor › Añadir', boton: 'Servidor ocupado (429)', debe: 'se lo pasa al motor, que sabe esperar', en: con({ semillas: [] }), async prueba(p) { await anade(p, SRV + '/codigo/429/lleno.zip'); await estado(p, 'lleno.zip', 'downloading'); } },
  { donde: 'Gestor › Ajustes', boton: 'Conexiones, a medio escribir', debe: 'el motor no recibe el 3 de 32', en: enAjustes({ semillas: ['copia.zip'] }), async prueba(p) { await p.escribe('[name="nativeConnections"]', '3'); await espera(400); await p.escribe('[name="nativeConnections"]', '32'); await p.hasta(async () => (await ajustes(p)).nativeConnections === 32, 'no se guarda'); await espera(100); igual([...new Set((await ordenes(p, 'setConnections')).map((o) => o.n))], [32], 'lo que recibe el motor'); } },
  { donde: 'Gestor › Ajustes', boton: 'Tamaño mínimo, al dejarlo vacío', debe: 'vuelve al que había, no a 0', en: enAjustes({ pone: { minSizeMB: 25 } }), async prueba(p) { await p.escribe('[name="minSizeMB"]', ''); await p.tecla('Tab'); await espera(100); igual([(await ajustes(p)).minSizeMB, await p.valor('[name="minSizeMB"]')], [25, '25'], 'guardado y escrito'); } },
  { donde: 'Gestor › Ajustes', boton: 'Webs que se quedan en Chrome, formas de pegarlas', debe: 'se queda con el dominio, sin repetir, y vale con eñes', en: enAjustes(), async prueba(p) {
    await p.escribe('[name="excludedDomains"]', 'https://www.Web.com/descargas/a.zip?x=1\nweb.com:8080; ftp://yo@otra.com\nespaña.es'); await p.tecla('Tab'); await espera(100);
    igual((await ajustes(p)).excludedDomains, ['web.com', 'otra.com', 'españa.es'], 'guardado');
    igual(await p.js("import('/lib/util.js').then((u) => u.domainMatches(new URL('https://cdn.españa.es/x').hostname, 'españa.es'))"), true, 'dominio con eñe');
  } },
  { donde: 'Gestor › Ajustes', boton: 'Descargar TurboDL.exe', debe: 'el aviso de que falta el motor lleva a su descarga', en: enAjustes(), async prueba(p) { await fondo(p, 'chrome.storage.local.set({ engine: { native: false } }).then(() => 1)'); await espera(200); const u = await p.js("document.querySelector('.engine-status a')?.href"); await motorDeAntes(p, false); igual(u, 'https://github.com/warmasster/tools/releases/download/apps/TurboDL.exe', 'enlace'); } },
  { donde: 'Motor', boton: 'Sin permiso (403) y Chrome tampoco puede', debe: 'se queda en la lista con su error', en: con({ semillas: [] }), async prueba(p) { await fondo(p, "(__dl.responde.download = 'no', 1)"); await anade(p, ok('cerrado.zip')); const d = await baja(p, 'cerrado.zip'); await p.js(`import(chrome.runtime.getURL('lib/db.js')).then((db) => db.del('segments', ${d.id}))`); await motorDice(p, { type: 'status', id: d.id, status: 'error', error: 'El servidor denegó el acceso (403).', httpStatus: 403 }); await estado(p, 'cerrado.zip', 'error'); cierto(/denegó el acceso \(403\)/.test((await baja(p, 'cerrado.zip')).error), 'no dice por qué'); } },
  { donde: 'Cola', boton: 'Pausar una que espera, sin motor', debe: 'se para igual', en: con({ semillas: ['a.zip', 'b.zip'], pone: { nativeMaxActive: 1 } }), async prueba(p) { await pulsaEn(p, 'b.zip', 'Pausar'); await estado(p, 'b.zip', 'paused'); igual((await ordenes(p, 'pause')).length, 0, 'órdenes al motor por una que no tiene'); igual((await baja(p, 'a.zip')).status, 'downloading', 'la otra'); } },
];
const repasoVentanita = [
  { donde: 'Ventanita', boton: 'Reanudar, pulsado dos veces', debe: 'la reanuda y no la vuelve a parar ni abre el gestor', async prueba(p) { await pulsaEn(p, 'copia', 'Pausar'); await estado(p, 'copia', 'paused'); await espera(500); const c = await p.punto(await en(p, 'copia', 'Reanudar')); await p.p.clic(c.x, c.y); await espera(180); await p.p.clic(c.x, c.y); await espera(500); igual((await baja(p, 'copia')).status, 'downloading', 'estado'); igual((await aChrome(p, 'pestaña')).length, 0, 'pestañas abiertas'); } },
  { donde: 'Ventanita', boton: 'Pausar, con el teclado', debe: 'el foco se queda en la misma fila', async prueba(p) { await p.js(`document.querySelector(${JSON.stringify(await en(p, 'copia', 'Pausar'))}).focus()`); await p.tecla('Enter'); await estado(p, 'copia', 'paused'); await p.hasta("document.activeElement.title === 'Reanudar'", 'el foco se pierde'); } },
];

try {
  await correr('turbodl', [
    { en: extension('dl-ventanita', con({})), casos: [...ventanita, ...repasoVentanita] },
    { en: extension('dl-gestor', con({})), casos: [...tarjetas, ...anadir, ...cajon, ...porDetras, ...repaso] },
    { en: extension('dl-motor', con({ semillas: [] })), casos: deVerdad },
  ]);
} finally { motor.cierra(); for (const f of FALSOS) rmSync(f, { force: true }); srv.closeAllConnections(); srv.close(); }
