// TurboGAMES, botón a botón. Detrás está la muestra de app.js: no hay Steam ni bóveda de verdad.
//   node qa/botones/turbogames.mjs            --solo=texto   solo los casos que lo lleven en el nombre
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { correr, ventana, cierto, igual, espera } from './_base.mjs';

// ---------- lo que hace falta y no trae la base ----------
// La base apunta «go.Metodo» sin lo que se le manda. Aquí se apunta también con qué se llama
// (window.__a) y se puede cambiar lo que contesta la muestra (window.__falso.Metodo).
const OJO = `(() => {
  if (!window.__qa || window.__a) return;
  window.__a = []; window.__falso = {};
  const env = __qa.envolver;
  __qa.envolver = (api) => {
    const w = {};
    for (const k of Object.keys(api)) w[k] = (...a) => {
      window.__a.push([k, ...JSON.parse(JSON.stringify(a))]);
      return window.__falso[k] ? window.__falso[k]((...b) => api[k](...b), ...a) : api[k](...a);
    };
    return env.call(__qa, w);
  };
})();`;
// Lo que no se usa a diario va plegado. Aquí se abre de entrada, que lo que se prueba es lo de dentro;
// que empiece cerrado y se acuerde tiene su propia prueba.
const PLEGABLES = `try { if (location.protocol === 'http:' && !localStorage.getItem('tg:folds')) localStorage.setItem('tg:folds', '${JSON.stringify(Object.fromEntries(['acceso', 'ficha', 'g-tags', 'g-disk', 'm-req', 'm-tags', 'm-com', 'm-more', 'mf-more', 'p-cmp', 'p-card', 'mpr-more'].map((k) => [k, true])))}'); } catch {}`;
const G = (o = {}) => ({
  ...o, reposo: 0,
  async preparar(m, p) {
    await p.pide('Page.addScriptToEvaluateOnNewDocument', { source: OJO + (o.plegado ? '' : PLEGABLES) + (o.antes || '') });
    await abre(m, p, o.url);
    if (o.listo) await o.listo(m, p);
  },
});
/** Abre (o vuelve a abrir, como al cerrar y abrir el programa: lo guardado sigue) y espera a que esté lista. */
async function abre(m, p, url = '') {
  await p.ir(m.fuente.url + url);
  await m.hasta('!document.querySelector("#boot") && !!document.querySelector("#acc-grid").children.length', 'no se abre');
  await espera(380); // la biblioteca tarda 300 ms en la muestra
}
const args = (m, k) => m.js(`window.__a.filter((x) => x[0] === ${JSON.stringify(k)}).map((x) => x.slice(1))`);
const avisos = (m) => m.js(`[...document.querySelectorAll('#toasts .toast')].map((x) => x.innerText.trim())`);
const aviso = (m, re, ms) => m.hasta(async () => (await avisos(m)).some((t) => re.test(t)), 'no sale el aviso ' + re, ms);
const lista = (m, sel, a = 'innerText') => m.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => e.getClientRects().length).map((e) => ${a === 'innerText' ? 'e.innerText.replace(/\\s+/g, " ").trim()' : `e.getAttribute(${JSON.stringify(a)})`})`);
const cuentas = (m) => lista(m, '#acc-grid .acc[data-key]', 'data-key');
const juegos = async (m) => (await lista(m, '#game-grid .game', 'data-appid')).map(Number);
const mods = async (m) => (await lista(m, '#mod-list [data-mod]', 'data-mod')).map(Number);
const titulos = (m) => lista(m, '#mod-list [data-mod] .mn');
const presets = (m) => lista(m, '#mod-list .pcard .pn');
const emite = (m, ev, d) => m.js(`(window.__mockHandlers[${JSON.stringify(ev)}] || []).forEach((f) => f(${JSON.stringify(d)}))`);
const op = (t) => `#ctx button:texto(${t})`;
const abierta = (m, id) => m.js(`!document.querySelector(${JSON.stringify(id)}).hidden`);
const TODAS = ['nightowl_99', 'smurfito', 'familia_lopez', 'tradebot_eu'];
const DUERMO = '76561198000000001';
/** Clic con Mayús (la base no lo trae). */
async function conMayus(m, sel, n = 0) {
  const c = await m.punto(sel, n);
  for (const type of ['mousePressed', 'mouseReleased']) await m.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', clickCount: 1, modifiers: 8 });
  await espera(60);
}
/** Abre la bóveda por su botón, como una persona. */
async function abreBoveda(m, clave = 'maestra123') {
  await m.pulsa('#wb-vault');
  await m.escribe('#mv-a', clave);
  await m.pulsa('#mv-go');
  await m.hasta(async () => !(await abierta(m, '#m-vault')), 'la bóveda no se abre');
}
const irJuegos = async (m) => { await m.pulsa('#nav [data-view=games]'); await m.hasta('document.querySelectorAll("#game-grid .game").length > 0', 'no salen los juegos'); };
const irMods = async (m) => { await m.pulsa('#nav [data-view=mods]'); await m.hasta('document.querySelectorAll("#mod-list [data-mgame]").length > 0', 'no salen los juegos con mods'); };
// Leídos los mods, arriba pone «Conectado» y, al soltar la conexión 2 s después, «Al día». Para usar la lista
// basta lo primero: esperar a lo segundo gastaba más de media espera (2,5 s de 4) en algo que casi ningún caso mira.
const LEIDOS = '/Conectado|Al día/.test(document.querySelector("#mod-live").innerText)';
const suelta2s = (m) => m.hasta('/Al día/.test(document.querySelector("#mod-live").innerText)', 'no suelta la conexión con Steam', 8000);
const dentro = async (m, app = 294100, pest = 'subs') => {
  await irMods(m);
  await m.pulsa(`#mod-list [data-mgame="${app}"]`);
  await m.hasta(LEIDOS, 'no lee los mods');
  if (pest !== 'subs') { await m.pulsa(`#mod-tab [data-v=${pest}]`); }
  if (pest === 'search') await m.hasta('document.querySelectorAll("#mod-list [data-mod]").length === 12', 'no salen mods del Workshop');
};
/** Pone el cursor en un campo justo al abrirse una ventana, como quien pulsa muy deprisa. */
const alAbrir = (m, v, campo) => m.js(`(() => { const v = document.querySelector('${v}'); new MutationObserver((_, o) => { if (!v.hidden) { o.disconnect(); document.querySelector('${campo}').focus(); } }).observe(v, { attributes: true, attributeFilter: ['hidden'] }); })()`);
const cuenta = (key, a = '') => `.acc[data-key=${key}]${a ? ' ' + a : ''}`;
const juego = (id, a = '') => `#game-grid .game[data-appid="${id}"]${a ? ' ' + a : ''}`;
const mod = (id, a = '') => `#mod-list [data-mod="${id}"]${a ? ' ' + a : ''}`;
// el orden y los filtros están en su panel: se abre con su botón si no se ven
const PANEL = [[/^#acc-(q|filter|tag|sort|clear)/, '#acc-more'], [/^#game-(acc|tag|sort|clear)/, '#game-more'], [/^#(mf|mh|mp|ms)-(sort|days)|^#mod-views|^#mod-filters/, '#mod-fbtn']];
const ver = async (m, sel) => { if (await m.hay(sel)) return; const b = PANEL.find(([re]) => re.test(sel)); if (b) await m.pulsa(b[1]); };
const pon = async (m, sel, v) => { await ver(m, sel); await m.elige(sel, v); };
const toca = async (m, sel, o) => { await ver(m, sel); await m.pulsa(sel, o); };
const busca = async (m, q) => { await ver(m, '#acc-q'); await m.escribe('#acc-q', q); };
/** Lo n-ésimo que se le ha pedido cambiar a Steam (antes mira qué más necesitan, y eso tarda un poco). */
const cambio = async (m, n = 0) => { await m.hasta(async () => (await args(m, 'ModsChange')).length > n, 'no cambia los mods'); return (await args(m, 'ModsChange'))[n]; };
// al volver a abrir, la hora de la muestra es la misma: si no, «hace 3 días» se movería unos segundos
const QUIETA = `(() => { const n = Date.now.bind(Date), t = +(sessionStorage.__hora ||= Math.floor(n() / 1000) * 1000), d = n(); Date.now = () => t + n() - d; })();`;
const boton = (m, t) => m.pulsa(`#toasts button:texto(${t})`);
const cerrado = { found: true, dir: 'C:\\Steam', running: false, activeId: '', runningApp: 0, autoLogin: '', switching: false };

// ---------- los casos ----------
const barra = [
  { donde: 'Barra de arriba', boton: 'Cuentas · Juegos · Mods', debe: 'cada una enseña su pantalla, y al volver a abrir el programa sigue en la última',
    async prueba(m, p) {
      for (const v of ['games', 'mods', 'accounts', 'mods']) {
        await m.pulsa(`#nav [data-view=${v}]`);
        igual(await m.js(`[...document.querySelectorAll('main.view.on')].map((x) => x.id)`), ['v-' + v], 'pantalla');
        cierto((await m.atributo(`#nav [data-view=${v}]`, 'class')).includes('on'), 'la pestaña no queda marcada');
      }
      await abre(m, p);
      cierto(await m.hay('#v-mods.on'), 'no se acuerda de la pestaña');
    } },
  { donde: 'Barra de arriba', boton: 'Números de las pestañas', debe: 'dicen cuántas cuentas y juegos hay, y bajan al ocultar una cuenta',
    async prueba(m) {
      igual([await m.texto('#cnt-accounts'), await m.texto('#cnt-games')], ['4', '9'], 'números');
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Ocultar'));
      await m.hasta(async () => await m.texto('#cnt-accounts') === '3', 'no baja');
    } },
  { donde: 'Barra de arriba', boton: 'Steam · cuenta abierta', debe: 'lleva a Cuentas y elige la que está dentro',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito')); await irJuegos(m);
      await m.pulsa('#pill-steam');
      cierto(await m.hay('#v-accounts.on'), 'no va a Cuentas');
      cierto(await m.hay(cuenta('nightowl_99') + '.sel'), 'no elige la cuenta abierta');
      igual(await m.texto('#acc-detail h2'), 'NightOwl', 'ficha');
    } },
  { donde: 'Barra de arriba', boton: 'Steam cerrado', debe: 'abre Steam al pulsarlo',
    async prueba(m) {
      await emite(m, 'steam', cerrado);
      igual(await m.texto('#pill-steam'), 'Steam cerrado');
      await m.pulsa('#pill-steam'); cierto(await m.llamo('go.OpenSteam'), 'no abre Steam');
    } },
  { donde: 'Barra de arriba', boton: 'Steam · otra cuenta · Añadirla', debe: 'si Steam está abierto con una que no tienes, ofrece guardarla',
    async prueba(m) {
      await m.js(`window.__falso.Accounts = async (r) => (await r()).map((a) => ({ ...a, active: false }))`);
      await emite(m, 'accounts', null); await emite(m, 'steam', { ...cerrado, running: true, activeId: '76561198000000099' });
      await m.hasta(async () => /otra cuenta/.test(await m.texto('#pills')), 'no sale');
      await m.pulsa('#pill-steam'); await m.hasta(() => abierta(m, '#m-add'), 'no abre la ventana de añadir'); cierto(/que no tienes en la lista/.test(await m.texto('#m-add')), 'no explica por qué');
    } },
  { donde: 'Barra de arriba', boton: 'Jugando a…', debe: 'sale el juego abierto', en: G({ url: '?abierto' }),
    async prueba(m) { cierto(/RimWorld/.test(await m.texto('#pills .play')), 'no sale RimWorld'); } },
  { donde: 'Barra de arriba', boton: 'Abrir Steam', debe: 'abre Steam', async prueba(m) { await m.pulsa('#wb-steam'); cierto(await m.llamo('go.OpenSteam'), 'no lo abre'); } },
  { donde: 'Barra de arriba', boton: 'Minimizar, maximizar y cerrar', debe: 'cada uno hace lo suyo en la ventana',
    async prueba(m) {
      await m.pulsa('#wb-min'); await m.pulsa('#wb-max'); await m.pulsa('#wb-close');
      igual((await m.llamadas()).filter((x) => x.startsWith('ventana.')), ['ventana.WindowMinimise', 'ventana.WindowToggleMaximise', 'ventana.Quit']);
    } },
  { donde: 'Barra de arriba', boton: 'Doble clic en la barra', debe: 'maximiza, y encima de un botón no',
    async prueba(m) {
      await m.doble('.titlebar .brand'); cierto(await m.llamo('ventana.WindowToggleMaximise'), 'no maximiza');
      await m.olvida(); await m.doble('#nav [data-view=games]'); cierto(!(await m.llamo('ventana.WindowToggleMaximise')), 'maximiza al pulsar dos veces una pestaña');
    } },
];

const cuentasCasos = [
  { donde: 'Cuentas', boton: 'Buscar cuentas', debe: 'busca por usuario, apodo, notas y etiqueta, sin mirar tildes ni mayúsculas',
    async prueba(m) {
      for (const [q, sale] of [['SMURF', ['smurfito']], ['lópez', ['familia_lopez']], ['intercambios', ['tradebot_eu']], ['hermano', ['familia_lopez']], ['cs2 prime', ['nightowl_99']], ['trade', ['tradebot_eu']]]) {
        await busca(m, q); await espera(100);
        igual(await cuentas(m), sale, `«${q}»`);
      }
    } },
  { donde: 'Cuentas', boton: 'Buscar algo que no existe', debe: 'lo dice, y al borrar vuelven todas',
    async prueba(m) {
      await busca(m, 'zzz 🎮 ñ <b>'); await espera(100);
      cierto(/Ninguna cuenta coincide/.test(await m.texto('#acc-grid')), 'no lo dice');
      await m.pulsa('[data-clear=acc-q]'); await espera(100);
      igual(await cuentas(m), TODAS); igual(await m.valor('#acc-q'), '');
      await busca(m, 'smurf'); await espera(100); await m.tecla('Escape');
      igual([await cuentas(m), await m.valor('#acc-q')], [TODAS, ''], 'con Esc');
    } },
  { donde: 'Cuentas', boton: 'Todas · Con sesión · Sin sesión', debe: 'filtra de verdad, los números cuadran y al volver a abrir salen todas',
    async prueba(m, p) {
      const v = async (f) => { await toca(m, `#acc-filter [data-v=${f}]`); return cuentas(m); };
      igual((await v('token')).sort(), ['nightowl_99', 'smurfito'], 'con sesión');
      igual((await v('ask')).sort(), ['familia_lopez', 'tradebot_eu'], 'sin sesión');
      igual(await lista(m, '#acc-filter button'), ['Todas 4', 'Con sesión 2', 'Sin sesión 2'], 'números');
      await abre(m, p); igual(await cuentas(m), TODAS, 'al volver'); await ver(m, '#acc-filter'); await v('ask');
      await m.pulsa('#acc-clear'); igual(await cuentas(m), TODAS, 'con «Quitar filtros»');
    } },
  { donde: 'Cuentas', boton: 'Buscar y ordenar', debe: 'con pocas cuentas el buscador y los filtros solo salen al pedirlos', en: G({ plegado: true }),
    async prueba(m) {
      cierto(!(await m.hay('#acc-q')) && !(await m.hay('#acc-filter')), 'salen sin pedirlos'); await m.pulsa('#acc-more'); await m.hasta('document.activeElement.id === "acc-q"', 'no lleva al buscador');
      cierto(await m.hay('#acc-filter') && await m.hay('#acc-sort'), 'no sale el panel'); await m.pulsa('#acc-more'); cierto(!(await m.hay('#acc-filter')), 'no se vuelve a guardar');
    } },
  { donde: 'Cuentas', boton: 'Buscador y filtros con muchas cuentas', debe: 'con más de ocho el buscador está siempre a la vista', en: G({ url: '?grande' }),
    async prueba(m) { cierto((await cuentas(m)).length >= 8, 'faltan cuentas'); await m.js(`window.__falso.Accounts = async (r) => { const l = await r(); return [...l, ...l.slice(1, 4).map((a, i) => ({ ...a, key: 'otra_' + i, name: 'otra_' + i, active: false }))]; }`); await emite(m, 'accounts', null); await m.hasta(() => m.hay('#acc-q'), 'no sale el buscador'); igual(await m.texto('#acc-more-t'), 'Filtros'); } },
  { donde: 'Cuentas', boton: 'Etiqueta (desplegable)', debe: 'deja solo las que la tienen',
    async prueba(m) {
      igual(await m.js(`[...document.querySelector('#acc-tag').options].map((o) => o.value)`), ['', 'cs2', 'familia', 'principal', 'smurf', 'trade']);
      await pon(m, '#acc-tag', 'cs2'); igual(await cuentas(m), ['smurfito']);
      await pon(m, '#acc-tag', ''); igual(await cuentas(m), TODAS);
    } },
  { donde: 'Cuentas', boton: 'Orden (desplegable)', debe: 'recientes, por nombre y más horas ordenan bien y se guarda',
    async prueba(m, p) {
      await pon(m, '#acc-sort', 'name'); igual(await cuentas(m), ['nightowl_99', 'tradebot_eu', 'familia_lopez', 'smurfito'], 'nombre (la fijada, primero)');
      await pon(m, '#acc-sort', 'hours'); igual(await cuentas(m), ['nightowl_99', 'smurfito', 'familia_lopez', 'tradebot_eu'], 'horas');
      await abre(m, p); igual(await m.valor('#acc-sort'), 'hours', 'al volver');
    } },
  { donde: 'Cuentas', boton: 'Arrastrar una tarjeta', debe: 'deja las cuentas en ese orden, se guarda y se puede deshacer',
    async prueba(m, p) {
      await m.arrastra(cuenta('tradebot_eu', '.acc-user'), cuenta('nightowl_99', '.acc-user'), { dx: -60 });
      await m.hasta(async () => (await cuentas(m))[0] === 'tradebot_eu', 'no se mueve'); igual((await args(m, 'SetAccountOrder')).pop()[0][0], 'tradebot_eu', 'lo que se guarda'); igual(await m.valor('#acc-sort'), 'mine', 'orden');
      await aviso(m, /en el orden que tú pongas/); await boton(m, 'Deshacer'); await m.hasta(async () => (await cuentas(m))[0] === 'nightowl_99', 'no se deshace');
    } },
  { donde: 'Menú de una cuenta', boton: 'Mover…', debe: 'mueve la cuenta sin arrastrar, y Ctrl+Z lo deshace',
    async prueba(m) {
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Mover…')); await m.hasta(() => m.hay(op('Mover después')), 'no salen las opciones'); await m.pulsa(op('Mover después'));
      await m.hasta(async () => (await cuentas(m))[2] === 'smurfito', 'no se mueve'); await m.derecho(cuenta('smurfito')); await m.pulsa(op('Mover…')); await m.pulsa(op('Poner la primera')); await m.hasta(async () => (await cuentas(m))[0] === 'smurfito', 'no va la primera');
    } },
  { donde: 'Menú de una cuenta', boton: 'Crear acceso directo', debe: 'lo crea solo al pedirlo y dice dónde está',
    async prueba(m) { igual(await args(m, 'AccountShortcut'), []); await m.derecho(cuenta('smurfito')); await m.pulsa(op('Crear acceso directo')); await aviso(m, /está en tu escritorio/); igual(await args(m, 'AccountShortcut'), [['smurfito']]); } },
  { donde: 'Cuentas', boton: 'Tarjeta de una cuenta', debe: 'la elige, enseña su ficha y sigue elegida al volver',
    async prueba(m, p) {
      await m.pulsa(cuenta('smurfito', '.acc-name'));
      igual(await m.texto('#acc-detail h2'), 'Smurf CS'); cierto(/En Steam: Smurfito/.test(await m.texto('#acc-detail')), 'no dice su nombre en Steam');
      igual(await m.cuantos('.acc.sel'), 1, 'elegidas');
      await abre(m, p); igual(await m.texto('#acc-detail h2'), 'Smurf CS', 'al volver');
    } },
  { donde: 'Cuentas', boton: 'Entrar', debe: 'pregunta, y al cancelar no toca Steam',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito', '[data-act=switch]'));
      igual(await m.texto('#mc-title'), '¿Cambiar a Smurf CS?'); cierto(/Steam se cerrará un momento/.test(await m.texto('#mc-text')), 'no avisa');
      await m.pulsa('#m-confirm .modal-foot [data-close]'); cierto(!(await abierta(m, '#m-confirm')), 'no se cierra');
      igual(await args(m, 'SwitchTo'), [], 'cambia igualmente');
    } },
  { donde: 'Cuentas', boton: 'Entrar › Cambiar de cuenta', debe: 'enseña los pasos y al acabar esa cuenta es la que está en uso',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-go');
      cierto(await abierta(m, '#switch'), 'no sale la pantalla de cambio');
      igual(await args(m, 'SwitchTo'), [[{ name: 'smurfito', offline: false, appid: 0 }]]);
      await m.hasta('document.querySelector("#sw-steps li[data-step=open]").className === "doing"', 'los pasos no avanzan');
      await m.hasta('document.querySelector("#sw-title").innerText === "Dentro como Smurf CS"', 'no dice que ha entrado', 6000);
      await m.hasta(async () => !(await abierta(m, '#switch')), 'no se quita', 4000);
      await m.hasta(() => m.hay(cuenta('smurfito') + '.active'), 'no queda en uso');
    } },
  { donde: 'Cuentas', boton: 'Entrar › No volver a preguntar', debe: 'lo guarda en Ajustes y la próxima vez no pregunta',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => ({ canceled: true })`);
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-check-row'); await m.pulsa('#mc-go');
      await m.hasta(async () => (await args(m, 'SaveSettings')).length === 1, 'no lo guarda');
      igual((await args(m, 'SaveSettings'))[0][0].confirmSwitch, false);
      await espera(200); await m.pulsa(cuenta('smurfito', '[data-act=switch]'));
      igual((await args(m, 'SwitchTo')).length, 2, 'vuelve a preguntar');
    } },
  { donde: 'Cuentas', boton: 'Entrar en una sin sesión', debe: 'avisa de que pedirá la contraseña y ayuda a copiarla',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => { for (const s of ['close', 'prepare', 'open', 'login', 'password']) window.__mockHandlers.switch.forEach((f) => f({ step: s })); return new Promise(() => {}); }`);
      await m.pulsa(cuenta('familia_lopez', '[data-act=switch]'));
      cierto(/no tiene la sesión guardada/.test(await m.texto('#mc-text')) && /No la tienes guardada en la bóveda/.test(await m.texto('#mc-text')), 'no lo avisa');
      await m.pulsa('#mc-go'); await m.hasta(() => m.hay('#sw-help'), 'no ayuda');
      await m.pulsa('#sw-help [data-sw-copy=name]'); igual(await args(m, 'CopyField'), [['familia_lopez', 'name']]);
      await m.hasta(async () => /Copiado/.test(await m.texto('#sw-help')), 'no dice que lo ha copiado');
    } },
  { donde: 'Cambio de cuenta', boton: 'Copiar contraseña', debe: 'con la bóveda cerrada pide la maestra y luego la copia',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => { window.__mockHandlers.switch.forEach((f) => f({ step: 'password' })); return new Promise(() => {}); }`);
      await m.pulsa(cuenta('tradebot_eu', '[data-act=switch]')); await m.pulsa('#mc-go'); await m.pulsa('#sw-help [data-sw-copy=password]');
      await m.hasta(() => abierta(m, '#m-vault'), 'no pide la maestra');
      await m.escribe('#mv-a', 'maestra123'); await m.tecla('Enter');
      await aviso(m, /Contraseña copiada · se borrará en 20 s/);
      igual(await args(m, 'CopyField'), [['tradebot_eu', 'password'], ['tradebot_eu', 'password']]);
    } },
  { donde: 'Cambio de cuenta', boton: 'Dejar de esperar', debe: 'deja de esperar a Steam y vuelve a la lista',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = () => new Promise((r) => { window.__fin = r; window.__mockHandlers.switch.forEach((f) => f({ step: 'login' })); }); window.__falso.CancelWait = async () => window.__fin({ canceled: true });`);
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-go'); await m.pulsa('#sw-stop');
      igual((await args(m, 'CancelWait')).length, 1); await aviso(m, /sigue entrando por su cuenta/);
      cierto(!(await abierta(m, '#switch')), 'la pantalla se queda');
    } },
  { donde: 'Cambio de cuenta', boton: 'Entendido', debe: 'si Steam entró con otra, lo dice y se puede cerrar',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => ({ ok: false, other: 'Lopez Family' })`);
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-go');
      await m.hasta(async () => /Steam ha entrado con Lopez Family/.test(await m.texto('#sw-title')), 'no lo dice');
      await m.pulsa('#sw-close'); cierto(!(await abierta(m, '#switch')), 'no se cierra');
    } },
  { donde: 'Cambio de cuenta', boton: 'Si falla: Probar otra vez · Cerrar', debe: 'dice por qué en la misma pantalla y deja volver a probar',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => { throw 'Steam no se ha cerrado a tiempo'; }`);
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-go');
      await m.hasta(async () => /Steam no se ha cerrado a tiempo/.test(await m.texto('#switch')), 'no dice por qué');
      await m.pulsa('#switch button:texto(Probar otra vez)'); await m.hasta(async () => (await args(m, 'SwitchTo')).length === 2, 'no lo vuelve a intentar');
      await m.hasta(() => m.hay('#sw-close'), 'no se puede cerrar'); await m.pulsa('#sw-close'); cierto(!(await abierta(m, '#switch')), 'no se cierra');
    } },
  { donde: 'Cambio de cuenta', boton: 'Steam se está actualizando', debe: 'lo dice, en vez de pedir la contraseña',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => { for (const s of ['open', 'login', 'updating']) window.__mockHandlers.switch.forEach((f) => f({ step: s })); return new Promise(() => {}); }`);
      await m.pulsa(cuenta('smurfito', '[data-act=switch]')); await m.pulsa('#mc-go'); await m.hasta(async () => /se está poniendo al día/.test(await m.texto('#sw-sub')), 'no lo dice'); cierto(!(await m.hay('#sw-help')), 'pide la contraseña'); cierto(await m.hay('#sw-stop'), 'no se puede dejar de esperar');
    } },
  { donde: 'Cuentas', boton: 'Entrar con un juego abierto', debe: 'avisa de que también se cerrará el juego', en: G({ url: '?abierto' }),
    async prueba(m) { await m.pulsa(cuenta('smurfito', '[data-act=switch]')); cierto(/También se cerrará RimWorld/.test(await m.texto('#mc-text')), 'no avisa'); } },
  { donde: 'Cuentas', boton: 'La primera vez, sin ninguna cuenta', debe: 'explica para qué sirve y deja un solo botón de añadir', en: G({ antes: 'window.__falso.Accounts = async () => [];' }),
    async prueba(m) { cierto(/Todavía no hay cuentas/.test(await m.texto('#acc-grid')), 'no lo dice'); cierto(/De una cuenta a otra con un clic/.test(await m.texto('#acc-detail')), 'no explica para qué sirve'); cierto(!(await m.hay('#acc-add')), 'hay dos botones para lo mismo'); await m.pulsa('#acc-grid [data-act=add]'); cierto(await abierta(m, '#m-add'), 'no se abre'); } },
  { donde: 'Juegos', boton: 'La primera vez, sin ningún juego', debe: 'no pide elegir uno: dice qué saldrá ahí', en: G({ antes: 'window.__falso.Games = async (r, ...a) => ({ ...(await r(...a)), games: [] });' }),
    async prueba(m) { await m.pulsa('#nav [data-view=games]'); await m.hasta(async () => /No hay juegos todavía/.test(await m.texto('#game-grid')), 'no lo dice'); const t = await m.texto('#game-detail'); cierto(/Cada juego, con su cuenta/.test(t) && !/Elige un juego/.test(t), t); } },
  { donde: 'Cuentas', boton: 'Entrar con Steam bajando un juego', debe: 'avisa de que se parará y con qué cuenta seguirá, aunque no se pregunte nunca', en: G({ url: '?bajando' }),
    async prueba(m) {
      await m.doble(cuenta('smurfito', '[data-act=switch]')); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); cierto(/Steam está bajando Baldur's Gate 3\. Se parará ahora y seguirá por donde iba cuando vuelvas a entrar con NightOwl/.test(await m.texto('#mc-text')), 'no avisa: ' + await m.texto('#mc-text'));
      await m.tecla('Escape'); await m.js(`window.__falso.SwitchTo = async () => ({ canceled: true })`); await emite(m, 'launch', { account: 'smurfito', appid: 0 }); await m.hasta(() => abierta(m, '#m-confirm'), 'desde un acceso directo no pregunta'); igual(await args(m, 'SwitchTo'), [], 'cambia sin permiso');
      await m.pulsa('#mc-go'); await m.hasta(async () => (await args(m, 'SwitchTo')).length === 1, 'al decir que sí no cambia');
    } },
  { donde: 'Cuentas', boton: 'Doble clic en una tarjeta', debe: 'propone entrar, y en la que ya está dentro no hace nada',
    async prueba(m) {
      await m.doble(cuenta('nightowl_99', '.acc-name')); cierto(!(await abierta(m, '#m-confirm')), 'pregunta por la que ya está dentro');
      await m.doble(cuenta('familia_lopez', '.acc-name')); igual(await m.texto('#mc-title'), '¿Cambiar a Lopez Family?');
    } },
  { donde: 'Cuentas', boton: 'Doble clic en «Entrar»', debe: 'la pregunta se queda a la vista',
    async prueba(m) { await m.doble(cuenta('smurfito', '[data-act=switch]'), { espera: 250 }); cierto(await abierta(m, '#m-confirm'), 'la pregunta se ha cerrado sola'); } },
  { donde: 'Cuentas', boton: 'Clic derecho', debe: 'abre su menú con lo que toca a cada cuenta, y Esc lo cierra',
    async prueba(m) {
      await m.derecho(cuenta('smurfito'));
      igual(await lista(m, '#ctx button'), ['Entrar con esta cuenta', 'Entrar sin conexión', 'Crear acceso directo', 'Copiar usuario', 'Copiar contraseña', 'Datos de acceso…', 'Fijar arriba', 'Mover…', 'Abrir su perfil de Steam', 'Ocultar', 'Olvidar…']);
      await m.tecla('Escape'); cierto(!(await abierta(m, '#ctx')), 'Esc no lo cierra');
      await m.derecho(cuenta('nightowl_99')); cierto(await m.hay(op('Abrir Steam')) && !(await m.hay(op('Entrar con esta cuenta'))), 'la cuenta abierta ofrece entrar');
      await m.tecla('Escape'); await m.derecho(cuenta('tradebot_eu'));
      cierto(!(await m.hay(op('Abrir su perfil'))), 'sin SteamID no puede abrir su perfil');
      igual(await m.js(`[...document.querySelectorAll('#ctx button')].find((b) => /sin conexión/.test(b.innerText)).disabled`), true, 'sin conexión, apagado');
    } },
  { donde: 'Menú de una cuenta', boton: '⋮', debe: 'abre el mismo menú que el clic derecho y se cierra al pulsar fuera',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito', '[data-act=menu]')); igual(await m.cuantos('#ctx button'), 11);
      await m.pulsa('.titlebar .brand'); cierto(!(await abierta(m, '#ctx')), 'no se cierra');
      await m.pulsa('#acc-detail [data-act=menu]'); igual(await m.texto('#ctx .ch'), 'Smurf CS');
    } },
  { donde: 'Menú de una cuenta', boton: 'Entrar sin conexión', debe: 'lo pide y entra en ese modo',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => ({ canceled: true })`);
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Entrar sin conexión'));
      cierto(/en modo sin conexión/.test(await m.texto('#mc-text')), 'no lo dice'); igual(await m.texto('#mc-go'), 'Entrar sin conexión');
      await m.pulsa('#mc-go'); igual(await args(m, 'SwitchTo'), [[{ name: 'smurfito', offline: true, appid: 0 }]]);
    } },
  { donde: 'Menú de una cuenta', boton: 'Copiar usuario', debe: 'copia el usuario y lo dice',
    async prueba(m) { await m.derecho(cuenta('familia_lopez')); await m.pulsa(op('Copiar usuario')); igual(await args(m, 'CopyField'), [['familia_lopez', 'name']]); await aviso(m, /^Usuario copiado$/); } },
  { donde: 'Menú de una cuenta', boton: 'Copiar contraseña', debe: 'con la bóveda cerrada pide la maestra y después copia',
    async prueba(m) {
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Copiar contraseña'));
      await m.hasta(() => abierta(m, '#m-vault'), 'no la pide'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go');
      await aviso(m, /Contraseña copiada/); igual((await args(m, 'CopyField')).pop(), ['smurfito', 'password']);
    } },
  { donde: 'Menú de una cuenta', boton: 'Fijar arriba · Quitar de fijadas', debe: 'sube o baja en la lista y lo guarda',
    async prueba(m) {
      await m.derecho(cuenta('tradebot_eu')); await m.pulsa(op('Fijar arriba'));
      await m.hasta(async () => (await cuentas(m))[1] === 'tradebot_eu', 'no sube'); igual(await args(m, 'UpdateAccount'), [['tradebot_eu', { pinned: true }]]);
      cierto(await m.hay(cuenta('tradebot_eu', '.acc-name svg')), 'no sale la estrella');
      await m.derecho(cuenta('tradebot_eu')); await m.pulsa(op('Quitar de fijadas'));
      await m.hasta(async () => (await cuentas(m))[3] === 'tradebot_eu', 'no baja');
    } },
  { donde: 'Menú de una cuenta', boton: 'Abrir su perfil de Steam', debe: 'abre su página en el navegador',
    async prueba(m) { await m.derecho(cuenta('smurfito')); await m.pulsa(op('Abrir su perfil')); cierto(await m.llamo('window.open https://steamcommunity.com/profiles/76561198000000002'), 'no abre esa página'); } },
  { donde: 'Menú de una cuenta', boton: 'Ocultar › Volver a mostrar', debe: 'desaparece, sale en «Ocultas» y vuelve',
    async prueba(m) {
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Ocultar')); await aviso(m, /oculta\. La tienes en el filtro «Ocultas»/);
      igual(await cuentas(m), ['nightowl_99', 'familia_lopez', 'tradebot_eu']);
      await toca(m, '#acc-filter [data-v=hidden]'); igual(await cuentas(m), ['smurfito']);
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Volver a mostrar'));
      await m.hasta(async () => (await cuentas(m)).length === 4, 'no vuelve a «Todas» al quedarse sin ocultas');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Entrar con esta cuenta', debe: 'pregunta por la elegida', async prueba(m) { await m.pulsa(cuenta('smurfito')); await m.pulsa('#acc-detail [data-act=switch]'); igual(await m.texto('#mc-title'), '¿Cambiar a Smurf CS?'); } },
  { donde: 'Ficha de la cuenta', boton: '⋮ › Entrar sin conexión', debe: 'solo se puede con la sesión guardada',
    async prueba(m) {
      await m.pulsa(cuenta('familia_lopez')); await m.pulsa('#acc-detail [data-act=menu]'); igual(await m.js(`[...document.querySelectorAll('#ctx button')].find((b) => /sin conexión/.test(b.innerText)).disabled`), true); await m.tecla('Escape');
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#acc-detail [data-act=menu]'); await m.pulsa(op('Entrar sin conexión')); igual(await m.texto('#mc-go'), 'Entrar sin conexión');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Contraseña y acceso · Apodo, etiquetas y notas', debe: 'van plegados, se abren con un clic y se acuerda', en: G({ plegado: true }),
    async prueba(m, p) {
      cierto(await m.hay('#d-games .gitem') && !(await m.hay('#d-access .frow')) && !(await m.hay('#d-alias')), 'no van plegados'); await m.pulsa('#acc-detail [data-fold=ficha] summary'); cierto(await m.hay('#d-alias'), 'no se abre');
      await abre(m, p); cierto(await m.hay('#d-alias') && !(await m.hay('#d-access .frow')), 'no se acuerda'); await m.pulsa('#acc-detail [data-fold=ficha] summary'); cierto(!(await m.hay('#d-alias')), 'no se cierra');
      await m.pulsa(cuenta('familia_lopez')); cierto(await m.hay('#d-access .frow'), 'en una que pide la contraseña, el acceso no sale abierto');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Abrir Steam', debe: 'abre Steam si es la que está dentro', async prueba(m) { await m.pulsa(cuenta('nightowl_99')); await m.pulsa('#acc-detail [data-act=open-steam]'); cierto(await m.llamo('go.OpenSteam'), 'no lo abre'); } },
  { donde: 'Ficha de la cuenta', boton: 'Copiar el usuario', debe: 'lo copia y el botón enseña que ya está',
    async prueba(m) { await m.pulsa('#acc-detail .d-id [data-copy-field=name]'); await m.hasta(() => m.hay('#acc-detail [data-copy-field].done'), 'no lo enseña'); igual(await args(m, 'CopyField'), [['nightowl_99', 'name']]); } },
  { donde: 'Ficha de la cuenta', boton: 'Apodo', debe: 'se guarda con Intro o al salir, cambia la tarjeta y aguanta tildes y emojis',
    async prueba(m) {
      await m.escribe('#d-alias', '  Búho 🦉 nocturno '); await m.tecla('Enter');
      await m.hasta(async () => await m.texto(cuenta('nightowl_99', '.acc-name')) === 'Búho 🦉 nocturno', 'la tarjeta no cambia');
      igual(await args(m, 'UpdateAccount'), [['nightowl_99', { alias: 'Búho 🦉 nocturno' }]]);
      await m.escribe('#d-alias', ''); await m.pulsa('.titlebar .brand');
      await m.hasta(async () => await m.texto('#acc-detail h2') === 'NightOwl', 'al vaciarlo no vuelve su nombre');
      await m.escribe('#d-alias', 'x'.repeat(200)); igual((await m.valor('#d-alias')).length, 40, 'letras como mucho');
    } },
  { donde: 'Ficha de la cuenta', boton: '+ etiqueta', debe: 'la pone; repetida, con espacios o más de 8 no, y dice por qué',
    async prueba(m) {
      await m.escribe('#d-tag', '#torneos'); await m.tecla('Enter');
      await m.hasta(async () => (await lista(m, '#d-tags .chip')).includes('#torneos'), 'no la pone');
      igual((await args(m, 'UpdateAccount')).pop(), ['nightowl_99', { tags: ['principal', 'torneos'] }]);
      for (const [t, e] of [['TORNEOS', /Ya tiene/], ['dos palabras', /Sin espacios/]]) { await m.escribe('#d-tag', t); await m.tecla('Enter'); cierto(e.test(await m.texto('#d-tag-err')), `«${t}»: no dice por qué`); }
      for (const t of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) { await m.escribe('#d-tag', t); await m.tecla('Enter'); await m.hasta(async () => (await lista(m, '#d-tags .chip')).includes('#' + t), 'no pone ' + t); }
      await m.escribe('#d-tag', 'novena'); await m.tecla('Enter'); cierto(/Como mucho 8/.test(await m.texto('#d-tag-err')), 'deja poner nueve');
    } },
  { donde: 'Ficha de la cuenta', boton: 'X de una etiqueta', debe: 'la quita de la ficha, de la tarjeta y del desplegable',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#d-tags [data-untag=cs2]');
      await m.hasta(async () => !(await m.texto(cuenta('smurfito'))).includes('#cs2'), 'sigue en la tarjeta');
      igual(await args(m, 'UpdateAccount'), [['smurfito', { tags: ['smurf'] }]]);
      cierto(!(await m.js(`[...document.querySelector('#acc-tag').options].some((o) => o.value === 'cs2')`)), 'sigue en el desplegable');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Poner una etiqueta y pasar a las notas mientras se guarda', debe: 'el cursor se queda en las notas',
    async prueba(m, p) {
      await m.js(`window.__falso.UpdateAccount = async (r, ...a) => { await new Promise((s) => setTimeout(s, 700)); return r(...a); }`);
      await m.pulsa(cuenta('smurfito')); await m.escribe('#d-tag', 'nueva'); await m.tecla('Enter'); await m.pulsa('#d-notes');
      await m.hasta(async () => (await lista(m, '#d-tags .chip')).includes('#nueva'), 'no la pone'); await espera(100); await p.escribir('Hola'); await espera(60);
      igual([await m.valor('#d-tag'), /Hola/.test(await m.valor('#d-notes'))], ['', true], 'lo escrito');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Retroceso en «+ etiqueta» vacío', debe: 'quita la última etiqueta',
    async prueba(m) { await m.pulsa(cuenta('smurfito')); await m.pulsa('#d-tag'); await m.tecla('Backspace'); await m.hasta(async () => (await args(m, 'UpdateAccount')).length === 1, 'nada'); igual((await args(m, 'UpdateAccount'))[0][1], { tags: ['smurf'] }); } },
  { donde: 'Ficha de la cuenta', boton: 'Retroceso mantenido al borrar lo escrito', debe: 'solo borra lo escrito, no las etiquetas',
    async prueba(m, p) {
      await m.pulsa(cuenta('smurfito')); await m.escribe('#d-tag', 'ab');
      for (let i = 0; i < 6; i++) { await p.pide('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, autoRepeat: i > 0 }); await espera(60); }
      await p.pide('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      igual(await lista(m, '#d-tags .chip'), ['#smurf', '#cs2'], 'etiquetas');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Notas', debe: 'se guardan al salir del campo y se encuentran al buscar',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito')); await m.escribe('#d-notes', 'Prestada a Íñigo\nhasta enero'); await m.pulsa('.titlebar .brand');
      await m.hasta(async () => (await args(m, 'UpdateAccount')).length === 1, 'no se guardan'); igual((await args(m, 'UpdateAccount'))[0], ['smurfito', { notes: 'Prestada a Íñigo\nhasta enero' }]);
      await busca(m, 'inigo'); await espera(100); igual(await cuentas(m), ['smurfito']);
    } },
  { donde: 'Ficha de la cuenta', boton: 'Notas a medio escribir, y Steam se abre, se cierra o entra', debe: 'se puede seguir escribiendo',
    async prueba(m, p) {
      await m.escribe('#d-notes', 'Uno'); await emite(m, 'accounts', null); await espera(600); await p.escribir(' y dos'); await espera(60);
      igual(await m.valor('#d-notes'), 'Uno y dos', 'notas');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Notas a medio escribir, y la bóveda se cierra sola', debe: 'se puede seguir escribiendo',
    async prueba(m, p) {
      await abreBoveda(m); await m.escribe('#d-notes', 'Uno'); await emite(m, 'vault', { exists: true, unlocked: false, lockMinutes: 5, locksIn: 0 }); await espera(200); await p.escribir(' y dos'); await espera(60);
      igual(await m.valor('#d-notes'), 'Uno y dos', 'notas');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Juego de la lista', debe: 'lleva a ese juego en Juegos, con esa cuenta puesta',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#d-games [data-game="730"]');
      cierto(await m.hay('#v-games.on'), 'no va a Juegos'); igual([await m.texto('#game-detail h2'), await m.valor('#game-acc')], ['Counter-Strike 2', 'smurfito']);
    } },
  { donde: 'Ficha de la cuenta', boton: 'Juego de la lista, con una búsqueda puesta en Juegos', debe: 'enseña el juego que se ha pulsado',
    async prueba(m) {
      await irJuegos(m); await m.escribe('#game-q', 'arma'); await espera(100); await m.pulsa('#nav [data-view=accounts]');
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#d-games [data-game="730"]'); igual(await m.texto('#game-detail h2'), 'Counter-Strike 2', 'juego');
    } },
  { donde: 'Ficha de la cuenta', boton: 'Jugar con esta cuenta', debe: 'pregunta si cambia de cuenta y abre el juego después',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => ({ canceled: true })`);
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#d-games [data-play="730"]'); igual(await m.texto('#mc-title'), '¿Jugar con Smurf CS?');
      await m.pulsa('#mc-go'); igual(await args(m, 'SwitchTo'), [[{ name: 'smurfito', offline: false, appid: 730 }]]);
    } },
  { donde: 'Ficha de la cuenta', boton: 'Ver sus N juegos', debe: 'los enseña todos', en: G({ antes: `window.__mas = Array.from({ length: 8 }, (_, i) => ({ appid: 9000 + i, name: 'Juego ' + i, type: 'game', installed: i % 2 === 0, size: 1e9, updated: 0, lastPlayed: 0, minutes: 0, players: [{ steamId: '${DUERMO}', minutes: 60, lastPlayed: 1.7e9 + i }], dir: 'C:\\\\J', running: false })); window.__falso.Games = async (r) => { const d = await r(); return { ...d, games: [...d.games, ...window.__mas] }; };` }),
    async prueba(m) {
      await m.pulsa(cuenta('nightowl_99')); igual(await m.cuantos('#d-games .gitem'), 6, 'en la ficha');
      const n = +/\d+/.exec(await m.texto('#d-games [data-act=all-games]'))[0]; await m.pulsa('#d-games [data-act=all-games]');
      igual([(await juegos(m)).length >= n, await m.valor('#game-acc')], [true, 'nightowl_99']);
    } },
  { donde: 'Ficha de la cuenta', boton: 'Ver sus N juegos, con «Instalados» puesto', debe: 'enseña los que dice el botón', en: G({ antes: `window.__falso.Games = async (r) => { const d = await r(); return { ...d, games: [...d.games, ...Array.from({ length: 8 }, (_, i) => ({ appid: 9000 + i, name: 'Juego ' + i, type: 'game', installed: false, size: 0, updated: 0, lastPlayed: 0, minutes: 0, players: [{ steamId: '${DUERMO}', minutes: 60, lastPlayed: 1.7e9 + i }], dir: '', running: false }))] }; };` }),
    async prueba(m) {
      await irJuegos(m); await m.pulsa('#game-filter [data-v=installed]'); await m.pulsa('#nav [data-view=accounts]'); await m.pulsa(cuenta('nightowl_99'));
      const n = +/\d+/.exec(await m.texto('#d-games [data-act=all-games]'))[0]; await m.pulsa('#d-games [data-act=all-games]');
      cierto((await juegos(m)).length >= n, `dice ${n} y salen ${(await juegos(m)).length}`);
    } },
  { donde: 'Ficha de la cuenta', boton: '⋮ › Abrir su perfil · Copiar SteamID', debe: 'abre su perfil y copia su número',
    async prueba(m) {
      await m.pulsa(cuenta('smurfito')); await m.pulsa('#acc-detail [data-act=menu]'); await m.pulsa(op('Abrir su perfil')); cierto(await m.llamo('window.open https://steamcommunity.com/profiles/76561198000000002'), 'no abre el perfil');
      await m.pulsa('#acc-detail [data-act=copy-id]'); igual(await args(m, 'CopyText'), [['76561198000000002']]); await aviso(m, /SteamID copiado/);
    } },
  { donde: 'Menú de una cuenta', boton: 'Ocultar › Deshacer', debe: 'la devuelve a la lista sin buscarla',
    async prueba(m) { await m.derecho(cuenta('smurfito')); await m.pulsa(op('Ocultar')); await m.hasta(async () => (await cuentas(m)).length === 3, 'no se oculta'); await boton(m, 'Deshacer'); await m.hasta(async () => (await cuentas(m)).length === 4, 'no vuelve'); igual((await args(m, 'UpdateAccount')).pop(), ['smurfito', { hidden: false }]); } },
  { donde: 'Añadir cuenta', boton: 'Añadir, y pulsar enseguida en la contraseña', debe: 'el cursor se queda en la contraseña: no se escribe a la vista en el usuario',
    async prueba(m, p) { await alAbrir(m, '#m-add', '#ma-pass'); await m.pulsa('#acc-add'); await espera(200); await p.escribir('inventada'); await espera(60); igual([await m.valor('#ma-name'), await m.valor('#ma-pass')], ['', 'inventada'], 'lo escrito'); } },
  { donde: 'Añadir cuenta', boton: 'Añadir', debe: 'abre la ventana de añadir, vacía y con el cursor en el usuario',
    async prueba(m) {
      for (let i = 0; i < 2; i++) {
        await m.pulsa('#acc-add'); await m.hasta('document.activeElement.id === "ma-name"', 'el cursor no está en el usuario'); igual(await m.valor('#ma-name'), '');
        await m.escribe('#ma-name', 'algo'); await m.tecla('Escape'); await espera(80); if (await abierta(m, '#m-confirm')) await m.pulsa('#mc-go'); cierto(!(await abierta(m, '#m-add')), 'Esc no la cierra');
      }
    } },
  { donde: 'Añadir cuenta', boton: 'Usuario mal escrito', debe: 'no la guarda y dice qué pasa',
    async prueba(m) {
      await m.pulsa('#acc-add');
      for (const [t, e] of [['', /Escribe el usuario/], ['yo@correo.es', /no el correo/], ['dos palabras', /no lleva espacios/], ['ab', /al menos 3/], ['ñandú_1', /sin acentos/], ['x'.repeat(80), /como mucho 64/], ['SMURFITO', /Ya la tienes en la lista/]]) {
        await m.escribe('#ma-name', t); await m.pulsa('#ma-save'); cierto(e.test(await m.texto('#ma-form')), `«${t.slice(0, 12)}»: no lo explica`);
      }
      igual(await args(m, 'AddManualAccount'), []);
    } },
  { donde: 'Añadir cuenta', boton: 'Guardar', debe: 'aparece en la lista, elegida, con Intro o con el botón',
    async prueba(m) {
      await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.tecla('Enter'); await aviso(m, /nueva_cuenta guardada/);
      igual(await args(m, 'AddManualAccount'), [['nueva_cuenta']]); cierto(await m.hay(cuenta('nueva_cuenta') + '.sel'), 'no sale elegida'); cierto(!(await abierta(m, '#m-add')), 'no se cierra');
    } },
  { donde: 'Añadir cuenta', boton: 'Guardar con contraseña y la bóveda cerrada', debe: 'pide abrirla y guarda las dos cosas',
    async prueba(m) {
      await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.escribe('#ma-pass', 'c0ntra ñ'); await m.pulsa('#ma-save');
      await m.hasta(() => abierta(m, '#m-vault'), 'no pide la bóveda'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go');
      await aviso(m, /nueva_cuenta guardada/); igual(await args(m, 'VaultSet'), [['nueva_cuenta', { password: 'c0ntra ñ' }]]);
    } },
  { donde: 'Añadir cuenta', boton: 'Guardar con contraseña y cancelar la bóveda', debe: 'vuelve a lo que habías escrito o guarda la cuenta sin contraseña',
    async prueba(m) {
      await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.escribe('#ma-pass', 'clave'); await m.pulsa('#ma-save');
      await m.hasta(() => abierta(m, '#m-vault'), 'no pide la bóveda'); await m.pulsa('#m-vault .modal-foot [data-close]'); await espera(300);
      cierto((await abierta(m, '#m-add')) || (await cuentas(m)).includes('nueva_cuenta') || (await avisos(m)).length, 'no queda nada y no lo dice');
    } },
  { donde: 'Añadir cuenta', boton: 'Guardar con una búsqueda puesta', debe: 'se ve la cuenta que acabas de añadir',
    async prueba(m) {
      await busca(m, 'smurf'); await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.pulsa('#ma-save'); await aviso(m, /guardada/);
      cierto((await cuentas(m)).includes('nueva_cuenta'), 'no sale en la lista');
    } },
  { donde: 'Añadir cuenta', boton: 'Una que estaba oculta', debe: 'lo avisa y la devuelve a la lista',
    async prueba(m) {
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Ocultar')); await m.hasta(async () => (await cuentas(m)).length === 3, 'no se oculta');
      await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'smurfito'); await m.hasta(async () => /Estaba oculta/.test(await m.texto('#ma-form')), 'no avisa');
      await m.pulsa('#ma-save'); await aviso(m, /vuelve a la lista/); igual((await cuentas(m)).length, 4);
    } },
  { donde: 'Añadir cuenta', boton: 'Guardar y entrar', debe: 'la guarda y propone entrar con ella',
    async prueba(m) { await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.pulsa('#ma-go'); await m.hasta(async () => await m.texto('#mc-title') === '¿Cambiar a nueva_cuenta?', 'no lo propone'); } },
  { donde: 'Añadir cuenta', boton: 'Ojo de la contraseña', debe: 'la enseña y la vuelve a tapar',
    async prueba(m) {
      await m.pulsa('#acc-add'); await m.escribe('#ma-pass', 'x'); await m.pulsa('[data-eye=ma-pass]'); igual(await m.atributo('#ma-pass', 'type'), 'text');
      await m.pulsa('[data-eye=ma-pass]'); igual(await m.atributo('#ma-pass', 'type'), 'password');
    } },
  { donde: 'Añadir cuenta', boton: 'Pulsar fuera de la ventana con algo escrito', debe: 'no pierde lo escrito sin preguntar',
    async prueba(m, p) {
      await m.pulsa('#acc-add'); await m.escribe('#ma-name', 'nueva_cuenta'); await m.escribe('#ma-pass', 'clave larga'); await p.clic(15, 400); await espera(200);
      if (await abierta(m, '#m-add') || await abierta(m, '#m-confirm')) return;
      await m.pulsa('#acc-add'); igual(await m.valor('#ma-name'), 'nueva_cuenta', 'lo escrito');
    } },
  { donde: 'Olvidar cuenta', boton: 'Olvidar', debe: 'la quita de la lista y manda solo lo marcado',
    async prueba(m) {
      await m.pulsa(cuenta('familia_lopez')); await m.pulsa('#acc-detail [data-act=menu]'); await m.pulsa(op('Olvidar')); igual(await m.texto('#mf-title'), '¿Olvidar Lopez Family?');
      cierto(!(await m.hay('#mf-vault-row')), 'ofrece borrar unos datos que no hay'); igual(await m.valor('#mf-steam'), false, 'marcado de fábrica');
      await m.pulsa('#mf-steam-row'); cierto(/Steam se cerrará un momento/.test(await m.texto('#mf-note')), 'no avisa de que cierra Steam');
      await m.pulsa('#mf-go'); await aviso(m, /Steam ha olvidado Lopez Family/); igual(await args(m, 'ForgetAccount'), [['familia_lopez', { steam: true, vault: false }]]);
      cierto(!(await cuentas(m)).includes('familia_lopez'), 'sigue en la lista');
    } },
  { donde: 'Olvidar cuenta', boton: 'Cancelar', debe: 'no la olvida', async prueba(m) { await m.derecho(cuenta('smurfito')); await m.pulsa(op('Olvidar')); await m.pulsa('#m-forget .modal-foot [data-close]'); igual([await args(m, 'ForgetAccount'), (await cuentas(m)).length], [[], 4]); } },
  { donde: 'Olvidar cuenta', boton: 'Olvidar borrando también lo de la bóveda', debe: 'pide abrirla y sigue con lo que habías marcado',
    async prueba(m) {
      await m.derecho(cuenta('smurfito')); await m.pulsa(op('Olvidar')); await m.pulsa('#mf-steam-row'); igual([await m.valor('#mf-steam'), await m.valor('#mf-vault')], [true, false], 'borrar la contraseña no viene marcado'); await m.pulsa('#mf-vault-row');
      await m.pulsa('#mf-go'); await m.hasta(() => abierta(m, '#m-vault'), 'no pide la bóveda'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go');
      await m.hasta(async () => (await abierta(m, '#m-forget')) || (await args(m, 'ForgetAccount')).length, 'no sigue');
      if (!(await args(m, 'ForgetAccount')).length) igual([await m.valor('#mf-steam'), await m.valor('#mf-vault')], [true, true], 'casillas');
    } },
];

const boveda = [
  { donde: 'Bóveda', boton: 'Candado (cerrada)', debe: 'pide la maestra: mal o vacía no la abre y dice por qué; bien, la abre',
    async prueba(m) {
      await m.pulsa('#wb-vault'); igual(await m.texto('#mv-title'), 'Abrir la bóveda'); await m.hasta('document.activeElement.id === "mv-a"', 'el cursor no está en la contraseña');
      await m.pulsa('#mv-go'); cierto(/Escribe la contraseña/.test(await m.texto('#mv-err')), 'vacía: no lo dice');
      await m.escribe('#mv-a', 'mala'); await m.tecla('Enter'); await m.hasta(async () => /incorrecta/.test(await m.texto('#mv-err')), 'mal: no lo dice');
      await m.escribe('#mv-a', 'maestra123'); await m.tecla('Enter'); await aviso(m, /^Bóveda abierta$/);
      cierto((await m.atributo('#wb-vault', 'class')).includes('open'), 'el candado no cambia'); igual(await m.atributo('#wb-vault', 'title'), 'Bóveda abierta');
    } },
  { donde: 'Bóveda', boton: 'Cancelar · X · Esc · pulsar fuera', debe: 'las cuatro cierran la ventana sin abrir nada',
    async prueba(m, p) {
      for (const f of [() => m.pulsa('#m-vault .modal-foot [data-close]'), () => m.pulsa('#m-vault .modal-head [data-close]'), () => m.tecla('Escape'), () => p.clic(15, 400)]) {
        await m.pulsa('#wb-vault'); cierto(await abierta(m, '#m-vault'), 'no se abre'); await f(); await espera(60); cierto(!(await abierta(m, '#m-vault')), 'no se cierra');
      }
      igual(await args(m, 'VaultUnlock'), []);
    } },
  { donde: 'Bóveda', boton: 'Ojo de la maestra', debe: 'la enseña y la tapa', async prueba(m) { await m.pulsa('#wb-vault'); await m.pulsa('[data-eye=mv-a]'); igual(await m.atributo('#mv-a', 'type'), 'text'); await m.pulsa('[data-eye=mv-a]'); igual(await m.atributo('#mv-a', 'type'), 'password'); } },
  { donde: 'Bóveda', boton: 'Candado (abierta)', debe: 'abre su menú, con la cuenta atrás, y con otro clic, fuera o Esc se cierra',
    async prueba(m) {
      await abreBoveda(m); await m.pulsa('#wb-vault'); cierto(await m.hay('#vault-pop'), 'no sale el menú');
      await m.hasta(async () => /4:5\d/.test(await m.texto('#vault-pop')), 'la cuenta atrás no corre');
      await m.pulsa('#wb-vault'); cierto(!(await m.hay('#vault-pop')), 'otro clic no lo cierra');
      await m.pulsa('#wb-vault'); await m.tecla('Escape'); cierto(!(await m.hay('#vault-pop')), 'Esc no lo cierra');
      await m.pulsa('#wb-vault'); await m.pulsa('.titlebar .brand'); cierto(!(await m.hay('#vault-pop')), 'pulsar fuera no lo cierra');
    } },
  { donde: 'Bóveda', boton: 'Cerrar ahora', debe: 'la cierra y tapa la contraseña de la ficha',
    async prueba(m) {
      await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale la contraseña'); await m.pulsa('#d-access [data-reveal=password]'); cierto((await m.texto('#d-access')).includes('correct-horse-battery'), 'no la enseña');
      await m.pulsa('#wb-vault'); await m.pulsa('#vault-pop [data-v=lock]'); await aviso(m, /^Bóveda cerrada$/);
      cierto(!(await m.js('document.body.innerText.includes("correct-horse-battery")')), 'la contraseña sigue a la vista'); cierto(await m.hay('#d-access [data-act=vault-unlock]'), 'no ofrece abrirla');
      await abreBoveda(m); await espera(150); cierto(!(await m.texto('#d-access')).includes('correct-horse-battery'), 'al abrirla otra vez sale destapada');
    } },
  { donde: 'Bóveda', boton: 'Cambiar la contraseña maestra', debe: 'comprueba lo que se escribe y la cambia',
    async prueba(m) {
      await abreBoveda(m); await m.pulsa('#wb-vault'); await m.pulsa('#vault-pop [data-v=change]');
      const pon = async (o, a, b) => { for (const [s, v] of [['#mv-o', o], ['#mv-a', a], ['#mv-b', b]]) await m.escribe(s, v); await m.pulsa('#mv-go'); await espera(60); return m.texto('#mv-err'); };
      cierto(/al menos 12/.test(await pon('maestra123', 'corta', 'corta')), 'corta'); cierto(/no coinciden/.test(await pon('maestra123', 'una frase larga', 'otra frase larga')), 'distintas');
      cierto(/actual/.test(await pon('', 'una frase larga', 'una frase larga')), 'sin la actual'); cierto(/igual que la actual/.test(await pon('una frase larga', 'una frase larga', 'una frase larga')), 'la misma');
      igual(await args(m, 'VaultChangeMaster'), []); await pon('maestra123', 'una frase larga', 'una frase larga');
      igual(await args(m, 'VaultChangeMaster'), [['maestra123', 'una frase larga']]); await aviso(m, /Contraseña maestra cambiada/);
    } },
  { donde: 'Bóveda', boton: 'Borrar la bóveda…', debe: 'avisa, pide la maestra y después ofrece crear otra',
    async prueba(m) {
      await abreBoveda(m); await m.pulsa('#wb-vault'); await m.pulsa('#vault-pop [data-v=destroy]'); cierto(/para siempre/.test(await m.texto('#mv-form')), 'no avisa');
      await m.pulsa('#mv-go'); igual(await args(m, 'VaultDestroy'), [], 'borra sin la maestra'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go'); await aviso(m, /^Bóveda borrada$/);
      igual(await m.atributo('#wb-vault', 'title'), 'Crear la bóveda de contraseñas'); cierto(await m.hay('#d-access [data-act=vault-create]'), 'la ficha no ofrece crearla');
    } },
  { donde: 'Bóveda', boton: 'Crear la bóveda', debe: 'exige 12 letras repetidas bien, mide lo fuerte que es y al crearla queda abierta', en: G({ antes: `window.__falso.Init = async (r) => ({ ...(await r()), vault: { exists: false, unlocked: false } }); window.__v = 0; window.__falso.VaultState = async (r) => window.__v ? r() : { exists: false, unlocked: false }; window.__falso.VaultCreate = async (r, a) => { window.__v = 1; return r(a); };` }),
    async prueba(m) {
      await m.pulsa('#wb-vault'); igual(await m.texto('#mv-title'), 'Crear la bóveda');
      await m.escribe('#mv-a', 'corta'); cierto(/Muy corta · faltan 7/.test(await m.texto('#mv-strt')), 'no dice que es corta'); await m.pulsa('#mv-go'); cierto(/al menos 12/.test(await m.texto('#mv-err')), 'la acepta corta');
      await m.escribe('#mv-a', ' con espacio delante'); await m.escribe('#mv-b', ' con espacio delante'); await m.pulsa('#mv-go'); cierto(/empezar ni acabar con un espacio/.test(await m.texto('#mv-err')), 'acepta el espacio');
      await m.escribe('#mv-a', 'Una frase muy larga 2026!'); cierto(/Muy buena/.test(await m.texto('#mv-strt')), 'no la mide'); await m.escribe('#mv-b', 'Una frase muy larga 2026!'); await m.pulsa('#mv-go');
      await aviso(m, /^Bóveda creada$/); cierto((await m.atributo('#wb-vault', 'class')).includes('open'), 'no queda abierta');
    } },
  { donde: 'Bóveda', boton: 'Recuperar (dañada)', debe: 'desde el candado recupera la copia con la maestra', en: G({ url: '?danada' }),
    async prueba(m) {
      await m.pulsa('#wb-vault'); igual(await m.texto('#mv-title'), 'Recuperar la bóveda'); await m.escribe('#mv-a', 'mala'); await m.pulsa('#mv-go'); await m.hasta(async () => /incorrecta/.test(await m.texto('#mv-err')), 'no dice que está mal');
      await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go'); await aviso(m, /^Bóveda recuperada$/);
    } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Recuperar la copia', debe: 'abre la ventana para recuperar la bóveda', en: G({ url: '?danada' }),
    async prueba(m) { await m.pulsa('#d-access [data-act=vault-rescue]'); await espera(200); cierto(await abierta(m, '#m-vault'), 'no pasa nada'); } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Abrir bóveda', debe: 'la abre y salen los datos de esa cuenta',
    async prueba(m) {
      await m.pulsa('#d-access [data-act=vault-unlock]'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go');
      await m.hasta(async () => /night@example.com/.test(await m.texto('#d-access')), 'no sale el correo'); cierto(!/correct-horse|R12345/.test(await m.texto('#d-access')), 'enseña lo secreto sin pedirlo');
    } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Ojo de la contraseña', debe: 'la enseña, la tapa y cuenta como usar la bóveda',
    async prueba(m) {
      await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale'); await m.pulsa('#d-access [data-reveal=password]');
      cierto((await m.texto('#d-access')).includes('correct-horse-battery'), 'no la enseña'); cierto(await m.llamo('go.VaultTouch'), 'no alarga el tiempo');
      await m.pulsa('#d-access [data-reveal=password]'); cierto(!(await m.texto('#d-access')).includes('correct-horse-battery'), 'no la tapa');
      await m.pulsa('#d-access [data-reveal=recovery]'); cierto((await m.texto('#d-access')).includes('R12345'), 'no enseña el código');
    } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Contraseña a la vista al cambiar de cuenta', debe: 'al volver a la cuenta está tapada otra vez',
    async prueba(m) {
      await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale'); await m.pulsa('#d-access [data-reveal=password]');
      await m.pulsa(cuenta('smurfito')); await m.pulsa(cuenta('nightowl_99')); await espera(200); cierto(!(await m.texto('#d-access')).includes('correct-horse-battery'), 'sigue a la vista');
    } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Copiar contraseña, correo y código', debe: 'copia cada uno y dice cuándo se borra',
    async prueba(m) {
      await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-copy-field=password]'), 'no salen');
      for (const f of ['password', 'email', 'recovery']) await m.pulsa(`#d-access [data-copy-field=${f}]`);
      igual(await args(m, 'CopyField'), [['nightowl_99', 'password'], ['nightowl_99', 'email'], ['nightowl_99', 'recovery']]); await aviso(m, /Código de recuperación copiado · se borrará en 20 s/);
      await emite(m, 'clipCleared', null); await aviso(m, /^Portapapeles borrado$/);
    } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Añadir · Editar datos de acceso', debe: 'abre la ventana vacía o con lo que había',
    async prueba(m) {
      await abreBoveda(m); await m.pulsa(cuenta('familia_lopez')); await m.hasta(() => m.hay('#d-access [data-act=secret]'), 'no sale «Añadir»'); await m.pulsa('#d-access [data-act=secret]');
      await m.hasta(() => abierta(m, '#m-secret'), 'no se abre'); igual([await m.texto('#ms-title'), await m.valor('#ms-pass'), await m.hay('#ms-clear')], ['Datos de acceso de Lopez Family', '', false]);
      await m.tecla('Escape'); await m.pulsa(cuenta('nightowl_99')); await m.hasta(() => m.hay('#d-access .sec-foot [data-act=secret]'), 'no sale «Editar»'); await m.pulsa('#d-access .sec-foot [data-act=secret]');
      await m.hasta(() => abierta(m, '#m-secret'), 'no se abre'); igual([await m.valor('#ms-pass'), await m.valor('#ms-email'), await m.valor('#ms-rec')], ['correct-horse-battery', 'night@example.com', 'R12345']);
    } },
  ...[
    ['Guardar', 'manda todos los campos y salen en la ficha', undefined, async (m) => {
      await m.escribe('#ms-pass', 'nueva ñ €'); await m.escribe('#ms-email', 'a@b.es'); await m.escribe('#ms-epass', 'otra'); await m.escribe('#ms-rec', 'r54321'); await m.escribe('#ms-notes', 'línea 1\nlínea 2 😀'); await m.pulsa('#m-secret .modal-foot [type=submit]');
      await aviso(m, /Guardado en la bóveda/); igual(await args(m, 'VaultSet'), [['nightowl_99', { password: 'nueva ñ €', email: 'a@b.es', emailPassword: 'otra', recovery: 'R54321', notes: 'línea 1\nlínea 2 😀' }]]);
      await m.hasta(async () => /a@b\.es/.test(await m.texto('#d-access')), 'la ficha no cambia');
    }],
    ['Datos mal escritos', 'correo, código o contraseña de correo sin correo: no guarda y lo explica', undefined, async (m) => {
      for (const [c, v, e] of [['#ms-email', 'sin-arroba', /no parece válido/], ['#ms-rec', '12345', /una R y 5 números/]]) { const b = await m.valor(c); await m.escribe(c, v); await m.pulsa('#m-secret .modal-foot [type=submit]'); cierto(e.test(await m.texto('#ms-form')), `«${v}» no lo explica`); await m.escribe(c, b); }
      await m.escribe('#ms-email', ''); await m.escribe('#ms-epass', 'x'); await m.pulsa('#m-secret .modal-foot [type=submit]'); cierto(/Falta el correo/.test(await m.texto('#ms-form')), 'no dice que falta el correo'); igual(await args(m, 'VaultSet'), []);
    }],
    ['Cerrar con cambios', 'pregunta antes de descartarlos', undefined, async (m) => {
      await m.escribe('#ms-email', 'otro@b.es'); await m.tecla('Escape'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); await m.tecla('Escape'); await espera(80); cierto(await abierta(m, '#m-secret'), 'al decir que no, se cierra igual'); igual(await m.valor('#ms-email'), 'otro@b.es');
      await m.pulsa('#m-secret .modal-foot [data-close]'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); await m.pulsa('#mc-go'); await espera(80); cierto(!(await abierta(m, '#m-secret')), 'no se cierra'); igual(await args(m, 'VaultSet'), []);
    }],
    ['Cerrar o guardar sin cambios', 'no pregunta ni vuelve a guardar', undefined, async (m) => { await m.pulsa('#m-secret .modal-foot [type=submit]'); await espera(100); cierto(!(await abierta(m, '#m-secret')) && !(await abierta(m, '#m-confirm')), 'pregunta'); igual(await args(m, 'VaultSet'), []); }],
    ['Borrar todo', 'pregunta y borra lo guardado', undefined, async (m) => { await m.pulsa('#ms-clear'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); await m.pulsa('#mc-go'); await aviso(m, /Datos de acceso borrados/); igual(await args(m, 'VaultSet'), [['nightowl_99', {}]]); }],
    ['Vaciar todos los campos y guardar', 'pregunta antes de dejarla sin datos', undefined, async (m) => { for (const c of ['#ms-pass', '#ms-email', '#ms-rec']) await m.escribe(c, ''); await m.pulsa('#m-secret .modal-foot [type=submit]'); await m.hasta(async () => /Dejarla sin datos/.test(await m.texto('#mc-title')), 'no pregunta'); igual(await args(m, 'VaultSet'), []); }],
    ['Guardar cuando la bóveda se ha cerrado sola', 'ofrece abrirla y guarda lo escrito', '', async (m) => {
      await m.escribe('#ms-email', 'nuevo@b.es'); await m.js(`window.__falso.VaultSet = async () => { throw 'La bóveda está cerrada'; }`); await emite(m, 'vault', { exists: true, unlocked: false, lockMinutes: 5, locksIn: 0 });
      await m.pulsa('#m-secret .modal-foot [type=submit]'); await espera(300); cierto(await abierta(m, '#m-vault'), 'no ofrece abrirla');
    }],
  ].map(([boton, debe, pendiente, f]) => ({ donde: 'Datos de acceso', boton, debe, ...(pendiente ? { pendiente } : {}), async prueba(m, p) {
    await abreBoveda(m); await m.derecho(cuenta('nightowl_99')); await m.pulsa(op('Datos de acceso')); await m.hasta(() => abierta(m, '#m-secret'), 'no se abre'); await espera(80); await f(m, p);
  } })),
  { donde: 'Bóveda', boton: 'Se cierra sola', debe: 'lo avisa y tapa los datos',
    async prueba(m) { await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale'); await emite(m, 'vault', { exists: true, unlocked: false, lockMinutes: 5, locksIn: 0 }); await aviso(m, /se ha cerrado sola/); cierto(await m.hay('#d-access [data-act=vault-unlock]'), 'la ficha sigue abierta'); } },
];

const SINJUEGOS = G({ url: '?primera', antes: `window.__falso.Games = () => new Promise((_, no) => setTimeout(() => no('No se puede leer libraryfolders.vdf'), 20));` });
const juegosCasos = [
  { donde: 'Juegos', boton: 'Buscar juegos', debe: 'busca por nombre, #etiqueta y número, y se borra con la X y con Esc',
    async prueba(m) {
      await irJuegos(m); const todos = await juegos(m); igual(todos.length, 9);
      for (const [q, sale] of [['rim', [294100]], ['#coop', [107410, 108600]], ['730', [730]], ['CYBÉR', [1091500]], ['con amigos', [730, 108600, 945360]]]) { await m.escribe('#game-q', q); await espera(100); igual((await juegos(m)).sort(), sale.sort(), `«${q}»`); }
      await m.escribe('#game-q', 'nada de nada'); await espera(100); cierto(/Ningún juego coincide/.test(await m.texto('#game-grid')), 'no lo dice');
      await m.pulsa('[data-clear=game-q]'); await espera(100); igual(await juegos(m), todos, 'con la X'); await m.escribe('#game-q', 'rim'); await espera(100); await m.tecla('Escape'); igual(await juegos(m), todos, 'con Esc');
    } },
  { donde: 'Juegos', boton: 'Buscar y pulsar Intro', debe: 'pasa a la lista con el primero marcado, y otro Intro lo abre',
    async prueba(m) {
      await irJuegos(m); await m.escribe('#game-q', 'rim'); await m.tecla('Enter'); igual(await juegos(m), [294100]); igual(await args(m, 'PlayGame'), [], 'lo abre sin querer'); cierto(await m.js('document.activeElement.id !== "game-q"'), 'sigue en el buscador');
      await m.hasta(async () => (await m.texto('#game-detail h2')) === 'RimWorld', 'no enseña su ficha'); await m.tecla('Enter'); await aviso(m, /Abriendo RimWorld/); igual(await args(m, 'PlayGame'), [[294100, '']]);
    } },
  { donde: 'Juegos', boton: 'Buscar con 600 juegos', debe: 'deja justo los que son, en su orden, y al no haber ninguno no se cuela nada', en: G({ url: '?grande' }),
    async prueba(m, p) {
      await irJuegos(m); await m.hasta('document.querySelectorAll("#game-grid .game").length === 600', 'no salen todos'); const todos = await m.js('[...document.querySelectorAll("#game-grid .game")].map((e) => e.dataset.appid)');
      await m.pulsa('#game-q'); await p.escribir('luna'); await m.hasta(async () => (await m.texto('#game-stat')) !== '600 juegos', 'no busca'); await espera(400); const salen = await m.js('[...document.querySelectorAll("#game-grid .gname")].map((e) => e.textContent)'); cierto(salen.length > 20 && salen.every((t) => /luna/i.test(t)), 'se cuela alguno que no es: ' + salen.filter((t) => !/luna/i.test(t)).slice(0, 3)); igual(salen.length + ' de 600', await m.texto('#game-stat'), 'el recuento');
      await m.js(`(() => { const i = document.querySelector('#game-q'); i.value = ''; i.dispatchEvent(new Event('input')); })()`); await espera(75); await m.js(`(() => { const i = document.querySelector('#game-q'); i.value = 'zzqx'; i.dispatchEvent(new Event('input')); })()`);
      await espera(900); igual(await m.cuantos('#game-grid .game'), 0, 'juegos colados'); cierto(/Ningún juego coincide/.test(await m.texto('#game-grid')), 'no lo dice');
      await m.pulsa('[data-clear=game-q]'); await m.hasta('document.querySelectorAll("#game-grid .game").length === 600', 'no vuelven todos'); igual(await m.js('[...document.querySelectorAll("#game-grid .game")].map((e) => e.dataset.appid)'), todos, 'el orden');
    } },
  { donde: 'Juegos', boton: 'Buscar con la lista bajada', debe: 'enseña los resultados desde el primero', en: G({ url: '?grande' }),
    async prueba(m, p) {
      await irJuegos(m); await m.hasta('document.querySelectorAll("#game-grid .game").length === 600', 'no salen todos'); await m.js('document.querySelector("#game-scroll").scrollTop = 9000; 0'); await espera(100);
      await m.pulsa('#game-q'); await p.escribir('luna'); await m.hasta(async () => (await m.texto('#game-stat')) !== '600 juegos', 'no busca'); await espera(300);
      cierto(await m.js('(() => { const a = document.querySelector("#game-grid .game").getBoundingClientRect(), b = document.querySelector("#game-scroll").getBoundingClientRect(); return a.top >= b.top - 2 && a.bottom <= b.bottom; })()'), 'el primero queda fuera de la vista');
    } },
  { donde: 'Juegos', boton: 'Flecha abajo apretada', debe: 'el elegido no se pierde de vista mientras baja', en: G({ url: '?grande' }),
    async prueba(m) {
      await irJuegos(m); await m.hasta('document.querySelectorAll("#game-grid .game").length === 600', 'no salen todos');
      const fuera = await m.js(`(async () => { let n = 0; const b = document.querySelector('#game-scroll'); for (let i = 0; i < 40; i++) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, repeat: i > 0 })); await new Promise((r) => setTimeout(r, 30)); const e = document.querySelector('#game-grid .game.sel').getBoundingClientRect(), c = b.getBoundingClientRect(); if (i > 1 && (e.top > c.bottom || e.bottom < c.top)) n++; } return [n, b.scrollTop > 3000]; })()`);
      igual(fuera, [0, true], 'veces fuera de la vista y si baja');
    } },
  { donde: 'Juegos', boton: 'Todos · Instalados', debe: 'deja solo los instalados y dice cuántos son; al volver a abrir salen todos',
    async prueba(m, p) { await irJuegos(m); igual(await m.texto('#game-stat'), '9 juegos', 'recuento de todos'); await m.pulsa('#game-filter [data-v=installed]'); igual((await juegos(m)).sort(), [294100, 730, 108600, 945360, 239820, 4900640].sort()); igual(await m.texto('#game-stat'), '6 de 9', 'recuento'); await abre(m, p); await m.hasta(async () => (await juegos(m)).length === 9, 'al volver sigue filtrado'); } },
  { donde: 'Juegos', boton: 'Cuenta (desplegable)', debe: 'deja los que tiene esa cuenta, y sus horas',
    async prueba(m) { await irJuegos(m); await pon(m, '#game-acc', 'smurfito'); igual((await juegos(m)).sort(), [730, 107410, 1304930].sort()); cierto(/70 h/.test(await m.texto(juego(730))), 'las horas no son las suyas'); await pon(m, '#game-acc', ''); cierto(/152 h/.test(await m.texto(juego(730))), 'las horas de todas'); } },
  { donde: 'Juegos', boton: 'Ver solo: etiquetas, colecciones y más jugados', debe: 'cada opción deja lo suyo, dice que hay un filtro puesto y «Quitar filtros» lo quita',
    async prueba(m) {
      await irJuegos(m);
      for (const [v, sale] of [['top', [107410, 294100, 730, 108600, 1091500, 945360, 4900640]], ['2w', [294100, 730]], ['mods', [294100, 108600]], ['t:coop', [107410, 108600]], ['c:Favoritos', [294100, 730]]]) { await pon(m, '#game-tag', v); igual((await juegos(m)).sort(), [...sale].sort(), v); }
      igual(await m.texto('#game-fcount'), '1', 'filtros puestos'); await m.pulsa('#game-clear'); igual((await juegos(m)).length, 9, 'sin filtros'); igual(await m.texto('#game-fcount'), '');
    } },
  { donde: 'Juegos', boton: 'Orden, al volver a abrir', debe: 'se acuerda del orden', async prueba(m, p) { await irJuegos(m); await pon(m, '#game-sort', 'name'); await abre(m, p); await m.hasta(async () => (await juegos(m))[0] === 945360, 'no se acuerda'); } },
  { donde: 'Juegos', boton: 'Orden (desplegable)', debe: 'los cinco órdenes funcionan',
    async prueba(m) {
      await irJuegos(m);
      for (const [v, sale] of [['recent', [294100, 730, 4900640]], ['name', [945360, 107410, 730]], ['hours', [107410, 294100, 730]], ['2w', [294100, 730, 4900640]], ['size', [730, 108600, 945360]]]) { await pon(m, '#game-sort', v); igual((await juegos(m)).slice(0, 3), sale, v); }
    } },
  { donde: 'Juegos', boton: 'Orden con «Más jugados» puesto', debe: 'ordena, o se ve que ahí no se puede',
    async prueba(m) { await irJuegos(m); await pon(m, '#game-tag', 'top'); const a = await juegos(m); await pon(m, '#game-sort', 'name'); cierto(await m.js('document.querySelector("#game-sort").disabled') || JSON.stringify(a) !== JSON.stringify(await juegos(m)), 'no hace nada'); } },
  { donde: 'Juegos', boton: 'Portada', debe: 'un clic enseña su ficha', async prueba(m) { await irJuegos(m); await m.pulsa(juego(108600, '.gname')); igual(await m.texto('#game-detail h2'), 'Project Zomboid'); cierto(/Necesita actualizarse/.test(await m.texto('#game-detail')), 'no dice que hay que actualizarlo'); igual(await m.cuantos('#game-grid .game.sel'), 1); } },
  { donde: 'Juegos', boton: 'Portada (doble clic)', debe: 'abre el juego una vez', async prueba(m) { await irJuegos(m); await m.doble(juego(294100, '.gname')); await aviso(m, /Abriendo RimWorld/); igual(await args(m, 'PlayGame'), [[294100, '']]); } },
  { donde: 'Juegos', boton: '▶ de la portada', debe: 'abre el juego', async prueba(m) { await irJuegos(m); await m.encima(juego(294100)); await m.pulsa(juego(294100, '.playb')); await aviso(m, /Abriendo RimWorld/); igual(await args(m, 'PlayGame'), [[294100, '']]); } },
  { donde: 'Juegos', boton: '▶ de la portada (doble clic)', debe: 'abre el juego una sola vez',
    async prueba(m) { await irJuegos(m); await m.encima(juego(294100)); await m.doble(juego(294100, '.playb')); await espera(150); igual((await args(m, 'PlayGame')).length, 1, 'veces'); } },
  { donde: 'Juegos', boton: 'Jugar a uno que hay que actualizar', debe: 'lo abre avisando de que Steam lo actualizará', async prueba(m) { await irJuegos(m); await m.doble(juego(108600, '.gname')); await aviso(m, /Steam lo actualizará antes de abrirlo/); igual(await args(m, 'PlayGame'), [[108600, '']]); } },
  { donde: 'Juegos', boton: 'Jugar a uno sin carpeta', debe: 'lo explica y propone verificar', async prueba(m) { await irJuegos(m); await m.doble(juego(239820, '.gname')); igual(await m.texto('#mc-title'), 'Falta la carpeta del juego'); await m.pulsa('#mc-go'); igual(await args(m, 'SteamURL'), [['steam://validate/239820']]); igual(await args(m, 'PlayGame'), []); } },
  { donde: 'Juegos', boton: 'Jugar con otro juego abierto', debe: 'pregunta; y si es el mismo, dice que ya está abierto', en: G({ url: '?abierto' }),
    async prueba(m) { await irJuegos(m); await emite(m, 'steam', { ...cerrado, running: true, activeId: DUERMO, runningApp: 294100 }); await m.js(`window.__mockHandlers.steam.forEach((f) => f({ found: true, running: true, activeId: '${DUERMO}', runningApp: 0 })); window.__mockHandlers.steam.forEach((f) => f({ found: true, running: true, activeId: '${DUERMO}', runningApp: 294100 }))`);
      await m.doble(juego(294100, '.gname')); await aviso(m, /ya está abierto/); await m.doble(juego(4900640, '.gname')); await m.hasta(async () => /Ya hay un juego abierto/.test(await m.texto('#mc-title')), 'no pregunta'); await m.pulsa('#m-confirm .modal-foot [data-close]'); igual(await args(m, 'PlayGame'), []); } },
  { donde: 'Juegos', boton: 'Jugar a uno de otra cuenta', debe: 'propone cambiar de cuenta, o jugar con la de ahora',
    async prueba(m) {
      await irJuegos(m); await m.doble(juego(945360, '.gname')); igual(await m.texto('#mc-title'), '¿Jugar con Lopez Family?'); igual(await m.texto('#mc-alt'), 'Jugar con NightOwl');
      await m.pulsa('#mc-alt'); await aviso(m, /Abriendo Among Us/); igual([await args(m, 'PlayGame'), await args(m, 'SwitchTo')], [[[945360, '']], []]);
    } },
  { donde: 'Juegos', boton: 'Jugar a uno sin instalar', debe: 'propone instalarlo; con la cuenta que lo tiene si es de otra',
    async prueba(m) {
      await irJuegos(m); await m.doble(juego(1091500, '.gname')); igual(await m.texto('#mc-title'), 'Cyberpunk 2077 no está instalado'); await m.pulsa('#mc-go'); igual(await args(m, 'SteamURL'), [['steam://install/1091500']]);
      await m.doble(juego(1304930, '.gname')); await m.hasta(async () => (await m.texto('#mc-title')) === '¿Jugar con Smurf CS?', 'no propone la cuenta que lo tiene'); cierto(/no está instalado/.test(await m.texto('#mc-text')), 'no dice que falta instalarlo');
    } },
  { donde: 'Juegos', boton: 'Clic derecho', debe: 'cada opción de su menú hace lo que dice',
    async prueba(m) {
      await irJuegos(m); const abreMenu = async (id) => { await m.derecho(juego(id)); await espera(60); };
      await abreMenu(730); igual(await lista(m, '#ctx button'), ['Jugar con otra cuenta…', 'Crear acceso directo', 'Ver en la biblioteca de Steam', 'Página de la tienda', 'Abrir la carpeta', 'Verificar archivos', 'Copiar la ruta', 'Copiar el número del juego (730)', 'Desinstalar…']);
      await m.pulsa(op('Ver en la biblioteca')); await abreMenu(730); await m.pulsa(op('Verificar')); igual(await args(m, 'SteamURL'), [['steam://nav/games/details/730'], ['steam://validate/730']]);
      await abreMenu(730); await m.pulsa(op('Página de la tienda')); cierto(await m.llamo('window.open https://store.steampowered.com/app/730'), 'no abre la tienda');
      await abreMenu(730); await m.pulsa(op('Abrir la carpeta')); igual(await args(m, 'OpenFolder'), [['D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive']]);
      await abreMenu(730); await m.pulsa(op('Copiar la ruta')); await abreMenu(730); await m.pulsa(op('Copiar el número')); igual((await args(m, 'CopyText')).pop(), ['730']);
      await abreMenu(730); await m.pulsa(op('Crear acceso directo')); await aviso(m, /está en tu escritorio/); igual(await args(m, 'GameShortcut'), [[730]]);
      await abreMenu(1091500); await m.pulsa(op('Instalar')); igual(await m.texto('#mc-title'), 'Cyberpunk 2077 no está instalado');
    } },
  { donde: 'Ficha del juego', boton: 'Jugar', debe: 'lo abre', async prueba(m) { await irJuegos(m); await m.pulsa(juego(294100, '.gname')); await m.pulsa('#game-detail [data-act=play]'); igual(await args(m, 'PlayGame'), [[294100, '']]); } },
  { donde: 'Ficha del juego', boton: 'Jugar con otra cuenta', debe: 'ofrece las cuentas (primero las que lo han jugado) y pregunta', async prueba(m) { await irJuegos(m); await m.pulsa(juego(730, '.gname')); await m.pulsa('#game-detail [data-act=game-menu]'); await m.pulsa(op('Jugar con otra cuenta')); await m.hasta(() => m.hay('#ctx button:texto(Smurf CS)'), 'no salen las cuentas'); igual(await m.cuantos('#ctx button'), 3); await m.pulsa('#ctx button:texto(Smurf CS)'); igual(await m.texto('#mc-title'), '¿Jugar con Smurf CS?'); } },
  { donde: 'Ficha del juego', boton: '▶ de cada cuenta', debe: 'juega con esa cuenta', async prueba(m) { await irJuegos(m); await m.pulsa(juego(730, '.gname')); await m.pulsa('#game-detail [data-play-as=nightowl_99]'); igual(await args(m, 'PlayGame'), [[730, '']]); await m.pulsa('#game-detail [data-play-as=smurfito]'); igual(await m.texto('#mc-title'), '¿Jugar con Smurf CS?'); } },
  { donde: 'Ficha del juego', boton: '⋮', debe: 'abre el mismo menú que el clic derecho', async prueba(m) { await irJuegos(m); await m.pulsa(juego(294100, '.gname')); await m.pulsa('#game-detail [data-act=game-menu]'); igual(await m.cuantos('#ctx button'), 9); } },
  { donde: 'Ficha del juego', boton: 'Estrella de una cuenta', debe: 'el juego se abre siempre con esa cuenta, y otro clic lo quita',
    async prueba(m) {
      await irJuegos(m); await m.pulsa(juego(730, '.gname')); await m.pulsa('#game-detail [data-star=smurfito]'); await aviso(m, /se abrirá siempre con Smurf CS/); igual(await args(m, 'SetGameAccount'), [[730, 'smurfito']]); igual(await m.atributo('#game-detail [data-star=smurfito]', 'aria-pressed'), 'true');
      igual(await m.texto('#game-detail [data-act=play]'), 'Jugar con Smurf CS'); await m.doble(juego(730, '.gname')); igual(await m.texto('#mc-title'), '¿Jugar con Smurf CS?'); await m.tecla('Escape');
      await m.pulsa('#game-detail [data-star=smurfito]'); await m.hasta(async () => (await m.atributo('#game-detail [data-star=smurfito]', 'aria-pressed')) === 'false', 'no se quita'); igual((await args(m, 'SetGameAccount')).pop(), [730, '']); igual(await m.texto('#game-detail [data-act=play]'), 'Jugar');
    } },
  { donde: 'Ficha del juego', boton: 'Etiquetas y colecciones · En el disco', debe: 'van plegados y se abren con un clic', en: G({ plegado: true }),
    async prueba(m) { await irJuegos(m); await m.pulsa(juego(730, '.gname')); cierto(!(await m.hay('#g-tag')) && !(await m.hay('#game-detail [data-act=folder]')) && await m.hay('#game-detail [data-play-as]'), 'no van plegados'); for (const [f, q] of [['g-tags', '#g-tag'], ['g-disk', '#game-detail [data-act=folder]']]) { await m.pulsa(`#game-detail [data-fold=${f}] summary`); cierto(await m.hay(q), f + ' no se abre'); } } },
  { donde: 'Ficha del juego', boton: 'Jugar a uno de un disco quitado', debe: 'dice qué disco falta y deja volver a mirar', en: G({ url: '?disco' }),
    async prueba(m) {
      await irJuegos(m); cierto(/Disco quitado/.test(await m.texto(juego(730))), 'no se ve en la portada'); await m.pulsa(juego(730, '.gname')); await m.pulsa('#game-detail [data-act=play]'); igual(await m.texto('#mc-title'), 'Su disco no está conectado'); cierto(/E:/.test(await m.texto('#mc-text')), 'no dice cuál');
      const n = (await args(m, 'Games')).length; await m.pulsa('#mc-go'); await aviso(m, /sigue sin aparecer/); cierto((await args(m, 'Games')).length > n, 'no vuelve a mirar'); igual(await args(m, 'PlayGame'), []);
    } },
  { donde: 'Juegos › Espacio', boton: 'Espacio', debe: 'enseña lo que ocupa cada disco y los grandes que no se juegan, y no borra nada',
    async prueba(m) {
      await m.js(`window.__falso.Games = async (r) => { const d = await r(); const v = d.games.find((g) => g.appid === 945360); v.size = 60 * 2 ** 30; v.lastPlayed = 1.5e9; v.updated = 1.5e9; return d; }`); await emite(m, 'accounts', null); await irJuegos(m); await espera(600);
      await m.pulsa('#game-space'); cierto(await abierta(m, '#m-space'), 'no se abre'); cierto(/libres de/.test(await m.texto('#sp-body .sp-disk')), 'no dice lo que queda libre'); await m.hasta(() => m.hay('#sp-body [data-sp="945360"]'), 'no sale el juego grande'); cierto(!(await m.hay('#sp-body [data-sp="294100"]')), 'ofrece uno que se ha jugado hoy');
      igual(await m.js('document.querySelector("#sp-go").disabled'), true, 'sin elegir nada, apagado'); await m.pulsa('#sp-body [data-sp="945360"]'); cierto(/Ganarías 60 GB/.test(await m.texto('#sp-sum')), 'no dice cuánto se gana'); igual(await args(m, 'SteamURL'), []);
      await m.pulsa('#sp-go'); igual(await args(m, 'SteamURL'), [['steam://uninstall/945360']], 'lo pregunta Steam'); cierto(/Steam te está preguntando/.test(await m.texto('#sp-body')), 'no dice qué hacer'); await m.pulsa('#sp-go'); await m.hasta(() => m.hay('#sp-body .sp-disk'), 'al terminar no vuelve');
    } },
  { donde: 'Ficha del juego', boton: 'Abrir la carpeta', debe: 'abre la suya', async prueba(m) { await irJuegos(m); await m.pulsa(juego(945360, '.gname')); await m.pulsa('#game-detail [data-act=folder]'); igual(await args(m, 'OpenFolder'), [['C:\\Games\\Among Us']]); } },
  { donde: 'Ficha del juego', boton: '+ etiqueta · X · Retroceso', debe: 'pone y quita etiquetas y se guardan',
    async prueba(m) {
      await irJuegos(m); await m.pulsa(juego(945360, '.gname')); await m.escribe('#g-tag', '#tarde-de-viernes'); await m.tecla('Enter'); await m.hasta(() => m.hay('#game-detail [data-guntag="tarde-de-viernes"]'), 'no la pone'); igual(await args(m, 'SetGameTags'), [[945360, ['tarde-de-viernes']]]);
      await m.escribe('#g-tag', 'Tarde-de-Viernes'); await m.tecla('Enter'); cierto(/Ya tiene/.test(await m.texto('#g-tag-err')), 'repetida'); await m.escribe('#g-tag', 'a b'); await m.tecla('Enter'); cierto(/Sin espacios/.test(await m.texto('#g-tag-err')), 'con espacios');
      cierto(await m.js(`[...document.querySelector('#game-tag').options].some((o) => o.value === 't:tarde-de-viernes')`), 'no sale en el desplegable');
      await m.pulsa('#game-detail [data-guntag="tarde-de-viernes"]'); await m.hasta(async () => !(await m.hay('#game-detail [data-guntag]')), 'no la quita');
      await m.pulsa(juego(294100, '.gname')); await m.pulsa('#g-tag'); await m.tecla('Backspace'); await m.hasta(async () => (await m.cuantos('#game-detail [data-guntag]')) === 1, 'Retroceso no quita la última');
    } },
  { donde: 'Ficha del juego', boton: 'Colección', debe: 'enseña los juegos de esa colección', async prueba(m) { await irJuegos(m); await m.pulsa(juego(730, '.gname')); await m.pulsa('#game-detail [data-gcoll="Con amigos"]'); igual((await juegos(m)).sort(), [730, 108600, 945360].sort()); igual(await m.valor('#game-tag'), 'c:Con amigos'); } },
  { donde: 'Ficha del juego', boton: 'Verificar · Desinstalar · Instalar', debe: 'cada uno se lo pide a Steam',
    async prueba(m) {
      await irJuegos(m); await m.pulsa(juego(294100, '.gname')); await m.pulsa('#game-detail [data-act=verify]'); await aviso(m, /verificando/); await m.pulsa('#game-detail [data-act=uninstall]'); await aviso(m, /Steam te preguntará/); igual(await args(m, 'SteamURL'), [['steam://validate/294100'], ['steam://uninstall/294100']]);
      await m.pulsa(juego(1091500, '.gname')); await m.pulsa('#game-detail [data-act=play]'); igual(await m.texto('#mc-go'), 'Instalar');
    } },
  { donde: 'Ficha del juego', boton: 'Mods', debe: 'lleva a los mods de ese juego', async prueba(m) { await irJuegos(m); await m.pulsa(juego(108600, '.gname')); await m.pulsa('#game-detail [data-act=mods]'); await m.hasta(async () => (await mods(m)).length === 3, 'no salen sus mods'); igual(await m.valor('#mod-game'), '108600'); } },
  { donde: 'Juegos', boton: 'Si no se puede leer la biblioteca', debe: 'dice por qué', en: SINJUEGOS,
    async prueba(m) { await m.pulsa(cuenta('tradebot_eu')); await m.pulsa('#nav [data-view=games]'); await m.hasta(async () => /No se pudo leer la biblioteca/.test(await m.texto('#game-grid')) && /libraryfolders/.test(await m.texto('#game-grid')), 'no lo dice'); } },
  { donde: 'Juegos', boton: 'Si no se puede leer la biblioteca, con una cuenta elegida', debe: 'no la vuelve a pedir sin parar', en: SINJUEGOS,
    async prueba(m) { await m.pulsa(cuenta('smurfito')); const n = (await args(m, 'Games')).length; await espera(1000); cierto((await args(m, 'Games')).length - n < 5, `en un segundo la pide ${(await args(m, 'Games')).length - n} veces`); } },
];

const RIM = [1631756268, 2009463077, 818773962, 3000000001, 1561769193, 2023507013, 735106432]; // por nombre, los suscritos primero
const HARMONY = 2009463077, HUGS = 818773962, DUBS = 1631756268, PREPARE = 735106432;
const filtro = (k, v) => `#mod-filters [data-fk="${k}"][data-fv="${v}"]`;
const portada = async (m) => (await lista(m, '#mod-list [data-mgame]', 'data-mgame')).map(Number);
const elige = (m, ids) => ids.reduce((p, id) => p.then(() => m.pulsa(mod(id, '.ckz'))), Promise.resolve());
const estadoMods = (m) => m.js('document.querySelector("#mod-stat").textContent.trim()');

// una biblioteca con más de ocho juegos con Workshop: ahí salen el buscador y los filtros
const MUCHOS = `window.__falso.Games = async (r) => { const d = await r(); return { ...d, games: [...d.games, ...Array.from({ length: 6 }, (_, i) => ({ appid: 7000 + i, name: 'Otro ' + i, type: 'game', installed: false, workshop: true, mods: 0, size: 0, updated: 0, lastPlayed: 0, minutes: 0, players: [], dir: '' }))] }; };`;
const conMuchos = G({ antes: MUCHOS });
const portadaCasos = [
  { donde: 'Mods › Tus juegos', boton: 'Pocos juegos', debe: 'salen solo los que tienen mods o presets, sin buscador; los demás, al pedirlos',
    async prueba(m) { await irMods(m); cierto(!(await m.hay('#mod-q')) && !(await m.hay('#mod-fbtn')), 'sale el buscador sin hacer falta'); igual(await portada(m), [294100, 107410, 108600]); igual(await m.texto('#mod-list [data-mact=home-all]'), 'Ver otro juego con Workshop'); await m.pulsa('#mod-list [data-mact=home-all]'); igual(await portada(m), [294100, 107410, 108600, 730]); } },
  { donde: 'Mods › Tus juegos', boton: 'Buscar entre tus juegos', debe: 'busca por nombre y etiqueta, y se borra con la X', en: conMuchos,
    async prueba(m) { await irMods(m); igual(await portada(m), [294100, 107410, 108600]); await m.escribe('#mod-q', 'zomb'); await espera(100); igual(await portada(m), [108600]); await m.escribe('#mod-q', '#milsim'); await espera(100); igual(await portada(m), [107410]); await m.pulsa('[data-clear=mod-q]'); await espera(100); igual((await portada(m)).length, 3); } },
  { donde: 'Mods › Tus juegos', boton: 'Ordenar', debe: 'los cinco órdenes funcionan y se guarda', en: conMuchos,
    async prueba(m, p) {
      await irMods(m);
      for (const [v, sale] of [['recent', [294100, 107410, 108600]], ['mods', [294100, 108600, 107410]], ['size', [294100, 107410, 108600]], ['hours', [107410, 294100, 108600]], ['name', [107410, 108600, 294100]]]) { await pon(m, '#mh-sort', v); igual(await portada(m), sale, v); }
      await abre(m, p); await espera(300); igual(await m.valor('#mh-sort'), 'name', 'al volver');
    } },
  { donde: 'Mods › Tus juegos', boton: 'Filtros', debe: 'se abre y se cierra, y cada ficha deja lo que dice; se quitan con su X o todas a la vez', en: conMuchos,
    async prueba(m) {
      await irMods(m); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('h.filter', 'all')); igual((await portada(m)).length, 10, 'todos con Workshop');
      await m.pulsa(filtro('h.filter', 'presets')); igual((await portada(m)).sort(), [107410, 294100], 'con presets'); await m.pulsa(filtro('h.filter', 'installed')); igual((await portada(m)).sort(), [730, 108600, 294100].sort(), 'instalados');
      await m.pulsa(filtro('h.tags', 't:coop')); igual(await portada(m), [108600], 'instalados con #coop'); igual(await m.texto('#mod-fcount'), '2');
      await m.pulsa('#mod-filters [data-mact=close-filters]'); cierto(!(await m.hay('#mod-filters')), '«Listo» no lo cierra'); igual(await lista(m, '#mod-active .chip'), ['Instalados', '#coop']);
      await m.pulsa('#mod-active [data-rmf="h.filter"]'); igual((await portada(m)).sort(), [107410, 108600], 'sin «Instalados»'); await m.pulsa('#mod-active [data-mact=clear-filters]'); igual((await portada(m)).length, 3, 'sin filtros');
    } },
  { donde: 'Mods › Tus juegos', boton: 'Tarjeta de un juego · ‹ Juegos', debe: 'entra en sus mods y se vuelve',
    async prueba(m) { await dentro(m, 108600); igual((await mods(m)).length, 3); igual(await m.texto('#mod-n-subs'), '3'); await m.pulsa('#mod-back'); igual((await portada(m)).length, 3); } },
  { donde: 'Mods › Tus juegos', boton: 'Preset reciente', debe: 'abre ese preset en su juego', async prueba(m) { await irMods(m); await m.pulsa('#mod-detail [data-home-preset=p2]'); await m.hasta(async () => (await m.texto('#mod-detail h2')) === 'Lo de Ana', 'no abre el preset'); cierto((await m.atributo('#mod-tab [data-v=presets]', 'class')).includes('on'), 'no va a Presets'); } },
  { donde: 'Mods › Tus juegos', boton: 'Pegarlo · Abrir un archivo…', debe: 'uno abre la ventana de pegar y el otro pide el archivo',
    async prueba(m) {
      await irMods(m); await m.pulsa('#mod-detail [data-mact=paste]'); cierto(await abierta(m, '#m-paste'), 'no se abre'); await m.tecla('Escape');
      await m.pulsa('#mod-detail [data-mact=import]'); await m.hasta(() => abierta(m, '#m-preset'), 'no lee el archivo'); igual(await m.valor('#mpr-name'), 'Desde archivo');
    } },
  { donde: 'Mods › Tus juegos', boton: 'Recuento con uno solo', debe: 'dice «1 juego»', en: conMuchos, async prueba(m) { await irMods(m); await m.escribe('#mod-q', 'zomb'); await espera(100); igual(await estadoMods(m), '1 juego'); } },
  { donde: 'Mods', boton: 'Juego (desplegable)', debe: 'cambia de juego y quita lo elegido y los filtros del anterior',
    async prueba(m) { await dentro(m); await elige(m, [HARMONY]); await m.elige('#mod-game', '108600'); await m.hasta(async () => (await mods(m)).includes(1299328280), 'no cambia'); cierto(!(await m.hay('#mod-bulk')), 'sigue lo elegido del otro juego'); } },
];

const suscritos = [
  { donde: 'Mods › Suscritos', boton: 'Lista', debe: 'separa los suscritos de los que solo están en el disco, con sus marcas',
    async prueba(m) { await dentro(m); igual(await mods(m), RIM); igual(await lista(m, '#mod-list .mgroup .label'), ['Suscritos', 'En este PC, sin suscripción de esta cuenta']); cierto(/Sin bajar/.test(await m.texto(mod(DUBS))) && /Bajando 42%/.test(await m.texto(mod(3000000001))) && /Actualizar/.test(await m.texto(mod(1561769193))), 'faltan marcas'); } },
  { donde: 'Mods › Suscritos', boton: 'Buscar', debe: 'por nombre, autor, número y #etiqueta; Esc la borra',
    async prueba(m) { await dentro(m); for (const [q, sale] of [['medieval', [3000000001, 2023507013]], ['brrainz', [HARMONY]], ['735106432', [PREPARE]], ['#base', [1561769193]], ['#library', [HARMONY]]]) { await m.escribe('#mod-q', q); await espera(100); igual(await mods(m), sale, `«${q}»`); } await m.tecla('Escape'); await espera(100); igual((await mods(m)).length, 7); } },
  { donde: 'Mods › Suscritos', boton: 'Ordenar', debe: 'los seis órdenes funcionan y se guarda',
    async prueba(m) { await dentro(m); for (const [v, sale] of [['name', RIM], ['size', [3000000001, 2023507013, DUBS, 1561769193, HUGS, HARMONY, PREPARE]], ['votes', [HARMONY, 1561769193, HUGS]], ['subs', [HARMONY, HUGS, 1561769193]], ['since', [3000000001, HUGS, 2023507013]]]) { await pon(m, '#mf-sort', v); igual((await mods(m)).slice(0, sale.length), sale, v); } igual(await m.js(`localStorage.getItem('tg:modListSort')`), '"since"', 'guardado'); } },
  { donde: 'Mods › Suscritos', boton: 'Filtros › Estado', debe: 'cada estado deja los suyos y los números de las fichas cuadran',
    async prueba(m) {
      await dentro(m); await m.pulsa('#mod-fbtn');
      for (const [v, n] of [['subs', 6], ['installed', 6], ['notdl', 1], ['update', 1], ['downloading', 1], ['nosub', 1], ['history', 2]]) { igual(+(await m.texto(filtro('f.state', v) + ' small')), n, 'número de ' + v); await m.pulsa(filtro('f.state', v)); igual((await mods(m)).length, n, v); }
      cierto(!(await m.hay(filtro('f.state', 'missing'))), 'enseña un estado en el que no hay ninguno');
    } },
  { donde: 'Mods › Suscritos', boton: 'Filtros › Tamaño, actualizado, votos y etiquetas', debe: 'filtran, se suman y se quitan',
    async prueba(m) {
      await dentro(m); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('f.size', 'm')); igual((await mods(m)).sort(), [2023507013, 3000000001], 'de 100 MB a 1 GB'); await m.pulsa(filtro('f.size', 'm')); igual((await mods(m)).length, 7, 'otro clic no lo quita');
      await m.pulsa(filtro('f.upd', 'old')); igual((await mods(m)).length, 0); await m.pulsa(filtro('f.upd', '1m')); igual((await mods(m)).length, 7); await m.pulsa(filtro('f.rating', '90')); igual((await mods(m)).length, 7); await m.pulsa(filtro('f.rating', 'nov')); igual((await mods(m)).length, 0); await m.pulsa('#mod-filters [data-mact=clear-filters]');
      await m.pulsa(filtro('f.mytags', 'imprescindible')); igual((await mods(m)).sort(), [1561769193, HARMONY]); await m.pulsa(filtro('f.mytags', 'base')); igual(await mods(m), [1561769193], 'las dos a la vez'); await m.pulsa('#mod-filters [data-mact=clear-filters]'); igual((await mods(m)).length, 7);
    } },
  { donde: 'Mods › Suscritos', boton: 'Orden después de mirar «Los que tuve antes»', debe: 'vuelve al orden que tenías',
    async prueba(m) { await dentro(m); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('f.state', 'history')); await m.pulsa(filtro('f.state', 'all')); igual(await m.valor('#mf-sort'), 'name', 'orden'); } },
  { donde: 'Mods › Suscritos', boton: 'Lista · Detalles · Cuadrícula', debe: 'cambia cómo se ven, con los mismos mods, y se acuerda',
    async prueba(m) { await dentro(m); for (const [v, c] of [['details', '.drow'], ['grid', '.mcard'], ['list', '.mrow:not(.drow)']]) { await toca(m, `#mod-views [data-v=${v}]`); igual(await m.cuantos('#mod-list ' + c), 7, v); igual(await m.js(`localStorage.getItem('tg:modView')`), JSON.stringify(v)); } } },
  { donde: 'Mods › Suscritos', boton: 'Cuadrícula: elegir, quitar, poner y ⋮', debe: 'los botones de cada tarjeta funcionan',
    async prueba(m) { await dentro(m); await toca(m, '#mod-views [data-v=grid]'); await m.pulsa('#mod-fbtn'); await m.pulsa(mod(HARMONY, '.ckz')); igual(await m.texto('#mod-bulk .pickbtn b'), '1'); await m.pulsa(mod(PREPARE, '[data-sub]')); await aviso(m, /Suscrito a «Prepare Carefully»/); await m.pulsa(mod(HUGS, '[data-mmenu]')); igual(await m.texto('#ctx .ch'), 'HugsLib'); await m.tecla('Escape'); await m.pulsa(mod(HUGS, '[data-unsub]')); await aviso(m, /«HugsLib» quitado/); } },
  { donde: 'Mods › Suscritos', boton: '+ (suscribirse)', debe: 'suscribe a ese mod y queda en su grupo', async prueba(m) { await dentro(m); await m.pulsa(mod(PREPARE, '[data-sub]')); await aviso(m, /^Suscrito a «Prepare Carefully»$/); igual(await args(m, 'ModsChange'), [[294100, [PREPARE], []]]); await m.hasta(async () => (await m.texto('#mod-n-subs')) === '7', 'el número no sube'); } },
  { donde: 'Mods › Suscritos', boton: '− (quitar) › Deshacer', debe: 'lo quita sin preguntar, y «Deshacer» o Ctrl+Z lo vuelve a poner',
    async prueba(m) {
      await dentro(m); await m.encima(mod(HUGS)); await m.pulsa(mod(HUGS, '[data-unsub]')); await aviso(m, /«HugsLib» quitado/); igual(await args(m, 'ModsChange'), [[294100, [], [HUGS]]]); await m.hasta(async () => !(await mods(m)).includes(HUGS), 'sigue en la lista');
      await boton(m, 'Deshacer'); await aviso(m, /Deshecho/); igual((await args(m, 'ModsChange')).pop(), [294100, [HUGS], []]); await m.hasta(async () => (await mods(m)).includes(HUGS), 'no vuelve');
      await espera(400); await m.pulsa(mod(HUGS, '[data-unsub]')); await m.hasta(async () => !(await mods(m)).includes(HUGS), 'no se quita otra vez'); await espera(700); await m.tecla('z', { mods: 2 }); await m.hasta(async () => (await mods(m)).includes(HUGS), 'Ctrl+Z no lo devuelve');
    } },
  { donde: 'Mods › Suscritos', boton: 'Quitar uno que otro necesita', debe: 'dice cuáles dejarán de funcionar, y deja quitar solo ese o también esos',
    async prueba(m) {
      await dentro(m); await m.pulsa(mod(HARMONY, '[data-unsub]')); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); cierto(/lo necesita/i.test(await m.texto('#mc-title')) && /HugsLib/.test(await m.texto('#mc-text')), 'no dice quién lo necesita');
      await m.pulsa('#m-confirm .modal-foot [data-close]'); igual(await args(m, 'ModsChange'), [], 'al cancelar lo quita');
      await m.pulsa(mod(HARMONY, '[data-unsub]')); await m.pulsa('#mc-alt'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no los quita'); const u = (await args(m, 'ModsChange'))[0][2]; cierto(u.includes(HARMONY) && u.includes(HUGS) && u.length > 1, 'no quita también los que lo necesitan');
    } },
  { donde: 'Mods › Suscritos', boton: 'Dos «+» seguidos', debe: 'se suscribe a los dos',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-list [data-sub]', { n: 0, espera: 0 }); await m.pulsa('#mod-list [data-sub]', { n: 1 }); await espera(900); igual((await args(m, 'ModsChange')).flatMap((x) => x[1]).length, 2, 'suscripciones'); } },
  { donde: 'Mods › Suscritos', boton: 'Casillas', debe: 'eligen varios, con Mayús el tramo entero, y sale la barra con lo que se puede hacer',
    async prueba(m) {
      await dentro(m); await m.pulsa(mod(RIM[1], '.ckz')); await conMayus(m, mod(RIM[3], '.ck')); igual(await m.texto('#mod-bulk .pickbtn b'), '3', 'elegidos'); cierto(await m.hay('#mod-bulk button:texto(Quitar)'), 'no se puede quitar'); cierto(!(await m.hay('#mod-bulk [data-mact=sub-checked]')), 'ofrece suscribirse a lo ya suscrito');
      await m.pulsa(mod(PREPARE, '.ckz')); cierto(/Suscribirse a 1/.test(await m.texto('#mod-bulk')) && /Quitar 3/.test(await m.texto('#mod-bulk')), 'no separa'); await m.pulsa('#mod-bulk [data-mact=uncheck]'); cierto(!(await m.hay('#mod-bulk')), '«Ninguno» no los suelta'); igual(await m.js('document.querySelectorAll("#mod-list .ck:checked").length'), 0);
    } },
  { donde: 'Mods › Suscritos', boton: 'Casillas con Mayús', debe: 'eligen solo lo que hay entre los dos clics',
    async prueba(m) { await dentro(m); await m.pulsa(mod(RIM[1], '.ckz')); await conMayus(m, mod(RIM[4], '.ck')); igual(await lista(m, '#mod-list .mrow.checked .mn'), ['Harmony', 'HugsLib', 'Medieval Overhaul', 'Vanilla Expanded Framework'], 'elegidos'); } },
  { donde: 'Mods › Suscritos', boton: 'Elegir todos · Ninguno', debe: 'elige y suelta los del grupo, contando la búsqueda',
    async prueba(m) { await dentro(m); await m.escribe('#mod-q', 'vanilla'); await espera(150); await m.pulsa('#mod-list [data-mact=check-all]'); igual(await m.texto('#mod-bulk .pickbtn b'), '2'); await m.escribe('#mod-q', ''); await espera(150); await m.pulsa('#mod-list [data-mact=check-all]'); igual(await m.texto('#mod-bulk .pickbtn b'), '6', 'los suscritos'); igual(await m.texto('#mod-list [data-mact=check-all]'), 'Ninguno'); await m.pulsa('#mod-list [data-mact=check-all]'); cierto(!(await m.hay('#mod-bulk')), 'no los suelta'); } },
  { donde: 'Mods › Suscritos', boton: 'N elegidos', debe: 'enseña la lista, se busca en ella y se quitan de uno en uno',
    async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS, DUBS]); await m.pulsa('#mod-bulk [data-mact=pick-list]'); igual(await m.cuantos('#pick-items .pl-it'), 3); await m.escribe('#pick-q', 'hugs'); igual(await m.cuantos('#pick-items .pl-it'), 1); await m.pulsa('#pick-items [data-unpick]'); igual(await m.texto('#mod-bulk .pickbtn b'), '2'); await m.pulsa('#mod-bulk .pl-h [data-mact=pick-list]'); cierto(!(await m.hay('#mod-bulk .picklist')), 'no se cierra'); } },
  { donde: 'Mods › Suscritos', boton: 'Quitar (varios)', debe: 'pregunta, enseña el progreso y los quita todos',
    async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS, DUBS]); await m.pulsa('#mod-bulk [data-mact=unsub-checked]'); igual(await m.texto('#mc-title'), 'Los necesitan 2 de tus mods'); await m.pulsa('#mc-go'); cierto(await abierta(m, '#m-progress'), 'no enseña el progreso'); await m.hasta(async () => /de 3/.test(await m.texto('#mg-count')) && /Quitando/.test(await m.texto('#mg-text')), 'no dice por dónde va'); await aviso(m, /3 suscripciones quitadas/); cierto(!(await abierta(m, '#m-progress')), 'el progreso se queda'); igual((await args(m, 'ModsChange'))[0][2].sort(), [HARMONY, HUGS, DUBS].sort()); } },
  { donde: 'Mods › Progreso', boton: 'Parar', debe: 'lo pide una vez y se apaga', async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS, DUBS]); await m.pulsa('#mod-bulk [data-mact=unsub-checked]'); await m.pulsa('#mc-go'); await m.pulsa('#mg-stop'); igual((await args(m, 'ModsCancel')).length, 1); igual(await m.js(`[document.querySelector('#mg-stop').disabled, document.querySelector('#mg-stop').textContent]`), [true, 'Parando…']); } },
  { donde: 'Mods › Suscritos', boton: 'Lo elegido al cambiar otro mod suelto', debe: 'sigue elegido',
    async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS, DUBS]); await m.pulsa(mod(PREPARE, '[data-sub]')); await aviso(m, /Suscrito a «Prepare Carefully»/); await espera(700); igual(await m.texto('#mod-bulk .pickbtn b'), '3', 'elegidos'); } },
  { donde: 'Mods › Suscritos', boton: 'Lo elegido si el cambio falla', debe: 'sigue elegido para volver a intentarlo',
    async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS, DUBS]); await m.js(`window.__falso.ModsChange = async () => { throw 'Steam no contesta'; }`); await m.pulsa('#mod-bulk [data-mact=unsub-checked]'); await m.pulsa('#mc-go'); await aviso(m, /Steam no contesta/); await espera(700); igual(await m.texto('#mod-bulk .pickbtn b'), '3', 'elegidos'); } },
  { donde: 'Mods › Suscritos', boton: 'Añadir a un preset… › Un preset nuevo', debe: 'abre el preset nuevo solo con esos mods', async prueba(m) { await dentro(m); await elige(m, [HARMONY, HUGS]); await m.pulsa('#mod-bulk [data-mact=to-preset]'); await m.pulsa(op('Un preset nuevo')); igual(await m.texto('#mpr-title'), 'Nuevo preset'); igual((await lista(m, '#mpr-mods .prev-list small')).sort(), [String(HARMONY), String(HUGS)].sort()); } },
  { donde: 'Mods › Suscritos', boton: '+ etiqueta tuya · Quitar etiqueta…', debe: 'la pone y la quita a todos los elegidos',
    async prueba(m) {
      await dentro(m); await elige(m, [HUGS, DUBS]); await m.escribe('#mod-bulk-tag', '#probar'); await m.tecla('Enter'); await aviso(m, /#probar puesta a 2 mods/); igual(await args(m, 'SetModTags'), [[[HUGS, DUBS], ['probar'], []]]); cierto(/#probar/.test(await m.texto(mod(DUBS))), 'no sale en la fila');
      await m.escribe('#mod-bulk-tag', 'dos palabras'); await m.tecla('Enter'); await aviso(m, /Sin espacios/); await m.pulsa('#mod-bulk [data-mact=bulk-untag]'); await m.pulsa(op('#probar')); await m.hasta(async () => !/#probar/.test(await m.texto(mod(DUBS))), 'no la quita');
    } },
  { donde: 'Mods › Suscritos', boton: 'Acciones', debe: 'cada opción hace lo que dice',
    async prueba(m) {
      await dentro(m); const abreMenu = () => m.pulsa('#mod-actions [data-mact=subs-menu]'); await abreMenu(); igual(await lista(m, '#ctx button'), ['Guardar lo que tengo como preset', 'Pegar un preset…', 'Abrir un archivo de preset…', 'Volver a leer mis mods', 'Quitar todas las suscripciones (6)…']);
      await m.pulsa(op('Guardar lo que tengo')); igual(await m.cuantos('#mpr-mods .prev-list > div'), 6); await m.tecla('Escape'); await abreMenu(); await m.pulsa(op('Pegar un preset')); cierto(await abierta(m, '#m-paste'), 'no abre pegar'); await m.tecla('Escape');
      const n = (await args(m, 'Mods')).length; await abreMenu(); await m.pulsa(op('Volver a leer')); cierto((await args(m, 'Mods')).length > n, 'no vuelve a leer'); await espera(700); await abreMenu(); await m.pulsa(op('Quitar todas')); igual(await m.texto('#mc-title'), '¿Quitar todas las suscripciones?'); await m.pulsa('#mc-go'); await espera(60); await aviso(m, /6 suscripciones quitadas/, 6000);
    } },
  { donde: 'Mods › Suscritos', boton: 'Al día (volver a leer)', debe: 'pregunta otra vez a Steam', async prueba(m) { await dentro(m); await suelta2s(m); await m.olvida(); await m.pulsa('#mod-live [data-mact=connect]'); cierto(await m.llamo('go.Mods'), 'no lee'); igual((await args(m, 'Mods')).pop(), [294100, true]); } },
  { donde: 'Mods › Suscritos', boton: 'Los que tuve antes › Volver a suscribirse', debe: 'lo vuelve a poner', async prueba(m) { await dentro(m); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('f.state', 'history')); igual(await titulos(m), ['Rimfeller', 'Combat Extended']); cierto(/Quitado hace 3 días/.test(await m.texto(mod(1541460369))), 'no dice cuándo'); await m.pulsa(mod(1541460369, '[data-sub]')); igual(await cambio(m), [294100, [1541460369], []]); } },
  { donde: 'Mods › Suscritos', boton: 'Con el juego abierto', debe: 'lo explica, enseña lo del PC y deja volver a mirar', en: G({ url: '?abierto' }),
    async prueba(m) { await irMods(m); await m.pulsa('#mod-list [data-mgame="294100"]'); await m.hasta(async () => /Tienes RimWorld abierto/.test(await m.texto('#mod-list')), 'no lo explica'); igual(await m.texto('#mod-live'), 'Juego abierto'); igual((await mods(m)).length, 7); await m.olvida(); await m.pulsa('#mod-list [data-mact=connect]'); cierto(await m.llamo('go.Mods'), 'no vuelve a mirar');
      await espera(700); await m.pulsa(mod(PREPARE, '[data-sub]')); await m.hasta(async () => (await m.texto('#mc-title')) === 'Cierra el juego primero', 'no lo dice al suscribirse'); } },
  { donde: 'Mods › Suscritos', boton: 'Cambiar de cuenta (la abierta no tiene el juego)', debe: 'propone la cuenta que lo tiene y, al entrar, lee sus mods',
    async prueba(m) {
      await irMods(m); await m.pulsa('#mod-list [data-mgame="107410"]'); await m.hasta(async () => /Cambiar de cuenta/.test(await m.texto('#mod-live')), 'no lo ofrece'); await m.pulsa('#mod-live [data-mact=switch-owner]'); igual(await m.texto('#mc-title'), '¿Cambiar a Smurf CS?');
      await m.js(`window.__falso.SwitchTo = async (r, x) => { r(x); await new Promise((s) => setTimeout(s, 2900)); return { ok: true }; }`); await m.pulsa('#mc-go'); await m.hasta(async () => /Al día/.test(await m.texto('#mod-live')), 'no lee sus mods', 9000);
    } },
  { donde: 'Mods › Suscritos', boton: 'Filtros › Ver todas las etiquetas', debe: 'despliega las que no caben y las vuelve a recoger', async prueba(m) { await m.js(`window.__falso.Mods = async (r, ...a) => { const d = await r(...a); if (d.mods[0]) d.mods[0].tags = Array.from({ length: 40 }, (_, i) => 'Etiqueta ' + i); return d; }`); await dentro(m); await m.pulsa('#mod-fbtn'); const n = () => m.cuantos('#mod-filters [data-fk="f.wtags"]'); const a = await n(); await m.pulsa('#mod-filters [data-mact=all-tags]'); cierto(await n() > a && await n() >= 40, 'no salen todas'); await m.pulsa('#mod-filters [data-mact=all-tags]'); igual(await n(), a); } },
  { donde: 'Mods › Tus juegos', boton: 'X de un filtro con «|» en el nombre', debe: 'lo quita', en: G({ antes: MUCHOS + `{ const g = window.__falso.Games; window.__falso.Games = async (r) => { const d = await g(r); d.games[0].collections = ['Coop | amigos']; return d; }; }` }), async prueba(m) { await irMods(m); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('h.tags', 'c:Coop | amigos')); await m.pulsa('#mod-filters [data-mact=close-filters]'); igual(await portada(m), [294100]); await m.pulsa('#mod-active [data-rmf]'); igual((await portada(m)).length, 3, 'juegos'); } },
  { donde: 'Mods › Suscritos', boton: 'Otra cuenta… (la abierta no tiene el juego)', debe: 'deja elegir entre las que lo tienen', en: G({ antes: `window.__falso.Games = async (r) => { const d = await r(); d.games.find((g) => g.appid === 107410).inLibrary = ['76561198000000003']; return d; };` }), async prueba(m) { await irMods(m); await m.pulsa('#mod-list [data-mgame="107410"]'); await m.hasta(() => m.hay('#mod-list [data-mact=switch-owner-menu]'), 'no sale'); cierto(/Cambiar a Smurf CS/.test(await m.texto('#mod-list')), 'no propone la que más lo usa'); await m.pulsa('#mod-list [data-mact=switch-owner-menu]'); igual(await m.cuantos('#ctx button'), 2); await m.pulsa(op('Lopez Family')); igual(await m.texto('#mc-title'), '¿Cambiar a Lopez Family?'); } },
  { donde: 'Mods › Suscritos', boton: '+ si la cuenta abierta no tiene el juego', debe: 'propone cambiar a la que lo tiene y seguir', async prueba(m) { await dentro(m); await m.js(`window.__falso.ModsChange = async () => { throw 'La cuenta abierta en Steam no tiene este juego'; }`); await emite(m, 'steam', { found: true, running: true, activeId: '76561198000000001', runningApp: 0 }); await m.pulsa(mod(PREPARE, '[data-sub]')); await aviso(m, /Ninguna de tus cuentas guardadas tiene RimWorld/); } },
  { donde: 'Mods › Suscritos', boton: '+ si no se puede desde aquí', debe: 'ofrece hacerlo en Steam', async prueba(m) { await dentro(m); await m.js(`window.__falso.ModsChange = async () => { throw 'Steam no contesta'; }`); await m.pulsa(mod(PREPARE, '[data-sub]')); await m.hasta(async () => (await m.texto('#mc-title')) === 'No se ha podido hacer desde aquí', 'no lo dice'); await m.pulsa('#mc-go'); igual(await args(m, 'OpenModInSteam'), [[PREPARE]]); } },
  { donde: 'Mods › Suscritos', boton: 'Conectado · Al día', debe: 'enseña cuándo está hablando con Steam', async prueba(m) { await dentro(m); await emite(m, 'workshop-link', { appid: 294100, on: true }); igual(await m.texto('#mod-live'), 'Conectado'); await emite(m, 'workshop-link', { appid: 294100, on: false }); igual(await m.texto('#mod-live'), 'Al día'); } },
  { donde: 'Mods › Suscritos', boton: 'Si no hay conexión con Steam', debe: 'dice por qué y deja reintentar', async prueba(m) { await m.js(`window.__falso.Mods = async (r, a, v) => ({ ...(await r(a, false)), live: false, liveError: v ? 'Steam está cerrado' : '' })`); await irMods(m); await m.pulsa('#mod-list [data-mgame="294100"]'); await m.hasta(async () => /Steam está cerrado/.test(await m.texto('#mod-list')), 'no lo dice'); cierto(/Sin conexión/.test(await m.texto('#mod-live')), 'arriba no lo dice'); await m.pulsa('#mod-live [data-mact=connect]'); igual((await args(m, 'Mods')).pop(), [294100, true]); } },
];

