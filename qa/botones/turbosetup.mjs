// TurboSETUP, botón a botón.
//
// La muestra que lleva la ventana no falla nunca y casi no tarda: aquí se pone detrás un Go de
// mentira que contesta como el de verdad (app.go, catalog.go, install.go) con las nueve
// herramientas del catálogo. Los errores llegan como los manda Wails 2.16: un Error, no un texto
// suelto; cancelar y quedarse sin red no son errores. No instala nada ni sale de la página.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { INTERFACES } from '../herramientas.mjs';
import { correr, ventana, cierto, igual, espera } from './_base.mjs';

const CATALOGO = JSON.parse(readFileSync(new URL('../../tools.json', import.meta.url), 'utf8')).tools
  .map(({ id, name, kind, open, dir, summary }) => ({ id, name, kind, open: !!open, dir, summary, version: '2.0.0', size: 14_000_000 }));
const TODAS = CATALOGO.map((t) => t.id);
const REPO = 'https://github.com/warmasster/tools';
const SIN_RED = 'No hay conexión a internet.';

function goDeMentira(CATALOGO, REPO) {
  const cfg = { tengo: {}, rotas: [], medias: [], viejas: [], saltadas: [], prev: {}, ext: {}, abiertas: [], ms: 30, paso: 15, ...JSON.parse(new URLSearchParams(location.search).get('m') || '{}') };
  const inst = { ...cfg.tengo }, rotas = new Set(cfg.rotas), medias = new Set(cfg.medias), viejas = new Set(cfg.viejas), saltadas = new Set(cfg.saltadas), abiertas = new Set(cfg.abiertas), bajadas = new Set(), marcha = {}, oyen = {};
  const G = window.__go = { hechas: [], cfg, inst, rotas, viejas, abiertas, leido: cfg.nunca ? 0 : Math.floor(Date.now() / 1000) - 7200, emite: (d, n = 'progress') => (oyen[n] || []).forEach((f) => f(d)), version: (id, v) => { de(id).version = v; } };
  const duerme = (ms) => new Promise((r) => setTimeout(r, ms));
  const falla = (t) => { throw new Error(t); };
  const de = (id) => CATALOGO.find((x) => x.id === id);
  const EXT = ['turbodl', 'turboblock', 'turbovault'], PREGUNTAN = [...EXT, 'turbocam', 'turbomon'];
  const guardado = (k) => JSON.parse(localStorage.getItem('go-' + k) || 'null');
  const ajustes = { escritorio: guardado('escritorio') ?? true, avisos: false, ofrecer: false, apagado: false, ...cfg.ajustes };
  const nada = { message: '', detail: '', restart: false, cancelled: false, offline: false };

  function vista(error = '') {
    const v = { tools: [], error, checked: G.leido, version: cfg.version || '1.0.12', setupLatest: cfg.nueva || '1.0.12', setupUpdate: !!cfg.nueva && G.leido > 0, root: 'C:\\Users\\Ana Muñoz\\AppData\\Local\\Programs\\Turbo', repo: REPO };
    const puesta = (o) => inst[o.id] && Object.assign(o, { installed: true, installedVersion: inst[o.id], broken: rotas.has(o.id), half: medias.has(o.id), restart: viejas.has(o.id) });
    const o = (t, mas) => ({ id: t.id, name: t.name, summary: '', kind: t.kind, open: t.open, version: '', size: 0, available: false, installed: false, installedVersion: '', update: false, broken: false, half: false, restart: false, skipped: false, prev: '', extension: EXT.includes(t.id), asks: PREGUNTAN.includes(t.id), help: REPO + '#readme', ...mas });
    if (G.leido) for (const t of cfg.catalogo ? CATALOGO.filter((t) => cfg.catalogo.includes(t.id)) : CATALOGO) {
      const x = o(t, { summary: t.summary, version: t.version, size: t.size, available: true, help: `${REPO}/tree/main/${t.dir}#readme`, notes: `${REPO}/releases/tag/${t.id}-v${t.version}` });
      if (puesta(x) && x.installedVersion !== t.version) { x.skipped = saltadas.has(t.id); x.update = !x.skipped; }
      if (x.installed) x.prev = cfg.prev[t.id] && cfg.prev[t.id] !== x.installedVersion ? cfg.prev[t.id] : '';
      v.tools.push(x);
    }
    // Las instaladas que no están en el catálogo (o sin haberlo leído nunca), por lo que dice el registro.
    for (const id of Object.keys(inst)) if (!v.tools.some((x) => x.id === id)) { const x = o(de(id)); puesta(x); v.tools.push(x); }
    return v;
  }
  /** Algo en marcha: se apunta, se puede cancelar y no deja hacerlo dos veces. */
  async function conMarcha(id, haz) {
    if (marcha[id]) falla('Ya está en ello.');
    const m = marcha[id] = { corta: false };
    try { return await haz(m); } finally { delete marcha[id]; }
  }
  const fase = (id, f) => G.emite({ id, done: 0, total: 0, fase: f });
  async function baja(id, m, size) {
    if (cfg.sinRed || cfg.cae === id) { await duerme(cfg.ms); return { ...nada, offline: true, message: cfg.sinRed || 'Se ha cortado la conexión. Vuelve a intentarlo: sigue por donde iba.' }; }
    if (cfg.falla?.[id]) { await duerme(cfg.ms); falla(cfg.falla[id]); }
    if (!bajadas.has(id)) for (let i = 1; i <= 20; i++) {
      await duerme(cfg.paso);
      if (m.corta) return { ...nada, cancelled: true };
      if (cfg.corte && i === 8) { G.emite({ id, done: size * i / 20, total: size, fase: 'reconecta' }); await duerme(cfg.corte); }
      G.emite({ id, done: size * i / 20, total: size, fase: '' });
    }
    bajadas.add(id);
    return null;
  }
  /** Como esperaCerrada: se cierra sola (cfg.cierra) o cuando la prueba la quita de abiertas. */
  async function cierra(id, m, f) {
    if (!abiertas.has(id)) return null;
    if (cfg.administrador) f = 'admin';
    for (let i = 0; abiertas.has(id); i++) {
      fase(id, f);
      await duerme(40);
      if (m.corta) return { ...nada, cancelled: true };
      if (f === 'cierra' && i >= 3) { abiertas.delete(id); G.cerradas = [...(G.cerradas || []), id]; }
    }
    return null;
  }
  const app = {
    async Arranque() { const l = cfg.llegada || { ver: '', nuevas: false }; cfg.llegada = null; return l; },
    async Local() { return vista(); },
    async Catalog() {
      await duerme(cfg.msCatalogo ?? cfg.ms);
      if (cfg.sinRed) return vista(cfg.sinRed);
      G.leido = Math.floor(Date.now() / 1000);
      return vista();
    },
    async Prepare(id) { G.hechas.push(['Prepare', id]); return conMarcha(id, async (m) => (await baja(id, m, de(id).size)) || nada); },
    async Install(id, escritorio, abierta) {
      G.hechas.push(['Install', id, escritorio, abierta]);
      return conMarcha(id, async (m) => {
        const t = de(id), antes = inst[id], mal = await baja(id, m, t.size);
        if (mal) return mal;
        const estaba = abiertas.has(id);
        if (abierta === 'cerrar') { const no = await cierra(id, m, 'cierra'); if (no) return no; }
        fase(id, 'instala');
        await duerme(cfg.msSetupDe?.[id] ?? cfg.msSetup ?? cfg.ms); // las que preguntan esperan a que se les conteste
        inst[id] = t.version; rotas.delete(id); medias.delete(id); saltadas.delete(id); bajadas.delete(id);
        if (estaba && abierta === 'luego') viejas.add(id);
        if (estaba && abierta === 'cerrar') abiertas.add(id);
        return { ...nada, message: antes && antes !== t.version ? `${t.name} actualizado a la ${t.version}` : `${t.name} ${t.version} instalado`, detail: cfg.detalle?.[id] || '', restart: viejas.has(id) };
      });
    },
    async GoBack(id) {
      G.hechas.push(['GoBack', id]);
      return conMarcha(id, async (m) => {
        const mal = await baja(id, m, de(id).size);
        if (mal) return mal;
        fase(id, 'copia'); await duerme(cfg.msCopia ?? cfg.ms); fase(id, 'instala'); await duerme(cfg.ms);
        inst[id] = cfg.prev[id]; saltadas.add(id);
        return { ...nada, message: `${de(id).name} ha vuelto a la ${inst[id]}` };
      });
    },
    async Restart(id) { G.hechas.push(['Restart', id]); return conMarcha(id, async () => { fase(id, 'cierra'); await duerme(cfg.ms); viejas.delete(id); return { ...nada, message: `${de(id).name} ya va con la ${inst[id]}` }; }); },
    async Cancel(id) { G.hechas.push(['Cancel', id]); if (marcha[id]) marcha[id].corta = true; },
    async OpenOnes(ids) { return ids.filter((id) => abiertas.has(id)); },
    async UninstallInfo(id) { return { abierta: abiertas.has(id), que: 'tus ajustes', bytes: 0, carpetas: [], confirma: '', ...cfg.datos?.[id] }; },
    async Uninstall(id, cerrar, datos) {
      G.hechas.push(['Uninstall', id, cerrar, datos]);
      return conMarcha(id, async (m) => {
        if (abiertas.has(id) && !cerrar) falla(`${de(id).name} está abierto. Ciérralo y vuelve a intentarlo.`);
        const no = await cierra(id, m, 'cierra');
        if (no) return no;
        fase(id, 'quita');
        await duerme(cfg.msQuitar ?? cfg.ms);
        if (cfg.fallaQuitar) falla(cfg.fallaQuitar);
        delete inst[id]; rotas.delete(id);
        return { ...nada, message: cfg.mensajeQuitar || `${de(id).name} desinstalado`, detail: datos ? 'Sus ajustes y archivos están en la papelera.' : '' };
      });
    },
    async Open(id) { G.hechas.push(['Open', id]); if (!inst[id] || rotas.has(id)) falla('Esa herramienta no está instalada.'); },
    async OpenURL(u) { G.hechas.push(['OpenURL', u]); },
    async OpenFolder() { G.hechas.push(['OpenFolder']); if (cfg.fallaCarpeta) falla(cfg.fallaCarpeta); },
    async News(id) {
      G.hechas.push(['News', id]);
      await duerme(cfg.ms);
      if (cfg.fallaNovedades) falla(cfg.fallaNovedades);
      return cfg.novedades ?? [{ version: '2.0.0', cambios: ['Se pueden mandar carpetas enteras.', 'Las rutas como C:\\Turbo y <esto> se ven tal cual.'] }, { version: '1.9.5', cambios: ['Arreglos.'] }];
    },
    async UpdateSelf() {
      G.hechas.push(['UpdateSelf', Object.keys(marcha)]);
      return conMarcha('__setup', async (m) => {
        for (let i = 1; i <= 20; i++) { await duerme(cfg.paso); if (m.corta) return { ...nada, cancelled: true }; G.emite({ id: '__setup', done: i * 6e5, total: 12e6, fase: '' }); }
        if (cfg.fallaSetup) falla(cfg.fallaSetup);
        window.runtime.Quit();
        return nada;
      });
    },
    async CerrarYa() { G.hechas.push(['CerrarYa']); },
    async Extensions() {
      if (cfg.fallaExtensiones) falla(cfg.fallaExtensiones);
      return EXT.filter((id) => inst[id]).map((id) => {
        const navs = [['chrome', 'Chrome', 'Cargar descomprimida', 'arriba a la derecha'], ['edge', 'Edge', 'Cargar desempaquetada', 'en la columna de la izquierda']].slice(0, cfg.navegadores ?? 1)
          .map(([n, nombre, boton, lado]) => ({ id: n, nombre, estado: n === 'chrome' ? cfg.ext[id] || 'puesta' : 'falta', pagina: `${n}://extensions/`, boton, lado }));
        const estado = !navs.length ? 'nose' : ['puesta', 'apagada', 'nose', 'falta'].find((e) => navs.some((n) => n.estado === e));
        return { id, estado, donde: navs.filter((n) => n.estado === estado && /puesta|apagada/.test(estado)).map((n) => n.nombre), carpeta: `C:\\Users\\Ana Muñoz\\AppData\\Local\\Programs\\Turbo\\${de(id).name}\\extension`, navegadores: navs };
      });
    },
    async OpenExtensionPage(id, nav) { G.hechas.push(['OpenExtensionPage', id, nav]); if (cfg.fallaNavegador) falla(cfg.fallaNavegador); },
    async CopyExtensionFolder(id) { G.hechas.push(['CopyExtensionFolder', id]); },
    async Settings() { return { ...ajustes, puede: Object.keys(inst).length > 0 }; },
    async SetAlerts(si) { G.hechas.push(['SetAlerts', si]); if (cfg.fallaAvisos) falla(cfg.fallaAvisos); Object.assign(ajustes, { avisos: si, ofrecer: false, apagado: false }); return app.Settings(); },
    async SetDesktop(si) { G.hechas.push(['SetDesktop', si]); ajustes.escritorio = si; localStorage.setItem('go-escritorio', si); },
    async PackInfo() { return cfg.maleta; },
    async PackSave(e) { G.hechas.push(['PackSave', e]); if (cfg.fallaMaleta) falla(cfg.fallaMaleta); return cfg.rutaMaleta ?? 'D:\\Mis Turbo.turbo'; },
    async PackOpen() { G.hechas.push(['PackOpen']); if (cfg.fallaMaleta) falla(cfg.fallaMaleta); return cfg.maleta; },
    async PackBring(e) { G.hechas.push(['PackBring', e]); return cfg.traido || []; },
    async Aspecto() { return { mios: [], cada: {}, letras: [], aviso: '' }; },
    async GuardaAspecto() { },
  };
  window.go = { main: { App: app } };
  window.runtime = { EventsOn(n, f) { (oyen[n] = oyen[n] || []).push(f); }, WindowMinimise() { }, Quit() { } };
}
INTERFACES.find((x) => x.id === 'turbosetup').antes = `(${goDeMentira})(${JSON.stringify(CATALOGO)}, ${JSON.stringify(REPO)});`;