const ficha = [
  { donde: 'Ficha de un mod', boton: 'Fila de la lista', debe: 'enseña su ficha con descripción, lo que necesita y comentarios',
    async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); igual(await m.texto('#mod-detail h2'), 'HugsLib'); await m.hasta(async () => /Va genial con la 1.5/.test(await m.texto('#mod-detail')), 'no salen los comentarios'); cierto(/Un mod de muestra con negritas/.test(await m.texto('#md-desc')), 'no sale la descripción'); cierto(/Harmony/.test(await m.texto('#mod-detail [data-rmod]')), 'no dice lo que necesita'); igual(await m.cuantos('#mod-list .mrow.sel'), 1); } },
  { donde: 'Ficha de un mod', boton: 'Suscribirse · Quitar', debe: 'hacen lo suyo desde la ficha', async prueba(m) { await dentro(m); await m.pulsa(mod(PREPARE, '.mn')); await m.pulsa('#mod-detail .d-actions [data-sub]'); await aviso(m, /Suscrito a «Prepare Carefully»/); await m.hasta(() => m.hay('#mod-detail .d-actions [data-unsub]'), 'el botón no cambia'); await espera(900); await m.pulsa('#mod-detail .d-actions [data-unsub]'); await aviso(m, /«Prepare Carefully» quitado/); } },
  { donde: 'Ficha de un mod', boton: '⋮ › Abrir en Steam · Ver en el navegador · su carpeta', debe: 'abren ese mod', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await espera(500); await m.pulsa('#mod-detail [data-mmenu]'); await m.pulsa(op('Abrir en Steam')); igual(await args(m, 'OpenModInSteam'), [[HUGS]]); await m.pulsa('#mod-detail [data-mact=mod-web]'); cierto(await m.llamo('window.open https://steamcommunity.com/sharedfiles/filedetails/?id=' + HUGS), 'no abre su página'); await m.pulsa('#mod-detail [data-mact=mod-folder]'); cierto((await args(m, 'OpenFolder'))[0][0].endsWith(String(HUGS)), 'no abre su carpeta'); } },
  { donde: 'Ficha de un mod', boton: 'Leer todo · enlaces de la descripción', debe: 'despliega el texto y abre los enlaces fuera', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.hasta(() => m.hay('#mod-detail [data-mact=desc-more]'), 'no sale «Leer todo»'); await m.pulsa('#md-desc [data-url]'); cierto(await m.llamo('window.open https://example.com'), 'no abre el enlace'); const h = await m.js('document.querySelector("#md-desc").clientHeight'); await m.pulsa('#mod-detail [data-mact=desc-more]'); cierto(await m.js('document.querySelector("#md-desc").clientHeight') > h, 'no se despliega'); } },
  { donde: 'Ficha de un mod', boton: 'Un mod de «Necesita»', debe: 'abre su ficha', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.hasta(() => m.hay('#mod-detail [data-rmod]'), 'no sale'); await m.pulsa('#mod-detail [data-rmod] .rn'); await m.hasta(async () => (await m.texto('#mod-detail h2')) === 'Harmony', 'no la abre'); } },
  { donde: 'Ficha de un mod', boton: 'Suscribirse a los que faltan', debe: 'suscribe a los que necesita y no tienes', async prueba(m) { await m.js(`window.__falso.ModInfo = async (r, a, id, l) => { const d = await r(a, id, l); return { ...d, required: [...d.required, { id: 777000111, title: 'Uno que falta' }, { id: 777000222, title: 'Otro' }] }; }`); await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.hasta(() => m.hay('#mod-detail [data-mact=sub-req]'), 'no lo ofrece'); cierto(/los 2 que faltan/.test(await m.texto('#mod-detail [data-mact=sub-req]')), 'cuenta mal'); await m.pulsa('#mod-detail [data-mact=sub-req]'); igual(await cambio(m), [294100, [777000111, 777000222], []]); } },
  { donde: 'Mods › Workshop', boton: '+ de uno que necesita otros', debe: 'dice cuáles y cuánto ocupan, y los añade todos o solo ese',
    async prueba(m) {
      await dentro(m, 294100, 'search'); const [id] = await mods(m); await m.js(`window.__falso.ModNeeds = async () => [{ id: 777000111, title: 'Uno que falta', size: 5e6 }, { id: 777000222, title: 'Otro que falta', size: 5e6 }]`);
      await m.pulsa(mod(id, '[data-sub]')); await m.hasta(async () => (await m.texto('#mc-title')) === 'Necesita otros 2 mods', 'no lo dice'); cierto(/Uno que falta/.test(await m.texto('#mc-text')) && /Otro que falta/.test(await m.texto('#mc-text')) && /ocupan/.test(await m.texto('#mc-text')), 'no dice cuáles'); igual(await m.texto('#mc-go'), 'Añadir los 3');
      await m.pulsa('#m-confirm .modal-foot [data-close]'); igual(await args(m, 'ModsChange'), [], 'al cancelar'); await m.pulsa(mod(id, '[data-sub]')); await m.hasta(() => abierta(m, '#m-confirm'), 'no vuelve a preguntar'); await m.pulsa('#mc-go'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no los añade'); igual((await args(m, 'ModsChange'))[0], [294100, [id, 777000111, 777000222], []]);
    } },
  { donde: 'Mods › Workshop', boton: '+ de uno que necesita otros › Solo este', debe: 'añade solo ese',
    async prueba(m) { await dentro(m, 294100, 'search'); const [id] = await mods(m); await m.js(`window.__falso.ModNeeds = async () => [{ id: 777000111, title: 'Uno que falta', size: 5e6 }]`); await m.pulsa(mod(id, '[data-sub]')); await m.hasta(async () => (await m.texto('#mc-title')) === 'Necesita otro mod', 'no lo dice'); await m.pulsa('#mc-alt'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no lo añade'); igual((await args(m, 'ModsChange'))[0], [294100, [id], []]); } },
  { donde: 'Mods › Workshop', boton: '+ si Steam no dice lo que necesita', debe: 'lo añade igual y lo avisa',
    async prueba(m) { await dentro(m, 294100, 'search'); const [id] = await mods(m); await m.js(`window.__falso.ModNeeds = async () => { throw 'Steam no contesta'; }`); await m.pulsa(mod(id, '[data-sub]')); await aviso(m, /No se ha podido mirar si necesita otros/); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no lo añade'); } },
  { donde: 'Mods › Suscritos', boton: '«2 mods necesitan otros que no tienes» › Arreglar', debe: 'dice cuáles faltan y los añade; con la X no vuelve a salir', en: G({ url: '?falta' }),
    async prueba(m, p) {
      await dentro(m); await m.hasta(async () => /2 mods necesitan otros/.test(await m.texto('#ml-head')), 'no avisa'); await m.pulsa('#ml-head [data-mact=fix-needs]'); await m.hasta(async () => /Faltan? /.test(await m.texto('#mc-title')), 'no dice qué falta'); await m.pulsa('#mc-go'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no los añade'); igual((await args(m, 'ModsChange'))[0][1].slice().sort(), [5000000001, 5000000003]);
      await abre(m, p, '?falta'); await dentro(m); await m.hasta(() => m.hay('#ml-head [data-mact=hide-needs]'), 'no avisa'); await m.pulsa('#ml-head [data-mact=hide-needs]'); cierto(!(await m.hay('#ml-head [data-mact=fix-needs]')), 'la X no lo quita'); await abre(m, p, '?falta'); await dentro(m); await espera(300); cierto(!(await m.hay('#ml-head [data-mact=fix-needs]')), 'vuelve a salir');
    } },
  { donde: 'Mods › Suscritos', boton: '«2 mods han cambiado desde que jugaste» › Ver cuáles', debe: 'dice cuáles y qué les pasó; se abre qué trae cada uno, se vuelve a poner el quitado y la X lo guarda', en: G({ antes: QUIETA }),
    async prueba(m, p) {
      await dentro(m); await m.hasta(async () => /han cambiado.* desde que jugaste/.test(await m.texto('#ml-head')), 'no avisa'); await m.pulsa('#ml-head [data-mact=chg]'); cierto(/Vanilla Expanded Framework Actualizado ayer/.test(await m.texto('#ml-head')) && /Rimfeller Quitado hace 3 días/.test(await m.texto('#ml-head')), 'no dice cuáles');
      await m.pulsa('#ml-head [data-news]'); cierto((await m.llamadas()).some((x) => /window\.open https:\/\/steamcommunity\.com\/sharedfiles\/filedetails\/changelog\/1561769193/.test(x)), 'no abre lo que trae'); await m.pulsa('#ml-head [data-sub]'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no lo vuelve a poner');
      await abre(m, p); await dentro(m); await m.hasta(() => m.hay('#ml-head [data-mact=hide-chg]'), 'no avisa'); await m.pulsa('#ml-head [data-mact=hide-chg]'); cierto(!(await m.hay('#ml-head [data-mact=chg]')), 'la X no lo quita'); await abre(m, p); await dentro(m); await espera(300); cierto(!(await m.hay('#ml-head [data-mact=chg]')), 'vuelve a salir');
    } },
  { donde: 'Ficha de un mod', boton: 'Tus etiquetas', debe: 'se ponen con Intro o coma y se quitan con la X', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await espera(500); await m.escribe('#md-tag', '#gráficos'); await m.tecla('Enter'); await m.hasta(() => m.hay('#mod-detail [data-muntag="gráficos"]'), 'no la pone'); await espera(150); await m.escribe('#md-tag', 'probar'); await m.tecla(','); await m.hasta(() => m.hay('#mod-detail [data-muntag=probar]'), 'con coma no la pone'); await espera(150); await m.pulsa('#mod-detail [data-muntag="gráficos"]'); await m.hasta(async () => !(await m.hay('#mod-detail [data-muntag="gráficos"]')), 'no la quita'); igual((await args(m, 'SetModTags')).pop(), [[HUGS], [], ['gráficos']]); } },
  { donde: 'Ficha de un mod', boton: 'Etiqueta a medio escribir, y llegan los datos del mod', debe: 'se puede seguir escribiendo',
    async prueba(m, p) { await m.js(`window.__falso.ModInfo = async (r, ...a) => { await new Promise((s) => setTimeout(s, 900)); return r(...a); }`); await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.escribe('#md-tag', 'gráf'); await espera(1300); await p.escribir('icos'); igual(await m.valor('#md-tag'), 'gráficos', 'etiqueta'); } },
  { donde: 'Ficha de un mod', boton: 'En tus presets', debe: 'lleva a ese preset', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.pulsa('#mod-detail [data-goto-preset=p1]'); igual(await m.texto('#mod-detail h2'), 'Medieval tranquilo'); } },
  { donde: 'Ficha de un mod', boton: 'Etiqueta del Workshop', debe: 'deja solo los mods que la tienen', async prueba(m) { await dentro(m); await m.pulsa(mod(HARMONY, '.mn')); await m.pulsa('#mod-detail [data-wtag=Library]'); igual(await mods(m), [HARMONY]); igual(await lista(m, '#mod-active .chip'), ['Library']); } },
  { donde: 'Ficha de un mod', boton: 'Etiqueta del Workshop, abierto desde un preset', debe: 'enseña los mods con esa etiqueta',
    async prueba(m) { await dentro(m, 294100, 'presets'); await m.pulsa('#mod-list [data-preset=p1] .pn'); await m.pulsa(`#mod-detail [data-rmod="${HARMONY}"] .rn`); await m.hasta(() => m.hay('#mod-detail [data-wtag=Library]'), 'no sale la etiqueta'); await m.pulsa('#mod-detail [data-wtag=Library]'); await espera(150); cierto((await m.atributo('#mod-tab [data-v=presets]', 'class') || '').includes('on') === false, 'se queda en Presets sin decir nada'); } },
  { donde: 'Ficha de un mod', boton: 'Sin Internet', debe: 'dice que no se han podido traer sus datos',
    async prueba(m) { await m.js(`window.__falso.ModInfo = async () => { throw 'No hay conexión con steamcommunity.com'; }`); await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await espera(300); const t = await m.texto('#mod-detail'); cierto(!/Todavía no tiene comentarios/.test(t) && /conexión|no se ha podido/i.test(t), 'no lo dice'); } },
  { donde: 'Menú de un mod', boton: 'Clic derecho y ⋮', debe: 'cada opción hace lo que dice',
    async prueba(m) {
      await dentro(m); await m.derecho(mod(HUGS, '.mn')); igual(await lista(m, '#ctx button'), ['Quitar', 'Añadir a un preset…', 'Abrir en Steam', 'Abrir en el navegador', 'Ver qué trae cada actualización', 'Abrir su carpeta', 'Copiar el enlace']);
      await m.pulsa(op('Copiar el enlace')); igual(await args(m, 'CopyText'), [['https://steamcommunity.com/sharedfiles/filedetails/?id=' + HUGS]]); await m.pulsa(mod(HUGS, '[data-mmenu]')); await m.pulsa(op('Añadir a un preset')); await m.hasta(() => m.hay(op('Un preset nuevo')), 'no salen los presets'); await m.pulsa(op('Un preset nuevo')); igual(await m.cuantos('#mpr-mods .prev-list > div'), 1); await m.tecla('Escape');
      await m.derecho(mod(HUGS, '.mn')); await m.pulsa(op('Añadir a un preset')); await m.hasta(() => m.hay(op('Lo de Ana')), 'no salen los presets'); igual(await m.js(`[...document.querySelectorAll('#ctx button')].map((b) => b.disabled)`), [false, true, false], 'el que ya lo tiene, apagado'); await m.pulsa(op('Lo de Ana')); await aviso(m, /Añadido a «Lo de Ana»/); igual((await args(m, 'SavePreset'))[0][0].mods.length, 4); await boton(m, 'Deshacer'); await m.hasta(async () => (await args(m, 'RestorePreset')).length === 1, 'no se deshace'); igual((await args(m, 'RestorePreset'))[0][0].mods.length, 3);
    } },
  { donde: 'Visor de imágenes', boton: 'Miniatura · ‹ › · flechas · Esc', debe: 'se abre en esa imagen, da la vuelta y se cierra',
    async prueba(m) {
      await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.hasta(() => m.hay('#mod-detail .gal [data-gal="1"]'), 'no salen'); await m.pulsa('#mod-detail .gal [data-gal="1"]'); igual(await m.texto('#lb-count'), '2 de 3'); await m.pulsa('#lb-next'); igual(await m.texto('#lb-count'), '3 de 3'); await m.pulsa('#lb-next'); igual(await m.texto('#lb-count'), '1 de 3'); await m.pulsa('#lb-prev'); igual(await m.texto('#lb-count'), '3 de 3');
      await m.tecla('ArrowLeft'); igual(await m.texto('#lb-count'), '2 de 3'); await m.pulsa('#lb-open'); cierto(await m.llamo('window.open https://images.steamusercontent.com/ugc/1/A/'), 'no abre la imagen'); await m.tecla('Escape'); cierto(!(await abierta(m, '#lightbox')), 'Esc no cierra'); await m.pulsa('#mod-detail .hero-gal'); await m.pulsa('#lb-close'); cierto(!(await abierta(m, '#lightbox')), 'el botón no cierra');
    } },
];

const buscarCasos = [
  { donde: 'Mods › Workshop', boton: 'Buscar e Intro', debe: 'busca ese texto, por parecido, y dice cuántos hay',
    async prueba(m) { await dentro(m, 294100, 'search'); igual((await args(m, 'ModsSearch'))[0][1].text, ''); await m.escribe('#mod-q', 'cañón 😀'); await m.tecla('Enter'); await m.hasta(async () => (await titulos(m))[0]?.startsWith('cañón 😀'), 'no busca'); const u = (await args(m, 'ModsSearch')).pop()[1]; igual([u.text, u.sort, u.cursor], ['cañón 😀', 'relevance', '']); igual(await estadoMods(m), '340 mods'); await m.tecla('Escape'); await m.hasta(async () => (await titulos(m))[0]?.startsWith('Mejor'), 'Esc no quita la búsqueda'); } },
  { donde: 'Mods › Workshop', boton: 'X de la búsqueda', debe: 'vuelve a enseñar los populares, como Esc',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.escribe('#mod-q', 'armadura'); await m.tecla('Enter'); await m.hasta(async () => (await titulos(m))[0]?.startsWith('armadura'), 'no busca'); await m.pulsa('[data-clear=mod-q]'); await espera(900); cierto(!(await titulos(m))[0].startsWith('armadura'), 'siguen los de «armadura»'); } },
  { donde: 'Mods › Workshop', boton: 'Salir de la pestaña y volver', debe: 'el texto y los resultados van a juego',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.escribe('#mod-q', 'armadura'); await m.tecla('Enter'); await m.hasta(async () => (await titulos(m))[0]?.startsWith('armadura'), 'no busca'); await m.pulsa('#mod-tab [data-v=subs]'); await m.pulsa('#mod-tab [data-v=search]'); await espera(700); igual(await m.valor('#mod-q') === 'armadura', (await titulos(m))[0].startsWith('armadura'), 'texto puesto y resultados suyos'); } },
  { donde: 'Mods › Workshop', boton: 'Cargar más', debe: 'añade otra página, sin repetir, hasta que no hay más', async prueba(m) { await dentro(m, 294100, 'search'); for (const n of [24, 36]) { await m.pulsa('#mod-list [data-mact=search-more]'); await m.hasta(async () => (await mods(m)).length === n, 'no llega a ' + n); } igual(new Set(await mods(m)).size, 36); cierto(!(await m.hay('#mod-list [data-mact=search-more]')), 'sigue ofreciendo más'); } },
  { donde: 'Mods › Workshop', boton: 'Cargar más, si falla', debe: 'dice por qué',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.js(`window.__falso.ModsSearch = async () => { throw 'Steam no contesta'; }`); await m.pulsa('#mod-list [data-mact=search-more]'); await espera(400); cierto(/Steam no contesta/.test(await m.texto('#mod-list')) || (await avisos(m)).some((t) => /Steam no contesta/.test(t)), 'no lo dice'); } },
  { donde: 'Mods › Workshop', boton: 'Ordenar y periodo', debe: 'vuelve a buscar con ese orden y se guarda', async prueba(m) { await dentro(m, 294100, 'search'); for (const v of ['votes', 'subs', 'recent', 'updated', 'trend']) { await pon(m, '#ms-sort', v); await espera(520); igual((await args(m, 'ModsSearch')).pop()[1].sort, v); } await pon(m, '#ms-days', '30'); await espera(520); igual((await args(m, 'ModsSearch')).pop()[1].days, 30); igual(await m.js(`[localStorage.getItem('tg:modSort'), localStorage.getItem('tg:modDays')]`), ['"trend"', '30']); } },
  { donde: 'Mods › Workshop', boton: 'Filtros › Etiqueta', debe: 'un clic la pide, otro la excluye y otro la olvida', async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-fbtn'); const u = async () => { await espera(600); const x = (await args(m, 'ModsSearch')).pop()[1]; return [x.tags, x.exclude]; }; await m.pulsa(filtro('stag', 'Armas')); igual(await u(), [['Armas'], []]); igual((await mods(m)).length, 2); await m.pulsa(filtro('stag', 'Armas')); igual(await u(), [[], ['Armas']]); igual((await mods(m)).length, 10); await m.pulsa(filtro('stag', 'Armas')); igual(await u(), [[], []]); } },
  { donde: 'Mods › Workshop', boton: 'Filtros › + otra etiqueta', debe: 'busca con la que se escribe', async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-fbtn'); await m.escribe('#ms-tagin', 'Clima'); await m.tecla('Enter'); await espera(600); igual((await args(m, 'ModsSearch')).pop()[1].tags, ['Clima']); igual((await mods(m)).length, 2); } },
  { donde: 'Mods › Workshop', boton: 'Dos etiquetas seguidas', debe: 'busca con las dos',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('stag', 'Armas'), { espera: 0 }); await m.pulsa(filtro('stag', '1.4')); await espera(1300); igual((await args(m, 'ModsSearch')).pop()[1].tags, ['Armas', '1.4'], 'etiquetas que se buscan'); } },
  { donde: 'Mods › Workshop', boton: 'Buscar otra cosa mientras busca', debe: 'acaba con los resultados de lo último',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.escribe('#mod-q', 'casa'); await m.tecla('Enter'); await m.escribe('#mod-q', 'casco'); await m.tecla('Enter'); await espera(1300); cierto((await titulos(m))[0]?.startsWith('casco'), 'salen los de «casa»'); } },
  { donde: 'Mods › Workshop', boton: 'Quitar los filtros mientras busca', debe: 'busca sin ellos',
    async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('stag', 'Armas'), { espera: 0 }); await m.pulsa('#mod-filters [data-mact=clear-filters]'); await espera(1500); cierto(!/buscando/.test(await estadoMods(m)), 'sigue «buscando…»'); await m.escribe('#mod-q', 'casa'); await m.tecla('Enter'); await m.hasta(async () => (await titulos(m))[0]?.startsWith('casa'), 'ya no busca'); } },
  { donde: 'Mods › Workshop', boton: 'Cambiar de juego mientras busca', debe: 'busca en el Workshop del otro juego',
    async prueba(m) { await dentro(m); await m.pulsa('#mod-tab [data-v=search]', { espera: 20 }); await m.elige('#mod-game', '108600'); await espera(2000); igual((await mods(m)).length, 12, 'mods'); } },
  { donde: 'Mods › Workshop', boton: 'Sin los que ya tengo', debe: 'quita de la lista los suscritos', async prueba(m) { await m.js(`window.__falso.ModsSearch = async (r, ...a) => { const d = await r(...a); d.mods.slice(0, 5).forEach((x) => { x.subscribed = true; }); return d; }`); await dentro(m, 294100, 'search'); await m.pulsa('#mod-fbtn'); await m.pulsa(filtro('s.hideMine', '1')); igual((await mods(m)).length, 7); await m.pulsa('#mod-filters [data-mact=close-filters]'); await m.pulsa('#mod-active [data-rmf="s.hideMine"]'); igual((await mods(m)).length, 12); } },
  { donde: 'Mods › Workshop', boton: '+ de un resultado', debe: 'suscribe y lo marca, sin perder la lista', async prueba(m) { await dentro(m, 294100, 'search'); const [id] = await mods(m); await m.pulsa(mod(id, '[data-sub]')); await aviso(m, /^Suscrito a «/); await m.hasta(async () => /Suscrito/.test(await m.texto(mod(id))), 'no lo marca'); igual((await mods(m)).length, 12); } },
  { donde: 'Mods › Workshop', boton: 'Suscribirse a varios elegidos', debe: 'con más de tres pregunta, dice cuánto ocupan y añade lo que necesitan', async prueba(m) { await dentro(m, 294100, 'search'); await elige(m, (await mods(m)).slice(0, 4)); await m.pulsa('#mod-bulk [data-mact=sub-checked]'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta'); igual(await m.texto('#mc-title'), '¿Suscribirse a 4 mods?'); cierto(/30,5 MB/.test(await m.texto('#mc-text')), 'no dice cuánto ocupan'); cierto(/Biblioteca común/.test(await m.texto('#mc-text')), 'no dice qué más necesitan'); igual(await m.texto('#mc-go'), 'Añadir los 5'); await m.pulsa('#mc-go'); await aviso(m, /5 mods suscritos/); } },
  { donde: 'Mods › Workshop', boton: '⋮ de la búsqueda', debe: 'abre el Workshop en el navegador o vuelve a buscar', async prueba(m) { await dentro(m, 294100, 'search'); await m.pulsa('#mod-actions [data-mact=search-menu]'); await m.pulsa(op('Abrir el Workshop')); cierto(await m.llamo('window.open https://steamcommunity.com/app/294100/workshop/'), 'no lo abre'); const n = (await args(m, 'ModsSearch')).length; await m.pulsa('#mod-actions [data-mact=search-menu]'); await m.pulsa(op('Volver a buscar')); igual((await args(m, 'ModsSearch')).length, n + 1); } },
  { donde: 'Mods › Workshop', boton: 'Si no se puede buscar', debe: 'dice por qué y ofrece qué hacer', async prueba(m) { await m.js(`window.__falso.ModsSearch = async () => { throw 'Steam está cerrado'; }`); await dentro(m); await m.pulsa('#mod-tab [data-v=search]'); await m.hasta(async () => /Steam está cerrado/.test(await m.texto('#mod-list')), 'no lo dice'); const n = (await args(m, 'ModsSearch')).length; await m.pulsa('#mod-list [data-mact=search-retry]'); igual((await args(m, 'ModsSearch')).length, n + 1); } },
];

const ANA = '#mod-list [data-preset=p2]', MIO = '#mod-list [data-preset=p1]';
const enPresets = (m) => dentro(m, 294100, 'presets');
const copias = async (m) => { if (!(await m.hay('#mod-list [data-preset=p4]'))) await m.pulsa('#mod-list [data-fold=p-autos] summary'); };
const comparte = async (m, que) => { await m.pulsa('#mod-detail [data-pshare]'); await m.pulsa(op(que)); };
const presetsCasos = [
  { donde: 'Mods › Presets', boton: 'Buscar', debe: 'por nombre, quién lo pasó, notas y etiqueta', async prueba(m) { await enPresets(m); for (const [q, sale] of [['ana', ['Lo de Ana']], ['sin prisas', ['Medieval tranquilo']], ['#coop', ['Lo de Ana']], ['TRANQUÍLO', ['Medieval tranquilo']]]) { await m.escribe('#mod-q', q); await espera(100); igual(await presets(m), sale, `«${q}»`); } await m.escribe('#mod-q', 'zzz'); await espera(100); cierto(/Ningún preset coincide/.test(await m.texto('#mod-list')), 'no lo dice'); } },
  { donde: 'Mods › Presets', boton: 'Filtros y orden', debe: 'dejan y ordenan lo que dicen', async prueba(m) { await enPresets(m); await m.pulsa('#mod-fbtn'); for (const [k, v, sale] of [['p.kind', 'mine', ['Medieval tranquilo']], ['p.kind', 'received', ['Lo de Ana']], ['p.from', 'Ana', ['Lo de Ana']]]) { await m.pulsa(filtro(k, v)); igual(await presets(m), sale, v); } await m.pulsa('#mod-filters [data-mact=clear-filters]'); await m.pulsa(filtro('p.kind', 'auto')); igual((await presets(m)).length, 1); await m.pulsa('#mod-filters [data-mact=clear-filters]'); await m.pulsa(filtro('p.tags', 'medieval')); igual(await presets(m), ['Medieval tranquilo']); await m.pulsa(filtro('p.tags', 'medieval')); await pon(m, '#mp-sort', 'name'); igual((await presets(m)).slice(0, 2), ['Lo de Ana', 'Medieval tranquilo']); await pon(m, '#mp-sort', 'mods'); igual((await presets(m))[0], 'Medieval tranquilo'); await pon(m, '#mp-sort', 'have'); igual((await presets(m))[0], 'Medieval tranquilo'); } },
  { donde: 'Mods › Presets', boton: 'Activar y jugar', debe: 'enseña qué pone y qué quita, manda justo eso, espera a que se bajen y abre el juego',
    async prueba(m) {
      await m.js(`window.__listos = 0; window.__falso.ModsReady = async (r, app, ids) => ({ total: ids.length, ready: window.__listos ? ids.length : ids.length - 1, waiting: [] })`);
      await enPresets(m); await m.pulsa(ANA + ' [data-pplay]'); igual(await m.texto('#mc-title'), '¿Activar «Lo de Ana»?'); igual(await lista(m, '#mc-text .plan .fact b'), ['+1', '−4', '2']); cierto(/menú «Mods»/.test(await m.texto('#mc-text')), 'no avisa de que RimWorld pide marcarlos'); await m.pulsa('#mc-go');
      await m.hasta(async () => /Bajando los mods/.test(await m.texto('#mg-title')), 'no dice que se están bajando', 8000); igual(await args(m, 'PlayGame'), [], 'abre el juego antes de tiempo'); const [, a, u] = (await args(m, 'ModsChange'))[0]; igual([a, u.sort()], [[PREPARE], [HUGS, 1561769193, 2023507013, 3000000001].sort()]);
      await m.js('window.__listos = 1'); await m.hasta(async () => (await args(m, 'PlayGame')).length === 1, 'no abre el juego al terminar', 6000); igual((await args(m, 'PlayGame'))[0], [294100, '']); cierto(!(await abierta(m, '#m-progress')), 'la espera se queda puesta');
    } },
  { donde: 'Mods › Presets', boton: 'Activar y jugar › No jugar ahora', debe: 'deja los mods puestos y no abre el juego',
    async prueba(m) { await m.js(`window.__falso.ModsReady = async (r, app, ids) => ({ total: ids.length, ready: 0, waiting: [] })`); await enPresets(m); await m.pulsa(ANA + ' [data-pplay]'); await m.pulsa('#mc-go'); await m.hasta(async () => /Bajando los mods/.test(await m.texto('#mg-title')), 'no espera', 8000); await m.pulsa('#mg-stop'); await aviso(m, /Mods activados\. El juego no se ha abierto/); await espera(400); igual(await args(m, 'PlayGame'), []); } },
  { donde: 'Mods › Presets', boton: 'Activar y jugar, con todo puesto y bajado', debe: 'abre el juego directamente',
    async prueba(m) { await m.js(`window.__falso.ModsReady = async (r, app, ids) => ({ total: ids.length, ready: ids.length, waiting: [] }); window.__falso.Presets = async (r) => (await r()).map((p) => p.id === 'p1' ? { ...p, mods: [${[HARMONY, HUGS, DUBS, 1561769193, 2023507013, 3000000001].map((id) => `{ id: ${id}, title: 'x' }`)}] } : p)`); await enPresets(m); await m.pulsa(MIO + ' [data-pplay]'); await m.hasta(async () => (await args(m, 'PlayGame')).length === 1, 'no abre el juego'); igual(await args(m, 'ModsChange'), []); } },
  { donde: 'Mods › Presets', boton: '⋮ › Activar sin jugar › Deshacer', debe: 'los cambia y deja volver a como estaba',
    async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' [data-pmenu]'); await m.pulsa(op('Activar sin jugar')); await m.pulsa('#mc-go'); await aviso(m, /1 mod suscrito · 4 suscripciones quitadas/, 8000); igual(await args(m, 'PlayGame'), []); await boton(m, 'Deshacer'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 2, 'no se deshace'); const [, a, u] = (await args(m, 'ModsChange'))[1]; igual([a.sort(), u], [[HUGS, 1561769193, 2023507013, 3000000001].sort(), [PREPARE]]); } },
  { donde: 'Mods › Presets', boton: 'Activar › Solo añadir, sin quitar nada', debe: 'solo suscribe', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' [data-pplay]'); await m.pulsa('#mc-alt'); await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no los pone'); igual((await args(m, 'ModsChange'))[0], [294100, [PREPARE], []]); } },
  { donde: 'Mods › Presets', boton: 'Doble clic en la tarjeta', debe: 'lo mismo que «Activar y jugar»', async prueba(m) { await enPresets(m); await m.doble(ANA + ' .pn', { espera: 200 }); igual(await m.texto('#mc-title'), '¿Activar «Lo de Ana»?'); } },
  { donde: 'Mods › Presets', boton: '⋮ › Añadir los que me faltan', debe: 'suscribe a los que faltan sin quitar, y si los tienes todos lo dice', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await m.pulsa('#mod-detail [data-pmenu]'); await m.pulsa(op('Añadir los que me faltan')); igual(await m.texto('#mc-go'), 'Añadir'); await m.pulsa('#mc-go'); igual((await args(m, 'ModsChange'))[0], [294100, [PREPARE], []]); await espera(900); await m.pulsa(MIO + ' .pn'); await m.pulsa('#mod-detail [data-pmenu]'); await m.pulsa(op('Añadir los que me faltan')); await aviso(m, /Ya tienes todos sus mods/); } },
  { donde: 'Mods › Presets', boton: 'Casillas › Activar los N juntos', debe: 'junta los mods de los dos', async prueba(m) { await enPresets(m); await m.pulsa(MIO + ' .ckz'); igual(await m.js('document.querySelector("#mod-actions [data-mact=activate-checked]").disabled'), true, 'con uno solo ya se puede'); await m.pulsa(ANA + ' .ckz'); await m.pulsa('#mod-actions [data-mact=activate-checked]'); igual(await m.texto('#mc-title'), '¿Activar 2 presets juntos?'); igual(await lista(m, '#mc-text .plan .fact b'), ['+1', '6']); await m.tecla('Escape'); await m.pulsa('#mod-actions [data-mact=puncheck]'); igual(await m.js('document.querySelectorAll("#mod-list .pcard .ck:checked").length'), 0, '«Ninguno» no los suelta'); cierto(!(await m.hay('#mod-actions [data-mact=activate-checked]')), 'el botón sigue'); } },
  { donde: 'Ficha de un preset', boton: 'Compartir', debe: 'un solo botón con las cuatro formas, y cada una hace lo suyo',
    async prueba(m) {
      await enPresets(m); await m.pulsa(ANA + ' .pn'); await m.pulsa('#mod-detail [data-pshare]'); igual((await lista(m, '#ctx button')).map((t) => t.split(/ (?=La lista con|Mucho|Para listas|Los números)/)[0]), ['Copiar para un chat', 'Copiar solo el código', 'Guardar como archivo…', 'Copiar la lista para un servidor']);
      await m.pulsa(op('Copiar para un chat')); await aviso(m, /Preset copiado: pégalo en el chat/); await comparte(m, 'Copiar solo el código'); await aviso(m, /^Código copiado/); igual(await args(m, 'PresetText'), [['p2', true], ['p2', false]]); cierto((await args(m, 'CopyText'))[0][0].includes('TGP1:'), 'no copia el código');
      await comparte(m, 'Guardar como archivo'); igual(await args(m, 'ExportPresetFile'), [['p2']]); await aviso(m, /^Preset guardado$/); await comparte(m, 'Copiar la lista para un servidor'); igual(await args(m, 'PresetServerList'), [['p2']]); await aviso(m, /Lista copiada/); cierto(/^\d+(;\d+)*$/.test((await args(m, 'CopyText')).pop()[0]), 'no son los números');
    } },
  { donde: 'Mods › Presets', boton: 'Menú (⋮ y clic derecho)', debe: 'duplica, comparte y borra, y borrar se puede deshacer', async prueba(m) { await enPresets(m); await m.derecho(ANA + ' .pn'); igual(await lista(m, '#ctx button'), ['Activar y jugar', 'Activar sin jugar', 'Añadir los que me faltan, sin quitar nada', 'Compartir…', 'Duplicar', 'Borrar']); await m.pulsa(op('Duplicar')); await m.hasta(async () => (await presets(m)).includes('Lo de Ana (copia)'), 'no lo duplica'); await m.pulsa(ANA + ' [data-pmenu]'); await m.pulsa(op('Compartir')); await m.hasta(() => m.hay(op('Copiar para un chat')), 'no enseña cómo'); await m.tecla('Escape'); await m.pulsa(ANA + ' [data-pmenu]'); await m.pulsa(op('Borrar')); await aviso(m, /«Lo de Ana» borrado/); igual(await args(m, 'DeletePreset'), [['p2']]); await m.hasta(async () => !(await presets(m)).includes('Lo de Ana'), 'sigue ahí'); await boton(m, 'Deshacer'); await m.hasta(async () => (await presets(m)).includes('Lo de Ana'), 'no vuelve'); igual((await args(m, 'RestorePreset'))[0][0].id, 'p2'); } },
  { donde: 'Ficha de un preset', boton: 'Nombre, quién lo hizo, quién te lo pasó y notas', debe: 'se guardan al salir y salen en la tarjeta; sin nombre no', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); await m.escribe('#pd-name', 'Noches con Íñigo 🎲'); await m.tecla('Enter'); await m.hasta(async () => (await presets(m)).includes('Noches con Íñigo 🎲'), 'la tarjeta no cambia'); await m.escribe('#pd-from', 'Marta'); await m.tecla('Enter'); await m.hasta(async () => /de Marta/.test(await m.texto(ANA)), 'quién lo pasó'); await m.escribe('#pd-notes', 'Los viernes'); await m.pulsa('.titlebar .brand'); await espera(100); const u = (await args(m, 'SavePreset')).pop()[0]; igual([u.id, u.name, u.from, u.notes, u.mods.length], ['p2', 'Noches con Íñigo 🎲', 'Marta', 'Los viernes', 3]); await m.escribe('#pd-name', '   '); await m.tecla('Enter'); await aviso(m, /necesita un nombre/); igual(await m.valor('#pd-name'), 'Noches con Íñigo 🎲'); } },
  { donde: 'Ficha de un preset', boton: 'Notas a medio escribir, y llegan los datos de sus mods', debe: 'se puede seguir escribiendo', async prueba(m, p) { await m.js(`window.__falso.ModDetails = async (r, ...a) => { await new Promise((s) => setTimeout(s, 900)); return r(...a); }`); await enPresets(m); await m.pulsa(ANA + ' .pn'); await m.escribe('#pd-notes', 'Uno'); await espera(1300); await p.escribir(' y dos'); igual(await m.valor('#pd-notes'), 'Uno y dos', 'notas'); } },
  { donde: 'Ficha de una copia automática', boton: 'Ponerle nombre', debe: 'pasa a ser tuya y no se borra sola', async prueba(m) { await enPresets(m); await copias(m); await m.pulsa('#mod-list [data-preset=p4] .pn'); await espera(200); await m.escribe('#pd-name', 'Mi partida buena'); await m.tecla('Enter'); await m.hasta(async () => (await presets(m)).includes('Mi partida buena'), 'no cambia el nombre'); igual((await args(m, 'SavePreset')).pop()[0].auto, false, 'automática'); } },
  { donde: 'Ficha de un preset', boton: 'Etiquetas', debe: 'se ponen y se quitan', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); await m.escribe('#pd-tag', '#server'); await m.tecla('Enter'); await m.hasta(() => m.hay('#mod-detail [data-puntag=server]'), 'no la pone'); await espera(100); await m.pulsa('#mod-detail [data-puntag=coop]'); await m.hasta(async () => !(await m.hay('#mod-detail [data-puntag=coop]')), 'no la quita'); igual((await args(m, 'SavePreset')).pop()[0].tags, ['ligero', 'server']); } },
  { donde: 'Ficha de un preset', boton: 'X de un mod', debe: 'lo saca del preset, y el último no se puede', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); for (const n of [2, 1]) { await m.pulsa('#mod-detail [data-prm]'); await m.hasta(async () => (await m.cuantos('#mod-detail [data-prm]')) === n, 'no lo saca'); await espera(80); } await m.pulsa('#mod-detail [data-prm]'); await aviso(m, /necesita al menos un mod/); igual(await m.cuantos('#mod-detail [data-prm]'), 1); } },
  { donde: 'Ficha de un preset', boton: 'X de un mod › Deshacer', debe: 'lo vuelve a poner', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); await m.pulsa('#pd-mods [data-prm]'); await m.hasta(async () => (await m.cuantos('#pd-mods [data-prm]')) === 2, 'no lo saca'); await boton(m, 'Deshacer'); await m.hasta(async () => (await m.cuantos('#pd-mods [data-prm]')) === 3, 'no vuelve'); } },
  { donde: 'Ficha de un preset', boton: 'Comparar con lo que tengo', debe: 'dice lo que falta y lo que sobra; se pone un mod, se añade otro al preset o se guarda lo que tienes ahora',
    async prueba(m) {
      await enPresets(m); await m.pulsa(ANA + ' .pn'); await m.hasta(() => m.hay('#mod-detail [data-fold=p-cmp] .cmp-h'), 'no compara'); igual(await lista(m, '#mod-detail .cmp-h'), ['Solo en el preset1', 'Solo puestos4']);
      await m.pulsa(`#mod-detail [data-padd1="${HUGS}"]`); await aviso(m, /Añadido a «Lo de Ana»/); igual((await args(m, 'SavePreset')).pop()[0].mods.length, 4); await m.hasta(async () => (await lista(m, '#mod-detail .cmp-h'))[1] === 'Solo puestos3', 'la comparación no cambia');
      await m.pulsa('#mod-detail [data-mact=p-sync]'); await m.hasta(async () => /Tienes justo estos mods/.test(await m.texto('#mod-detail')), 'no queda igual'); const g = await args(m, 'SavePreset'); cierto(g.some(([x]) => x.auto && /como estaba/.test(x.name)), 'no guarda antes una copia'); igual(g.pop()[0].mods.length, 6);
    } },
  { donde: 'Ficha de un preset', boton: 'Mods que ya no existen › Quitarlos', debe: 'lo dice y los saca del preset',
    async prueba(m) { await m.js(`window.__falso.ModDetails = async (r, a, ids) => (await r(a, ids)).map((x) => x.id === ${DUBS} ? { ...x, missing: true } : x)`); await enPresets(m); await m.pulsa(ANA + ' .pn'); await m.hasta(() => m.hay('#mod-detail [data-mact=p-clean]'), 'no lo dice'); await m.pulsa('#mod-detail [data-mact=p-clean]'); await m.hasta(async () => (await m.cuantos('#pd-mods [data-prm]')) === 2, 'no lo saca'); cierto(!(await args(m, 'SavePreset')).pop()[0].mods.some((x) => x.id === DUBS), 'sigue en el preset'); } },
  { donde: 'Ficha de un preset', boton: 'Mod del preset', debe: 'abre su ficha', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); await m.pulsa(`#mod-detail [data-rmod="${DUBS}"] .rn`); await m.hasta(async () => (await m.texto('#mod-detail h2')) === 'Dubs Bad Hygiene', 'no la abre'); } },
  { donde: 'Ficha de un preset', boton: '‹ Volver al preset (botón, Esc y atrás del ratón)', debe: 'vuelve al preset del que se venía', async prueba(m) {
    await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); const entra = async () => { await m.pulsa(`#pd-mods [data-rmod="${DUBS}"] .rn`); await m.hasta(async () => (await m.texto('#mod-detail h2')) === 'Dubs Bad Hygiene', 'no abre el mod'); }, vuelve = (q) => m.hasta(async () => (await m.texto('#mod-detail h2')) === 'Lo de Ana', q);
    await entra(); igual(await m.texto('#mod-detail [data-mact=card-back]'), 'Lo de Ana'); await m.pulsa('#mod-detail [data-mact=card-back]'); await vuelve('el botón no vuelve'); await entra(); await m.tecla('Escape'); await vuelve('Esc no vuelve');
    await entra(); await m.js(`document.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true }))`); await vuelve('el botón «atrás» del ratón no vuelve');
  } },
  { donde: 'Nuevo preset', boton: 'Con lo que tengo ahora', debe: 'pide nombre y lo guarda con esos mods', async prueba(m) { await enPresets(m); await m.pulsa('#mod-actions [data-mact=new-menu]'); igual(await m.cuantos('#ctx button'), 3); await m.pulsa(op('Con lo que tengo ahora')); await espera(80); await m.pulsa('#mpr-go'); cierto(/Ponle un nombre/.test(await m.texto('#mpr-form')), 'no lo pide'); await m.escribe('#mpr-name', 'Lo de hoy'); await m.escribe('#mpr-tags', '#uno, dos  tres'); await m.pulsa('#mpr-mods [data-drm]'); igual(await m.cuantos('#mpr-mods .prev-list > div'), 5); await m.pulsa('#mpr-go'); await aviso(m, /^Preset guardado$/); const u = (await args(m, 'SavePreset'))[0][0]; igual([u.name, u.tags, u.mods.length, u.author, u.appid], ['Lo de hoy', ['uno', 'dos', 'tres'], 5, 'NightOwl', 294100]); igual(await m.texto('#mod-detail h2'), 'Lo de hoy'); } },
  { donde: 'Pegar un preset', boton: 'Leer, y pulsar enseguida en otro campo', debe: 'el cursor se queda donde se ha pulsado y lo escrito va ahí',
    async prueba(m, p) {
      await enPresets(m); await m.pulsa('#mod-actions [data-mact=new-menu]'); await m.pulsa(op('Pegar uno')); await m.escribe('#mp-text', `Mira «Noche de zombis»\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=${HUGS}`);
      await alAbrir(m, '#m-preset', '#mpr-from'); await m.pulsa('#mp-go'); await m.hasta(() => abierta(m, '#m-preset'), 'no lo lee'); await espera(200); await p.escribir('Marta'); await espera(60);
      igual([await m.valor('#mpr-name'), await m.valor('#mpr-from')], ['Noche de zombis', 'Marta'], 'lo escrito');
    } },
  { donde: 'Pegar un preset', boton: 'Leer', debe: 'con algo sin mods lo dice; con enlaces enseña lo recibido y lo guarda', async prueba(m) { await enPresets(m); await m.pulsa('#mod-actions [data-mact=new-menu]'); await m.pulsa(op('Pegar uno')); await m.pulsa('#mp-go'); await m.hasta(async () => /No he encontrado ningún mod/.test(await m.texto('#mp-err')), 'vacío: no lo dice'); await m.escribe('#mp-text', `Mira «Noche de zombis»\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=${HUGS}\n${HARMONY}`); await m.tecla('Enter', { mods: 2 }); await m.hasta(() => abierta(m, '#m-preset'), 'Ctrl+Intro no lo lee'); igual([await m.texto('#mpr-title'), await m.valor('#mpr-name'), await m.cuantos('#mpr-mods .prev-list > div')], ['Preset recibido', 'Noche de zombis', 2]); await m.escribe('#mpr-from', 'Marta'); await m.pulsa('#mpr-go'); await aviso(m, /Preset «Noche de zombis» guardado/); igual((await args(m, 'SavePreset'))[0][0].from, 'Marta'); igual(await args(m, 'ModsChange'), [], 'cambia mods sin pedirlo'); } },
  { donde: 'Pegar un preset', boton: 'Guardar y jugar…', debe: 'lo guarda, enseña qué pone y qué quita y, al decir que sí, lo hace y abre el juego', en: G({ plegado: true }),
    async prueba(m) {
      await irMods(m); cierto(/¿Te han pasado una lista de mods\?/.test(await m.texto('#mod-detail')), 'no se entiende dónde ponerla'); await m.pulsa('#mod-detail [data-mact=paste]'); cierto(/Un preset es una lista de mods/.test(await m.texto('#m-paste')), 'no dice qué es un preset');
      await m.escribe('#mp-text', `Mira «Noche de zombis»\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=${HUGS}\n${HARMONY}`); await m.pulsa('#mp-go'); await m.hasta(() => abierta(m, '#m-preset'), 'no lo lee');
      cierto(!(await m.hay('#mpr-author')) && !(await m.hay('#mpr-tags')), 'pide de entrada lo que no hace falta'); await m.pulsa('#mpr-play'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta', 6000);
      igual(await m.texto('#mc-title'), '¿Activar «Noche de zombis»?'); igual((await args(m, 'SavePreset')).length, 1); igual(await args(m, 'ModsChange'), [], 'cambia sin preguntar'); await m.pulsa('#mc-go');
      await m.hasta(async () => (await args(m, 'ModsChange')).length === 1, 'no los pone'); await m.hasta(async () => (await args(m, 'PlayGame')).length === 1, 'no abre el juego', 12000); igual((await args(m, 'PlayGame'))[0][0], 294100);
    } },
  { donde: 'Pegar un preset', boton: 'De un juego que no está instalado', debe: 'solo ofrece guardarlo', async prueba(m) {
      await irMods(m); await m.js(`window.__falso.ParsePreset = async (r, t) => { const d = await r(t); d.preset.appid = 1158310; d.preset.game = 'Crusader Kings III'; return d; }`); await m.pulsa('#mod-detail [data-mact=paste]'); await m.escribe('#mp-text', String(HUGS)); await m.pulsa('#mp-go'); await m.hasta(() => abierta(m, '#m-preset'), 'no lo lee');
      cierto(!(await m.hay('#mpr-play')), 'ofrece jugar'); igual(await m.texto('#mpr-go'), 'Guardar preset');
    } },
  { donde: 'Mods', boton: 'Barra de arriba con la ventana pequeña y 900 mods', debe: 'cabe en una fila y no salta al pasar de «Conectado» a «Al día»', en: G({ url: '?grande' }), async prueba(m, p) {
      await p.pide('Emulation.setDeviceMetricsOverride', { width: 1000, height: 660, deviceScaleFactor: 1, mobile: false }); await dentro(m); const alto = () => m.js(`document.querySelector('#v-mods .toolbar').offsetHeight + '/' + Math.round(document.querySelector('#mod-list').getBoundingClientRect().top)`), a = await alto();
      await suelta2s(m); igual(await alto(), a, 'altura'); igual(await m.js(`(() => { const t = document.querySelector('#v-mods .toolbar'); return t.scrollWidth <= t.clientWidth && t.offsetHeight < 60; })()`), true, 'cabe en una fila');
    } },
  { donde: 'Mods › Presets', boton: 'Activar mientras aún se leen los mods', debe: 'espera a saber qué tienes puesto y pregunta una sola vez', async prueba(m) {
      await irMods(m); await m.js(`window.__falso.Mods = async (r, ...a) => { await new Promise((f) => setTimeout(f, 700)); return r(...a); }`); await m.pulsa('#mod-detail [data-home-preset=p2]'); await m.pulsa(ANA + ' .btn.go', { veces: 2 });
      await aviso(m, /Mirando qué mods tienes puestos/); cierto(await m.js('!!document.querySelector(".toast.wait")'), 'sale como si ya estuviera hecho'); cierto(!(await avisos(m)).some((t) => /Necesitas tener el juego/.test(t)), 'dice que no tienes el juego'); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta', 6000); igual(await m.texto('#mc-title'), '¿Activar «Lo de Ana»?');
    } },
  { donde: 'Pegar un preset', boton: 'Abrir un archivo…', debe: 'lo lee; y si no eliges ninguno, se queda igual', async prueba(m) { await enPresets(m); await m.js('window.__falso.ImportPresetFile = async () => null'); await m.pulsa('#mod-actions [data-mact=new-menu]'); await m.pulsa(op('Pegar uno')); await m.pulsa('#mp-file'); await espera(150); cierto((await abierta(m, '#m-paste')) && !(await abierta(m, '#m-preset')), 'no se queda igual'); await m.js('delete window.__falso.ImportPresetFile'); await m.pulsa('#mp-file'); await m.hasta(() => abierta(m, '#m-preset'), 'no lo lee'); } },
  { donde: 'Mods › Presets', boton: 'Número de la pestaña', debe: 'cuenta solo los tuyos, y las copias automáticas se dicen aparte y van plegadas', async prueba(m) { await enPresets(m); igual([await m.texto('#mod-n-presets'), await estadoMods(m)], ['2', '2 presets · 1 copia']); igual(await presets(m), ['Medieval tranquilo', 'Lo de Ana']); await copias(m); igual((await presets(m)).length, 3); } },
  { donde: 'Mods › Presets', boton: 'Si no se pueden leer', debe: 'dice por qué y deja reintentar', async prueba(m) { await m.js(`window.__falso.Presets = async () => { throw 'No se puede leer presets.json'; }`); await enPresets(m); await m.hasta(async () => /No se puede leer presets\.json/.test(await m.texto('#mod-list')), 'no lo dice'); await m.js('delete window.__falso.Presets'); await m.pulsa('#mod-list [data-mact=presets-retry]'); await m.hasta(async () => (await presets(m)).length === 2, 'no los lee'); } },
  { donde: 'Mods › Presets', boton: 'De un juego que no tienes', debe: 'se ven sus presets, pero no se pueden activar', async prueba(m) { await m.js(`window.__falso.Presets = async (r) => [...(await r()), { id: 'x9', appid: 555, game: 'Juego ajeno', name: 'De otro', author: '', from: 'Luis', tags: [], notes: '', mods: [{ id: 5, title: 'Uno' }], created: 1.7e9, updated: 1.7e9, auto: false }]`); await irMods(m); cierto(/No lo tienes/.test(await m.texto('#mod-list [data-mgame="555"]')), 'no lo dice'); await m.pulsa('#mod-list [data-mgame="555"]'); await m.hasta(async () => /no está en tu biblioteca/.test(await m.texto('#mod-list')), 'no lo explica'); await m.pulsa('#mod-list [data-mact=tab-presets]'); await m.pulsa('#mod-list [data-preset=x9] .pn'); igual(await m.js(`[...document.querySelectorAll('#mod-detail .d-actions [data-pact], #mod-list [data-preset=x9] [data-pact]')].map((b) => b.disabled)`), [true, true]); await m.pulsa('#mod-list [data-preset=x9] [data-pmenu]'); igual(await m.js(`[...document.querySelectorAll('#ctx button')].slice(0, 2).map((b) => b.disabled)`), [true, true], 'en el menú'); } },
];

const ajustes = [
  { donde: 'Ajustes', boton: 'Todos los interruptores y opciones', debe: 'salen como están y cada uno se guarda al tocarlo', async prueba(m) { await m.pulsa('#wb-settings'); igual([await m.valor('#s-confirm'), await m.valor('#s-silent'), await m.valor('#s-wsauto'), await m.valor('#s-taskbar')], [true, false, true, false]); igual(await lista(m, '#m-settings .seg button.on'), ['Nada', '5 min', '20 s']); for (const c of ['#s-confirm', '#s-silent', '#s-wsauto', '#s-taskbar']) await m.pulsa(`#m-settings label:has(${c})`); await m.pulsa('#s-after [data-v=minimizar]'); await m.pulsa('#s-lock [data-v="60"]'); await m.pulsa('#s-clip [data-v="90"]'); await espera(80); cierto(/Guardado/.test(await m.texto('#m-settings')), 'no dice que se ha guardado'); const g = await args(m, 'SaveSettings'); igual(g.length, 7, 'veces que guarda'); igual(g[0][0].confirmSwitch, false, 'el primero'); igual(g.pop(), [{ lockMinutes: 60, clipSeconds: 90, afterSwitch: 'minimizar', confirmSwitch: false, workshopManual: true, startSilent: true, taskbarAccounts: true, steamDir: '' }]); await m.tecla('Escape'); await m.pulsa('#wb-settings'); igual(await lista(m, '#m-settings .seg button.on'), ['Minimizarse', '1 h', '90 s'], 'al volver'); } },
  { donde: 'Ajustes', boton: 'Carpeta de Steam: Cambiar… · Automática', debe: 'pone la elegida y vuelve a la automática', async prueba(m) { await m.js(`window.__falso.PickSteamDir = async () => 'D:\\\\Mi Steam'`); await m.pulsa('#wb-settings'); cierto(/\(automática\)/.test(await m.texto('#s-dir')), 'no dice que es automática'); cierto(!(await m.hay('#s-dir-auto')), 'ofrece «Automática» sin hacer falta'); await m.pulsa('#s-dir-pick'); igual(await m.texto('#s-dir'), 'D:\\Mi Steam'); await m.pulsa('#s-dir-auto'); cierto(/\(automática\)/.test(await m.texto('#s-dir')), 'no vuelve'); igual((await args(m, 'SaveSettings')).map(([x]) => x.steamDir), ['D:\\Mi Steam', '']); } },
  { donde: 'Ajustes', boton: 'Si no se puede guardar', debe: 'lo dice y el interruptor vuelve a como estaba', async prueba(m) { await m.js(`window.__falso.SaveSettings = async () => { throw 'No se puede escribir en el disco'; }`); await m.pulsa('#wb-settings'); await m.pulsa('#m-settings label:has(#s-silent)'); await aviso(m, /No se puede escribir en el disco/); igual(await m.valor('#s-silent'), false, 'el interruptor'); cierto(await abierta(m, '#m-settings'), 'se cierra'); } },
  { donde: 'Sin Steam', boton: 'Elegir la carpeta de Steam…', debe: 'la guarda y entra; si no eliges, se queda', async prueba(m) { await emite(m, 'steam', { found: false }); cierto(await m.hay('#v-nosteam.on'), 'no lo dice'); await m.pulsa('#ns-pick'); await espera(80); cierto((await m.hay('#v-nosteam.on')) && !(await args(m, 'SaveSettings')).length, 'guarda sin elegir'); await m.js(`window.__falso.PickSteamDir = async () => 'E:\\\\Steam'`); await m.pulsa('#ns-pick'); await m.hasta(() => m.hay('#v-accounts.on'), 'no entra'); igual((await args(m, 'SaveSettings'))[0][0].steamDir, 'E:\\Steam'); } },
  { donde: 'Sin Steam', boton: 'Ver mis cuentas guardadas', debe: 'enseña las cuentas y sus contraseñas, sin ofrecer entrar', async prueba(m) { await emite(m, 'steam', { found: false }); await m.pulsa('#ns-accounts'); await m.hasta(() => m.hay('#v-accounts.on'), 'no entra'); igual((await cuentas(m)).length, 4); cierto(!(await m.hay('#acc-grid [data-act=switch]')), 'ofrece entrar'); cierto(await m.hay('#acc-nosteam'), 'no dice que falta Steam'); await m.pulsa('#acc-nosteam [data-act]'); cierto(await m.hay('#v-nosteam.on'), 'no se vuelve'); } },
  { donde: 'Sin Steam', boton: 'Buscar otra vez', debe: 'vuelve a buscarlo y entra si lo encuentra', async prueba(m) { await emite(m, 'steam', { found: false }); await m.pulsa('#ns-retry'); await m.hasta(() => m.hay('#v-accounts.on'), 'no entra'); igual((await args(m, 'Init')).length, 2); } },
];