// ---------- ayudas ----------
const con = (m) => ({ url: '?m=' + encodeURIComponent(JSON.stringify(m)) });
/** La lista ya leída de GitHub (antes sale la que se sabía). */
const lista = (p) => p.hasta('document.querySelectorAll(".tool").length > 0 && !document.querySelector("#wb-refresh").classList.contains("spin")', 'no sale la lista');
const F = (id) => `.tool[data-id=${id}]`;
const D = '[role=dialog]';
const PIE = (t) => `${D} .modal-foot button:texto(${t})`;
const hechas = (p, que) => p.js(`window.__go.hechas.filter((x) => !${JSON.stringify(que || '')} || x[0] === ${JSON.stringify(que || '')})`);
const avisos = (p) => p.js(`[...document.querySelectorAll('.toast:not(.out)')].map((t) => ({ mal: t.classList.contains('error'), texto: t.innerText.replace(/\\s+/g, ' ').trim() }))`);
const aviso = async (p) => { await p.hasta('document.querySelector(".toast")', 'no sale ningún aviso'); return (await avisos(p)).at(-1); };
/** Los botones de una ficha, sin el ⋮, que está en todas. */
const botones = (p, id) => p.js(`[...document.querySelectorAll('${F(id)} .tool-act button:not([data-act=menu])')].map((b) => b.innerText.trim())`);
const chapa = (p, id) => p.texto(`${F(id)} .chip`);
const nota = (p, id) => p.texto(`${F(id)} .tool-nota span`);
const orden = (p) => p.js(`[...document.querySelectorAll('.tool')].map((t) => t.dataset.id)`);
const libre = (p, id, ms) => p.hasta(`!document.querySelector('${F(id)}').classList.contains('busy')`, 'no acaba', ms);
const pasa = (p, id, re, ms) => p.hasta(async () => re.test(await p.texto(`${F(id)} .prog-t`)), `no dice ${re}`, ms);
const foco = (p) => p.js(`(() => { const a = document.activeElement; return [a.closest('.tool')?.dataset.id || '', a.dataset.act || a.id || a.innerText.trim() || a.title]; })()`);
const quieta = async () => { await espera(250); };
const menu = async (p, id, act) => { await p.pulsa(`${F(id)} [data-act=menu]`); if (act) await p.pulsa(`.menu [data-act=${act}]`); };
const opciones = async (p, id) => { await menu(p, id); const l = await p.js(`[...document.querySelectorAll('.menu button')].map((b) => b.innerText.trim())`); await p.tecla('Escape'); return l; };
const TENGO = { turbosend: '1.9.0', turbocut: '2.0.0', turbovault: '2.0.0', turbodl: '2.0.0' }; // una por actualizar y tres al día
const AL_DIA = Object.fromEntries(TODAS.map((id) => [id, '2.0.0']));
const abre = async (p, id) => { await menu(p, id, 'uninstall'); await p.hasta(() => p.hay(D), 'no pregunta'); };
const quita = async (p, t = 'Desinstalar') => { await p.pulsa(PIE(t)); };
const INSTALADA = async (p, id, ms) => p.hasta(async () => (await chapa(p, id)) === 'Instalado · 2.0.0', id + ' no queda instalada', ms);

const base = [
  // ---------- barra de arriba ----------
  { donde: 'Barra de arriba', boton: 'Buscar actualizaciones', debe: 'vuelve a pedir el catálogo y enseña la versión que ha salido',
    async prueba(p) {
      igual(await chapa(p, 'turbocut'), 'Instalado · 2.0.0', 'antes');
      await p.js(`window.__go.inst.turbocut = '1.8.0'`); // lo mismo que salir una nueva
      await p.pulsa('#wb-refresh');
      await p.hasta(async () => (await chapa(p, 'turbocut')) === '1.8.0 → 2.0.0', 'no enseña la nueva');
      igual((await p.llamadas()).filter((x) => x === 'go.Catalog'), ['go.Catalog'], 'llamadas');
    } },
  { donde: 'Barra de arriba', boton: 'Buscar actualizaciones (dos veces seguidas)', debe: 'lo pide una sola vez y el icono deja de girar', en: con({ tengo: TENGO, msCatalogo: 500 }),
    async prueba(p) {
      await p.pulsa('#wb-refresh', { veces: 2 });
      cierto(await p.js(`document.querySelector('#wb-refresh').classList.contains('spin')`), 'no se ve que está buscando');
      await p.hasta(`!document.querySelector('#wb-refresh').classList.contains('spin')`, 'se queda girando');
      igual((await p.llamadas()).filter((x) => x === 'go.Catalog').length, 1, 'veces que lo pide');
    } },
  { donde: 'Barra de arriba', boton: 'Buscar actualizaciones, sin nada nuevo', debe: 'dice que ya está todo al día', en: con({ tengo: AL_DIA }),
    async prueba(p) { await p.pulsa('#wb-refresh'); igual(await aviso(p), { mal: false, texto: 'Todo al día' }, 'aviso'); igual(await p.texto('#hero-sub'), 'Todo al día.', 'arriba'); } },
  { donde: 'Barra de arriba', boton: 'Buscar actualizaciones, sin internet', debe: 'dice que no ha podido mirar y no que todo está al día', en: con({ tengo: AL_DIA }),
    async prueba(p) {
      await p.js(`window.__go.cfg.sinRed = ${JSON.stringify(SIN_RED)}; window.__go.leido -= 3 * 86400`);
      await p.pulsa('#wb-refresh'); await p.hasta(() => p.hay('#err-banner'), 'no avisa de que no hay conexión');
      igual(await p.texto('#err-title'), 'No se ha podido mirar si hay versiones nuevas', 'título'); igual(await p.texto('#err-text'), 'No hay conexión a internet. Lo de abajo es lo que se sabía hace 3 días.', 'texto');
      cierto(!/al día/i.test(await p.texto('body')), 'dice que todo está al día'); cierto(!(await p.hay('.chip.ok')), 'las fichas siguen en verde, como recién comprobadas');
      igual(await p.texto('#mirado'), 'Sin mirar desde hace 3 días', 'pie'); igual(await p.cuantos('.tool'), 9, 'fichas');
    } },
  { donde: 'Barra de arriba', boton: 'Ajustes', debe: 'los abre', async prueba(p) { await p.pulsa('#wb-ajustes'); await p.hasta(() => p.hay(`${D} h2:texto(Ajustes)`), 'no se abren'); } },
  { donde: 'Barra de arriba', boton: 'Minimizar', debe: 'minimiza', async prueba(p) { await p.pulsa('#wb-min'); igual(await p.llamadas(), ['ventana.WindowMinimise'], 'llamadas'); } },
  { donde: 'Barra de arriba', boton: 'Cerrar', debe: 'cierra', async prueba(p) { await p.pulsa('#wb-close'); igual(await p.llamadas(), ['ventana.Quit'], 'llamadas'); } },
  { donde: 'Barra de arriba', boton: 'Cerrar a mitad de una instalación', debe: 'pregunta antes de cortarla', en: con({ paso: 100 }),
    async prueba(p) {
      await p.pulsa(`${F('turbocam')} [data-act=install]`); await pasa(p, 'turbocam', / de /);
      await p.pulsa('#wb-close'); cierto(!(await p.llamo('ventana.Quit')), 'se cierra sin preguntar');
      cierto(/Todavía está con TurboCAM/.test(await p.texto(D)), await p.texto(D)); igual(await foco(p), ['', 'Seguir'], 'foco');
      await p.pulsa(PIE('Seguir')); cierto(!(await p.hay(D)), 'no se cierra la pregunta'); await INSTALADA(p, 'turbocam');
      igual(await hechas(p, 'CerrarYa'), [], 'cierra igualmente');
    } },
  { donde: 'Barra de arriba', boton: 'Cerrar igualmente', debe: 'cierra aunque haya algo en marcha', en: con({ paso: 100 }),
    async prueba(p) { await p.pulsa(`${F('turbocam')} [data-act=install]`); await p.pulsa('#wb-close'); await p.pulsa(PIE('Cerrar igualmente')); igual(await hechas(p, 'CerrarYa'), [['CerrarYa']], 'llamadas'); } },
  { donde: 'Barra de arriba', boton: 'Cerrar con Alt+F4 a mitad de algo', debe: 'pregunta una sola vez', en: con({ paso: 100 }),
    async prueba(p) { await p.pulsa(`${F('turbocam')} [data-act=install]`); await p.js(`window.__go.emite(null, 'cerrar'); window.__go.emite(null, 'cerrar')`); await quieta(); igual(await p.cuantos(D), 1, 'preguntas'); } },
  { donde: 'Barra de arriba', boton: 'Arrastrar la ventana', debe: 'se arrastra por la barra y no por los botones',
    async prueba(p) {
      const v = (s) => p.js(`getComputedStyle(document.querySelector('${s}')).getPropertyValue('--wails-draggable').trim()`);
      igual([await v('.titlebar'), await v('.brand span'), await v('#wb-refresh'), await v('#wb-close'), await v('.main')], ['drag', 'drag', 'no-drag', 'no-drag', ''], 'zonas');
    } },

  // ---------- la lista ----------
  { donde: 'Lista', boton: 'Orden', debe: 'arriba las mías, primero la que tiene versión nueva; abajo, las que faltan', en: con({ tengo: { turbocut: '2.0.0', turbocam: '1.0.0', turbosend: '2.0.0' } }),
    async prueba(p) {
      igual(await orden(p), ['turbocam', 'turbosend', 'turbocut', ...TODAS.filter((x) => !['turbocam', 'turbosend', 'turbocut'].includes(x))], 'orden');
      igual([await p.cuantos('#mias .tool'), await p.cuantos('#otras .tool')], [3, 6], 'grupos'); igual([await p.texto('#s-mias h2'), await p.texto('#otras-t')], ['Tus herramientas', 'Para añadir'], 'títulos');
    } },
  { donde: 'Lista', boton: 'Orden al actualizar', debe: 'la ficha no se mueve de sitio', en: con({ tengo: { ...AL_DIA, turbocam: '1.0.0', turbomon: '1.0.0' } }),
    async prueba(p) { const antes = await orden(p); await p.pulsa(`${F('turbocam')} [data-act=install]`); await INSTALADA(p, 'turbocam'); igual(await orden(p), antes, 'orden'); } },
  { donde: 'Lista', boton: 'Con versiones nuevas', debe: 'se ve al abrir, sin bajar', en: con({ tengo: { ...AL_DIA, turbomon: '1.0.0', turbocam: '1.0.0' } }),
    async prueba(p) {
      igual([await p.texto('#nuevas-t'), await p.texto('#nuevas-cuales')], ['2 por actualizar', 'TurboCAM y TurboMON'], 'texto');
      const r = await p.js(`(() => { const m = document.querySelector('#v-herramientas').getBoundingClientRect().bottom; return ['#mias-go', '.has-update'].map((s) => document.querySelector(s).getBoundingClientRect().bottom < m); })()`);
      igual(r, [true, true], 'se ven el botón y la ficha');
    } },
  { donde: 'Lista', boton: 'Con una sola versión nueva', debe: 'dice cuál y no repite el botón',
    async prueba(p) { igual(await p.texto('#hero-sub'), 'Hay una versión nueva de TurboSEND.', 'texto'); cierto(!(await p.hay('#nuevas')), 'sale otra línea para lo mismo'); igual((await orden(p))[0], 'turbosend', 'primera'); } },
  { donde: 'Lista', boton: 'Una mía que ya no está en el catálogo', debe: 'sigue ahí y se puede abrir y quitar', en: con({ tengo: { turbocut: '2.0.0', turbosend: '1.9.0' }, catalogo: ['turbosend'] }),
    async prueba(p) { igual(await botones(p, 'turbocut'), ['Abrir'], 'botones'); igual(await opciones(p, 'turbocut'), ['Cómo se usa', 'Desinstalar…'], 'menú'); } },
  { donde: 'Lista', boton: 'Al volver a la ventana', debe: 'se pone al día con lo de este PC, sin salir a internet',
    async prueba(p) {
      await p.js(`window.__go.inst.turbogames = '2.0.0'; const d = Date.now; Date.now = () => d() + 60e3`); await p.olvida(); await p.js(`dispatchEvent(new Event('focus'))`);
      await INSTALADA(p, 'turbogames'); cierto(!(await p.llamo('go.Catalog')), 'pregunta a GitHub cada vez');
    } },
  { donde: 'Lista', boton: 'Al volver a la ventana después de horas', debe: 'vuelve a mirar si hay algo nuevo',
    async prueba(p) { await p.js(`window.__go.inst.turbocut = '1.8.0'; const d = Date.now; Date.now = () => d() + 3 * 3600e3`); await p.olvida(); await p.js(`dispatchEvent(new Event('focus'))`); await p.hasta(async () => (await chapa(p, 'turbocut')) === '1.8.0 → 2.0.0', 'no mira'); cierto(await p.llamo('go.Catalog'), 'no pregunta a GitHub'); } },

  // ---------- fichas ----------
  { donde: 'Ficha', boton: 'Botón según el estado', debe: 'cada una enseña uno, el que toca', en: con({ tengo: { ...TENGO, turbocam: '2.0.0', turbogames: '2.0.0' }, rotas: ['turbodl'], medias: ['turbocam'], viejas: ['turbogames'] }),
    async prueba(p) {
      igual(await botones(p, 'turbomon'), ['Instalar'], 'sin instalar'); igual(await botones(p, 'turbosend'), ['Qué trae', 'Actualizar'], 'con versión nueva');
      igual(await botones(p, 'turbocut'), ['Abrir'], 'al día'); igual(await botones(p, 'turbovault'), ['Abrir'], 'con extensión y ventana');
      igual([await botones(p, 'turbodl'), await chapa(p, 'turbodl')], [['Reparar'], 'Falta el programa'], 'sin su programa');
      igual([await botones(p, 'turbocam'), await chapa(p, 'turbocam')], [['Terminar'], 'A medias'], 'a medias'); igual(await botones(p, 'turbogames'), ['Reiniciar'], 'con la vieja abierta');
      igual(await p.cuantos('.tool [data-act=menu]'), 9, 'menús');
    } },
  { donde: 'Ficha', boton: 'Menú ⋮ según el estado', debe: 'lleva lo demás, siempre en el mismo orden', en: con({ tengo: { ...TENGO, turbomenu: '1.9.0' }, prev: { turbocut: '1.9.0', turbosend: '1.8.0' }, saltadas: ['turbomenu'] }),
    async prueba(p) {
      igual(await opciones(p, 'turbomon'), ['Qué trae', 'Cómo se usa'], 'sin instalar'); igual(await opciones(p, 'turbosend'), ['Abrir', 'Cómo se usa', 'Volver a la 1.8.0…', 'Desinstalar…'], 'con versión nueva');
      igual(await opciones(p, 'turbocut'), ['Qué trajo la 2.0.0', 'Cómo se usa', 'Reinstalar', 'Volver a la 1.9.0…', 'Desinstalar…'], 'al día');
      igual(await opciones(p, 'turbodl'), ['Qué trajo la 2.0.0', 'Cómo se usa', 'Ponerla en el navegador…', 'Reinstalar', 'Desinstalar…'], 'extensión');
      igual(await opciones(p, 'turbomenu'), ['Qué trae', 'Cómo se usa', 'Actualizar a la 2.0.0', 'Desinstalar…'], 'la que ha vuelto atrás');
    } },
  { donde: 'Ficha', boton: 'Menú ⋮ (cerrarlo)', debe: 'se cierra con Escape, pulsando fuera y volviendo a pulsar', async prueba(p) {
    const f = `${F('turbocut')} [data-act=menu]`;
    await p.pulsa(f); cierto(await p.hay('.menu'), 'no sale'); await p.tecla('Escape'); cierto(!(await p.hay('.menu')), 'Escape'); igual(await foco(p), ['turbocut', 'menu'], 'foco');
    await p.pulsa(f); await p.pulsa('.hero h1'); cierto(!(await p.hay('.menu')), 'pulsar fuera');
    await p.pulsa(f); await p.pulsa(f); cierto(!(await p.hay('.menu')), 'volver a pulsar'); igual(await hechas(p), [], 'llamadas');
  } },
  { donde: 'Ficha', boton: 'Menú ⋮ con el teclado', debe: 'se recorre con las flechas y Enter elige',
    async prueba(p) {
      await p.js(`document.querySelector('${F('turbocut')} [data-act=menu]').focus()`); await p.tecla('Enter'); igual(await foco(p), ['', 'que'], 'al abrir');
      await p.tecla('ArrowDown'); igual(await foco(p), ['', 'como'], 'abajo'); await p.tecla('ArrowUp'); await p.tecla('ArrowUp'); igual(await foco(p), ['', 'uninstall'], 'arriba, da la vuelta');
      await p.tecla('Home'); await p.tecla('ArrowDown'); await p.tecla('Enter'); igual(await hechas(p), [['OpenURL', REPO + '/tree/main/turbocut#readme']], 'llamadas');
    } },
  { donde: 'Ficha', boton: 'Menú ⋮ de la última', debe: 'cabe entero en la ventana', en: { ...con({ tengo: AL_DIA, prev: { turbomon: '1.0.0' } }), tam: [700, 540] },
    async prueba(p) { await menu(p, 'turbomon'); const r = await p.js(`(() => { const r = document.querySelector('.menu').getBoundingClientRect(); return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth; })()`); cierto(r, 'se sale'); } },
  { donde: 'Ficha', boton: 'Botón derecho', debe: 'saca el mismo menú, no el del navegador', async prueba(p) { await p.derecho(`${F('turbocut')} h3`); igual(await p.js('window.__qa.menu'), true, 'anulado'); cierto(await p.hay('.menu [data-act=uninstall]'), 'no sale el menú'); } },
  { donde: 'Ficha', boton: 'Instalar', debe: 'enseña cuánto lleva, avisa al acabar, queda con las mías y a la vista',
    async prueba(p) {
      const f = F('turbocam');
      await p.js(`window.__txt = new Set(); new MutationObserver(() => window.__txt.add(document.querySelector('${f} .prog-t')?.textContent)).observe(document.querySelector('#v-herramientas'), { subtree: true, childList: true, characterData: true })`);
      await p.pulsa(`${f} [data-act=install]`);
      cierto(await p.js(`[...document.querySelectorAll('${f} .tool-act .btn')].every((b) => b.disabled)`), 'los botones siguen activos');
      await INSTALADA(p, 'turbocam'); igual(await hechas(p, 'Install'), [['Install', 'turbocam', true, '']], 'llamadas');
      igual(await aviso(p), { mal: false, texto: 'TurboCAM 2.0.0 instalado' }, 'aviso');
      const t = await p.js('[...window.__txt]');
      cierto(t.some((x) => /^\d+,\d MB de 13,4 MB/.test(x)) && t.some((x) => /^Instalando…/.test(x)), 'no enseña el progreso: ' + t.join(' | '));
      igual(await botones(p, 'turbocam'), ['Abrir'], 'botones'); cierto(await p.hay('#mias ' + f), 'no pasa a las mías'); igual(await foco(p), ['turbocam', 'open'], 'foco');
    } },
  { donde: 'Ficha', boton: 'Instalar (dos veces seguidas)', debe: 'la instala una sola vez',
    async prueba(p) { await p.pulsa(`${F('turbocam')} [data-act=install]`, { veces: 2 }); await INSTALADA(p, 'turbocam'); igual((await hechas(p, 'Install')).length, 1, 'veces'); } },
  { donde: 'Ficha', boton: 'Instalar una extensión', debe: 'al acabar de bajar dice que hay que seguir los pasos y ya no deja cancelar', en: con({ paso: 10, msSetup: 1500 }),
    async prueba(p) { await p.pulsa(`${F('turbodl')} [data-act=install]`); await pasa(p, 'turbodl', /sigue sus pasos/); cierto(!(await p.hay(`${F('turbodl')} [data-act=cancel]`)), 'deja cancelar cuando ya no se puede'); } },
  { donde: 'Ficha', boton: 'Instalar dos a la vez', debe: 'cada una lleva su progreso y acaban las dos', en: con({ paso: 40 }),
    async prueba(p) { await p.pulsa(`${F('turbocut')} [data-act=install]`); await p.pulsa(`${F('turbosend')} [data-act=install]`); igual(await p.cuantos('.tool.busy'), 2, 'en marcha'); await INSTALADA(p, 'turbocut', 6000); await INSTALADA(p, 'turbosend', 6000); } },
  { donde: 'Ficha', boton: 'Instalar con cortes de internet', debe: 'dice que está reconectando y sigue por donde iba', en: con({ paso: 20, corte: 700 }),
    async prueba(p) { await p.pulsa(`${F('turbocut')} [data-act=install]`); await pasa(p, 'turbocut', /Reconectando/); cierto(await p.js(`parseFloat(document.querySelector('${F('turbocut')} .prog-bar i').style.width) === 40`), 'la barra vuelve a empezar'); cierto(await p.hay(`${F('turbocut')} [data-act=cancel]`), 'no deja cancelar'); await INSTALADA(p, 'turbocut'); } },
  { donde: 'Ficha', boton: 'Cancelar', debe: 'corta la descarga y la deja como estaba, sin error', en: con({ paso: 80 }),
    async prueba(p) {
      await p.pulsa(`${F('turbocut')} [data-act=install]`); await pasa(p, 'turbocut', / de /); await p.pulsa(`${F('turbocut')} [data-act=cancel]`); await libre(p, 'turbocut');
      igual(await hechas(p, 'Cancel'), [['Cancel', 'turbocut']], 'llamada'); igual(await botones(p, 'turbocut'), ['Instalar'], 'botones'); await quieta(); igual(await avisos(p), [], 'avisos');
    } },
  { donde: 'Ficha', boton: 'Cancelar y volver a instalar', debe: 'la segunda vez se instala', en: con({ paso: 40 }),
    async prueba(p) { const f = F('turbocut'); await p.pulsa(`${f} [data-act=install]`); await espera(150); await p.pulsa(`${f} [data-act=cancel]`); await libre(p, 'turbocut'); await p.pulsa(`${f} [data-act=install]`); await INSTALADA(p, 'turbocut'); } },
  { donde: 'Ficha', boton: 'Instalar y que falle', debe: 'dice qué herramienta y por qué, sin «Error:», y se queda para poder repetir', en: con({ falla: { turbocut: 'No queda sitio en el disco. Haz un poco de hueco y vuelve a intentarlo.' } }),
    async prueba(p) {
      await p.pulsa(`${F('turbocut')} [data-act=install]`); igual(await aviso(p), { mal: true, texto: 'TurboCUT: No queda sitio en el disco. Haz un poco de hueco y vuelve a intentarlo. Reintentar' }, 'aviso');
      await p.js('window.__go.cfg.falla = {}'); await p.pulsa('.toast button:texto(Reintentar)'); await INSTALADA(p, 'turbocut'); igual((await hechas(p, 'Install')).length, 2, 'intentos');
    } },
  { donde: 'Ficha', boton: 'Instalar sin internet', debe: 'lo dice y deja reintentar', async prueba(p) { await p.js(`window.__go.cfg.sinRed = ${JSON.stringify(SIN_RED)}`); await p.pulsa(`${F('turbocam')} [data-act=install]`); igual(await aviso(p), { mal: true, texto: SIN_RED + ' Reintentar' }, 'aviso'); await libre(p, 'turbocam'); igual(await botones(p, 'turbocam'), ['Instalar'], 'botones'); } },
  { donde: 'Ficha', boton: 'Actualizar', debe: 'baja la nueva, quita la flecha y deja «Abrir»',
    async prueba(p) { igual(await chapa(p, 'turbosend'), '1.9.0 → 2.0.0', 'antes'); await p.pulsa(`${F('turbosend')} [data-act=install]`); await INSTALADA(p, 'turbosend'); igual(await botones(p, 'turbosend'), ['Abrir'], 'botones'); igual((await aviso(p)).texto, 'TurboSEND actualizado a la 2.0.0', 'aviso'); } },
  { donde: 'Ficha', boton: 'Actualizar con la herramienta abierta, «Ahora»', debe: 'la cierra, la actualiza y la vuelve a abrir', en: con({ tengo: TENGO, abiertas: ['turbosend'] }),
    async prueba(p) {
      await p.pulsa(`${F('turbosend')} [data-act=install]`); await p.hasta(() => p.hay(`${D} h2:texto(TurboSEND está abierto)`), 'no pregunta'); igual(await hechas(p, 'Install'), [], 'empieza sin preguntar'); igual(await foco(p), ['', 'Ahora'], 'foco');
      await p.pulsa(PIE('Ahora')); await pasa(p, 'turbosend', /Cerrando TurboSEND/); await INSTALADA(p, 'turbosend');
      igual(await hechas(p, 'Install'), [['Install', 'turbosend', true, 'cerrar']], 'llamada'); igual(await p.js('[window.__go.cerradas, [...window.__go.abiertas]]'), [['turbosend'], ['turbosend']], 'se cierra y se vuelve a abrir');
    } },
  { donde: 'Ficha', boton: 'Actualizar con la herramienta abierta, «Cuando lo cierre yo»', debe: 'la ficha se queda diciendo que hay que reiniciarla', en: con({ tengo: TENGO, abiertas: ['turbosend'] }),
    async prueba(p) {
      await p.pulsa(`${F('turbosend')} [data-act=install]`); await p.hasta(() => p.hay(D)); await p.pulsa(PIE('Cuando lo cierre yo')); await p.hasta(async () => (await botones(p, 'turbosend')).includes('Reiniciar'), 'no lo dice');
      igual(await hechas(p, 'Install'), [['Install', 'turbosend', true, 'luego']], 'llamada'); await espera(4800); cierto(/versión de antes/.test(await nota(p, 'turbosend')), 'en la ficha no queda nada');
      await p.pulsa(`${F('turbosend')} [data-act=restart]`); await p.hasta(async () => (await botones(p, 'turbosend')).join() === 'Abrir', 'sigue pidiendo reiniciar'); igual(await hechas(p, 'Restart'), [['Restart', 'turbosend']], 'llamada');
    } },
  { donde: 'Ficha', boton: 'Actualizar con la herramienta abierta, y arrepentirse', debe: 'no hace nada', en: con({ tengo: TENGO, abiertas: ['turbosend'] }),
    async prueba(p) { await p.pulsa(`${F('turbosend')} [data-act=install]`); await p.hasta(() => p.hay(D)); await p.tecla('Escape'); cierto(!(await p.hay(D)), 'no se cierra'); igual(await hechas(p), [], 'llamadas'); igual(await foco(p), ['turbosend', 'install'], 'foco'); } },
  { donde: 'Ficha', boton: 'Actualizar una abierta como administrador', debe: 'pide cerrarla a mano y sigue sola; se puede cancelar', en: con({ tengo: { ...TENGO, turbomon: '1.0.0' }, abiertas: ['turbomon'], administrador: true }),
    async prueba(p) { await p.pulsa(`${F('turbomon')} [data-act=install]`); await p.hasta(() => p.hay(D)); await p.pulsa(PIE('Ahora')); await pasa(p, 'turbomon', /administrador: ciérralo tú y sigo/); cierto(await p.hay(`${F('turbomon')} [data-act=cancel]`), 'no deja cancelar'); await p.js(`window.__go.abiertas.delete('turbomon')`); await INSTALADA(p, 'turbomon'); } },
  { donde: 'Ficha', boton: 'Reparar', debe: 'la vuelve a bajar y queda bien', en: con({ tengo: TENGO, rotas: ['turbodl'] }),
    async prueba(p) { cierto(/su programa ya no está/.test(await nota(p, 'turbodl')), 'no explica qué pasa'); await p.pulsa(`${F('turbodl')} button:texto(Reparar)`); await INSTALADA(p, 'turbodl'); igual((await hechas(p, 'Install')).map((x) => x[1]), ['turbodl'], 'llamada'); } },
  { donde: 'Ficha', boton: 'Terminar', debe: 'acaba de instalar la que se quedó a medias', en: con({ tengo: TENGO, medias: ['turbovault'] }),
    async prueba(p) { igual(await nota(p, 'turbovault'), 'Se quedó a medio instalar.', 'texto'); await p.pulsa(`${F('turbovault')} button:texto(Terminar)`); await INSTALADA(p, 'turbovault'); } },
  { donde: 'Ficha', boton: 'Reinstalar', debe: 'está en todas y la instala otra vez', en: con({ tengo: AL_DIA }),
    async prueba(p) { for (const id of TODAS) cierto((await opciones(p, id)).includes('Reinstalar'), id + ' no lo tiene'); for (const id of ['turbocut', 'turbodl', 'turbovault']) { await menu(p, id, 'install'); await libre(p, id); } igual((await hechas(p, 'Install')).map((x) => x[1]), ['turbocut', 'turbodl', 'turbovault'], 'llamadas'); } },
  { donde: 'Ficha', boton: 'Abrir', debe: 'abre esa y no otra', async prueba(p) { await p.pulsa(`${F('turbocut')} [data-act=open]`); igual(await hechas(p), [['Open', 'turbocut']], 'llamadas'); } },
  { donde: 'Ficha', boton: 'Abrir la que tiene versión nueva', debe: 'también se puede, desde el menú', async prueba(p) { await menu(p, 'turbosend', 'open'); igual(await hechas(p), [['Open', 'turbosend']], 'llamadas'); } },
  { donde: 'Ficha', boton: 'Abrir, si ya no está', debe: 'lo dice',
    async prueba(p) { await p.js(`window.__go.rotas.add('turbocut')`); await p.pulsa(`${F('turbocut')} [data-act=open]`); igual(await aviso(p), { mal: true, texto: 'TurboCUT: Esa herramienta no está instalada.' }, 'aviso'); } },
  { donde: 'Ficha', boton: 'Cómo se usa', debe: 'abre la guía de esa herramienta', async prueba(p) { await menu(p, 'turbomon', 'como'); igual(await hechas(p), [['OpenURL', REPO + '/tree/main/turbomon#readme']], 'llamadas'); } },
  { donde: 'Ficha', boton: 'Con el teclado', debe: 'se llega con Tab a todo lo de la ficha y a la casilla', en: con({ tengo: TENGO, paso: 150 }),
    async prueba(p) {
      await p.pulsa(`${F('turbosend')} [data-act=install]`);
      const mal = await p.js(`[['qué trae', '${F('turbosend')} [data-act=que]'], ['cancelar', '${F('turbosend')} [data-act=cancel]'], ['menú', '${F('turbocut')} [data-act=menu]'], ['casilla', '#desktop'], ['instalar todas', '#all'], ['carpeta', '#where']].filter(([, s]) => { const e = document.querySelector(s); e.focus(); return document.activeElement !== e || e.tabIndex < 0; }).map((x) => x[0])`);
      igual(mal, [], 'no se llega a');
    } },
  { donde: 'Ficha', boton: 'Etiqueta de estado', debe: 'el tic de «Instalado» y el aviso de «Falta el programa» se ven', en: con({ tengo: TENGO, rotas: ['turbodl'] }),
    async prueba(p) { igual(await p.js(`['turbocut', 'turbodl'].filter((id) => !(document.querySelector('.tool[data-id=' + id + '] .chip svg').getBoundingClientRect().width > 6))`), [], 'no se ve en'); } },

  // ---------- qué trae cada versión ----------
  { donde: 'Qué trae', boton: 'Qué trae, junto a «Actualizar»', debe: 'lo despliega en la misma ficha, tal cual, y se vuelve a cerrar',
    async prueba(p) {
      await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.hasta(() => p.hay(`${F('turbosend')} .news li`), 'no sale');
      igual(await p.js(`[...document.querySelectorAll('.news h4, .news li')].map((x) => x.textContent)`), ['Versión 2.0.0', 'Se pueden mandar carpetas enteras.', 'Las rutas como C:\\Turbo y <esto> se ven tal cual.', 'Versión 1.9.5', 'Arreglos.'], 'texto');
      igual(await foco(p), ['turbosend', 'que'], 'foco'); igual(await p.atributo(`${F('turbosend')} [data-act=que]`, 'aria-expanded'), 'true', 'desplegado');
      await p.pulsa(`${F('turbosend')} [data-act=que]`); cierto(!(await p.hay('.news')), 'no se cierra'); await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.pulsa('.news button:texto(Ocultar)'); cierto(!(await p.hay('.news')), 'Ocultar no lo cierra');
      igual(await hechas(p), [['News', 'turbosend']], 'llamadas');
    } },
  { donde: 'Qué trae', boton: 'Qué trajo la que tengo', debe: 'está en el menú', async prueba(p) { await menu(p, 'turbocut', 'que'); await p.hasta(() => p.hay(`${F('turbocut')} .news li`), 'no sale'); cierto((await opciones(p, 'turbocut')).includes('Ocultar qué trae'), 'no se puede ocultar desde el menú'); } },
  { donde: 'Qué trae', boton: 'Si no hay nada apuntado', debe: 'lo dice y deja verlo en GitHub', en: con({ tengo: TENGO, novedades: [] }),
    async prueba(p) { await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.pulsa('.news button:texto(Verlo en GitHub)'); igual((await hechas(p)).at(-1), ['OpenURL', REPO + '/releases/tag/turbosend-v2.0.0'], 'llamada'); } },
  { donde: 'Qué trae', boton: 'Si no se puede leer', debe: 'dice por qué y deja reintentar', en: con({ tengo: TENGO, fallaNovedades: SIN_RED }),
    async prueba(p) { await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.hasta(async () => (await p.texto('.news p')).startsWith(SIN_RED), 'no lo dice'); await p.js('window.__go.cfg.fallaNovedades = ""'); await p.pulsa('.news [data-act=otra]'); await p.hasta(() => p.hay('.news li'), 'no lo vuelve a intentar'); } },

  { donde: 'Qué trae', boton: 'Si sale otra versión con la ventana abierta', debe: 'no enseña lo de la de antes',
    async prueba(p) {
      await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.hasta(() => p.hay('.news li'), 'no sale');
      await p.js(`window.__go.version('turbosend', '2.1.0'); window.__go.cfg.novedades = [{ version: '2.1.0', cambios: ['Lo nuevo de verdad.'] }]`);
      await p.pulsa('#wb-refresh'); await p.hasta(async () => (await chapa(p, 'turbosend')) === '1.9.0 → 2.1.0', 'no se entera'); cierto(!(await p.hay('.news')), 'sigue lo de antes');
      await p.pulsa(`${F('turbosend')} [data-act=que]`); await p.hasta(() => p.hay('.news li'), 'no sale'); igual(await p.texto('.news li'), 'Lo nuevo de verdad.', 'texto');
    } },

  // ---------- volver atrás ----------
  { donde: 'Volver a la anterior', boton: 'Volver a la 1.9.0', debe: 'explica lo que pasa, guarda una copia y no la vuelve a pedir', en: con({ tengo: { ...AL_DIA }, prev: { turbocut: '1.9.0' }, msCopia: 500 }),
    async prueba(p) {
      await menu(p, 'turbocut', 'atras'); await p.hasta(() => p.hay(D)); const t = await p.texto(D);
      cierto(/¿Volver a la 1\.9\.0\?/.test(t) && /copia de sus ajustes/.test(t) && /No te volverá a pedir la 2\.0\.0/.test(t), t); igual([await hechas(p), (await foco(p))[1]], [[], 'Cancelar'], 'sin preguntar');
      await p.pulsa(PIE('Volver a la 1.9.0')); await pasa(p, 'turbocut', /Guardando una copia/); await p.hasta(async () => (await chapa(p, 'turbocut')) === 'Instalado · 1.9.0', 'no vuelve');
      igual(await hechas(p, 'GoBack'), [['GoBack', 'turbocut']], 'llamada'); cierto(/Has vuelto a la 1\.9\.0/.test(await nota(p, 'turbocut')), 'en la ficha no se dice'); cierto(!(await p.hay('.has-update')), 'la vuelve a pedir');
      await menu(p, 'turbocut', 'install'); await INSTALADA(p, 'turbocut');
    } },
  { donde: 'Volver a la anterior', boton: 'Cancelar', debe: 'no toca nada', en: con({ tengo: { ...AL_DIA }, prev: { turbocut: '1.9.0' } }), async prueba(p) { await menu(p, 'turbocut', 'atras'); await p.pulsa(PIE('Cancelar')); igual(await hechas(p), [], 'llamadas'); } },
  { donde: 'Volver a la anterior', boton: 'TurboVAULT', debe: 'hay que marcar que se ha leído lo de la bóveda', en: con({ tengo: AL_DIA, prev: { turbovault: '1.9.0' } }),
    async prueba(p) {
      await menu(p, 'turbovault', 'atras'); await p.hasta(() => p.hay(D)); cierto(/bóveda se copia y no se toca/.test(await p.texto(D)), 'no habla de la bóveda');
      cierto(await p.js(`document.querySelector('${D} .btn.primary').disabled`), 'deja sin haberlo leído'); await p.pulsa(`${D} .marca`); await p.pulsa(PIE('Volver a la 1.9.0')); await p.hasta(async () => (await hechas(p, 'GoBack')).length === 1, 'no vuelve');
    } },

  { donde: 'Volver a la anterior', boton: 'Una que solo vive en el navegador', debe: 'no promete una copia que no hace', en: con({ tengo: AL_DIA, prev: { turbodl: '1.9.0' } }),
    async prueba(p) { await menu(p, 'turbodl', 'atras'); await p.hasta(() => p.hay(D)); const t = await p.texto(D); cierto(/están en el navegador y no se tocan/.test(t) && !/copia/.test(t), t); } },

  // ---------- la extensión del navegador ----------
  { donde: 'Extensión', boton: 'Ver en Chrome', debe: 'abre la página de extensiones donde está puesta', async prueba(p) { igual(await botones(p, 'turbodl'), ['Ver en Chrome'], 'botón'); await p.pulsa(`${F('turbodl')} [data-act=ver]`); igual(await hechas(p), [['OpenExtensionPage', 'turbodl', 'chrome']], 'llamadas'); } },
  { donde: 'Extensión', boton: 'Ver en Chrome, si no se abre', debe: 'dice cómo hacerlo a mano', en: con({ tengo: TENGO, fallaNavegador: 'No se ha podido abrir Chrome. Ábrelo tú y escribe chrome://extensions/ en la barra de direcciones.' }), async prueba(p) { await p.pulsa(`${F('turbodl')} [data-act=ver]`); const a = await aviso(p); cierto(a.mal && /Ábrelo tú/.test(a.texto), a.texto); } },
  { donde: 'Extensión', boton: 'Hacerlo ahora', debe: 'enseña los pasos y pone el tic cuando aparece', en: con({ tengo: TENGO, ext: { turbodl: 'falta' } }),
    async prueba(p) {
      igual([await nota(p, 'turbodl'), await botones(p, 'turbodl')], ['Le falta un paso: poner su extensión en Chrome.', ['Hacerlo ahora']], 'ficha');
      await p.pulsa(`${F('turbodl')} [data-act=ext]`); igual(await p.cuantos(`${D} .pasos li`), 3, 'pasos'); cierto(/arriba a la derecha/.test(await p.texto(D)) && /Cargar descomprimida/.test(await p.texto(D)), await p.texto(D));
      await p.pulsa(`${D} [data-x=abre]`); await p.pulsa(`${D} [data-x=copia]`); igual(await hechas(p), [['OpenExtensionPage', 'turbodl', 'chrome'], ['CopyExtensionFolder', 'turbodl']], 'llamadas'); igual(await p.texto(`${D} [data-x=copia]`), 'Copiada', 'botón');
      cierto(!(await p.hay('.ext-est.ok')), 'da por puesta la que no está'); await p.js(`window.__go.cfg.ext.turbodl = 'puesta'`); await p.hasta(() => p.hay('.ext-est.ok'), 'no se entera'); igual(await p.texto('.ext-est span'), 'Ya está puesta en Chrome.', 'texto');
      await p.pulsa(`${D} button:texto(Listo)`); await p.hasta(async () => (await botones(p, 'turbodl')).join() === 'Ver en Chrome', 'la ficha no se entera');
    } },
  { donde: 'Extensión', boton: 'TurboVAULT sin la extensión', debe: 'se abre igual, y dice lo que le falta', en: con({ tengo: TENGO, ext: { turbovault: 'falta' } }), async prueba(p) { igual(await botones(p, 'turbovault'), ['Abrir'], 'botón'); await p.pulsa(`${F('turbovault')} .tool-nota button:texto(Ponerla)`); cierto(await p.hay(`${D} .pasos`), 'no salen los pasos'); } },
  { donde: 'Extensión', boton: 'Encenderla', debe: 'si está apagada, lo dice y abre su página', en: con({ tengo: TENGO, ext: { turbodl: 'apagada' } }), async prueba(p) { igual(await nota(p, 'turbodl'), 'Su extensión está apagada en Chrome.', 'texto'); await p.pulsa(`${F('turbodl')} button:texto(Encenderla)`); igual(await hechas(p), [['OpenExtensionPage', 'turbodl', 'chrome']], 'llamadas'); } },
  { donde: 'Extensión', boton: 'Si no se puede saber', debe: 'lo dice, y no que está bien', en: con({ tengo: TENGO, ext: { turbodl: 'nose' } }), async prueba(p) { cierto(/No he podido ver/.test(await nota(p, 'turbodl')), await nota(p, 'turbodl')); await p.pulsa(`${F('turbodl')} button:texto(Cómo se pone)`); cierto(/No puedo ver desde aquí/.test(await p.texto('.ext-est')), await p.texto('.ext-est')); } },
  { donde: 'Extensión', boton: 'Si no se puede ni mirar', debe: 'dice que no lo sabe y por qué', en: con({ tengo: TENGO, fallaExtensiones: 'Windows no deja leer esa carpeta.' }), async prueba(p) { await p.hasta(async () => /No he podido ver/.test(await nota(p, 'turbodl')), 'en la ficha no se dice'); await p.pulsa(`${F('turbodl')} button:texto(Cómo se pone)`); await p.hasta(async () => /No he podido mirar.*Windows no deja/.test(await p.texto(D)), 'no dice por qué'); } },
  { donde: 'Extensión', boton: 'Elegir navegador', debe: 'cambia los pasos', en: con({ tengo: TENGO, navegadores: 2 }),
    async prueba(p) { await menu(p, 'turbodl', 'ext'); await p.pulsa(`${D} [data-nav=chrome]`); cierto(await p.hay('.ext-est.ok'), 'en Chrome está'); await p.pulsa(`${D} [data-nav=edge]`); cierto(/Cargar desempaquetada/.test(await p.texto(D)) && /columna de la izquierda/.test(await p.texto(D)), await p.texto(D)); igual(await foco(p), ['', 'Edge'], 'foco'); await p.pulsa(`${D} [data-x=abre]`); igual(await hechas(p), [['OpenExtensionPage', 'turbodl', 'edge']], 'llamadas'); } },
  { donde: 'Extensión', boton: 'Sin ningún navegador que valga', debe: 'dice cuáles hacen falta', en: con({ tengo: TENGO, navegadores: 0 }), async prueba(p) { await p.pulsa(`${F('turbodl')} [data-act=ver]`); cierto(/No encuentro Chrome, Edge ni Brave/.test(await p.texto(D)), await p.texto(D)); } },

  // ---------- desinstalar ----------
  { donde: 'Desinstalar', boton: 'Desinstalar', debe: 'pregunta con su nombre, la quita y lo dice',
    async prueba(p) {
      await abre(p, 'turbocut'); igual(await p.texto(`${D} h2`), '¿Desinstalar TurboCUT?', 'título'); igual(await hechas(p), [], 'desinstala sin preguntar'); igual(await foco(p), ['', 'Cancelar'], 'foco');
      await quita(p); await p.hasta(async () => (await botones(p, 'turbocut')).includes('Instalar'), 'sigue instalada'); igual(await hechas(p), [['Uninstall', 'turbocut', false, false]], 'llamadas'); igual(await aviso(p), { mal: false, texto: 'TurboCUT desinstalado' }, 'aviso');
    } },
  { donde: 'Desinstalar', boton: 'Texto de la pregunta', debe: 'explica lo que toca en cada una', en: con({ tengo: { ...AL_DIA }, rotas: ['turbocam'] }),
    async prueba(p) { for (const [id, re] of [['turbocut', /accesos directos/], ['turbodl', /página de extensiones/], ['turbomenu', /clic derecho/], ['turbocam', /Falta su programa/]]) { await abre(p, id); cierto(re.test(await p.texto(D)), `${id}: ${await p.texto(D)}`); await p.pulsa(PIE('Cancelar')); } } },
  { donde: 'Desinstalar', boton: 'Borrar también sus ajustes', debe: 'viene sin marcar, dice cuánto ocupan y dónde están, y van a la papelera', en: con({ tengo: TENGO, datos: { turbocut: { que: 'tus ajustes y los análisis guardados', bytes: 12_600_000, carpetas: ['C:\\Users\\Ana Muñoz\\AppData\\Roaming\\TurboCUT'] } } }),
    async prueba(p) {
      await abre(p, 'turbocut'); igual(await p.valor('#un-datos'), false, 'marcada de serie'); const t = await p.texto(`${D} .marca`); cierto(/\(12,0 MB\)/.test(t) && /papelera/.test(t) && /Roaming\\TurboCUT/.test(t), t);
      await p.pulsa(`${D} .marca`); await quita(p); await p.hasta(async () => (await hechas(p, 'Uninstall')).length === 1, 'no la quita'); igual(await hechas(p), [['Uninstall', 'turbocut', false, true]], 'llamadas'); cierto(/papelera/.test((await aviso(p)).texto), 'no dice dónde están');
    } },
  { donde: 'Desinstalar', boton: 'Borrar también la bóveda', debe: 'pregunta otra vez, y se puede dejar', en: con({ tengo: TENGO, datos: { turbovault: { que: 'tu bóveda, con todas tus contraseñas', bytes: 9000, carpetas: ['C:\\x'], confirma: 'Aquí están TODAS tus contraseñas.' } } }),
    async prueba(p) {
      const llega = async () => { await abre(p, 'turbovault'); await p.pulsa(`${D} .marca`); await quita(p); await p.hasta(async () => /TODAS tus contraseñas/.test(await p.texto(D)), 'no vuelve a preguntar'); };
      await llega(); igual(await foco(p), ['', 'No, dejarlos'], 'foco'); await p.tecla('Escape'); await quieta(); igual(await hechas(p), [], 'Escape la quita igual');
      await llega(); await p.pulsa(PIE('No, dejarlos')); await p.hasta(async () => (await hechas(p)).length === 1, 'no la quita'); igual(await hechas(p), [['Uninstall', 'turbovault', false, false]], 'dejar los datos');
    } },
  { donde: 'Desinstalar', boton: 'Borrar y desinstalar', debe: 'borra también lo delicado, tras confirmarlo', en: con({ tengo: TENGO, datos: { turbovault: { que: 'tu bóveda', bytes: 9000, carpetas: ['C:\\x'], confirma: 'Aquí están TODAS tus contraseñas.' } } }), async prueba(p) { await abre(p, 'turbovault'); await p.pulsa(`${D} .marca`); await quita(p); await p.pulsa(PIE('Borrar y desinstalar')); await p.hasta(async () => (await hechas(p)).length === 1, 'no la quita'); igual(await hechas(p), [['Uninstall', 'turbovault', false, true]], 'llamadas'); } },
  ...[['Cancelar', '.modal-foot button'], ['La X', '.modal-head [data-cerrar]']].map(([boton, s]) => ({ donde: 'Desinstalar', boton, debe: 'cierra y no toca nada',
    async prueba(p) { await abre(p, 'turbocut'); await p.pulsa(`${D} ${s}`); cierto(!(await p.hay(D)), 'no se cierra'); igual(await hechas(p), [], 'llamadas'); igual(await chapa(p, 'turbocut'), 'Instalado · 2.0.0', 'estado'); } })),
  { donde: 'Desinstalar', boton: 'Escape', debe: 'cierra, no toca nada y devuelve el foco', async prueba(p) { await abre(p, 'turbocut'); await p.tecla('Escape'); cierto(!(await p.hay(D)), 'no se cierra'); igual(await hechas(p), [], 'llamadas'); igual(await foco(p), ['turbocut', 'menu'], 'foco'); } },
  { donde: 'Desinstalar', boton: 'Pulsar fuera del recuadro', debe: 'cierra, como Escape', async prueba(p) { await abre(p, 'turbocut'); await p.p.clic(60, 300); await espera(80); cierto(!(await p.hay(D)), 'sigue abierto'); igual(await hechas(p), [], 'llamadas'); } },
  { donde: 'Desinstalar', boton: 'Teclado dentro de la pregunta', debe: 'el foco entra en el recuadro y no se va a lo de detrás',
    async prueba(p) { await abre(p, 'turbocut'); for (const mods of [0, 0, 0, 0, 8, 8, 8, 8]) { await p.tecla('Tab', { mods }); cierto(await p.js(`!!document.activeElement.closest('${D}')`), 'el foco está en ' + (await foco(p)).join(' ')); } } },
  { donde: 'Desinstalar', boton: 'Abrir una, cancelar y quitar otra', debe: 'quita la segunda', async prueba(p) { await abre(p, 'turbocut'); await p.tecla('Escape'); await abre(p, 'turbosend'); await quita(p); await quieta(); igual(await hechas(p), [['Uninstall', 'turbosend', false, false]], 'llamadas'); } },
  { donde: 'Desinstalar', boton: 'Desinstalar (dos veces seguidas)', debe: 'la quita una vez y no pulsa lo de detrás', async prueba(p) { await abre(p, 'turbocut'); await p.pulsa(PIE('Desinstalar'), { veces: 2 }); await quieta(); igual(await hechas(p), [['Uninstall', 'turbocut', false, false]], 'llamadas'); cierto(!(await p.hay('.menu')) && !(await p.hay(D)), 'abre algo'); } },
  { donde: 'Desinstalar', boton: 'Con la herramienta abierta', debe: 'lo dice antes, la cierra y la quita', en: con({ tengo: TENGO, abiertas: ['turbocut'] }),
    async prueba(p) { await abre(p, 'turbocut'); cierto(/Está abierto: se cierra antes/.test(await p.texto(D)), await p.texto(D)); await quita(p, 'Cerrar y desinstalar'); await p.hasta(async () => (await botones(p, 'turbocut')).includes('Instalar'), 'sigue instalada'); igual(await hechas(p), [['Uninstall', 'turbocut', true, false]], 'llamadas'); } },
  { donde: 'Desinstalar', boton: 'Si falla', debe: 'dice por qué y sigue instalada', en: con({ tengo: TENGO, fallaQuitar: 'TurboCUT está abierto. Ciérralo y vuelve a intentarlo.' }), async prueba(p) { await abre(p, 'turbocut'); await quita(p); const a = await aviso(p); cierto(a.mal && /TurboCUT está abierto\. Ciérralo/.test(a.texto), a.texto); await libre(p, 'turbocut'); igual(await chapa(p, 'turbocut'), 'Instalado · 2.0.0', 'estado'); } },
  { donde: 'Desinstalar', boton: 'Mientras se quita', debe: 'se ve que está en ello y no deja pulsar otra cosa', en: con({ tengo: TENGO, msQuitar: 2500 }),
    async prueba(p) { await abre(p, 'turbovault'); await quita(p); await pasa(p, 'turbovault', /^Desinstalando…$/); cierto(await p.js(`[...document.querySelectorAll('${F('turbovault')} .tool-act .btn')].every((b) => b.disabled)`), '«Abrir» sigue activo'); igual(await opciones(p, 'turbovault'), ['Qué trajo la 2.0.0', 'Cómo se usa', 'Ponerla en el navegador…'], 'menú'); } },
  { donde: 'Desinstalar', boton: 'Aviso largo al acabar', debe: 'se queda hasta que se cierra', en: con({ tengo: TENGO, mensajeQuitar: 'Motor nativo desinstalado. Quita también TurboDL en la página de extensiones del navegador (chrome://extensions, edge://extensions…). Quedan archivos en uso: cierra el navegador (o reinicia el PC) y abre TurboSETUP otra vez para que termine de borrarlos' }),
    async prueba(p) { await abre(p, 'turbodl'); await quita(p); await aviso(p); await espera(5200); cierto(await p.hay('.toast'), 'ya no está'); await p.pulsa('.toast [data-quita]'); await p.hasta('!document.querySelector(".toast")', 'no se puede cerrar'); } },

  // ---------- varias a la vez ----------
  { donde: 'Varias', boton: 'Acceso directo en el escritorio', debe: 'se cambia, se guarda y manda en lo que se instala después',
    async prueba(p) { igual(await p.valor('#desktop'), true, 'de partida'); await p.pulsa('#cab-otras .check'); igual(await p.valor('#desktop'), false, 'tras pulsar'); await p.pulsa(`${F('turbogames')} [data-act=install]`); await INSTALADA(p, 'turbogames'); igual(await hechas(p), [['SetDesktop', false], ['Install', 'turbogames', false, '']], 'llamadas'); } },
  { donde: 'Varias', boton: 'Acceso directo (volver a abrir)', debe: 'se acuerda de lo que se eligió', async prueba(p) { await p.pulsa('#cab-otras .check'); await p.p.ir(await p.js('location.href')); await lista(p); await p.hasta(async () => (await p.valor('#desktop')) === false, 'está otra vez marcado'); } },
  { donde: 'Varias', boton: 'Acceso directo con el teclado', debe: 'se cambia con la barra espaciadora', async prueba(p) { await p.js(`document.querySelector('#desktop').focus()`); await p.tecla(' '); igual(await p.valor('#desktop'), false, 'tras pulsar'); } },
  { donde: 'Varias', boton: 'Instalar todas', debe: 'baja las que faltan, luego las instala y lo cuenta una vez', en: con({ paso: 3, tengo: { turbocut: '2.0.0' } }),
    async prueba(p) {
      const faltan = TODAS.filter((x) => x !== 'turbocut'), solas = ['turbosend', 'turbomenu', 'turbogames']; igual(await p.texto('#all'), 'Instalar todas', 'texto'); await p.pulsa('#all'); cierto(!(await p.hay('#all')), 'se puede pulsar otra vez');
      igual([await chapa(p, faltan.at(-1)), await p.texto('#marcha-t')], ['En cola', 'Bajando 1 de 8'], 'mientras'); await p.hasta(async () => (await p.texto('#marcha-t')) === 'Ahora te toca a ti', 'no avisa de las que piden algo', 12_000); await p.hasta('document.querySelector("#marcha").hidden', 'no acaba', 12_000);
      const h = await hechas(p); igual(h.map((x) => x[0]), [...faltan.map(() => 'Prepare'), ...faltan.map(() => 'Install')], 'se bajan antes de instalar');
      igual(h.filter((x) => x[0] === 'Install').map((x) => x[1]).slice(0, 3).sort(), solas.sort(), 'primero, las que van solas'); igual(await p.cuantos('#mias .tool'), 9, 'instaladas');
      const a = await avisos(p); igual(a.length, 1, 'avisos'); cierto(!a[0].mal && /^Instaladas: TurboSEND, .* y TurboMON\.$/.test(a[0].texto), a[0].texto);
    } },
  { donde: 'Varias', boton: 'Actualizar las mías', debe: 'actualiza solo lo que tengo', en: con({ paso: 3, tengo: { turbosend: '1.0.0', turbocut: '1.0.0', turbogames: '2.0.0' } }),
    async prueba(p) { igual(await p.texto('#mias-go'), 'Actualizar las mías (2)', 'texto'); await p.pulsa('#mias-go'); await p.hasta(async () => (await avisos(p)).length > 0, 'no acaba'); igual((await hechas(p, 'Install')).map((x) => x[1]), ['turbosend', 'turbocut'], 'actualizadas'); igual((await aviso(p)).texto, 'Actualizadas: TurboSEND y TurboCUT.', 'aviso'); cierto(!(await p.hay('#nuevas')), 'sigue pidiéndolo'); } },
  { donde: 'Varias', boton: 'Actualizar las mías, con dos abiertas', debe: 'pregunta una sola vez por las dos', en: con({ paso: 3, tengo: { turbosend: '1.0.0', turbocut: '1.0.0', turbogames: '2.0.0' }, abiertas: ['turbosend', 'turbocut', 'turbogames'] }),
    async prueba(p) { await p.pulsa('#mias-go'); await p.hasta(() => p.hay(`${D} h2:texto(TurboSEND y TurboCUT están abiertos)`), 'no pregunta'); await p.pulsa(PIE('Ahora')); await p.hasta(async () => (await avisos(p)).length > 0, 'no acaba'); igual((await hechas(p, 'Install')).map((x) => [x[1], x[3]]), [['turbosend', 'cerrar'], ['turbocut', 'cerrar']], 'llamadas'); cierto(!(await p.hay(D)), 'vuelve a preguntar'); } },
  { donde: 'Varias', boton: 'Parar', debe: 'lo para todo de una vez', en: con({ paso: 40 }),
    async prueba(p) { await p.pulsa('#all'); await p.hasta(() => p.hay('.tool.busy [data-act=cancel]')); await p.pulsa('#marcha-para'); await p.hasta('document.querySelector("#marcha").hidden', 'no para'); await espera(400); igual((await hechas(p)).map((x) => x[0]), ['Prepare', 'Cancel'], 'llamadas'); igual(await avisos(p), [], 'avisos'); cierto(!(await p.hay('.chip:texto(En cola)')), 'queda algo en cola'); cierto(await p.hay('#all'), 'no se puede volver a empezar'); } },
  { donde: 'Varias', boton: 'Cancelar una de la cola', debe: 'sigue con las demás', en: con({ paso: 15, catalogo: ['turbosend', 'turbocut', 'turbogames'], tengo: {} }),
    async prueba(p) { await p.pulsa('#all'); await p.pulsa(`${F('turbosend')} [data-act=cancel]`); await p.hasta(async () => (await avisos(p)).length > 0, 'no acaba', 6000); igual((await hechas(p, 'Install')).map((x) => x[1]), ['turbocut', 'turbogames'], 'instaladas'); } },
  { donde: 'Varias', boton: 'Instalar todas, con una extensión por medio', debe: 'las que piden algo se quedan para el final', en: con({ paso: 3, msSetupDe: { turbodl: 6000 } }),
    async prueba(p) { await p.pulsa('#all'); await p.hasta(async () => (await p.texto('#marcha-t')) === 'Ahora te toca a ti', 'no llega', 12_000); igual((await hechas(p, 'Install')).map((x) => x[1]).slice(0, 4).sort(), ['turbocut', 'turbogames', 'turbomenu', 'turbosend'], 'primero, las que van solas'); } },
  { donde: 'Varias', boton: 'Instalar todas e instalar otra a mano', debe: 'no la instala dos veces', en: con({ paso: 30, catalogo: ['turbosend', 'turbocut', 'turbogames'] }),
    async prueba(p) {
      await p.pulsa('#all'); cierto(await p.js(`document.querySelector('${F('turbogames')} [data-act=install]').disabled`), 'la que está en cola se puede pulsar'); await p.js(`window.__go.inst.turbogames = '2.0.0'; Setup.alAcabar()`); // la instala otra ventana
      await p.hasta('document.querySelector("#marcha").hidden', 'no acaba', 8000); igual((await hechas(p)).filter((x) => x[1] === 'turbogames'), [], 'la vuelve a poner');
    } },
  { donde: 'Varias', boton: 'Instalar todas sin internet', debe: 'dice una vez que no hay conexión y deja reintentar', en: con({ ms: 10 }),
    async prueba(p) {
      await p.js(`window.__go.cfg.sinRed = ${JSON.stringify(SIN_RED)}`); await p.pulsa('#all'); await p.hasta('document.querySelector("#marcha").hidden && document.querySelector(".toast")', 'no acaba', 8000); await quieta(); const a = await avisos(p);
      igual(a.length, 1, 'avisos'); cierto(a[0].mal && a[0].texto.startsWith(SIN_RED + ' Se quedan sin hacer: '), a[0].texto); igual((await hechas(p)).length, 1, 'insiste con las demás'); await p.js('window.__go.cfg.sinRed = ""; window.__go.cfg.paso = 2'); await p.pulsa('.toast button:texto(Reintentar)'); await p.hasta(async () => (await p.cuantos('#mias .tool')) === 9, 'no lo reintenta', 12_000);
    } },
  { donde: 'Varias', boton: 'Instalar todas y que se caiga a medias', debe: 'instala lo que ya ha bajado y dice lo que falta', en: con({ paso: 3, cae: 'turbogames', catalogo: ['turbosend', 'turbocut', 'turbogames', 'turbocam'], tengo: {} }),
    async prueba(p) { await p.pulsa('#all'); await p.hasta(async () => (await avisos(p)).length > 0, 'no acaba', 6000); const h = (await hechas(p, 'Install')).map((x) => x[1]), t = (await aviso(p)).texto; igual(h, TODAS.slice(0, TODAS.indexOf('turbogames')).filter((x) => ['turbosend', 'turbocut', 'turbocam'].includes(x)), 'instaladas'); cierto(/^Instaladas: TurboSEND y TurboCUT\. Se ha cortado.* sin hacer: .*TurboGAMES/.test(t), t); } },
  { donde: 'Varias', boton: 'Instalar todas y que una falle', debe: 'sigue con las demás y dice cuál y por qué', en: con({ paso: 3, catalogo: ['turbosend', 'turbocut', 'turbogames'], tengo: {}, falla: { turbocut: 'No queda sitio en el disco.' } }),
    async prueba(p) { await p.pulsa('#all'); await p.hasta(async () => (await avisos(p)).length > 0, 'no acaba', 6000); const a = await avisos(p); igual(a.length, 1, 'avisos'); cierto(a[0].mal && /Instaladas: TurboSEND y TurboGAMES\. TurboCUT: No queda sitio/.test(a[0].texto), a[0].texto); } },

  // ---------- avisar de versiones nuevas ----------
  ...[['Sí, avísame', true], ['No, gracias', false]].map(([boton, si]) => ({ donde: 'Avisar de lo nuevo', boton, debe: 'se hace, y no se vuelve a ofrecer', en: con({ tengo: AL_DIA, ajustes: { ofrecer: true } }),
    async prueba(p) { await p.hasta(() => p.hay('#ofrece'), 'no se ofrece'); await p.pulsa(`#ofrece button:texto(${boton})`); await p.hasta(async () => !(await p.hay('#ofrece')), 'sigue ahí'); igual(await hechas(p), [['SetAlerts', si]], 'llamadas'); await p.pulsa('#wb-refresh'); await quieta(); cierto(!(await p.hay('#ofrece')), 'lo vuelve a ofrecer'); } })),
  { donde: 'Avisar de lo nuevo', boton: 'Sí, avísame, si no se puede', debe: 'dice por qué y se puede repetir', en: con({ tengo: AL_DIA, ajustes: { ofrecer: true }, fallaAvisos: 'Windows no ha dejado ponerlo al encender el PC. Puede ser el antivirus.' }), async prueba(p) { await p.pulsa('#of-si'); igual((await aviso(p)).mal, true, 'aviso'); cierto(await p.hay('#ofrece'), 'desaparece'); } },
  { donde: 'Avisar de lo nuevo', boton: 'Cuándo se ofrece', debe: 'no estorba si hay algo por actualizar o nada instalado', en: con({ tengo: TENGO, ajustes: { ofrecer: true } }), async prueba(p) { await quieta(); cierto(!(await p.hay('#ofrece')), 'sale con versiones pendientes'); await p.pulsa(`${F('turbosend')} [data-act=install]`); await p.hasta(() => p.hay('#ofrece'), 'no sale al quedar todo al día'); } },
  { donde: 'Ajustes', boton: 'Avisarme cuando salga una versión nueva', debe: 'se pone y se quita', en: con({ tengo: AL_DIA }),
    async prueba(p) { await p.pulsa('#wb-ajustes'); await p.hasta(() => p.hay(D)); igual(await p.valor('#aj-avisos'), false, 'de partida'); await p.pulsa(`${D} label.aj`); await quieta(); igual(await p.valor('#aj-avisos'), true, 'puesto'); await p.pulsa(`${D} label.aj`); await quieta(); igual([await p.valor('#aj-avisos'), await hechas(p)], [false, [['SetAlerts', true], ['SetAlerts', false]]], 'llamadas'); } },
  { donde: 'Ajustes', boton: 'Avisarme, apagado desde Windows', debe: 'lo explica', en: con({ tengo: AL_DIA, ajustes: { apagado: true } }), async prueba(p) { await p.pulsa('#wb-ajustes'); await p.hasta(() => p.hay('#aj-nota'), 'no lo dice'); cierto(/Administrador de tareas/.test(await p.texto('#aj-nota')), await p.texto('#aj-nota')); } },

  // ---------- mis Turbo ----------
  { donde: 'Mis Turbo', boton: 'Guardar mis Turbo', debe: 'lo delicado va sin marcar y se guarda lo elegido', en: con({ tengo: TENGO, maleta: { ruta: '', fecha: 0, aspecto: true, herramientas: [{ id: 'turbosend', nombre: 'TurboSEND', version: '1.9.0', piezas: [{ id: 'ajustes', nombre: 'Ajustes', bytes: 900 }, { id: 'chats', nombre: 'Chats', nota: 'Lo que os habéis escrito.', delicada: true, bytes: 5000 }] }, { id: 'turbodl', nombre: 'TurboDL', version: '2.0.0', navegador: true, piezas: [] }] } }),
    async prueba(p) {
      await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=guardar]`); await p.hasta(() => p.hay('.mts')); igual(await p.js(`[...document.querySelectorAll('.mts input')].map((x) => x.checked)`), [true, false, true], 'marcado de serie'); cierto(/Sus ajustes están en el navegador/.test(await p.texto('.mts')), 'no dice lo de TurboDL');
      await p.pulsa(PIE('Guardar')); await aviso(p); igual(await hechas(p), [['PackSave', { aspecto: true, herramientas: { turbosend: ['ajustes'], turbodl: [] } }]], 'llamada'); igual((await aviso(p)).texto, 'Tus Turbo están guardadas D:\\Mis Turbo.turbo', 'aviso');
    } },
  { donde: 'Mis Turbo', boton: 'Guardar y no elegir dónde', debe: 'no dice nada', en: con({ tengo: TENGO, rutaMaleta: '', maleta: { ruta: '', fecha: 0, aspecto: false, herramientas: [] } }), async prueba(p) { await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=guardar]`); await p.pulsa(PIE('Guardar')); await quieta(); igual(await avisos(p), [], 'avisos'); } },
  { donde: 'Mis Turbo', boton: 'Traer mis Turbo', debe: 'lo que ya hay va sin marcar; trae los ajustes y después instala', en: con({ tengo: { turbosend: '2.0.0' }, paso: 3, maleta: { ruta: 'D:\\Mis Turbo.turbo', fecha: 1790000000, aspecto: true, herramientas: [{ id: 'turbocut', nombre: 'TurboCUT', version: '1.0.0', puesta: false, piezas: [{ id: 'ajustes', nombre: 'Ajustes', bytes: 100 }] }, { id: 'turbosend', nombre: 'TurboSEND', version: '1.9.0', puesta: true, piezas: [{ id: 'ajustes', nombre: 'Ajustes', bytes: 900, hay: true }, { id: 'chats', nombre: 'Chats', delicada: true, bytes: 100 }] }] } }),
    async prueba(p) {
      await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=traer]`); await p.hasta(() => p.hay('.mts')); igual(await p.js(`[...document.querySelectorAll('.mts input')].map((x) => x.checked)`), [true, true, false, false, true], 'marcado de serie'); cierto(/Aquí ya hay/.test(await p.texto('.mt[data-t=turbosend]')), 'no avisa de que ya hay ajustes');
      await p.pulsa(PIE('Traer')); await INSTALADA(p, 'turbocut'); const h = await hechas(p); igual(h.map((x) => x[0]), ['PackOpen', 'PackBring', 'Prepare', 'Install'], 'orden'); igual(h[1][1], { aspecto: true, herramientas: { turbocut: ['ajustes'], turbosend: [] } }, 'lo elegido');
    } },
  { donde: 'Mis Turbo', boton: 'Traer chats donde ya hay', debe: 'dice que se añaden y van sin marcar; las copias de TurboBLOCK, marcadas', en: con({ tengo: { turbosend: '2.0.0' }, maleta: { ruta: 'D:\\x.turbo', fecha: 0, aspecto: false, herramientas: [{ id: 'turbosend', nombre: 'TurboSEND', version: '1.9.0', puesta: true, piezas: [{ id: 'chats', nombre: 'Chats', delicada: true, bytes: 100, hay: true, suma: true }] }, { id: 'turboblock', nombre: 'TurboBLOCK', version: '2.0.0', navegador: true, puesta: true, piezas: [{ id: 'copias', nombre: 'Tus webs y filtros', bytes: 90, hay: true, suma: true }] }] } }),
    async prueba(p) {
      await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=traer]`); await p.hasta(() => p.hay(`${D} .mts`), 'no sale'); const t = await p.texto(D);
      cierto((t.match(/Se añaden a lo que ya tienes aquí/g) || []).length === 2 && !/están en el navegador/.test(t), t); igual(await p.js(`[...document.querySelectorAll('${D} [data-p]')].map((c) => c.checked)`), [false, true], 'marcado');
    } },
  { donde: 'Mis Turbo', boton: 'Traer, si una está en marcha', debe: 'dice cuál no se ha podido', en: con({ tengo: { turbosend: '2.0.0' }, traido: [{ id: 'turbosend', texto: 'TurboSEND: está en marcha, así que sus ajustes no se han tocado.', mal: true }], maleta: { ruta: 'D:\\x.turbo', fecha: 0, aspecto: false, herramientas: [{ id: 'turbosend', nombre: 'TurboSEND', version: '1.9.0', puesta: true, piezas: [{ id: 'ajustes', nombre: 'Ajustes', bytes: 900, hay: true }] }] } }),
    async prueba(p) { await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=traer]`); await p.hasta(() => p.hay('.mts')); await p.pulsa('.mts .marca'); await p.pulsa(PIE('Traer')); const a = await aviso(p); cierto(a.mal && /está en marcha/.test(a.texto), a.texto); } },
  { donde: 'Mis Turbo', boton: 'Traer un archivo que no es', debe: 'lo dice', en: con({ tengo: TENGO, fallaMaleta: 'Ese archivo no es de «Mis Turbo», o está dañado.' }), async prueba(p) { await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=traer]`); igual(await aviso(p), { mal: true, texto: 'Ese archivo no es de «Mis Turbo», o está dañado.' }, 'aviso'); } },
  { donde: 'Mis Turbo', boton: 'Traer y no elegir archivo', debe: 'no pasa nada', en: con({ tengo: TENGO, maleta: { ruta: '', herramientas: [] } }), async prueba(p) { await p.pulsa('#wb-ajustes'); await p.pulsa(`${D} [data-aj=traer]`); await quieta(); cierto(!(await p.hay(D)), 'sale algo'); igual(await avisos(p), [], 'avisos'); } },

  // ---------- barra de abajo ----------
  { donde: 'Barra de abajo', boton: 'Se instala en…', debe: 'enseña la carpeta y la abre', async prueba(p) { igual(await p.texto('#where'), 'Se instala en C:\\Users\\Ana Muñoz\\AppData\\Local\\Programs\\Turbo', 'texto'); await p.pulsa('#where'); igual(await hechas(p), [['OpenFolder']], 'llamadas'); } },
  { donde: 'Barra de abajo', boton: 'Se instala en…, si falla', debe: 'dice por qué, sin jerga', en: con({ tengo: TENGO, fallaCarpeta: 'Acceso denegado.' }), async prueba(p) { await p.pulsa('#where'); igual(await aviso(p), { mal: true, texto: 'Acceso denegado.' }, 'aviso'); } },
  { donde: 'Barra de abajo', boton: 'Mirado hace…', debe: 'dice cuándo se miró y lo va contando', async prueba(p) { igual(await p.texto('#mirado'), 'Mirado ahora mismo', 'recién abierta'); await p.js('window.__go.leido -= 0; const d = Date.now; Date.now = () => d() + 5 * 60e3'); await p.js('Setup.alAcabar()'); await p.hasta(async () => (await p.texto('#mirado')) === 'Mirado hace 5 min', 'no lo cuenta'); } },
  { donde: 'Barra de abajo', boton: 'Código en GitHub', debe: 'abre el repositorio y no mueve la ventana', async prueba(p) { await p.pulsa('#repo'); igual(await hechas(p), [['OpenURL', REPO]], 'llamadas'); igual(await p.js('location.hash'), '', 'dirección'); } },
  { donde: 'Barra de abajo', boton: 'Versión', debe: 'enseña la de TurboSETUP', async prueba(p) { igual(await p.texto('#ver'), 'v1.0.12', 'versión'); } },

  // ---------- teclado y ratón ----------
  { donde: 'Teclado', boton: 'F5', debe: 'busca actualizaciones sin recargar la ventana', async prueba(p) { await p.js('window.__marca = 1'); await p.olvida(); await p.tecla('F5'); await quieta(); igual(await p.js('window.__marca'), 1, 'marca'); cierto(await p.llamo('go.Catalog'), 'no busca'); } },
  { donde: 'Teclado', boton: 'F5 a mitad de una instalación', debe: 'el progreso sigue donde iba', en: con({ paso: 60 }),
    async prueba(p) {
      const f = F('turbocut'); await p.pulsa(`${f} [data-act=install]`); await espera(500); await p.tecla('F5'); await espera(150);
      cierto(/ de 13,4 MB/.test(await p.texto(`${f} .prog-t`)) && await p.js(`parseFloat(document.querySelector('${f} .prog-bar i').style.width) > 20`), 'pierde el progreso'); cierto(await p.js(`document.querySelector('${f} [data-act=install]').disabled`), 'deja instalarla otra vez'); await INSTALADA(p, 'turbocut');
    } },
  { donde: 'Teclado', boton: 'Enter en un botón', debe: 'lo pulsa', async prueba(p) { await p.js(`document.querySelector('${F('turbocut')} [data-act=open]').focus()`); await p.tecla('Enter'); igual(await hechas(p), [['Open', 'turbocut']], 'llamadas'); } },
  { donde: 'Ratón', boton: 'Soltar un archivo encima', debe: 'no hace nada: la ventana sigue ahí',
    async prueba(p) { await p.js('window.__marca = 1'); await p.sueltaArchivos('.hero', [fileURLToPath(new URL('../ESTANDARES.md', import.meta.url))]); await espera(400); cierto(await p.js('window.__marca === 1 && !!document.querySelector(".tool")'), 'la página se ha ido a ' + await p.js('location.href.slice(0, 12)')); } },
];