const teclado = [
  { donde: 'Teclado', boton: 'Ctrl+1 · Ctrl+2 · Ctrl+3', debe: 'cambia de pestaña', async prueba(m) { for (const [k, v] of [['2', 'games'], ['3', 'mods'], ['1', 'accounts']]) { await m.tecla(k, { mods: 2 }); cierto(await m.hay(`#v-${v}.on`), 'Ctrl+' + k); } } },
  { donde: 'Teclado', boton: 'Ctrl+F', debe: 'va al buscador de cada pestaña', async prueba(m) { for (const [k, v] of [['1', 'acc-q'], ['2', 'game-q'], ['3', 'mod-q']]) { await m.tecla(k, { mods: 2 }); await m.tecla('f', { mods: 2 }); igual(await m.js('document.activeElement.id'), v); } } },
  { donde: 'Teclado', boton: 'Flechas e Intro en Cuentas', debe: 'mueve la elegida y propone entrar', async prueba(m) { await m.tecla('ArrowRight'); igual(await m.texto('#acc-detail h2'), 'Smurf CS'); await m.tecla('ArrowLeft'); await m.tecla('ArrowLeft'); igual(await m.texto('#acc-detail h2'), 'NightOwl', 'se sale por el principio'); await m.tecla('ArrowRight'); await m.tecla('ArrowDown'); igual(await m.texto('#acc-detail h2'), 'Intercambios', 'abajo'); await m.tecla('Enter'); igual(await m.texto('#mc-title'), '¿Cambiar a Intercambios?'); } },
  { donde: 'Teclado', boton: 'Flechas e Intro en Juegos', debe: 'mueve el elegido y lo abre', async prueba(m) { await irJuegos(m); await m.tecla('ArrowRight'); igual(await m.texto('#game-detail h2'), 'Counter-Strike 2'); await m.tecla('ArrowLeft'); await m.tecla('Enter'); igual(await args(m, 'PlayGame'), [[294100, '']]); } },
  { donde: 'Teclado', boton: 'Flechas en Mods', debe: 'mueven el mod elegido, como en Cuentas y Juegos', async prueba(m) { await dentro(m); await m.pulsa(mod(HARMONY, '.mn')); await m.tecla('ArrowDown'); await espera(100); igual(await m.texto('#mod-detail h2'), 'HugsLib', 'mod'); await m.tecla('End'); igual(await m.texto('#mod-detail h2'), 'Prepare Carefully', 'Fin'); await m.tecla('Home'); igual(await m.texto('#mod-detail h2'), 'Dubs Bad Hygiene', 'Inicio'); } },
  { donde: 'Teclado', boton: 'Esc con los filtros abiertos', debe: 'los cierra en las tres pestañas', async prueba(m) { for (const [v, b, o] of [['accounts', '#acc-more', '#acc-opts'], ['games', '#game-more', '#game-opts']]) { await m.pulsa(`#nav [data-view=${v}]`); await m.pulsa(b); await m.js('document.activeElement.blur()'); cierto(await m.hay(o), v + ': no se abren'); await m.tecla('Escape'); cierto(!(await m.hay(o)), v + ': no se cierran'); } await dentro(m); await m.pulsa('#mod-fbtn'); await m.tecla('Escape'); cierto(!(await m.hay('#mod-opts')), 'mods: no se cierran'); igual((await mods(m)).length, 7, 'se sale del juego'); } },
  { donde: 'Teclado', boton: 'Espacio y Supr en Mods', debe: 'espacio elige y Supr quita la suscripción, con «Deshacer»', async prueba(m) { await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.tecla(' '); igual(await m.texto('#mod-bulk .pickbtn b'), '1', 'elegidos'); await m.tecla(' '); cierto(!(await m.hay('#mod-bulk')), 'no lo suelta'); await m.tecla('Delete'); await aviso(m, /«HugsLib» quitado/); igual(await args(m, 'ModsChange'), [[294100, [], [HUGS]]]); } },
  { donde: 'Teclado', boton: 'Flechas e Intro en los juegos con mods y en los presets', debe: 'se mueven, Intro entra o propone activar y Supr borra con «Deshacer»', async prueba(m) { await irMods(m); await m.tecla('ArrowRight'); await m.tecla('Home'); await m.tecla('Enter'); await m.hasta(async () => (await mods(m)).length === 7, 'Intro no entra'); await m.pulsa('#mod-tab [data-v=presets]'); await m.pulsa(MIO + ' .pn'); await m.tecla('ArrowRight'); igual(await m.texto('#mod-detail h2'), 'Lo de Ana'); await m.tecla('Enter'); igual(await m.texto('#mc-title'), '¿Activar «Lo de Ana»?'); await m.tecla('Escape'); await m.tecla('Delete'); await aviso(m, /«Lo de Ana» borrado/); await m.tecla('z', { mods: 2 }); await m.hasta(async () => (await presets(m)).includes('Lo de Ana'), 'Ctrl+Z no lo devuelve'); } },
  { donde: 'Teclado', boton: 'Tab hasta un botón e Intro', debe: 'pulsa ese botón', async prueba(m) { await m.pulsa(cuenta('smurfito', '.acc-name')); await m.js(`document.querySelector('#acc-more').focus()`); await m.tecla('Tab'); igual(await m.js('document.activeElement.id'), 'acc-add', 'con Tab se llega a'); await m.tecla('Enter'); await espera(120); cierto((await abierta(m, '#m-add')) && !(await abierta(m, '#m-confirm')), 'sale ' + (await m.texto('#mc-title') || 'nada')); } },
  { donde: 'Teclado', boton: 'Intro con un menú abierto', debe: 'no hace nada con lo de detrás', async prueba(m) { await m.derecho(cuenta('smurfito')); await m.tecla('ArrowRight'); await m.tecla('Enter'); await espera(100); cierto(!(await abierta(m, '#m-confirm')), 'sale ' + (await m.texto('#mc-title'))); } },
  { donde: 'Teclado', boton: 'Ctrl+2 con una ventana abierta', debe: 'no cambia lo de detrás', async prueba(m) { await m.pulsa('#acc-add'); await espera(80); await m.tecla('f', { mods: 2 }); const f = await m.js('document.activeElement.id'); await m.tecla('2', { mods: 2 }); igual([f, await m.hay('#v-accounts.on')], ['ma-name', true], 'cursor y pestaña'); } },
  { donde: 'Arrastrar', boton: 'Un mod a un preset', debe: 'al arrastrar salen los presets, y al soltarlo queda dentro', async prueba(m) { await dentro(m); await m.arrastra(mod(HUGS, '.mn'), mod(PREPARE, '.mn'), { suelta: false }); await m.hasta(() => m.hay('#mod-tray [data-drop=p2]'), 'no salen los presets'); await m.js(`(() => { const t = document.querySelector('#mod-tray [data-drop=p2]'); for (const k of ['dragover', 'drop']) t.dispatchEvent(new DragEvent(k, { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })); document.dispatchEvent(new DragEvent('dragend', { bubbles: true })); })()`); await aviso(m, /Añadido a «Lo de Ana»/); igual((await args(m, 'SavePreset'))[0][0].mods.length, 4); cierto(!(await m.hay('#mod-tray')), 'la bandeja se queda'); } },
  { donde: 'Arrastrar', boton: 'Un archivo o un enlace encima de la ventana', debe: 'la ventana lo recoge, o por lo menos impide que el navegador lo abra en su sitio', async prueba(m) { igual(await m.js(`['dragover', 'drop'].map((t) => { const d = new DataTransfer(); d.items.add(new File(['TGP1:x'], 'preset.txt', { type: 'text/plain' })); const e = new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d }); document.querySelector('#acc-scroll').dispatchEvent(e); return e.defaultPrevented; })`), [true, true], 'lo para'); } },
];