const NUEVA = { tengo: TENGO, nueva: '1.0.13' };
const avisoNueva = [
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Aviso', debe: 'dice cuál tengo y cuál hay', async prueba(p) { igual(await p.texto('#self-text'), 'Tienes la 1.0.12 y está la 1.0.13.', 'texto'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Actualizar', debe: 'se baja enseñando cuánto lleva y se reinicia', en: con({ ...NUEVA, paso: 50 }), async prueba(p) { await p.pulsa('#self-go'); await p.hasta(async () => /\d MB de 11,4 MB/.test(await p.texto('#self-text')), 'no enseña el progreso'); cierto(await p.js(`document.querySelector('${F('turbocam')} [data-act=install]').disabled`), 'deja instalar mientras se cambia a sí mismo'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se reinicia'); igual((await hechas(p, 'UpdateSelf')).length, 1, 'veces'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Cancelar', debe: 'lo deja como estaba, sin error', en: con({ ...NUEVA, paso: 80 }), async prueba(p) { await p.pulsa('#self-go'); await p.pulsa('#self-banner button:texto(Cancelar)'); await p.hasta(async () => (await p.texto('#self-go')) === 'Actualizar', 'no vuelve'); igual(await hechas(p, 'Cancel'), [['Cancel', '__setup']], 'llamada'); igual(await avisos(p), [], 'avisos'); cierto(!(await p.llamo('ventana.Quit')), 'se reinicia'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Actualizar, si falla', debe: 'lo dice y deja repetir', en: con({ ...NUEVA, fallaSetup: 'No se ha podido cambiar TurboSETUP por el nuevo. Puede ser el antivirus.' }),
    async prueba(p) { await p.pulsa('#self-go'); const a = await aviso(p); cierto(a.mal && /No se ha podido cambiar/.test(a.texto), a.texto); await p.hasta(async () => (await p.texto('#self-go')) === 'Actualizar' && !(await p.js(`document.querySelector('#self-go').disabled`)), 'no deja repetir'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Actualizar con algo instalándose', debe: 'espera a que acabe', en: con({ ...NUEVA, paso: 60 }),
    async prueba(p) { await p.pulsa(`${F('turbocut')} [data-act=install]`).catch(() => p.pulsa(`${F('turbocam')} [data-act=install]`)); await espera(100); cierto(await p.js(`document.querySelector('#self-go').disabled`), 'se puede pulsar'); igual(await hechas(p, 'UpdateSelf'), [], 'se actualiza con algo en marcha'); await p.hasta(`!document.querySelector('#self-go').disabled`, 'no vuelve a dejar'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Qué trae', debe: 'lo despliega ahí mismo', async prueba(p) { await p.pulsa('#self-que'); await p.hasta(() => p.hay('#self-news li'), 'no sale'); igual(await hechas(p), [['News', '__setup']], 'llamadas'); await p.pulsa('#self-que'); cierto(!(await p.hay('#self-news')), 'no se cierra'); } },
  { donde: 'Aviso de TurboSETUP nuevo', boton: 'Qué trae, si no se puede leer', debe: 'deja reintentar', en: con({ ...NUEVA, fallaNovedades: SIN_RED }), async prueba(p) { await p.pulsa('#self-que'); await p.hasta(() => p.hay('#self-news [data-act=otra]')); await p.js('window.__go.cfg.fallaNovedades = ""'); await p.pulsa('#self-news [data-act=otra]'); await p.hasta(() => p.hay('#self-news li'), 'no lo reintenta'); } },
];

const sinInternet = [
  { donde: 'Sin internet', boton: 'Aviso', debe: 'dice que no se ha podido mirar y desde cuándo', async prueba(p) { igual([await p.texto('#err-title'), await p.texto('#err-text')], ['No se ha podido mirar si hay versiones nuevas', SIN_RED + ' Lo de abajo es lo que se sabía hace 2 horas.'], 'texto'); igual(await p.texto('#mirado'), 'Sin mirar desde hace 2 horas', 'pie'); igual(await p.cuantos('.tool'), 9, 'fichas'); } },
  { donde: 'Sin internet', boton: 'Reintentar', debe: 'al volver la conexión quita el aviso', async prueba(p) { await p.js('window.__go.cfg.sinRed = ""'); await p.pulsa('#err-retry'); await p.hasta(async () => !(await p.hay('#err-banner')), 'no se quita'); igual(await p.texto('#mirado'), 'Mirado ahora mismo', 'pie'); } },
  { donde: 'Sin internet', boton: 'Reintentar, y sigue sin haber', debe: 'deja el aviso y la lista', async prueba(p) { await p.pulsa('#err-retry'); await quieta(); cierto(await p.hay('#err-banner'), 'quita el aviso'); igual(await p.cuantos('.tool'), 9, 'fichas'); } },
  { donde: 'Sin internet', boton: 'Abrir', debe: 'las abre igual', async prueba(p) { for (const id of ['turbocut', 'turbovault']) await p.pulsa(`${F(id)} [data-act=open]`); igual(await hechas(p), [['Open', 'turbocut'], ['Open', 'turbovault']], 'llamadas'); } },
  { donde: 'Sin internet', boton: 'Desinstalar', debe: 'la quita igual', async prueba(p) { await abre(p, 'turbocut'); await quita(p); await p.hasta(async () => (await botones(p, 'turbocut')).join() === 'Instalar', 'sigue ahí'); cierto(await p.hay('#err-banner'), 'deja de decir que no hay conexión'); } },
  { donde: 'Sin internet', boton: 'Sin haber leído nunca la lista', debe: 'enseña las mías, y se pueden abrir y quitar', en: con({ tengo: { ...TENGO, turbomenu: '2.0.0', turbocam: '2.0.0' }, sinRed: SIN_RED, nunca: true }),
    async prueba(p) { igual((await orden(p)).length, 6, 'fichas'); for (const id of ['turbocut', 'turbovault', 'turbomenu', 'turbocam']) igual(await botones(p, id), ['Abrir'], id); igual(await p.texto('#err-text'), SIN_RED + ' Abajo está lo que tienes instalado.', 'texto'); igual(await opciones(p, 'turbocut'), ['Cómo se usa', 'Desinstalar…'], 'menú'); } },
];

await correr('turbosetup', [
  { en: ventana('turbosetup', { ...con({ tengo: TENGO }), preparar: lista }), casos: base },
  { en: ventana('turbosetup', { ...con(NUEVA), preparar: lista }), casos: avisoNueva },
  { en: ventana('turbosetup', { ...con({ tengo: TENGO, sinRed: SIN_RED }), preparar: lista }), casos: sinInternet },
  { en: ventana('turbosetup'), casos: [
    { donde: 'Primera vez', boton: 'Sin internet y sin nada instalado', debe: 'lo dice y deja reintentar, sin quedarse en blanco', en: con({ sinRed: SIN_RED, nunca: true }), async prueba(p) { await p.hasta(() => p.hay('#err-banner'), 'no avisa'); igual(await p.texto('#err-title'), 'No se ha podido leer la lista de herramientas', 'título'); cierto(!(await p.hay('.skel')), 'se queda cargando'); await p.js('window.__go.cfg.sinRed = ""'); await p.pulsa('#err-retry'); await lista(p); igual(await p.cuantos('.tool'), 9, 'fichas'); } },
    { donde: 'Primera vez', boton: 'Sin nada instalado', debe: 'salen todas en el orden del catálogo, con la casilla y «Instalar todas» arriba', en: con({}), async prueba(p) { await lista(p); igual(await orden(p), TODAS, 'orden'); cierto(!(await p.hay('#s-mias')), 'sale «Tus herramientas» sin ninguna'); cierto(await p.js(`document.querySelector('#desktop').getBoundingClientRect().top < document.querySelector('.tool').getBoundingClientRect().top`), 'la casilla queda debajo de la lista'); } },
    { donde: 'Al abrir', boton: 'Internet muy lento', debe: 'lo que ya se sabía sale enseguida y se puede usar', en: con({ tengo: TENGO, msCatalogo: 3000 }), async prueba(p) { await espera(800); await p.pulsa(`${F('turbocut')} button:texto(Abrir)`); igual(await p.texto('#mirado'), 'Mirando si hay algo nuevo…', 'pie'); igual(await hechas(p), [['Open', 'turbocut']], 'llamadas'); } },
    { donde: 'Al abrir', boton: 'Pulsar antes de que llegue la lista', debe: 'no da error', en: con({ tengo: {}, nunca: true, msCatalogo: 1500 }), async prueba(p) { await p.pulsa('#repo'); await p.tecla('Escape'); await p.tecla('F5'); await p.pulsa('#wb-ajustes'); await p.tecla('Escape'); igual(await hechas(p), [['OpenURL', REPO]], 'llamadas'); await lista(p); igual(await avisos(p), [], 'avisos'); } },
    { donde: 'Al abrir', boton: 'Desde TurboMENU, buscando TurboSEND', debe: 'llega ya colocado y resaltado', en: { ...con({ tengo: { ...AL_DIA, turbosend: undefined }, llegada: { ver: 'turbosend', nuevas: false } }), tam: [700, 540] },
      async prueba(p) { await lista(p); await p.hasta(async () => (await foco(p)).join() === 'turbosend,install', 'el foco no está en su botón'); cierto(await p.js(`document.querySelector('${F('turbosend')}').classList.contains('resalta')`), 'no se resalta'); const r = await p.js(`(() => { const r = document.querySelector('${F('turbosend')}').getBoundingClientRect(); return r.top >= 48 && r.bottom <= innerHeight; })()`); cierto(r, 'no se ve'); } },
    { donde: 'Al abrir', boton: 'Ya abierto, y piden otra', debe: 'va a ella, aunque se esté en Aspecto', en: con({ tengo: TENGO }), async prueba(p) { await lista(p); await p.pulsa('[data-ir=aspecto]'); await p.js(`window.__go.emite({ ver: 'turbomon', nuevas: false }, 'ver')`); await p.hasta(async () => (await foco(p)).join() === 'turbomon,install', 'no va'); } },
  ] },
]);