// lo que se arregló en el repaso y no tenía prueba propia
const CERRADA = { exists: true, unlocked: false, lockMinutes: 5, locksIn: 0 };
const suelta = (m, nombre, texto) => m.js(`(() => { const d = new DataTransfer(); d.items.add(new File([${JSON.stringify(texto)}], ${JSON.stringify(nombre)}, { type: 'text/plain' })); document.querySelector('#acc-scroll').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); })()`);
const repaso = [
  { donde: 'Datos de acceso', boton: 'Guardar, abrir la bóveda que se había cerrado y seguir', debe: 'guarda lo que habías escrito', async prueba(m) {
    await abreBoveda(m); await m.derecho(cuenta('nightowl_99')); await m.pulsa(op('Datos de acceso')); await m.hasta(() => abierta(m, '#m-secret'), 'no se abre'); await espera(80);
    await m.escribe('#ms-email', 'nuevo@b.es'); await m.js(`window.__falso.VaultSet = async (r, ...a) => { if (!window.__abierta) throw 'La bóveda está cerrada'; return r(...a); }; window.__falso.VaultUnlock = async (r, ...a) => { window.__abierta = 1; return r(...a); }`); await emite(m, 'vault', CERRADA);
    await m.pulsa('#m-secret .modal-foot [type=submit]'); await m.hasta(() => abierta(m, '#m-vault'), 'no ofrece abrirla'); await m.pulsa('#m-vault .modal-foot [data-close]');
    cierto(await abierta(m, '#m-secret') && await m.valor('#ms-email') === 'nuevo@b.es', 'al cancelar se pierde lo escrito');
    await m.pulsa('#m-secret .modal-foot [type=submit]'); await m.hasta(() => abierta(m, '#m-vault'), 'no lo vuelve a ofrecer'); await m.escribe('#mv-a', 'maestra123'); await m.pulsa('#mv-go');
    await aviso(m, /Guardado en la bóveda/); igual((await args(m, 'VaultSet')).pop()[1].email, 'nuevo@b.es'); cierto(!(await abierta(m, '#m-secret')), 'la ventana sigue');
  } },
  { donde: 'Datos de acceso', boton: 'Escribir', debe: 'cuenta como usar la bóveda, para que no se cierre a medias', async prueba(m) { await abreBoveda(m); await m.derecho(cuenta('nightowl_99')); await m.pulsa(op('Datos de acceso')); await m.hasta(() => abierta(m, '#m-secret'), 'no se abre'); await espera(80); const n = (await args(m, 'VaultTouch')).length; await m.escribe('#ms-email', 'a@b.es'); igual((await args(m, 'VaultTouch')).length, n + 1); } },
  { donde: 'Ficha de la cuenta › Acceso', boton: 'Contraseña a la vista al cambiar de pestaña', debe: 'al volver está tapada', async prueba(m) { await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale'); await m.pulsa('#d-access [data-reveal=password]'); cierto((await m.texto('#d-access')).includes('correct-horse-battery'), 'no la enseña'); await irJuegos(m); await m.pulsa('#nav [data-view=accounts]'); cierto(!(await m.texto('#d-access')).includes('correct-horse-battery'), 'sigue a la vista'); } },
  { donde: 'Ficha de la cuenta', boton: 'Notas a medio escribir, y la bóveda se cierra', debe: 'las contraseñas se tapan aunque se siga escribiendo, y al salir se guarda', async prueba(m, p) {
    await abreBoveda(m); await m.hasta(() => m.hay('#d-access [data-reveal=password]'), 'no sale'); await m.pulsa('#d-access [data-reveal=password]'); await m.escribe('#d-notes', 'Uno'); await emite(m, 'vault', CERRADA); await espera(100);
    cierto(!(await m.texto('#d-access')).includes('correct-horse-battery'), 'la contraseña sigue a la vista'); await p.escribir(' y dos'); await m.pulsa('#d-alias'); await m.hasta(async () => (await args(m, 'UpdateAccount')).length > 0, 'no se guarda'); igual((await args(m, 'UpdateAccount'))[0][1], { notes: 'Uno y dos' }); await espera(500); igual(await m.valor('#d-notes'), 'Uno y dos', 'al salir');
  } },
  { donde: 'Olvidar cuenta', boton: 'Cancelar la bóveda', debe: 'vuelve a la pregunta con lo marcado', async prueba(m) { await m.derecho(cuenta('smurfito')); await m.pulsa(op('Olvidar')); await m.pulsa('#mf-steam-row'); await m.pulsa('#mf-vault-row'); await m.pulsa('#mf-go'); await m.hasta(() => abierta(m, '#m-vault'), 'no pide la bóveda'); await m.pulsa('#m-vault .modal-foot [data-close]'); cierto(await abierta(m, '#m-forget'), 'no vuelve'); igual([await m.valor('#mf-steam'), await m.valor('#mf-vault')], [true, true]); } },
  { donde: 'Olvidar cuenta', boton: 'Olvidar sin borrar su contraseña', debe: 'dice que queda en «Ocultas», y ahí está', async prueba(m) { await m.derecho(cuenta('smurfito')); await m.pulsa(op('Olvidar')); await m.pulsa('#mf-steam-row'); await m.pulsa('#mf-go'); await aviso(m, /«Ocultas»/); cierto(!(await cuentas(m)).includes('smurfito'), 'sigue en la lista'); await ver(m, '#acc-filter'); await m.pulsa('#acc-filter [data-v=hidden]'); cierto((await cuentas(m)).includes('smurfito'), 'no está en «Ocultas»'); } },
  { donde: 'Juegos', boton: 'Jugar (doble clic)', debe: 'abre el juego una sola vez', async prueba(m) { await irJuegos(m); await m.pulsa(juego(294100, '.gname')); await m.doble('#game-detail [data-act=play]'); await espera(150); igual((await args(m, 'PlayGame')).length, 1, 'veces'); } },
  { donde: 'Juegos', boton: 'Reintentar, si no se pudo leer la biblioteca', debe: 'la vuelve a leer', en: SINJUEGOS, async prueba(m) { await m.pulsa('#nav [data-view=games]'); await m.hasta(async () => /libraryfolders/.test(await m.texto('#game-grid')), 'no dice por qué'); await m.js('delete window.__falso.Games'); await m.pulsa('#game-grid [data-act=games-retry]'); await m.hasta(async () => (await juegos(m)).length > 0, 'no la lee'); } },
  { donde: 'Mods › Suscritos', boton: '+ y − mientras se hace el cambio', debe: 'enseña que ese mod está en ello', async prueba(m) { await m.js(`window.__falso.ModsChange = async (r, ...a) => { await new Promise((s) => setTimeout(s, 700)); return r(...a); }`); await dentro(m); await m.pulsa(mod(PREPARE, '[data-sub]')); cierto(await m.hay(mod(PREPARE, '.wait')) && !(await m.hay(mod(PREPARE, '[data-sub]'))), 'el botón sigue igual'); await aviso(m, /Suscrito a «Prepare Carefully»/); await m.hasta(() => m.hay(mod(PREPARE, '[data-unsub]')), 'no vuelve a ser un botón'); } },
  { donde: 'Mods › Suscritos', boton: 'Quitar, si no se puede guardar la copia', debe: 'no quita nada y pregunta; con «Seguir sin copia», lo hace', async prueba(m) {
    await dentro(m); await m.js(`window.__falso.ModsChange = async () => { throw 'No se ha podido guardar la copia de lo que tienes ahora (disco lleno), así que no se ha quitado nada'; }`);
    for (const seguir of [false, true]) { await m.pulsa(mod(HUGS, '[data-unsub]')); await m.hasta(async () => /guardar la copia/.test(await m.texto('#mc-title')), 'no pregunta'); await m.pulsa(seguir ? '#mc-go' : '#m-confirm .modal-foot [data-close]'); if (!seguir) { await espera(700); igual((await args(m, 'ModsChangeNoBackup')).length, 0, 'lo quita igual'); } }
    await aviso(m, /«HugsLib» quitado/); igual(await args(m, 'ModsChangeNoBackup'), [[294100, [], [HUGS]]]);
  } },
  { donde: 'Mods › Suscritos', boton: '+ etiqueta tuya, si alguno ya tiene ocho', debe: 'dice que no se ha puesto y no borra lo escrito', async prueba(m) { await m.js(`window.__falso.SetModTags = async () => { throw 'No se ha cambiado nada: 1 de los elegidos ya tienen 8 etiquetas, que es el máximo'; }`); await dentro(m); await elige(m, [HARMONY, HUGS]); await m.escribe('#mod-bulk-tag', 'nueve'); await m.tecla('Enter'); await aviso(m, /es el máximo/); cierto(!(await avisos(m)).some((t) => /puesta a/.test(t)), 'dice que está puesta'); igual(await m.valor('#mod-bulk-tag'), 'nueve'); } },
  { donde: 'Mods › Suscritos', boton: 'Etiqueta a medio escribir para los elegidos, y llegan datos', debe: 'se puede seguir escribiendo', async prueba(m, p) { await dentro(m); await elige(m, [HARMONY, HUGS]); await m.escribe('#mod-bulk-tag', 'gráf'); await emite(m, 'mods-meta', { appid: 294100, ids: [HARMONY], left: 0 }); await espera(450); await p.escribir('icos'); igual(await m.valor('#mod-bulk-tag'), 'gráficos'); } },
  { donde: 'Ficha de un mod', boton: 'Reintentar, sin Internet', debe: 'los vuelve a pedir', async prueba(m) { await m.js(`window.__falso.ModInfo = async () => { throw 'No hay conexión con steamcommunity.com'; }`); await dentro(m); await m.pulsa(mod(HUGS, '.mn')); await m.hasta(() => m.hay('#mod-detail [data-mact=info-retry]'), 'no ofrece reintentar'); await m.js('delete window.__falso.ModInfo'); await m.pulsa('#mod-detail [data-mact=info-retry]'); await m.hasta(async () => /Un mod de muestra/.test(await m.texto('#mod-detail')), 'no los trae'); cierto(!(await m.hay('#mod-detail [data-mact=info-retry]')), 'el aviso sigue'); } },
  { donde: 'Preset nuevo', boton: 'Guardar con una etiqueta de más de 24 letras', debe: 'lo dice en su campo y no lo guarda', async prueba(m) { await dentro(m); await elige(m, [HARMONY]); await m.pulsa('#mod-bulk [data-mact=to-preset]'); await m.pulsa(op('Un preset nuevo')); await m.escribe('#mpr-name', 'Prueba'); await m.escribe('#mpr-tags', 'bien, una-etiqueta-demasiado-larga-para-caber'); await m.pulsa('#mpr-go'); cierto(/24 letras/.test(await m.texto('#m-preset')), 'no lo dice'); igual(await args(m, 'SavePreset'), []); await m.escribe('#mpr-tags', 'bien'); await m.pulsa('#mpr-go'); await aviso(m, /Preset guardado/); } },
  { donde: 'Ficha de un preset', boton: 'Copiar uno con notas largas', debe: 'avisa de que se recortan', async prueba(m) { await enPresets(m); await m.pulsa(ANA + ' .pn'); await espera(200); await m.js(`(() => { const n = document.querySelector('#pd-notes'); n.focus(); n.value = 'ñ'.repeat(600); n.dispatchEvent(new Event('change', { bubbles: true })); })()`); await m.hasta(async () => (await args(m, 'SavePreset')).length === 1, 'no se guarda'); await comparte(m, 'Copiar para un chat'); await aviso(m, /primeras 500 letras/); } },
  { donde: 'Arrastrar', boton: 'Un preset encima de la ventana', debe: 'lo abre para guardarlo', async prueba(m) { await suelta(m, 'medieval.txt', 'Preset de TurboGAMES: «Soltado»\nhttps://steamcommunity.com/sharedfiles/filedetails/?id=2009463077'); await m.hasta(() => abierta(m, '#m-preset'), 'no se abre'); igual([await m.texto('#mpr-title'), await m.valor('#mpr-name')], ['Preset recibido', 'Soltado']); } },
  { donde: 'Arrastrar', boton: 'Una lista de servidor', debe: 'la entiende como un preset', async prueba(m) { await m.pulsa('#nav [data-view=mods]'); await m.pulsa('#mod-detail [data-mact=paste]'); await m.escribe('#mp-text', 'WorkshopItems=2009463077;818773962\nMods=brrainz.harmony;UnlimitedHugs.HugsLib'); await m.pulsa('#mp-go'); await m.hasta(() => abierta(m, '#m-preset'), 'no la entiende'); igual(await m.cuantos('#mpr-mods .prev-list > div'), 2); } },
  { donde: 'Arrastrar', boton: 'Una foto encima de la ventana', debe: 'dice que no es un preset y no hace nada', async prueba(m) { await suelta(m, 'foto.png', 'x'); await aviso(m, /no parece un preset/); igual(await args(m, 'ParsePreset'), []); cierto(!(await abierta(m, '#m-preset')), 'abre algo'); } },
];

// lo que se ve nada más abrir, y lo que llega desde un acceso directo
const LENTO = (ms) => `window.__falso.Games = async (r) => { await new Promise((s) => setTimeout(s, ${ms})); return r(); }; window.__falso.Accounts = async (r) => { await new Promise((s) => setTimeout(s, ${ms})); return r(); };`;
const arranque = [
  { donde: 'Al abrir', boton: 'Lo de la última vez', debe: 'sale al momento, dice que se está poniendo al día y se puede usar mientras', en: G({ antes: LENTO(2500) }),
    async prueba(m) { igual((await cuentas(m)).length, 4); cierto(/Poniéndose al día/.test(await m.texto('#pills')), 'no lo dice'); await irJuegos(m); igual((await juegos(m)).length, 9, 'juegos'); await m.hasta(async () => !/Poniéndose al día/.test(await m.texto('#pills')), 'no termina nunca', 6000); igual((await juegos(m)).length, 9); } },
  { donde: 'Al abrir', boton: 'La primera vez', debe: 'explica qué está leyendo en vez de enseñar una lista vacía', en: G({ url: '?primera', antes: `window.__falso.Games = async (r) => { await new Promise((s) => setTimeout(s, 1500)); return r(); };` }),
    async prueba(m) { await m.pulsa('#nav [data-view=games]'); cierto(/Leyendo tu biblioteca/.test(await m.texto('#game-grid')), 'no lo explica'); await m.hasta(async () => (await juegos(m)).length === 9, 'no salen'); } },
  { donde: 'Acceso directo', boton: 'De un juego', debe: 'lo abre sin preguntar si es de la cuenta de ahora', en: G({ antes: `window.__falso.Init = async (r) => ({ ...(await r()), launch: { account: '', appid: 294100 } });` }),
    async prueba(m) { await m.hasta(async () => (await args(m, 'PlayGame')).length === 1, 'no lo abre'); igual(await args(m, 'PlayGame'), [[294100, '']]); } },
  { donde: 'Acceso directo', boton: 'De una cuenta', debe: 'entra sin preguntar; con un juego abierto, pregunta siempre',
    async prueba(m) {
      await m.js(`window.__falso.SwitchTo = async () => ({ canceled: true })`); await emite(m, 'launch', { account: 'smurfito', appid: 0 }); await m.hasta(async () => (await args(m, 'SwitchTo')).length === 1, 'no entra'); igual((await args(m, 'SwitchTo'))[0][0].name, 'smurfito'); await espera(300);
      await emite(m, 'steam', { ...cerrado, running: true, activeId: DUERMO, runningApp: 294100 }); await emite(m, 'launch', { account: 'smurfito', appid: 0 }); await m.hasta(() => abierta(m, '#m-confirm'), 'no pregunta con un juego abierto'); cierto(/También se cerrará RimWorld/.test(await m.texto('#mc-text')), 'no avisa de que se cerrará'); igual((await args(m, 'SwitchTo')).length, 1, 'cambia sin permiso');
    } },
];

const CASOS = [...barra, ...cuentasCasos, ...boveda, ...juegosCasos, ...portadaCasos, ...suscritos, ...ficha, ...buscarCasos, ...presetsCasos, ...ajustes, ...teclado, ...repaso, ...arranque];
await correr('turbogames', [{ en: ventana('turbogames', G()), casos: CASOS }]);
