// TurboVAULT botón a botón: la ventana, la ventanita del navegador y los iconos que pone en las webs.
// Detrás va la bóveda de muestra (mock.js): aquí se mira qué se le pide a TurboVAULT, con qué datos y
// qué enseña la pantalla. Lo que hace Go con eso lo comprueban las pruebas de Go de turbovault/.
import { cierto, correr, espera, extension, igual, Mano, ventana } from './_base.mjs';

// Si la lista se redibuja justo al ir a pulsar, el botón de antes ya no está en la página: se busca otra vez.
const punto = Mano.prototype.punto;
Mano.prototype.punto = async function (sel, n) {
  for (let i = 0; ; i++) try { return await punto.call(this, sel, n); } catch (e) { if (i > 3 || !/lo tapa (header\.titlebar|algo)/.test(e.message)) throw e; await espera(120); }
};

// ---------- un espía entre la ventana y la muestra ----------
// Apunta cada orden con sus datos (__go), deja contestar otra cosa (__finge) y se porta como el programa
// de verdad en dos cosas que la muestra hace distinto: da copias (no el objeto vivo) y manda el aviso de
// estado antes que la respuesta.
const ESPIA = `(() => {
  const Q = window.__qa, copia = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const antesAviso = /^(create|unlock|lock|save|delete|untrash|purge|fav|approve.*|reject.*|restore|changeMaster)$/;
  window.__go = []; window.__finge = {}; window.__avisa = {};
  const api0 = Q.envolver, rt0 = Q.envolverRuntime;
  Q.envolver = (api) => {
    window.__muestra = api;
    return api0(new Proxy(api, { get(t, k) {
      const f = t[k];
      if (typeof f !== 'function') return f;
      return async (...a) => {
        if (k === 'Call') {
          const [cmd, args] = a, x = window.__finge[cmd];
          window.__go.push({ cmd, args: copia(args) });
          const real = async () => { const r = await f.call(t, cmd, copia(args)); if (antesAviso.test(cmd)) await new Promise((s) => setTimeout(s, 25)); return r; };
          const r = x ? await x(copia(args), real) : await real();
          return copia(r);
        }
        window.__go.push({ cmd: k, args: copia(a) });
        const x = window.__finge[k];
        return x ? x(...a) : f.apply(t, a);
      };
    } }));
  };
  Q.envolverRuntime = (rt) => rt0(new Proxy(rt, { get(t, k) {
    const f = t[k];
    if (k !== 'EventsOn') return f;
    return (n, g) => { (window.__avisa[n] = window.__avisa[n] || []).push(g); return f.call(t, n, g); };
  } }));
})();`;

const MAESTRA = 'maestra-de-prueba';
/** Abre la ventana con el espía. url: «?nueva»…; abre: escribe la contraseña maestra; antes: guion que va antes que la página. */
const con = ({ url = '', abre = true, antes = '', luego } = {}) => ventana('turbovault', {
  url: 'logo.svg', reposo: 0, // la primera carga no cuenta: se vuelve a cargar con el espía puesto
  async preparar(p, pag) {
    await pag.pide('Page.addScriptToEvaluateOnNewDocument', { source: ESPIA + antes });
    await pag.ir(p.fuente.url + (url || 'index.html'));
    if (abre) {
      await p.hasta('!!document.querySelector("#lk-pw")', 'no sale la pantalla de bloqueo');
      await p.escribe('#lk-pw', MAESTRA);
      await p.tecla('Enter');
      await p.hasta('document.querySelector("#lock").hidden && document.querySelector("#list").childElementCount > 0', 'no se abre la bóveda');
      await espera(120);
    } else await espera(250);
    if (luego) await luego(p, pag);
    await p.js('__go.length = 0');
  },
});

// ---------- atajos para los casos ----------
/** Lo que se le ha pedido a TurboVAULT con esa orden: sus datos, uno por vez. */
const pedido = (p, cmd) => p.js(`__go.filter((x) => x.cmd === ${JSON.stringify(cmd)}).map((x) => x.args)`);
const ordenes = (p) => p.js('__go.map((x) => x.cmd)');
/** Contesta otra cosa a una orden: cuerpo de una función (a: datos, real(): lo que diría la muestra). */
const finge = (p, cmd, cuerpo) => p.js(`void (__finge[${JSON.stringify(cmd)}] = async (a, real) => { ${cuerpo} })`);
const falla = (p, cmd, texto = 'El disco está lleno') => finge(p, cmd, `return { ok: false, error: ${JSON.stringify(texto)}, code: 'error' };`);
const titulos = (p) => p.js(`[...document.querySelectorAll('#list .row-i .t b span')].map((x) => x.innerText)`);
const fila = (t) => `#list .row-i:texto(${t})`;
const avisos = (p) => p.js(`[...document.querySelectorAll('#toasts .toast:not(.out)')].map((x) => x.innerText.trim()).join(' | ')`);
const avisa = (p, re, que) => p.hasta(async () => re.test(await avisos(p)), que || `no avisa ${re}`);
const abierta = (p) => p.js('!!document.querySelector(".modal")');
const ficha = async (p, t) => { await p.pulsa(fila(t)); await p.hasta(`document.querySelector('#detail h2')?.innerText === ${JSON.stringify(t)} && !document.querySelector('#detail .spinner')`, `no se abre la ficha de ${t}`); };
const seccion = async (p, id) => { await p.pulsa(`[data-nav=${id}]`); await espera(120); };
const editor = async (p, t) => { await ficha(p, t); await p.pulsa('#d-edit'); await p.hasta('!!document.querySelector("#ed-save")', 'no sale el editor'); await espera(350); };
const nueva = async (p) => { await p.pulsa('#add'); await p.hasta('!!document.querySelector("#ed-save")', 'no sale el editor'); await espera(350); };
const opciones = (p) => p.js('[...document.querySelectorAll(".ctx button")].map((x) => x.innerText.trim())');
/** Lo que está plegado en el editor: etiquetas, campos extra y favorita. */
const mas = async (p) => { if (!(await p.js('document.querySelector("#ed-mas").open'))) await p.pulsa('#ed-mas > summary'); };
const guarda = async (p) => { await p.pulsa('#ed-save'); await p.hasta('!document.querySelector("#ed-save")', 'no se cierra el editor al guardar'); await espera(150); };
const interruptor = (id) => `label.toggle:has(#${id})`;
const abreEditor = '!!document.querySelector("#ed-save")';

const ultimo = async (p, cmd) => (await pedido(p, cmd)).at(-1);
const una = (l, que) => { igual(l.length, 1, que); return l[0]; };
/** Guarda algo en la muestra sin pasar por la ventana, como cuando lo hace el navegador. */
const porDetras = (p, cmd, args) => p.js(`__muestra.Call(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then((r) => r.data ?? null)`);
/** Una entrada más en la muestra (y espera a que salga en la lista). */
const siembra = async (p, item, secret = {}) => {
  const x = await porDetras(p, 'save', { item: { type: 'login', urls: [], username: '', fav: false, ...item }, secret: { password: '', notes: '', totp: '', fields: [], ...secret } });
  await p.hasta(async () => (await titulos(p)).includes(item.title), `no sale «${item.title}» en la lista`);
  return x;
};
/** Llega un aviso de estado del programa, como si algo hubiera cambiado fuera de la ventana. */
const estado = (p, cambia) => p.js(`__muestra.Call('state').then((r) => { const st = Object.assign(r.data, ${typeof cambia === 'string' ? cambia : JSON.stringify(cambia)}); __avisa.state.forEach((f) => f(st)); })`);
const seVe = (p, sel) => p.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e.innerText.trim() && r.height > 0 && !!x && (e === x || e.contains(x)); })()`);
const foco = (p) => p.js('document.activeElement?.id || document.activeElement?.className || ""');
const mayus = 8, ctrl = 2;

const DENTRO = con();
const CERRADA = con({ abre: false });
const NUEVA = con({ url: 'index.html?nueva', abre: false });
const DANADA = con({ url: 'index.html?danada', abre: false });
const VACIA = { ...con({ antes: 'window.__qaModo = "vacio"; window.__qa.modo = "vacio";', abre: false, luego: async (p) => {
  await p.escribe('#lk-pw', MAESTRA); await p.tecla('Enter');
  await p.hasta('document.querySelector("#lock").hidden && !!document.querySelector("#list .empty")', 'no se abre la bóveda vacía'); await espera(120);
} }), modo: 'vacio' };
const EN = (sec) => con({ luego: async (p) => { await seccion(p, sec); await p.hasta(`document.querySelector('#v-${sec} h1, #v-items.on #list')`, `no sale ${sec}`); await espera(120); } });
const CON_ORDEN = con({ antes: `;window.__finge.items = async (a, real) => { const r = await real(); r.data.forEach((x, i) => { x.used = 1000 + i; x.updated = 9000 - i; }); return r; };` });
const PAPELERA = con({ luego: async (p) => {
  for (const id of ['m5', 'm8']) await porDetras(p, 'delete', { id });
  await p.hasta(async () => (await titulos(p)).length === 8, 'no se borran de la muestra');
  await seccion(p, 'trash');
  await p.hasta(async () => (await titulos(p)).length === 2, 'no sale la papelera');
} });
const CLAVE_NUEVA = 'Caracol7-Bisonte-Faro-Tambor';

// =====================================================================
const barra = [
  { donde: 'Barra de arriba', boton: 'Contador de la sesión', debe: 'baja segundo a segundo',
    async prueba(p) {
      const seg = async () => { const [m, s] = (await p.texto('#session-left')).split(':').map(Number); return m * 60 + s; };
      const a = await seg(); cierto(a > 580 && a <= 600, `empieza en ${a} s`);
      await espera(2200); const b = await seg(); cierto(a - b >= 2 && a - b <= 3, `en 2 s baja ${a - b}`);
    } },
  { donde: 'Barra de arriba', boton: 'Contador de la sesión', debe: 'al pulsarlo lleva al ajuste del tiempo, listo para cambiarlo',
    async prueba(p) { await p.pulsa('#session'); await p.hasta('document.activeElement?.id === "st-session"', 'no deja el foco en el selector'); cierto(await p.hay('#v-settings h1:texto(Ajustes)'), 'no abre Ajustes'); } },
  { donde: 'Barra de arriba', boton: 'Candado', debe: 'cierra la bóveda y no deja nada a la vista',
    async prueba(p) {
      await ficha(p, 'Google'); await p.pulsa('#wb-lock');
      await p.hasta(() => p.hay('#lk-pw'), 'no sale la pantalla de bloqueo');
      igual(await ordenes(p).then((l) => l.includes('lock')), true, 'pide cerrar');
      igual(await p.js('[document.querySelector("#list").innerHTML, document.querySelector("#detail").innerHTML, document.querySelector("#side").innerHTML]'), ['', '', ''], 'lo que queda escrito');
      cierto(!(await p.hay('#session')), 'sigue el contador');
    } },
  { donde: 'Barra de arriba', boton: 'Minimizar', debe: 'minimiza y deja la bóveda abierta',
    async prueba(p) { await p.pulsa('#wb-min'); cierto(await p.llamo('ventana.WindowMinimise'), 'no minimiza'); igual((await pedido(p, 'lock')).length, 0, 'cierres'); } },
  { donde: 'Barra de arriba', boton: 'Minimizar', debe: 'con «Cerrar la bóveda al minimizar» también la cierra', en: EN('settings'),
    async prueba(p) { await p.pulsa(interruptor('st-lockmin')); await avisa(p, /Guardado/); await p.pulsa('#wb-min'); cierto(await p.llamo('ventana.WindowMinimise'), 'no minimiza'); await p.hasta(() => p.hay('#lk-pw'), 'no cierra la bóveda'); } },
  { donde: 'Barra de arriba', boton: 'Maximizar', debe: 'maximiza',
    async prueba(p) { await p.pulsa('#wb-max'); cierto(await p.llamo('ventana.WindowToggleMaximise'), 'no maximiza'); } },
  { donde: 'Barra de arriba', boton: 'Cerrar ventana', debe: 'cierra la ventana y deja la bóveda abierta en la bandeja',
    async prueba(p) { await p.pulsa('#wb-close'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual((await pedido(p, 'lock')).length, 0, 'cierres'); } },
  { donde: 'Barra de arriba', boton: 'Cerrar ventana', debe: 'con «Cerrar la bóveda al cerrar la ventana» también la cierra', en: EN('settings'),
    async prueba(p) { await p.pulsa(interruptor('st-lockclose')); await avisa(p, /Guardado/); await p.pulsa('#wb-close'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual((await pedido(p, 'lock')).length, 1, 'cierres'); } },
  { donde: 'Barra de arriba', boton: 'Candado', debe: 'funciona también con el editor abierto',
   
    async prueba(p) { await nueva(p); await p.pulsa('#wb-lock'); await p.hasta(() => p.hay('#lk-pw'), 'no cierra la bóveda'); } },
  { donde: 'Barra de arriba', boton: 'Aviso de que se acaba el tiempo', debe: 'avisa antes de cerrarse si hay algo a medio escribir',
   
    async prueba(p) {
      await nueva(p); await p.escribe('#ed-title', 'A medias');
      await estado(p, '{ expires: Date.now() + 25000 }'); await espera(1300);
      cierto(await p.js('document.querySelector("#session").classList.contains("soon")'), 'el contador no se pone en ámbar');
      cierto(/cerrar|guarda|seguir/i.test(await avisos(p)), 'solo cambia de color el contador, que además queda detrás del cuadro');
    } },
];

// =====================================================================
const bloqueo = [
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'con la contraseña buena abre y enseña la lista', en: CERRADA,
    async prueba(p) {
      await p.escribe('#lk-pw', MAESTRA); await p.pulsa('#lk-go');
      await p.hasta(async () => (await titulos(p)).length === 10, 'no sale la lista');
      igual(await pedido(p, 'unlock'), [{ master: MAESTRA }], 'lo que se manda');
    } },
  { donde: 'Bóveda cerrada', boton: 'Contraseña maestra (Intro)', debe: 'Intro abre igual que el botón', en: CERRADA,
    async prueba(p) { cierto((await foco(p)) === 'lk-pw', 'el campo no tiene el foco al abrir'); await p.p.escribir(MAESTRA); await p.tecla('Enter'); await p.hasta(async () => (await titulos(p)).length === 10, 'no abre'); } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'con una contraseña mala lo dice y sigue cerrada', en: CERRADA,
    async prueba(p) {
      await p.escribe('#lk-pw', 'no es esta'); await p.pulsa('#lk-go');
      await p.hasta(async () => (await p.texto('#lk-err')) === 'Contraseña maestra incorrecta.', 'no lo dice');
      cierto(await p.hay('#lk-pw'), 'se ha ido la pantalla'); igual((await pedido(p, 'items')).length, 0, 'pide las entradas');
    } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'vacío no lo intenta y pide que escribas', en: CERRADA,
    async prueba(p) { await p.pulsa('#lk-go'); igual(await p.texto('#lk-err'), 'Escribe tu contraseña maestra.', 'mensaje'); igual((await pedido(p, 'unlock')).length, 0, 'intentos'); } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'dos clics seguidos cuentan como un solo intento', en: CERRADA,
    async prueba(p) { await p.escribe('#lk-pw', 'no es esta'); await p.pulsa('#lk-go', { veces: 2 }); await espera(600); igual((await pedido(p, 'unlock')).length, 1, 'intentos'); } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'tras tres fallos hay cuenta atrás y luego se puede volver a probar', en: CERRADA,
   
    async prueba(p) {
      // Como el programa: al fallar manda primero el estado (con la espera) y luego la respuesta.
      await finge(p, 'unlock', `const st = (await __muestra.Call('state')).data; Object.assign(st, { fails: 3, waitUntil: Date.now() + 2000 }); __avisa.state.forEach((f) => f(st)); return { ok: false, error: 'contraseña maestra incorrecta', code: 'wrong' };`);
      await p.escribe('#lk-pw', 'no es esta'); await p.pulsa('#lk-go'); await espera(200);
      cierto(await p.js('document.querySelector("#lk-go").disabled'), 'no espera');
      await espera(3200);
      cierto(!(await p.js('document.querySelector("#lk-go").disabled')), 'han pasado los segundos y el botón sigue apagado');
    } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'durante la espera dice cuántos segundos faltan', en: CERRADA,
   
    async prueba(p) {
      await finge(p, 'unlock', `const st = (await __muestra.Call('state')).data; Object.assign(st, { fails: 3, waitUntil: Date.now() + 5000 }); __avisa.state.forEach((f) => f(st)); return { ok: false, error: 'contraseña maestra incorrecta', code: 'wrong' };`);
      await p.escribe('#lk-pw', 'no es esta'); await p.pulsa('#lk-go'); await espera(1300);
      cierto(/espera \d+ s/i.test(await p.texto('#lk-err')), `dice «${await p.texto('#lk-err')}»`);
    } },
  { donde: 'Bóveda cerrada', boton: 'Contraseña maestra', debe: 'lo que llevas escrito no se borra solo', en: CERRADA,
   
    async prueba(p) { await p.escribe('#lk-pw', 'maestra-de-pr'); await estado(p, {}); await espera(150); igual(await p.valor('#lk-pw'), 'maestra-de-pr', 'lo escrito'); } },
  { donde: 'Bóveda cerrada', boton: 'Abrir', debe: 'al fallar deja lo escrito para corregirlo', en: CERRADA,
   
    async prueba(p) {
      await finge(p, 'unlock', `const st = (await __muestra.Call('state')).data; __avisa.state.forEach((f) => f(st)); return { ok: false, error: 'contraseña maestra incorrecta', code: 'wrong' };`); // como el programa: avisa y contesta
      await p.escribe('#lk-pw', 'maestra-de-pruaba'); await p.pulsa('#lk-go'); await espera(250); igual(await p.texto('#lk-err'), 'Contraseña maestra incorrecta.'); igual(await p.valor('#lk-pw'), 'maestra-de-pruaba', 'lo escrito');
    } },
  { donde: 'Bóveda cerrada', boton: 'Ojo', debe: 'enseña y vuelve a tapar sin perder lo escrito', en: CERRADA,
    async prueba(p) {
      await p.escribe('#lk-pw', 'abc ñ€'); await p.pulsa('#lk-eye'); igual(await p.atributo('#lk-pw', 'type'), 'text', 'tipo');
      await p.pulsa('#lk-eye'); igual([await p.atributo('#lk-pw', 'type'), await p.valor('#lk-pw')], ['password', 'abc ñ€'], 'tipo y texto');
    } },
  { donde: 'Bóveda cerrada', boton: 'Aviso de Bloq Mayús', debe: 'sale con las mayúsculas puestas y se va al quitarlas', en: CERRADA,
    async prueba(p) {
      const tecla = (on) => p.js(`document.querySelector('#lk-pw').dispatchEvent(new KeyboardEvent('keyup', { key: 'A', bubbles: true, modifierCapsLock: ${on} }))`);
      cierto(!(await p.hay('#lk-caps')), 'sale sin motivo'); await tecla(true); cierto(await p.hay('#lk-caps'), 'no sale'); await tecla(false); cierto(!(await p.hay('#lk-caps')), 'no se va');
    } },
  { donde: 'Bóveda cerrada', boton: 'Restaurar una copia', debe: 'pide el archivo, su contraseña y confirmación, y la restaura', en: CERRADA,
    async prueba(p) {
      await finge(p, 'PickFile', 'return "E:\\\\Copias\\\\TurboVAULT-2026.tvault";');
      await p.pulsa('#lk-restore'); await p.hasta(() => p.hay('#am-pw'), 'no pide la contraseña'); await p.escribe('#am-pw', MAESTRA); await p.tecla('Enter');
      await p.hasta(() => p.hay('#cf-ok'), 'no pide confirmación'); cierto(/8 entradas/.test(await p.texto('.modal')), 'no dice qué trae la copia');
      igual((await pedido(p, 'restore')).length, 0, 'restaura antes de confirmar'); await p.pulsa('#cf-ok');
      await avisa(p, /Copia restaurada/); igual(await pedido(p, 'restore'), [{ path: 'E:\\Copias\\TurboVAULT-2026.tvault', master: MAESTRA }], 'lo que se restaura');
    } },
  { donde: 'Bóveda dañada', boton: 'Recuperar la copia automática', debe: 'recupera la que guardó TurboVAULT y vuelve a pedir la contraseña', en: DANADA,
    async prueba(p) {
      await p.pulsa('#lk-rescue'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', MAESTRA); await p.pulsa('#am-ok'); await p.hasta(() => p.hay('#cf-ok')); await p.pulsa('#cf-ok');
      await p.hasta(() => p.hay('#lk-pw'), 'no vuelve a la pantalla normal'); igual(await pedido(p, 'restore'), [{ path: 'auto', master: MAESTRA }], 'lo que se restaura');
    } },
  { donde: 'Bóveda dañada', boton: 'Restaurar una copia', debe: 'abre la elección de archivo; si se cancela no hace nada', en: DANADA,
    async prueba(p) { await finge(p, 'PickFile', 'return "";'); await p.pulsa('#lk-restore'); await espera(150); igual((await pedido(p, 'PickFile')).length, 1, 'elegir archivo'); cierto(!(await abierta(p)), 'sigue adelante sin archivo'); } },
  { donde: 'Bóveda dañada', boton: 'Volver a intentar', debe: 'dice si sigue sin poderse leer', en: DANADA,
    async prueba(p) { await p.pulsa('#lk-retry'); await avisa(p, /Sigue sin poderse leer/); cierto(await p.hay('#lk-rescue'), 'se va la pantalla'); } },
  { donde: 'Bóveda dañada', boton: 'Abrir la carpeta de datos', debe: 'abre esa carpeta', en: DANADA,
    async prueba(p) { await p.pulsa('#lk-folder'); await p.hasta(async () => (await pedido(p, 'ShowInFolder')).length === 1, 'no la abre'); igual((await ultimo(p, 'ShowInFolder'))[0].endsWith('TurboVAULT'), true, 'carpeta'); } },
];

// ---------- primera vez ----------
const maestra = async (p, texto = CLAVE_NUEVA) => { await p.pulsa('#cr-start'); await p.hasta(() => p.hay('#cr-pw')); await p.escribe('#cr-pw', texto); await espera(250); };
const creada = async (p) => {
  await maestra(p); await p.escribe('#cr-pw2', CLAVE_NUEVA); await p.pulsa('label.chk:has(#cr-ok)'); await p.pulsa('#cr-go');
  await p.hasta(() => p.hay('#cr-enter'), 'no sale «Tu bóveda está lista»');
};
const primera = [
  { donde: 'Primera vez', boton: 'Crear mi bóveda', debe: 'pasa a elegir la contraseña maestra con el cursor puesto', en: NUEVA,
    async prueba(p) { await p.pulsa('#cr-start'); await p.hasta('document.activeElement?.id === "cr-pw"', 'no deja escribir directamente'); cierto(await p.js('document.querySelector("#cr-go").disabled'), 'deja crearla sin contraseña'); } },
  { donde: 'Primera vez', boton: 'Ya tengo una copia', debe: 'pide el archivo y su contraseña', en: NUEVA,
    async prueba(p) { await p.pulsa('#lk-restore'); await p.hasta(() => p.hay('#am-pw'), 'no pide la contraseña'); igual((await pedido(p, 'PickFile')).length, 1, 'elegir archivo'); } },
  { donde: 'Primera vez', boton: 'Contraseña maestra', debe: 'corta: dice cuántos caracteres hacen falta y no deja seguir', en: NUEVA,
    async prueba(p) { await maestra(p, 'corta7'); cierto(/mínimo 12/.test(await p.texto('#cr-warn')), 'no lo dice'); await p.escribe('#cr-pw2', 'corta7'); await p.pulsa('label.chk:has(#cr-ok)'); cierto(await p.js('document.querySelector("#cr-go").disabled'), 'deja crearla'); } },
  { donde: 'Primera vez', boton: 'Repítela', debe: 'avisa si no coinciden y no deja seguir', en: NUEVA,
    async prueba(p) { await maestra(p); await p.escribe('#cr-pw2', CLAVE_NUEVA + 'x'); await p.pulsa('label.chk:has(#cr-ok)'); igual([await p.texto('#cr-err'), await p.js('document.querySelector("#cr-go").disabled')], ['No coinciden.', true], 'aviso y botón'); } },
  { donde: 'Primera vez', boton: 'Casilla «Entiendo que…»', debe: 'hace falta marcarla para crear', en: NUEVA,
    async prueba(p) {
      await maestra(p); await p.escribe('#cr-pw2', CLAVE_NUEVA); cierto(await p.js('document.querySelector("#cr-go").disabled'), 'deja sin marcarla');
      await p.pulsa('label.chk:has(#cr-ok)'); cierto(!(await p.js('document.querySelector("#cr-go").disabled')), 'no deja tras marcarla');
      await p.pulsa('label.chk:has(#cr-ok)'); cierto(await p.js('document.querySelector("#cr-go").disabled'), 'sigue dejando al desmarcarla');
    } },
  { donde: 'Primera vez', boton: 'Ojo', debe: 'enseña y tapa las dos a la vez', en: NUEVA,
    async prueba(p) { await maestra(p); await p.pulsa('#cr-eye'); igual([await p.atributo('#cr-pw', 'type'), await p.atributo('#cr-pw2', 'type')], ['text', 'text']); await p.pulsa('#cr-eye'); igual([await p.atributo('#cr-pw', 'type'), await p.atributo('#cr-pw2', 'type')], ['password', 'password']); } },
  { donde: 'Primera vez', boton: 'Sugerir una frase segura', debe: 'la enseña y obliga a repetirla', en: NUEVA,
    async prueba(p) {
      await p.pulsa('#cr-start'); await p.hasta(() => p.hay('#cr-pw')); await p.escribe('#cr-pw2', 'algo'); await p.pulsa('#cr-suggest'); await p.hasta('document.querySelector("#cr-pw").value.split("-").length === 5', 'no pone una frase');
      igual([await p.atributo('#cr-pw', 'type'), await p.valor('#cr-pw2'), await foco(p)], ['text', '', 'cr-pw2'], 'a la vista, repetir vacío y cursor ahí');
    } },
  { donde: 'Primera vez', boton: 'Crear bóveda', debe: 'la crea con esa contraseña y enseña los pasos recomendados', en: NUEVA,
    async prueba(p) { await creada(p); igual(await pedido(p, 'create'), [{ master: CLAVE_NUEVA }], 'lo que se manda'); await espera(400); igual(await p.cuantos('#lock [data-go]'), 3, 'pasos'); } },
  { donde: 'Primera vez', boton: 'Crear bóveda', debe: '«Tu bóveda está lista» no se va sola si llega un aviso', en: NUEVA,
    async prueba(p) { await creada(p); await estado(p, { rev: 77 }); await espera(250); cierto(await p.hay('#cr-enter'), 'ha desaparecido'); await p.pulsa('#cr-sheet'); await p.hasta(() => p.hay('#hj-print'), 'no sale la hoja'); } },
  { donde: 'Primera vez', boton: 'Crear bóveda', debe: 'si se cierra antes de entrar, se vuelve a abrir con la maestra', en: NUEVA,
    async prueba(p) { await creada(p); await porDetras(p, 'lock'); await p.hasta(() => p.hay('#lk-pw'), 'no pide la contraseña'); await p.escribe('#lk-pw', MAESTRA); await p.tecla('Enter'); await p.hasta(async () => (await titulos(p)).length === 10 && !(await p.hay('#lock')), 'no entra'); } },
  { donde: 'Primera vez', boton: 'Entrar en mi bóveda', debe: 'enseña la lista', en: NUEVA,
    async prueba(p) { await creada(p); await p.pulsa('#cr-enter'); await p.hasta(async () => (await titulos(p)).length === 10 && !(await p.hay('#lock')), 'no entra'); } },
  { donde: 'Primera vez', boton: 'Importar', debe: 'pide el archivo y enseña qué va a entrar', en: NUEVA,
    async prueba(p) { await creada(p); await p.pulsa('#lock [data-go=import]'); await p.hasta(() => p.hay('#im-go'), 'no sale importar'); cierto(await p.js('document.querySelector("#v-io").classList.contains("on")'), 'no está en Importar'); } },
  { donde: 'Primera vez', boton: 'Configurar', debe: 'lleva a las copias automáticas', en: NUEVA,
    async prueba(p) { await creada(p); await p.pulsa('#lock [data-go=backup]'); await p.hasta(() => p.hay('#bk-add'), 'no llega'); } },
  { donde: 'Primera vez', boton: 'Preparar', debe: 'prepara la extensión y explica cómo cargarla', en: NUEVA,
    async prueba(p) { await creada(p); await p.pulsa('#lock [data-go=ext]'); await p.hasta(() => p.hay('.modal h2:texto(Cargar la extensión)'), 'no lo explica'); igual((await pedido(p, 'SetupExtension')).length, 1, 'preparar'); } },
];

// ---------- ventanitas que abre el navegador ----------
const modo = (m, luego) => con({ url: `index.html?mode=${m}`, abre: false, luego });
const PAREJA = modo('pair', async (p) => { await p.escribe('#lk-pw', MAESTRA); await p.tecla('Enter'); await espera(600); await p.js('__mockPair()'); await p.hasta(() => p.hay('.pair-code'), 'no sale el código'); });
const TARJETA = modo('card', async (p) => { await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw'), 'no sale la tarjeta'); });
const ventanitas = [
  { donde: 'Ventanita de abrir', boton: 'Abrir', debe: 'abre la bóveda, lo dice y se cierra sola', en: modo('unlock'),
    async prueba(p) { await p.escribe('#lk-pw', MAESTRA); await p.pulsa('#lk-go'); await p.hasta(() => p.hay('h1:texto(Bóveda abierta)'), 'no lo dice'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); } },
  { donde: 'Ventanita de abrir', boton: 'Abrir TurboVAULT completo', debe: 'pasa a la ventana grande', en: modo('unlock'),
    async prueba(p) { await p.pulsa('#lk-full'); await espera(120); igual(await pedido(p, 'SetMode'), [['']], 'modo'); cierto(await p.hay('#lk-restore') && !(await p.js('document.body.classList.contains("compact")')), 'sigue pequeña'); } },
  { donde: 'Ventanita de vincular', boton: 'Vincular', debe: 'acepta ese código y se cierra', en: PAREJA,
    async prueba(p) { igual(await p.texto('.pair-code'), '482 913', 'código'); await p.pulsa('#pr-yes'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual(await pedido(p, 'approvePair'), [{ code: '482 913' }], 'lo que se acepta'); } },
  { donde: 'Ventanita de vincular', boton: 'Rechazar', debe: 'rechaza y se cierra', en: PAREJA,
    async prueba(p) { await p.pulsa('#pr-no'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual([(await pedido(p, 'rejectPair')).length, (await pedido(p, 'approvePair')).length], [1, 0], 'rechazos y aceptaciones'); } },
  { donde: 'Ventanita de vincular', boton: 'Cerrar (la X del cuadro)', debe: 'cuenta como rechazar',
    en: PAREJA,
    async prueba(p) { await p.pulsa('.modal [data-close]'); await espera(700); igual((await pedido(p, 'rejectPair')).length, 1, 'rechazos'); } },
  { donde: 'Ventanita de la tarjeta', boton: 'Rellenar', debe: 'con la contraseña maestra da esa tarjeta y se cierra', en: TARJETA,
    async prueba(p) {
      cierto(/tienda\.es/.test(await p.texto('#lock')) && /4242/.test(await p.texto('#lock')), 'no dice qué tarjeta ni en qué web');
      await p.escribe('#cq-pw', MAESTRA); await p.pulsa('#cq-go'); await p.hasta(() => p.hay('h1:texto(Tarjeta confirmada)'), 'no lo confirma'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra');
      const a = una(await pedido(p, 'approveCard'), 'confirmaciones'); igual([a.master, /^n\d+/.test(a.nonce)], [MAESTRA, true]); igual((await pedido(p, 'rejectCard')).length, 0, 'rechazos');
    } },
  { donde: 'Ventanita de la tarjeta', boton: 'Rellenar', debe: 'con una mala lo dice y no la da', en: TARJETA,
    async prueba(p) { await p.escribe('#cq-pw', 'mala'); await p.tecla('Enter'); await p.hasta(async () => (await p.texto('#cq-err')) === 'Contraseña maestra incorrecta.', 'no lo dice'); cierto(!(await p.llamo('ventana.Quit')), 'se cierra'); } },
  { donde: 'Ventanita de la tarjeta', boton: 'Rellenar', debe: 'vacía no la pide', en: TARJETA,
    async prueba(p) { await p.pulsa('#cq-go'); igual([await p.texto('#cq-err'), (await pedido(p, 'approveCard')).length], ['Escribe tu contraseña maestra.', 0]); } },
  { donde: 'Ventanita de la tarjeta', boton: 'No rellenar', debe: 'la niega y se cierra', en: TARJETA,
    async prueba(p) { await p.pulsa('#cq-no'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual((await pedido(p, 'rejectCard')).length, 1, 'rechazos'); } },
  { donde: 'Ventanita de la tarjeta', boton: 'Cerrar ventana', debe: 'cuenta como «No rellenar»', en: TARJETA,
    async prueba(p) { await p.pulsa('#wb-close'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); igual((await pedido(p, 'rejectCard')).length, 1, 'rechazos'); } },
  { donde: 'Ventanita de la tarjeta', boton: 'Si se acaba el tiempo', debe: 'lo dice y se cierra sola', en: TARJETA,
    async prueba(p) { await porDetras(p, 'rejectCard', {}); await p.hasta(() => p.hay('h1:texto(Ya no hay ninguna tarjeta esperando)'), 'no lo dice'); await p.hasta(() => p.llamo('ventana.Quit'), 'no se cierra'); } },
];

// =====================================================================
const TODO = ['Amazon', 'Banco', 'GitHub', 'Google', 'Mastercard antigua', 'Netflix', 'Router de casa', 'Steam', 'Visa del banco', 'Wifi de casa'];
const FILTROS = [
  ['all', 'Todo', TODO], ['fav', 'Favoritas', ['Google', 'Steam', 'Visa del banco']],
  ['login', 'Inicios de sesión', TODO.filter((t) => !/Mastercard|Visa|Wifi/.test(t))], ['note', 'Notas seguras', ['Wifi de casa']],
  ['card', 'Tarjetas', ['Mastercard antigua', 'Visa del banco']], ['otp', 'Códigos 2FA', ['GitHub', 'Google']],
];
const lateral = [
  ...FILTROS.map(([id, boton, sale]) => ({ donde: 'Lateral', boton, debe: `enseña ${sale.length === 1 ? 'solo «' + sale[0] + '»' : `esas ${sale.length}`} y su número coincide`,
    async prueba(p) {
      await seccion(p, 'gen'); await seccion(p, id); igual(await titulos(p), sale, 'la lista');
      igual([await p.texto(`[data-nav=${id}] small`), await p.texto('#count')], [String(sale.length), `${sale.length} ${sale.length === 1 ? 'entrada' : 'entradas'}`], 'los números');
      igual(await p.js('[...document.querySelectorAll(".nav-i.on")].map((x) => x.dataset.nav)'), [id], 'lo marcado');
    } })),
  { donde: 'Lateral', boton: 'Papelera', debe: 'vacía lo dice y esconde «Nueva»',
    async prueba(p) { await seccion(p, 'trash'); cierto(await p.hay('.empty b:texto(La papelera está vacía)'), 'no lo dice'); cierto(!(await p.hay('#add')), 'sigue «Nueva»'); await seccion(p, 'all'); cierto(await p.hay('#add'), '«Nueva» no vuelve'); } },
  ...[['gen', 'Generador', 'Generador'], ['health', 'Salud', 'Salud de tus contraseñas'], ['activity', 'Actividad', 'Actividad'], ['backup', 'Copias', 'Copias'], ['io', 'Importar y exportar', 'Importar y exportar'], ['settings', 'Ajustes', 'Ajustes']].map(([id, boton, h1]) => ({
    donde: 'Lateral', boton, debe: 'abre su pantalla y solo la suya',
    async prueba(p) { await seccion(p, id); await p.hasta(async () => (await p.texto(`#v-${id} h1`)) === h1, 'no sale su título'); igual(await p.js('[...document.querySelectorAll(".view.on")].map((x) => x.id)'), ['v-' + id], 'pantallas a la vista'); } })),
  { donde: 'Lateral', boton: 'Salud', debe: 'enseña la nota sin tener que entrar', async prueba(p) { await p.hasta(async () => (await p.texto('[data-nav=health] .badge')) === '64', 'no sale la nota'); } },
];

// =====================================================================
const menuEn = async (p, t, opcion) => { await p.derecho(fila(t)); await p.hasta(() => p.hay('.ctx'), 'no sale el menú'); if (opcion) await p.pulsa(`.ctx button:texto(${opcion})`); };
const copia1 = async (p) => { await p.hasta(async () => (await pedido(p, 'copy')).length > 0, 'no copia nada'); await espera(80); return una(await pedido(p, 'copy'), 'copias'); };
const lista = [
  { donde: 'Lista', boton: 'Buscar', debe: 'deja solo lo que coincide, sin mirar mayúsculas', async prueba(p) { await p.escribe('#q', 'NETF'); igual([await titulos(p), await p.texto('#count')], [['Netflix'], '1 entrada']); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'varias palabras en cualquier orden, también por usuario', async prueba(p) { await p.escribe('#q', 'gmail goo'); igual(await titulos(p), ['Google']); await p.escribe('#q', 'gmail'); igual(await titulos(p), ['Amazon', 'Google', 'Netflix']); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'encuentra una tarjeta por su marca o sus últimas cifras', async prueba(p) { await p.escribe('#q', '4242'); igual(await titulos(p), ['Visa del banco']); await p.escribe('#q', 'mastercard 4444'); igual(await titulos(p), ['Mastercard antigua']); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'sin resultados lo dice', async prueba(p) { await p.escribe('#q', 'zzz 🎮'); cierto(await p.hay('.empty b:texto(Nada coincide)'), 'no lo dice'); igual(await p.texto('#count'), '', 'contador'); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'encuentra «Cafetería Ñandú» escribiendo «cafeteria nandu»',
    async prueba(p) { await siembra(p, { title: 'Cafetería Ñandú' }); await p.escribe('#q', 'cafetería'); igual(await titulos(p), ['Cafetería Ñandú'], 'con tilde'); await p.escribe('#q', 'cafeteria nandu'); igual(await titulos(p), ['Cafetería Ñandú'], 'sin tilde'); } },
  { donde: 'Lista', boton: 'Borrar búsqueda (la X)', debe: 'vuelve a salir todo y el cursor sigue en el buscador', async prueba(p) { await p.escribe('#q', 'netf'); await p.pulsa('#q-clear'); igual([(await titulos(p)).length, await p.valor('#q'), await foco(p)], [10, '', 'q']); cierto(!(await p.hay('#q-clear')), 'la X sigue'); } },
  { donde: 'Lista', boton: 'Orden: por nombre', debe: 'alfabético', async prueba(p) { igual(await titulos(p), TODO); } },
  { donde: 'Lista', boton: 'Orden: usadas hace poco', debe: 'la última usada, la primera', en: CON_ORDEN, async prueba(p) { await p.elige('#sort', 'used'); igual(await titulos(p), ['Mastercard antigua', 'Visa del banco', 'Amazon', 'Wifi de casa', 'GitHub', 'Router de casa', 'Netflix', 'Banco', 'Steam', 'Google']); } },
  { donde: 'Lista', boton: 'Orden: cambiadas hace poco', debe: 'la última cambiada, la primera', en: CON_ORDEN, async prueba(p) { await p.elige('#sort', 'updated'); igual((await titulos(p)).slice(0, 3), ['Google', 'Steam', 'Banco']); } },
  { donde: 'Lista', boton: 'Orden: más débiles primero', debe: 'las débiles arriba y lo que no tiene contraseña al final', async prueba(p) { await p.elige('#sort', 'weak'); igual(await titulos(p), ['Router de casa', 'Banco', 'Netflix', 'Amazon', 'GitHub', 'Google', 'Steam', 'Mastercard antigua', 'Visa del banco', 'Wifi de casa']); } },
  { donde: 'Lista', boton: 'Orden', debe: 'se recuerda al volver a abrir la ventana',
    async prueba(p, pag) { await p.elige('#sort', 'used'); await pag.ir(p.fuente.url + 'index.html'); await espera(300); igual(await p.valor('#sort'), 'used', 'orden'); } },
  { donde: 'Lista', boton: 'Nueva', debe: 'abre el editor vacío con el cursor en el nombre', async prueba(p) { await nueva(p); igual([await p.texto('.modal h2'), await p.valor('#ed-title'), await foco(p)], ['Nueva entrada', '', 'ed-title']); } },
  { donde: 'Lista', boton: 'Nueva (dentro de Notas)', debe: 'ya viene como nota', async prueba(p) { await seccion(p, 'note'); await nueva(p); igual(await p.texto('#ed-type .on'), 'Nota segura'); } },
  { donde: 'Lista', boton: 'Nueva (dentro de Tarjetas)', debe: 'ya viene como tarjeta', async prueba(p) { await seccion(p, 'card'); await nueva(p); igual(await p.texto('#ed-type .on'), 'Tarjeta'); cierto(await p.hay('#ed-cnum'), 'sin número'); } },
  { donde: 'Lista', boton: 'Una fila', debe: 'enseña su ficha', async prueba(p) { await ficha(p, 'GitHub'); igual(await pedido(p, 'get'), [{ id: 'm6' }], 'lo que pide'); igual(await p.js('[...document.querySelectorAll(".row-i.sel")].map((x) => x.dataset.id)'), ['m6'], 'marcada'); } },
  { donde: 'Lista', boton: 'Una fila', debe: 'si se pulsan dos seguidas se queda la última, aunque la primera tarde',
    async prueba(p) { await finge(p, 'get', 'if (a.id === "m1") await new Promise((s) => setTimeout(s, 500)); return real();'); await p.pulsa(fila('Google')); await p.pulsa(fila('Steam')); await espera(700); igual([await p.texto('#detail h2'), await p.texto('#detail .frow .v')], ['Steam', 'fer_gamer']); } },
  { donde: 'Lista', boton: 'Doble clic en una fila', debe: 'copia su contraseña', async prueba(p) { await p.doble(fila('Steam')); igual(await copia1(p), { id: 'm2', field: 'password' }); await avisa(p, /Contraseña copiada · se borra del portapapeles en 20 s/); } },
  { donde: 'Lista', boton: 'Doble clic en una tarjeta', debe: 'copia su número', async prueba(p) { await p.doble(fila('Visa del banco')); igual(await copia1(p), { id: 'm9', field: 'card:number' }); } },
  { donde: 'Lista', boton: 'Doble clic en una nota', debe: 'la enseña y no copia nada', async prueba(p) { await p.doble(fila('Wifi de casa')); await espera(200); igual((await pedido(p, 'copy')).length, 0, 'copias'); igual(await p.texto('#detail h2'), 'Wifi de casa'); } },
  { donde: 'Lista', boton: 'Copiar usuario', debe: 'copia el usuario de esa fila sin abrirla', async prueba(p) { await p.pulsa(`${'#list .row-i[data-id=m4]'} [data-act=cuser]`); igual(await copia1(p), { id: 'm4', field: 'username' }); await avisa(p, /Usuario copiado/); igual((await pedido(p, 'get')).length, 0, 'fichas abiertas'); } },
  { donde: 'Lista', boton: 'Copiar contraseña', debe: 'copia la contraseña de esa fila', async prueba(p) { await p.pulsa('#list .row-i[data-id=m4] [data-act=cpass]'); igual(await copia1(p), { id: 'm4', field: 'password' }); } },
  { donde: 'Lista', boton: 'Copiar el número', debe: 'copia el número de esa tarjeta', async prueba(p) { await p.pulsa('#list .row-i[data-id=m9] [data-act=cnum]'); igual(await copia1(p), { id: 'm9', field: 'card:number' }); await avisa(p, /Número copiado/); } },
  { donde: 'Lista', boton: 'Copiar contraseña', debe: 'si falla lo dice y no dice «copiada»', async prueba(p) { await falla(p, 'copy', 'No se pudo abrir el portapapeles'); await p.pulsa('#list .row-i[data-id=m4] [data-act=cpass]'); await avisa(p, /No se pudo abrir el portapapeles/); cierto(!/copiada/i.test(await avisos(p)), 'dice que sí'); } },
  // --- botón derecho ---
  { donde: 'Lista › botón derecho', boton: 'Menú de un inicio de sesión', debe: 'trae todo lo suyo', async prueba(p) { await menuEn(p, 'GitHub'); igual(await p.js('[...document.querySelectorAll(".ctx button")].map((x) => x.innerText.trim())'), ['Copiar usuario (Ctrl+B)', 'Copiar contraseña (Ctrl+C)', 'Copiar código 2FA (Ctrl+Mayús+C)', 'Editar', 'Marcar como favorita', 'Mover a la papelera']); } },
  { donde: 'Lista › botón derecho', boton: 'Menú de una nota', debe: 'no ofrece copiar lo que no tiene', async prueba(p) { await menuEn(p, 'Wifi de casa'); igual(await p.js('[...document.querySelectorAll(".ctx button")].map((x) => x.innerText.trim())'), ['Editar', 'Marcar como favorita', 'Mover a la papelera']); } },
  ...[['GitHub', 'Copiar usuario', 'm6', 'username'], ['GitHub', 'Copiar contraseña', 'm6', 'password'], ['GitHub', 'Copiar código 2FA', 'm6', 'totp'], ['Visa del banco', 'Copiar el número', 'm9', 'card:number'], ['Visa del banco', 'Copiar el CVC', 'm9', 'card:cvc']].map(([t, boton, id, field]) => ({
    donde: 'Lista › botón derecho', boton, debe: `copia eso de «${t}» y cierra el menú`, async prueba(p) { await menuEn(p, t, boton); igual(await copia1(p), { id, field }); cierto(!(await p.hay('.ctx')), 'el menú sigue'); } })),
  { donde: 'Lista › botón derecho', boton: 'Editar', debe: 'abre esa entrada en el editor', async prueba(p) { await menuEn(p, 'Netflix', 'Editar'); await p.hasta(abreEditor, 'no se abre'); await espera(80); igual([await p.texto('.modal h2'), await p.valor('#ed-title')], ['Editar entrada', 'Netflix']); } },
  { donde: 'Lista › botón derecho', boton: 'Marcar como favorita', debe: 'la marca y sube el número de Favoritas', async prueba(p) { await menuEn(p, 'Netflix', 'Marcar como favorita'); await p.hasta(async () => (await p.texto('[data-nav=fav] small')) === '4', 'no sube'); igual(await pedido(p, 'fav'), [{ id: 'm4', on: true }]); } },
  { donde: 'Lista › botón derecho', boton: 'Quitar de favoritas', debe: 'la quita y desaparece de Favoritas', async prueba(p) { await seccion(p, 'fav'); await menuEn(p, 'Steam', 'Quitar de favoritas'); await p.hasta(async () => (await titulos(p)).length === 2, 'sigue'); igual(await titulos(p), ['Google', 'Visa del banco']); } },
  { donde: 'Lista › botón derecho', boton: 'Mover a la papelera', debe: 'la quita de la lista y queda en la papelera', async prueba(p) { await menuEn(p, 'Netflix', 'Mover a la papelera'); await avisa(p, /Movida a la papelera/); igual((await titulos(p)).includes('Netflix'), false, 'sigue en la lista'); await seccion(p, 'trash'); igual(await titulos(p), ['Netflix']); } },
  { donde: 'Lista › botón derecho', boton: 'Pulsar fuera', debe: 'cierra el menú sin hacer nada', async prueba(p) { await menuEn(p, 'GitHub'); await p.pulsa('#count'); cierto(!(await p.hay('.ctx')), 'el menú sigue'); igual(await ordenes(p), ['get'], 'lo pedido'); } },
  { donde: 'Lista › botón derecho', boton: 'Escape', debe: 'cierra el menú', async prueba(p) { await menuEn(p, 'GitHub'); await p.tecla('Escape'); cierto(!(await p.hay('.ctx')), 'el menú sigue'); } },
  { donde: 'Lista › botón derecho', boton: 'Menú abajo del todo', debe: 'cabe entero en la ventana', async prueba(p) { await p.derecho(fila('Wifi de casa')); await p.hasta(() => p.hay('.ctx')); await espera(250); const s = await p.js('(() => { const r = document.querySelector(".ctx").getBoundingClientRect(); return Math.round(Math.max(r.right - innerWidth, r.bottom - innerHeight)); })()'); cierto(s <= 0, `se sale ${s} px`); } },
  // --- avisos y lista vacía ---
  { donde: 'Lista › aviso de copia', boton: 'Configurar', debe: 'lleva a Copias', async prueba(p) { await p.pulsa('#bn-go'); await p.hasta(() => p.hay('#bk-add'), 'no llega'); } },
  { donde: 'Lista › aviso de copia', boton: 'Ahora no', debe: 'lo quita y no vuelve al cambiar de sección', async prueba(p) { await p.pulsa('#bn-x'); cierto(!(await p.hay('.banner')), 'sigue'); await seccion(p, 'gen'); await seccion(p, 'all'); cierto(!(await p.hay('.banner')), 'vuelve'); } },
  { donde: 'Lista › aviso de copia', boton: 'El aviso', debe: 'sale también si la ventana se abre antes de que TurboVAULT conteste',
    en: con({ antes: ';{ let n = 0; window.__finge.settings = async (a, real) => (n++ ? real() : { ok: false, error: "TurboVAULT se está conectando…", code: "disconnected" }); }' }), async prueba(p) { await espera(500); cierto(await p.hay('#bn-go'), 'no sale'); } },
  { donde: 'Lista › extensión modificada', boton: 'Reinstalar', debe: 'prepara otra vez la extensión', async prueba(p) { await estado(p, { extBad: 'Chrome' }); await p.pulsa('#bn-ext'); await p.hasta(() => p.hay('.modal h2:texto(Cargar la extensión)'), 'no lo explica'); igual((await pedido(p, 'SetupExtension')).length, 1); } },
  { donde: 'Bóveda vacía', boton: 'Nueva entrada', debe: 'abre el editor', en: VACIA, async prueba(p) { await p.pulsa('#em-add'); await p.hasta(abreEditor, 'no se abre'); } },
  { donde: 'Bóveda vacía', boton: 'Importar de Chrome', debe: 'pide el archivo y enseña qué va a entrar', en: VACIA, async prueba(p) { await p.pulsa('#em-imp'); await p.hasta(() => p.hay('#im-go'), 'no sale importar'); } },
  { donde: 'Bóveda vacía', boton: 'Nueva tarjeta', debe: 'abre el editor de tarjetas', en: VACIA, async prueba(p) { await seccion(p, 'card'); await p.pulsa('#em-card'); await p.hasta(() => p.hay('#ed-cnum'), 'no se abre'); } },
  // --- arrastrar ---
  { donde: 'Lista › arrastrar', boton: 'Una fila encima de otra', debe: 'no la mueve ni la rompe (la lista va por orden)', async prueba(p) { await p.arrastra(fila('Google'), fila('Steam')); igual(await titulos(p), TODO); igual((await ordenes(p)).filter((x) => x !== 'get'), [], 'cambios pedidos'); await ficha(p, 'Google'); } },
  { donde: 'Lista › arrastrar', boton: 'Una fila hasta Favoritas o la Papelera', debe: 'no cambia nada por accidente', async prueba(p) { await p.arrastra(fila('Netflix'), '[data-nav=fav]'); await p.arrastra(fila('Netflix'), '[data-nav=trash]'); igual((await ordenes(p)).filter((x) => /fav|delete/.test(x)), [], 'cambios pedidos'); igual((await titulos(p)).length, 10); } },
];

// =====================================================================
const papelera = [
  { donde: 'Papelera', boton: 'Deshacer (en el aviso)', debe: 'la devuelve a su sitio', async prueba(p) { await ficha(p, 'Netflix'); await p.tecla('Delete'); await avisa(p, /Movida a la papelera/); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await titulos(p)).includes('Netflix'), 'no vuelve'); igual(await pedido(p, 'untrash'), [{ id: 'm4' }]); } },
  { donde: 'Papelera', boton: 'Restaurar (en la fila)', debe: 'la saca de la papelera', en: PAPELERA, async prueba(p) { await p.pulsa('#list .row-i[data-id=m5] [data-act=untrash]'); await p.hasta(async () => (await titulos(p)).length === 1, 'sigue'); await seccion(p, 'all'); cierto((await titulos(p)).includes('Router de casa'), 'no vuelve a Todo'); } },
  { donde: 'Papelera', boton: 'Restaurar (en la ficha)', debe: 'la saca y la ficha deja de decir que está en la papelera', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); await p.pulsa('#d-untrash'); await p.hasta(() => p.hay('#d-edit'), 'la ficha no cambia'); igual(await titulos(p), ['Router de casa']); } },
  { donde: 'Papelera', boton: 'Borrar para siempre', debe: 'pregunta y al confirmar desaparece', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); await p.pulsa('#d-purge'); await p.hasta(() => p.hay('#cf-ok')); igual((await pedido(p, 'purge')).length, 0, 'borra sin preguntar'); await p.pulsa('#cf-ok'); await avisa(p, /Borrada/); igual([await titulos(p), await pedido(p, 'purge')], [['Router de casa'], [{ id: 'm8' }]]); } },
  { donde: 'Papelera', boton: 'Borrar para siempre › Cancelar', debe: 'no borra', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); await p.pulsa('#d-purge'); await p.hasta(() => p.hay('#cf-ok')); await p.pulsa('.modal .btn[data-close]'); await espera(120); igual([(await titulos(p)).length, (await pedido(p, 'purge')).length], [2, 0]); } },
  { donde: 'Papelera › botón derecho', boton: 'Restaurar', debe: 'la saca', en: PAPELERA, async prueba(p) { await menuEn(p, 'Amazon', 'Restaurar'); await p.hasta(async () => (await titulos(p)).length === 1, 'sigue'); igual(await pedido(p, 'untrash'), [{ id: 'm8' }]); } },
  { donde: 'Papelera › botón derecho', boton: 'Borrar para siempre', debe: 'pregunta antes', en: PAPELERA, async prueba(p) { await menuEn(p, 'Amazon', 'Borrar para siempre'); await p.hasta(() => p.hay('#cf-ok'), 'no pregunta'); igual((await pedido(p, 'purge')).length, 0); } },
  { donde: 'Papelera', boton: 'La ficha', debe: 'ofrece restaurar o borrar, sin menú ⋮ ni editar', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); igual([await p.hay('#d-untrash'), await p.hay('#d-purge'), await p.hay('#d-more'), await p.hay('#d-edit')], [true, true, false, false]); } },
  { donde: 'Papelera', boton: 'Vaciar papelera', debe: 'dice cuántas, pregunta y la deja vacía', en: PAPELERA, async prueba(p) { await p.pulsa('#empty-trash'); await p.hasta(() => p.hay('#cf-ok')); cierto(/2 entradas/.test(await p.texto('.modal')), 'no dice cuántas'); await p.pulsa('#cf-ok'); await p.hasta(() => p.hay('.empty b:texto(La papelera está vacía)'), 'no se vacía'); igual((await pedido(p, 'emptyTrash')).length, 1); } },
  { donde: 'Papelera', boton: 'Vaciar papelera › Cancelar', debe: 'no borra nada', en: PAPELERA, async prueba(p) { await p.pulsa('#empty-trash'); await p.hasta(() => p.hay('#cf-ok')); await p.tecla('Escape'); await espera(120); igual([(await titulos(p)).length, (await pedido(p, 'emptyTrash')).length], [2, 0]); } },
  { donde: 'Papelera', boton: 'Vaciar papelera', debe: 'con una sola dice «1 entrada»', en: PAPELERA, async prueba(p) { await p.pulsa('#list .row-i[data-id=m5] [data-act=untrash]'); await p.hasta(async () => (await titulos(p)).length === 1); await p.pulsa('#empty-trash'); await p.hasta(() => p.hay('#cf-ok')); cierto(!/1 entradas/.test(await p.texto('.modal')), await p.texto('.modal .mtext')); } },
  { donde: 'Papelera', boton: 'Tecla Intro', debe: 'no abre el editor de algo borrado', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); await p.tecla('Enter'); await espera(200); cierto(!(await p.js(abreEditor)), 'se abre'); } },
  { donde: 'Papelera', boton: 'Tecla Supr', debe: 'no la vuelve a «mover a la papelera»', en: PAPELERA, async prueba(p) { await ficha(p, 'Amazon'); await p.tecla('Delete'); await espera(200); igual((await pedido(p, 'delete')).length, 0, 'borrados'); } },
];

// =====================================================================
const copiaDe = (t, sel, field, texto) => async (p) => { await ficha(p, t); await p.pulsa(sel); igual((await copia1(p)).field, field); await avisa(p, texto); };
const laFicha = [
  { donde: 'Ficha', boton: 'Favorita (estrella)', debe: 'la marca, y al volver a pulsar la quita', async prueba(p) { await ficha(p, 'Netflix'); await p.pulsa('#d-fav'); await p.hasta('document.querySelector("#d-fav").classList.contains("on")', 'no se enciende'); await p.pulsa('#d-fav'); await p.hasta('!document.querySelector("#d-fav").classList.contains("on")', 'no se apaga'); igual(await pedido(p, 'fav'), [{ id: 'm4', on: true }, { id: 'm4', on: false }]); } },
  { donde: 'Ficha', boton: 'Editar', debe: 'abre el editor con sus datos', async prueba(p) { await editor(p, 'GitHub'); igual(await p.js('["#ed-title","#ed-user","#ed-pw","[data-u]"].map((s) => document.querySelector(s).value)'), ['GitHub', 'warmasster', 'kX9#mQ2$vL7&pR4!zN5^', 'https://github.com']); } },
  { donde: 'Ficha', boton: 'Abrir web', debe: 'abre esa web', async prueba(p) { await ficha(p, 'GitHub'); await p.pulsa('#d-open'); igual(await pedido(p, 'OpenURL'), [['https://github.com']]); } },
  { donde: 'Ficha', boton: 'Abrir web (un router, sin https)', debe: 'la abre o dice por qué no',
    async prueba(p) { await ficha(p, 'Router de casa'); await p.pulsa('#d-open'); await espera(200); const u = (await ultimo(p, 'OpenURL'))?.[0] || ''; igual(u, 'http://192.168.1.1', 'lo que abre'); cierto(!(await abierta(p)), 'pregunta por algo de casa'); } },
  { donde: 'Ficha', boton: 'Abrir web (con *.dominio)', debe: 'abre el dominio',
    async prueba(p) { await siembra(p, { title: 'Con subdominios', urls: ['*.mibanco.es'] }); await ficha(p, 'Con subdominios'); await p.pulsa('#d-open'); igual(await pedido(p, 'OpenURL'), [['https://mibanco.es']]); } },
  { donde: 'Ficha', boton: 'Ver (ojo)', debe: 'enseña la contraseña y vuelve a taparla', async prueba(p) { await ficha(p, 'Steam'); const t = await p.texto('#d-pw'); cierto(/^•+$/.test(t), `empieza enseñando ${t}`); await p.pulsa('#d-eye'); igual(await p.texto('#d-pw'), 'Caracol-Bisonte-faro7'); await p.pulsa('#d-eye'); cierto(/^•+$/.test(await p.texto('#d-pw')), 'no la tapa'); } },
  { donde: 'Ficha', boton: 'Ver (ojo)', debe: 'se tapa sola al cabo del tiempo elegido', en: con({ antes: ';window.__finge.settings = async (a, real) => { const r = await real(); r.data.revealSec = 1; return r; };' }), async prueba(p) { await ficha(p, 'Steam'); await p.pulsa('#d-eye'); await espera(300); igual(await p.texto('#d-pw'), 'Caracol-Bisonte-faro7'); await espera(1100); cierto(/^•+$/.test(await p.texto('#d-pw')), 'sigue a la vista'); } },
  { donde: 'Ficha', boton: 'Ver (ojo)', debe: 'al pasar a otra entrada vuelve a estar tapada', async prueba(p) { await ficha(p, 'Steam'); await p.pulsa('#d-eye'); await ficha(p, 'Netflix'); cierto(/^•+$/.test(await p.texto('#d-pw')), 'sigue a la vista'); } },
  { donde: 'Ficha', boton: 'Notas (clic para ver)', debe: 'se ven y a los segundos elegidos se tapan otra vez',
    en: con({ antes: ';window.__finge.settings = async (a, real) => { const r = await real(); r.data.revealSec = 1; return r; };' }), async prueba(p) { await siembra(p, { title: 'Con notas' }, { password: 'abc-DEF-123-xyz', notes: 'PIN de la puerta: 4321' }); await ficha(p, 'Con notas'); const tapada = () => p.js('document.querySelector("#d-notes").classList.contains("blur")'); cierto(await tapada(), 'empiezan a la vista'); await p.pulsa('#d-notes'); cierto(!(await tapada()), 'no se destapan'); await espera(1500); cierto(await tapada(), 'siguen a la vista'); } },
  { donde: 'Ficha', boton: 'Copiar usuario', debe: 'copia el usuario', prueba: copiaDe('GitHub', '[data-copy=username]', 'username', /Usuario copiado/) },
  { donde: 'Ficha', boton: 'Copiar contraseña', debe: 'la copia y dice cuándo se borra', prueba: copiaDe('GitHub', '[data-copy=password]', 'password', /Contraseña copiada · se borra del portapapeles en 20 s/) },
  { donde: 'Ficha', boton: 'Copiar código 2FA', debe: 'copia el código de ahora', prueba: copiaDe('GitHub', '[data-copy=totp]', 'totp', /Código 2FA copiado/) },
  { donde: 'Ficha', boton: 'Copiar notas', debe: 'copia las notas', prueba: copiaDe('Wifi de casa', '[data-copy=notes]', 'notes', /Notas copiadas/) },
  { donde: 'Ficha', boton: 'Copiar un campo extra', debe: 'copia ese campo', prueba: copiaDe('Steam', '[data-copy="field:0"]', 'field:0', /Copiado/) },
  { donde: 'Ficha', boton: 'Copiar una contraseña anterior', debe: 'copia la de esa fecha', prueba: copiaDe('Google', '[data-copy="history:0"]', 'history:0', /Copiado/) },
  { donde: 'Ficha', boton: 'Una web (clic)', debe: 'la copia', async prueba(p) { await ficha(p, 'GitHub'); await p.pulsa('[data-curl]'); await avisa(p, /Web copiada/); igual(await pedido(p, 'copyText'), [{ text: 'https://github.com', secret: false }]); } },
  { donde: 'Ficha', boton: 'Abrir (junto a cada web)', debe: 'abre esa web, también con *.', async prueba(p) { await siembra(p, { title: 'Dos webs', urls: ['https://a.example', '*.b.example'] }); await ficha(p, 'Dos webs'); await p.pulsa('[data-ourl]', { n: 1 }); igual(await pedido(p, 'OpenURL'), [['https://b.example']]); } },
  { donde: 'Ficha', boton: 'Código 2FA', debe: 'cambia solo cuando caduca', async prueba(p) { await finge(p, 'get', 'const r = await real(); r.data.totp = { code: "111222", left: 1, period: 30 }; return r;'); await finge(p, 'totp', 'return { ok: true, data: { code: "333444", left: 29, period: 30 } };'); await ficha(p, 'GitHub'); igual(await p.texto('#d-otp .code'), '111 222'); await p.hasta(async () => (await p.texto('#d-otp .code')) === '333 444', 'no cambia'); } },
  { donde: 'Ficha › menú ⋮', boton: 'El menú', debe: 'lleva solo lo que no está ya a la vista', async prueba(p) { await ficha(p, 'GitHub'); await p.pulsa('#d-more'); igual(await opciones(p), ['Duplicar', 'Mover a la papelera']); } },
  { donde: 'Ficha › menú ⋮', boton: 'Duplicar', debe: 'guarda otra aparte, sin las contraseñas anteriores', async prueba(p) {
    await ficha(p, 'Google'); await p.pulsa('#d-more'); await p.pulsa('.ctx button:texto(Duplicar)'); await p.hasta(abreEditor); await espera(80); igual(await p.valor('#ed-title'), 'Google (copia)'); await guarda(p);
    igual((await titulos(p)).filter((t) => /Google/.test(t)), ['Google', 'Google (copia)']); const g = await ultimo(p, 'save'); igual([g.item.id, g.secret.history || []], ['', []], 'lo que se guarda');
  } },
  { donde: 'Ficha › menú ⋮', boton: 'Duplicar', debe: 'la copia empieza de cero: sin usos', async prueba(p) { await ficha(p, 'Google'); await p.pulsa('#d-more'); await p.pulsa('.ctx button:texto(Duplicar)'); await p.hasta(abreEditor); await espera(80); await guarda(p); const g = await ultimo(p, 'save'); igual([g.item.uses || 0, g.item.created || 0], [0, 0], 'usos y fecha que se mandan guardar (la bóveda los respeta)'); } },
  { donde: 'Ficha › menú ⋮', boton: 'Mover a la papelera', debe: 'la quita y la ficha se vacía', async prueba(p) { await ficha(p, 'GitHub'); await p.pulsa('#d-more'); await p.pulsa('.ctx button:texto(Mover a la papelera)'); await avisa(p, /Movida a la papelera/); cierto(await p.hay('#detail b:texto(Elige una entrada)'), 'la ficha sigue'); igual(await pedido(p, 'delete'), [{ id: 'm6' }]); } },
  { donde: 'Ficha', boton: 'La ficha abierta', debe: 'enseña la contraseña nueva si el navegador la acaba de cambiar',
    async prueba(p) {
      await ficha(p, 'GitHub'); const g = await porDetras(p, 'get', { id: 'm6' });
      await porDetras(p, 'save', { item: g.item, secret: { ...g.secret, password: 'Nueva-desde-la-web-9' } }); await espera(300);
      await p.pulsa('#d-edit'); await p.hasta(abreEditor); await p.escribe('#ed-notes', 'una nota'); await guarda(p);
      igual((await ultimo(p, 'save')).secret.password, 'Nueva-desde-la-web-9', 'la contraseña que se guarda');
    } },
  { donde: 'Ficha', boton: 'Seleccionar un texto y Ctrl+C', debe: 'copia lo seleccionado',
    async prueba(p) { await ficha(p, 'GitHub'); await p.js(`(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#detail .frow .v')); getSelection().removeAllRanges(); getSelection().addRange(r); })()`); igual(await p.js('String(getSelection())'), 'warmasster', 'la selección'); await p.tecla('c', { mods: ctrl }); await espera(150); igual(await pedido(p, 'copy'), [], 'lo que copia TurboVAULT por su cuenta'); } },
  // --- tarjeta ---
  { donde: 'Ficha de tarjeta', boton: 'Ver (ojo)', debe: 'enseña número, CVC y PIN; tapados solo se ven las 4 últimas', async prueba(p) { await ficha(p, 'Visa del banco'); const t = await p.texto('#detail'); cierto(/•••• •••• •••• 4242/.test(t) && !/4242 4242|123(?!4)|1234/.test(t), 'enseña de más'); await p.pulsa('#d-eye'); const v = await p.texto('#detail'); cierto(/4242 4242 4242 4242/.test(v) && /\b123\b/.test(v) && /\b1234\b/.test(v), 'no lo enseña todo'); } },
  ...[['número', 'card:number', /Número copiado/], ['titular', 'card:holder', /Titular copiado/], ['caducidad', 'card:exp', /Caducidad copiada/], ['CVC', 'card:cvc', /CVC copiado/], ['PIN', 'card:pin', /PIN copiado/]].map(([q, f, t]) => ({ donde: 'Ficha de tarjeta', boton: 'Copiar ' + q, debe: 'copia justo eso', prueba: copiaDe('Visa del banco', `[data-copy="${f}"]`, f, t) })),
  { donde: 'Ficha de tarjeta', boton: 'Caducada', debe: 'lo dice en la lista y en la ficha', async prueba(p) { cierto(/caducada 03\/24/.test(await p.texto(fila('Mastercard antigua').replace('.row-i', '.row-i .t'))) || /caducada 03\/24/.test(await p.texto('#list .row-i[data-id=m10]')), 'no en la lista'); await ficha(p, 'Mastercard antigua'); cierto(await p.hay('.chip:texto(Caducada (03/24))'), 'no en la ficha'); } },
];

// =====================================================================
const loGuardado = async (p) => una(await pedido(p, 'save'), 'guardados');
const elEditor = [
  { donde: 'Editor', boton: 'Guardar', debe: 'guarda lo escrito, la enseña en la lista y abre su ficha', async prueba(p) {
    await nueva(p); await p.escribe('#ed-title', 'Correo del trabajo'); await p.escribe('[data-u]', ' https://correo.example '); await p.escribe('#ed-user', ' ana '); await p.escribe('#ed-pw', 'Una-Larga-Y-Buena-7'); await guarda(p);
    await avisa(p, /Guardada/); cierto((await titulos(p)).includes('Correo del trabajo'), 'no sale en la lista'); igual(await p.texto('#detail h2'), 'Correo del trabajo');
    const g = await loGuardado(p); igual([g.item.type, g.item.title, g.item.urls, g.item.username, g.secret.password], ['login', 'Correo del trabajo', ['https://correo.example'], 'ana', 'Una-Larga-Y-Buena-7']);
  } },
  { donde: 'Editor', boton: 'Guardar', debe: 'los cambios de una que ya existe se quedan (y no crea otra)', async prueba(p) { await editor(p, 'Netflix'); await p.escribe('#ed-user', 'otro@correo.example'); await guarda(p); await avisa(p, /Cambios guardados/); igual((await titulos(p)).length, 10); await ficha(p, 'Amazon'); await ficha(p, 'Netflix'); igual(await p.texto('#detail .frow .v'), 'otro@correo.example'); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'con tildes, emojis y símbolos se ve igual que se escribió', async prueba(p) { const t = 'Año ñandú 🎮 <b>x</b> & "y"'; await nueva(p); await p.escribe('#ed-title', t); await p.escribe('#ed-user', `o'brien<img src=x>`); await guarda(p); cierto((await titulos(p)).includes(t), 'en la lista sale otra cosa'); igual([await p.texto('#detail h2'), await p.texto('#detail .frow .v')], [t, `o'brien<img src=x>`]); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'un nombre larguísimo no descoloca la ventana', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'Nombre larguísimo '.repeat(30)); await guarda(p); cierto(await p.js('document.documentElement.scrollWidth <= innerWidth && document.querySelector("#detail").scrollWidth <= document.querySelector("#detail").clientWidth + 1 && document.querySelector("#list-scroll").scrollWidth <= document.querySelector("#list-scroll").clientWidth + 1'), 'se sale por un lado'); } },
  { donde: 'Editor', boton: 'Nota segura', debe: 'elegir el tipo no cuenta como escribir: Escape cierra sin preguntar, y con algo escrito sí pregunta', async prueba(p) { await nueva(p); await p.pulsa('#ed-type [data-t=note]'); await p.tecla('Escape'); await p.hasta('!document.querySelector(".modal")', 'no se cierra'); await nueva(p); await p.pulsa('#ed-type [data-t=note]'); await p.escribe('#ed-notes', 'algo'); await p.tecla('Escape'); await p.hasta('/Descartar los cambios/.test(document.body.innerText)', 'se pierde sin preguntar'); } },
  { donde: 'Editor', boton: 'Añadir campo', debe: 'un campo vacío no cuenta como escribir: Escape cierra sin preguntar', async prueba(p) { await nueva(p); await mas(p); await p.pulsa('#ed-addfield'); await p.tecla('Escape'); await p.hasta('!document.querySelector(".modal")', 'no se cierra'); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'sin nombre ni web no guarda', async prueba(p) { await nueva(p); await p.pulsa('#ed-save'); igual([await p.js('document.querySelector("#ed-err").textContent'), (await pedido(p, 'save')).length], ['Ponle un nombre.', 0]); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'si falta algo, el aviso se ve sin tener que bajar', async prueba(p) { await nueva(p); await p.pulsa('#ed-save'); await espera(500); cierto(await seVe(p, '#ed-err'), 'el aviso no está a la vista'); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'si TurboVAULT dice que no, lo cuenta y no se pierde lo escrito', async prueba(p) { await falla(p, 'save', 'La clave 2FA no vale'); await nueva(p); await p.escribe('#ed-title', 'Prueba'); await p.pulsa('#ed-save'); await p.hasta('document.querySelector("#ed-err").textContent === "La clave 2FA no vale"', 'no lo cuenta'); igual(await p.valor('#ed-title'), 'Prueba'); } },
  { donde: 'Editor', boton: 'Guardar', debe: 'dos clics seguidos guardan una sola vez', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'Una sola'); await p.pulsa('#ed-save', { veces: 2 }); await espera(400); igual((await titulos(p)).filter((t) => t === 'Una sola').length, 1); } },
  { donde: 'Editor', boton: 'Ctrl+Intro', debe: 'guarda', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'Con el teclado'); await p.tecla('Enter', { mods: ctrl }); await p.hasta(async () => (await titulos(p)).includes('Con el teclado'), 'no guarda'); } },
  { donde: 'Editor', boton: 'Ctrl+Intro', debe: 'pulsado dos veces guarda una sola', async prueba(p) { await finge(p, 'save', 'await new Promise((s) => setTimeout(s, 250)); return real();'); await nueva(p); await p.escribe('#ed-title', 'Una sola'); await p.tecla('Enter', { mods: ctrl }); await p.tecla('Enter', { mods: ctrl }); await espera(900); igual((await titulos(p)).filter((t) => t === 'Una sola').length, 1, 'entradas creadas'); } },
  { donde: 'Editor', boton: 'Intro en un campo', debe: 'guarda, como en cualquier formulario', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'Rápida'); await p.tecla('Enter'); await espera(300); igual((await pedido(p, 'save')).length, 1, 'guardados'); } },
  { donde: 'Editor', boton: 'Cancelar', debe: 'no cambia nada', async prueba(p) { await editor(p, 'Netflix'); await p.escribe('#ed-title', 'Otro nombre'); await p.pulsa('.modal .btn[data-close]'); await espera(100); igual([await abierta(p), (await titulos(p)).includes('Netflix'), (await pedido(p, 'save')).length], [false, true, 0]); } },
  { donde: 'Editor', boton: 'Cerrar (la X)', debe: 'sin cambios, se cierra sin más', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('.modal .modal-head [data-close]'); await espera(100); igual([await abierta(p), (await pedido(p, 'save')).length], [false, 0]); } },
  { donde: 'Editor', boton: 'Pulsar fuera', debe: 'con algo escrito, pregunta antes de tirarlo', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'A medias'); await p.escribe('#ed-user', 'ana'); await p.p.clic(20, 400); await espera(150); cierto(await p.js(abreEditor) || await p.hay('#cf-ok'), 'se ha cerrado sin preguntar'); } },
  { donde: 'Editor', boton: 'Escape', debe: 'con algo escrito, pregunta antes de tirarlo', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'A medias'); await p.tecla('Escape'); await espera(150); cierto(await p.js(abreEditor) || await p.hay('#cf-ok'), 'se ha cerrado sin preguntar'); } },
  { donde: 'Editor', boton: 'Tipo: inicio de sesión, nota y tarjeta', debe: 'cada uno enseña solo sus campos', async prueba(p) { await nueva(p); const ve = async () => [await p.hay('#ed-user'), await p.hay('#ed-cnum'), await p.hay('#ed-notes')]; igual(await ve(), [true, false, true], 'inicio de sesión'); await p.pulsa('#ed-type [data-t=note]'); igual(await ve(), [false, false, true], 'nota'); await p.pulsa('#ed-type [data-t=card]'); igual(await ve(), [false, true, true], 'tarjeta'); } },
  { donde: 'Editor', boton: 'Tipo (en una que ya existe)', debe: 'avisa de lo que se va a borrar', async prueba(p) { await editor(p, 'GitHub'); await p.pulsa('#ed-type [data-t=note]'); await p.pulsa('#ed-save'); await espera(300); const g = await ultimo(p, 'save'); cierto((g && g.secret.totp) || await p.hay('#cf-ok') || /borrar|perder/i.test(await p.texto('.modal')), 'guarda sin webs, usuario ni 2FA y no dice nada'); } },
  { donde: 'Editor', boton: 'Otra web', debe: 'añade un campo y se guardan las dos, sin los vacíos', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('#ed-addurl'); await p.p.escribir('https://ayuda.netflix.example'); await p.pulsa('#ed-addurl'); await guarda(p); igual((await loGuardado(p)).item.urls, ['https://netflix.com', 'https://ayuda.netflix.example']); } },
  { donde: 'Editor', boton: 'Quitar una web', debe: 'quita esa y deja las demás', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('#ed-addurl'); await p.p.escribir('https://b.example'); await p.pulsa('#ed-addurl'); await p.p.escribir('https://c.example'); await p.pulsa('[data-ux]', { n: 1 }); await guarda(p); igual((await loGuardado(p)).item.urls, ['https://netflix.com', 'https://c.example']); } },
  { donde: 'Editor', boton: 'Ver (ojo)', debe: 'enseña y tapa la contraseña', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('#ed-eye'); igual(await p.atributo('#ed-pw', 'type'), 'text'); await p.pulsa('#ed-eye'); igual(await p.atributo('#ed-pw', 'type'), 'password'); } },
  { donde: 'Editor', boton: 'Generar (dado)', debe: 'pone una nueva a la vista y dice que es fuerte', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('#ed-gen'); await p.hasta('document.querySelector("#ed-pw").value !== "Fernando1999!"', 'no la cambia'); igual([(await p.valor('#ed-pw')).length, await p.atributo('#ed-pw', 'type')], [20, 'text']); await p.hasta(async () => /fuerte/i.test(await p.texto('#ed-label')), 'no dice su fuerza'); await guarda(p); igual((await loGuardado(p)).secret.password.length, 20); } },
  { donde: 'Editor', boton: 'Generar (dado)', debe: 'da una contraseña de verdad aunque antes hayas hecho un PIN', async prueba(p) { await seccion(p, 'gen'); await p.pulsa('#g-mode [data-m=pin]'); await p.hasta(async () => /^\d{6}$/.test(await p.texto('#g-out')), 'no sale el PIN'); await seccion(p, 'all'); await nueva(p); await p.js('document.querySelector("#ed-gen").click()'); /* a mano: el ojo lo tapa */ await p.hasta('!!document.querySelector("#ed-pw").value'); const v = await p.valor('#ed-pw'); cierto(!/^\d{4,12}$/.test(v), `pone «${v}»`); } },
  { donde: 'Editor', boton: 'Contraseña', debe: 'dice su fuerza mientras escribes', async prueba(p) { await nueva(p); await p.escribe('#ed-pw', '123456'); await p.hasta(async () => (await p.texto('#ed-label')) === 'Muy débil', 'no dice que es mala'); await p.escribe('#ed-pw', 'una frase larga y rara 42'); await p.hasta(async () => (await p.texto('#ed-label')) === 'Muy fuerte', 'no dice que es buena'); await p.escribe('#ed-pw', ''); await p.hasta(async () => (await p.texto('#ed-label')) === '', 'vacía sigue diciendo algo'); } },
  { donde: 'Editor', boton: 'Clave 2FA', debe: 'se guarda y la entrada pasa a «Códigos 2FA»', async prueba(p) { await editor(p, 'Netflix'); await p.escribe('#ed-totp', 'JBSW Y3DP EHPK 3PXP'); await guarda(p); igual((await loGuardado(p)).secret.totp, 'JBSW Y3DP EHPK 3PXP'); await p.hasta(async () => (await p.texto('[data-nav=otp] small')) === '3', 'no cuenta'); cierto(await p.hay('#d-otp'), 'la ficha no enseña el código'); } },
  { donde: 'Editor', boton: 'Notas', debe: 'guardan los saltos de línea y los espacios', async prueba(p) { await editor(p, 'Wifi de casa'); await p.pulsa('#ed-notes'); await p.js('document.querySelector("#ed-notes").select()'); await p.p.escribir('una\n  dos ñ 🎮\n\ntres'); await guarda(p); igual((await loGuardado(p)).secret.notes, 'una\n  dos ñ 🎮\n\ntres'); } },
  { donde: 'Editor', boton: 'Añadir campo', debe: 'se guarda con su nombre y su valor, y los vacíos no', async prueba(p) { await editor(p, 'Netflix'); await mas(p); await p.pulsa('#ed-addfield'); await p.escribe('[data-fn="0"]', 'Perfil'); await p.escribe('[data-fv="0"]', 'Salón'); await p.pulsa('#ed-addfield'); await guarda(p); igual((await loGuardado(p)).secret.fields, [{ name: 'Perfil', value: 'Salón', hidden: true }]); cierto(await p.hay('#detail .frow .k:texto(Perfil)'), 'no sale en la ficha'); } },
  { donde: 'Editor', boton: 'Campo secreto o visible (ojo)', debe: 'cambia cómo se guarda y no borra lo escrito', async prueba(p) { await editor(p, 'Steam'); await mas(p); await p.pulsa('[data-fh="0"]'); igual([await p.atributo('[data-fv="0"]', 'type'), await p.valor('[data-fv="0"]')], ['text', 'R12345']); await guarda(p); igual((await loGuardado(p)).secret.fields[0].hidden, false); cierto(await p.hay('#detail .v:texto(R12345)'), 'en la ficha sigue tapado'); } },
  { donde: 'Editor', boton: 'Quitar campo', debe: 'lo quita', async prueba(p) { await editor(p, 'Steam'); await mas(p); await p.pulsa('[data-fx="0"]'); await guarda(p); igual((await loGuardado(p)).secret.fields, []); } },
  { donde: 'Editor', boton: 'Favorita', debe: 'se guarda marcada', async prueba(p) { await editor(p, 'Netflix'); await mas(p); await p.pulsa('label.chk:has(#ed-fav)'); await guarda(p); igual((await loGuardado(p)).item.fav, true); await seccion(p, 'fav'); cierto((await titulos(p)).includes('Netflix'), 'no sale en Favoritas'); } },
  // --- tarjeta ---
  { donde: 'Editor de tarjeta', boton: 'Número', debe: 'dice la marca y si está bien; al salir lo separa de cuatro en cuatro', async prueba(p) {
    await seccion(p, 'card'); await nueva(p); const pone = async (n) => { await p.escribe('#ed-cnum', n); return p.texto('#ed-cnum-h'); };
    igual(await pone('4242'), 'Visa · faltan cifras'); igual(await pone('4242-4242-4242-4241'), 'Visa · revisa el número: la cifra de control no cuadra'); igual(await pone('4242-4242-4242-4242'), 'Visa · número correcto'); await p.pulsa('#ed-chold'); igual(await p.valor('#ed-cnum'), '4242 4242 4242 4242');
  } },
  { donde: 'Editor de tarjeta', boton: 'Guardar', debe: 'guarda sus datos y le pone nombre si no tiene', async prueba(p) {
    await seccion(p, 'card'); await nueva(p); await p.escribe('#ed-cnum', '5555 5555 5555 4444'); await p.escribe('#ed-chold', 'ANA GARCÍA'); await p.escribe('#ed-cmon', '9'); await p.escribe('#ed-cyear', '29'); await p.escribe('#ed-ccvc', '321'); await p.escribe('#ed-cpin', '9876'); await guarda(p);
    igual((await loGuardado(p)).secret.card, { number: '5555555555554444', holder: 'ANA GARCÍA', expMonth: '9', expYear: '29', cvc: '321', pin: '9876' }); cierto((await titulos(p)).includes('Mastercard •••• 4444'), `sale como ${await titulos(p)}`); cierto(await p.hay('.chip:texto(Caduca 09/29)'), 'no dice cuándo caduca');
  } },
  { donde: 'Editor de tarjeta', boton: 'Guardar', debe: 'sin número no guarda y lo dice', async prueba(p) { await seccion(p, 'card'); await nueva(p); await p.pulsa('#ed-save'); igual([await p.js('document.querySelector("#ed-err").textContent'), await foco(p), (await pedido(p, 'save')).length], ['Falta el número de la tarjeta.', 'ed-cnum', 0]); } },
  { donde: 'Editor de tarjeta', boton: 'Ver CVC (ojo)', debe: 'enseña y tapa el CVC y el PIN', async prueba(p) { await editor(p, 'Visa del banco'); const t = async () => [await p.atributo('#ed-ccvc', 'type'), await p.atributo('#ed-cpin', 'type')]; await p.pulsa('#ed-ceye'); igual(await t(), ['text', 'text']); await p.pulsa('#ed-ceye'); igual(await t(), ['password', 'password']); } },
];

// =====================================================================
const sale = (p) => p.js('document.querySelector("#g-out").textContent');
const cambia = async (p, f) => { const a = await sale(p); await f(); await p.hasta(async () => (await sale(p)) !== a, 'no sale otra'); await espera(120); return sale(p); };
const opcion = (k) => `label.opt:has([data-o=${k}])`;
const generador = [
  { donde: 'Generador', boton: 'Otra', debe: 'da otra distinta cada vez', async prueba(p) { const v = new Set([await sale(p)]); for (let i = 0; i < 4; i++) v.add(await cambia(p, () => p.pulsa('#g-new'))); igual(v.size, 5, 'distintas'); } },
  { donde: 'Generador', boton: 'Otra (Espacio)', debe: 'la barra espaciadora da otra, como dice el botón', async prueba(p) { const a = await sale(p); await p.pulsa('#v-gen h1'); await p.tecla(' '); await espera(300); cierto((await sale(p)) !== a, 'sigue la misma'); } },
  { donde: 'Generador', boton: 'Copiar', debe: 'copia justo la que se ve', async prueba(p) { const v = await cambia(p, () => p.pulsa('#g-new')); await p.pulsa('#g-copy'); await avisa(p, /Copiada · se borra del portapapeles en 20 s/); igual(await pedido(p, 'copyText'), [{ text: v, secret: true }]); } },
  { donde: 'Generador', boton: 'Frase de palabras', debe: 'cambia a palabras con su separador y su número', async prueba(p) { const v = await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); cierto(/^[A-Z][a-z]+\d(-[A-Z][a-z]+){4}$/.test(v), v); } },
  { donde: 'Generador', boton: 'PIN', debe: 'cambia a cifras', async prueba(p) { const v = await cambia(p, () => p.pulsa('#g-mode [data-m=pin]')); cierto(/^\d{6}$/.test(v), v); } },
  { donde: 'Generador', boton: 'Aleatoria', debe: 'vuelve de las palabras a caracteres', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); const v = await cambia(p, () => p.pulsa('#g-mode [data-m=random]')); igual(v.length, 20); } },
  { donde: 'Generador', boton: 'Aleatoria', debe: 'al volver del PIN recuerda la longitud que tenías', async prueba(p) { await p.elige('#g-len', '40'); await espera(200); await cambia(p, () => p.pulsa('#g-mode [data-m=pin]')); await cambia(p, () => p.pulsa('#g-mode [data-m=random]')); igual((await sale(p)).length, 40, 'longitud'); } },
  { donde: 'Generador › arrastrar', boton: 'Longitud', debe: 'arrastrar la barra alarga la contraseña y el número la sigue', async prueba(p) {
    const barra = () => p.js('(() => { const b = document.querySelector("#g-len").getBoundingClientRect(); return { x: b.x, y: b.y + b.height / 2, w: b.width }; })()');
    let r = await barra(); await p.arrastra({ x: r.x + 8 + (r.w - 16) * 12 / 56, y: r.y }, { x: r.x + r.w - 4, y: r.y }); await espera(250); igual([await p.valor('#g-len'), await p.texto('#g-lenv'), (await sale(p)).length], ['64', '64', 64], 'a tope');
    r = await barra(); await p.arrastra({ x: r.x + r.w - 8, y: r.y }, { x: r.x - 60, y: r.y + 150 }); await espera(250); igual([await p.texto('#g-lenv'), (await sale(p)).length], ['8', 8], 'soltando fuera, por la izquierda');
  } },
  { donde: 'Generador › arrastrar', boton: 'Longitud', debe: 'la barra no se mueve de sitio mientras la arrastras', async prueba(p) {
    const y = () => p.js('Math.round(document.querySelector("#g-len").getBoundingClientRect().y)'); const a = await y(); await p.elige('#g-len', '64'); await espera(300); igual((await y()) - a, 0, 'píxeles que se mueve');
  } },
  { donde: 'Generador', boton: 'Longitud (con las flechas)', debe: 'sube y baja de uno en uno', async prueba(p) { await p.js('document.querySelector("#g-len").focus()'); await p.tecla('ArrowRight'); await p.tecla('ArrowRight'); await p.tecla('ArrowLeft'); await espera(250); igual([await p.texto('#g-lenv'), (await sale(p)).length], ['21', 21]); } },
  { donde: 'Generador', boton: 'Palabras', debe: 'cambia cuántas salen', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); await p.elige('#g-words', '8'); await espera(250); igual([await p.texto('#g-wordsv'), (await sale(p)).split('-').length], ['8', 8]); } },
  { donde: 'Generador', boton: 'Cifras del PIN', debe: 'cambia cuántas salen', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=pin]')); await p.elige('#g-len', '10'); await espera(250); cierto(/^\d{10}$/.test(await sale(p)), await sale(p)); } },
  ...[['lower', 'Minúsculas', /[a-z]/], ['upper', 'Mayúsculas', /[A-Z]/], ['digits', 'Números', /\d/], ['symbols', 'Símbolos', /[^A-Za-z0-9]/]].map(([k, boton, re]) => ({ donde: 'Generador', boton, debe: 'apagado, no sale ninguno; encendido, vuelven', async prueba(p) { await p.elige('#g-len', '64'); await espera(200); await p.pulsa(opcion(k)); await espera(250); cierto(!re.test(await sale(p)), `sale ${await sale(p)}`); await p.pulsa(opcion(k)); await espera(250); cierto(re.test(await sale(p)), 'no vuelven'); } })),
  { donde: 'Generador', boton: 'Evitar parecidos', debe: 'se lo pide a TurboVAULT', async prueba(p) { await p.pulsa(opcion('noAmbiguous')); await espera(200); igual((await ultimo(p, 'generate')).noAmbiguous, true); } },
  { donde: 'Generador', boton: 'Todo apagado', debe: 'dice que elijas algo, y Copiar no copia la de antes',
    async prueba(p) { await finge(p, 'generate', 'if (!a.lower && !a.upper && !a.digits && !a.symbols) return { ok: false, error: "elige al menos un tipo de carácter", code: "error" }; return real();'); for (const k of ['lower', 'upper', 'digits', 'symbols']) await p.pulsa(opcion(k)); await espera(250); igual(await sale(p), 'elige al menos un tipo de carácter'); await p.pulsa('#g-copy').catch(() => {}); await espera(200); igual(await pedido(p, 'copyText'), [], 'lo copiado'); } },
  { donde: 'Generador', boton: 'Mayúscula inicial', debe: 'la quita y la pone', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); await p.pulsa(opcion('capitalize')); await espera(250); cierto(!/[A-Z]/.test(await sale(p)), await sale(p)); } },
  { donde: 'Generador', boton: 'Añadir un número', debe: 'lo quita y lo pone', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); await p.pulsa(opcion('number')); await espera(250); cierto(!/\d/.test(await sale(p)), await sale(p)); } },
  { donde: 'Generador', boton: 'Separador', debe: 'cada uno separa como dice', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); for (const [n, s] of [[1, '.'], [2, '_'], [3, ' '], [0, '-']]) { await p.pulsa('#g-sep button', { n }); await espera(200); igual((await sale(p)).split(s).length, 5, `con «${s}»`); } await p.pulsa('#g-sep button', { n: 4 }); await espera(200); cierto(/^[A-Za-z]+\d[A-Za-z]+$/.test(await sale(p)), 'con «nada» ' + (await sale(p))); } },
  { donde: 'Generador', boton: 'Guardar en una entrada nueva', debe: 'abre el editor con esa contraseña a la vista', async prueba(p) { const v = await sale(p); await p.pulsa('#g-save'); await p.hasta(abreEditor); igual([await p.valor('#ed-pw'), await p.atributo('#ed-pw', 'type'), await p.texto('#ed-type .on')], [v, 'text', 'Inicio de sesión']); await p.escribe('#ed-title', 'Hecha aquí'); await guarda(p); cierto((await titulos(p)).includes('Hecha aquí'), 'no queda en la lista'); igual((await loGuardado(p)).secret.password, v); } },
  { donde: 'Generador', boton: 'Las opciones', debe: 'siguen igual al volver de otra sección', async prueba(p) { await cambia(p, () => p.pulsa('#g-mode [data-m=words]')); await p.elige('#g-words', '7'); await espera(200); await seccion(p, 'all'); await seccion(p, 'gen'); await espera(250); igual([await p.texto('#g-mode .on'), await p.valor('#g-words')], ['Frase de palabras', '7']); } },
];

// =====================================================================
const enSalud = (p) => p.js('[...document.querySelectorAll("#h-list .row-i .t b")].map((x) => x.innerText.trim())');
const salud = [
  ...[['weak', 'Débiles', ['Banco', 'Netflix', 'Router de casa'], '3'], ['reused', 'Repetidas', ['Banco', 'Netflix'], '2'], ['breached', 'En filtraciones', [], '?'], ['old', 'Más de un año', ['Google'], '1'], ['insecure', 'Webs sin https', [], '0'], ['cards', 'Tarjetas que caducan', ['Mastercard antigua'], '1']].map(([t, boton, l, n]) => ({ donde: 'Salud', boton, debe: 'enseña esas y el número coincide', async prueba(p) { await p.pulsa(`[data-tab=${t}]`); igual([await enSalud(p), await p.texto(`[data-tab=${t}] b`), await p.texto('.hstat.on span')], [l, n, boton]); } })),
  { donde: 'Salud', boton: 'Comprobar ahora', debe: 'mira las filtraciones y enseña las que salen', async prueba(p) { await p.pulsa('#h-breach'); await avisa(p, /Hay contraseñas filtradas/); igual([await enSalud(p), (await pedido(p, 'breach')).length], [['Banco'], 1]); cierto(/ahora mismo/.test(await p.texto('#breach-card')), 'no dice cuándo'); } },
  { donde: 'Salud', boton: 'Comprobar ahora', debe: 'sin Internet lo dice y el botón vuelve a funcionar', async prueba(p) { await falla(p, 'breach', 'No hay conexión a Internet'); await p.pulsa('#h-breach'); await avisa(p, /No hay conexión a Internet/); cierto(!(await p.js('document.querySelector("#h-breach").classList.contains("busy")')), 'se queda girando'); } },
  { donde: 'Salud', boton: 'Cambiar', debe: 'abre el editor de esa entrada', async prueba(p) { await p.pulsa('[data-fix=m5]'); await p.hasta(abreEditor, 'no se abre'); await espera(80); igual(await p.valor('#ed-title'), 'Router de casa'); } },
  { donde: 'Salud', boton: 'Una fila', debe: 'enseña su ficha', async prueba(p) { await p.pulsa('#h-list .row-i[data-hid=m4] .t'); await p.hasta(async () => (await p.texto('#detail h2')) === 'Netflix', 'no llega'); } },
  { donde: 'Salud', boton: 'La lista', debe: 'al borrar una entrada deja de salir', async prueba(p) { await seccion(p, 'all'); await ficha(p, 'Router de casa'); await p.tecla('Delete'); await avisa(p, /papelera/); await seccion(p, 'health'); await p.pulsa('[data-tab=weak]'); igual(await enSalud(p), ['Banco', 'Netflix']); } },
  { donde: 'Salud', boton: 'La nota del lateral', debe: 'sigue ahí después de guardar algo', async prueba(p) { await seccion(p, 'all'); await editor(p, 'Banco'); await p.escribe('#ed-pw', 'Una-Larga-Y-Buena-7'); await guarda(p); await espera(300); cierto(await p.hay('[data-nav=health] .badge'), 'no está'); await seccion(p, 'gen'); cierto(await p.hay('[data-nav=health] .badge'), 'sigue sin estar tras cambiar de sección'); } },
  { donde: 'Al abrir', boton: 'Aviso de filtraciones › Ver', debe: 'lleva a la lista de filtradas', en: con({ antes: ';window.__finge.settings = async (a, real) => { const r = await real(); r.data.autoBreach = true; return r; };' }), async prueba(p) { await avisa(p, /1 contraseña sale en filtraciones/); await p.pulsa('#toasts button:texto(Ver)'); await p.hasta(async () => (await p.texto('.hstat.on span')) === 'En filtraciones', 'no lleva'); igual(await enSalud(p), ['Banco']); } },
  { donde: 'Actividad', boton: 'La lista', debe: 'dice qué se hizo, en qué web y desde dónde', en: EN('activity'), async prueba(p) { const t = await p.texto('#activity'); cierto(/Rellenada en el navegador: GitHub github\.com · Chrome/.test(t) && /Bóveda cerrada Se acabó el tiempo de la sesión/.test(t), t); } },
  { donde: 'Actividad', boton: 'Borrar registro', debe: 'pregunta y la deja vacía', en: EN('activity'), async prueba(p) { await p.pulsa('#ev-clear'); await p.hasta(() => p.hay('#cf-ok')); igual((await pedido(p, 'clearEvents')).length, 0); await p.pulsa('#cf-ok'); await p.hasta(() => p.hay('.empty b:texto(Sin actividad todavía)'), 'no se vacía'); cierto(!(await p.hay('#ev-clear')), 'el botón sigue'); } },
  { donde: 'Actividad', boton: 'Borrar registro › Cancelar', debe: 'no borra', en: EN('activity'), async prueba(p) { await p.pulsa('#ev-clear'); await p.hasta(() => p.hay('#cf-ok')); await p.pulsa('.modal .btn[data-close]'); igual([(await pedido(p, 'clearEvents')).length, await p.cuantos('#activity .ev')], [0, 4]); } },
];

// =====================================================================
const destinos = (...l) => con({ antes: `;window.__finge.backupTargets = async () => ({ ok: true, data: ${JSON.stringify(l)} });`, luego: async (p) => { await seccion(p, 'backup'); await p.hasta(() => p.hay('#bk-add')); } });
const USB = { id: 'u1', path: 'E:\\Copias', current: 'E:\\Copias', label: 'USB', keep: 10, connected: true, kind: 'usb', lastCopy: Date.now() - 7200e3, copies: 4 };
const importar = async (p) => { await p.pulsa('#bk-import'); await p.hasta(() => p.hay('#im-go'), 'no sale importar'); };
const copias = [
  { donde: 'Copias', boton: 'Añadir carpeta', debe: 'pide la carpeta y queda en la lista con su última copia', async prueba(p) { await p.pulsa('#bk-add'); await avisa(p, /Copia automática configurada/); igual(await pedido(p, 'addBackupTarget'), [{ path: 'E:\\Copias TurboVAULT', keep: 10 }]); await p.hasta(async () => /USB KINGSTON · E:\\Copias TurboVAULT.*Última copia ahora mismo · 1 guardada\b/.test(await p.texto('.titem')), 'no sale en la lista'); } },
  { donde: 'Copias', boton: 'Añadir carpeta', debe: 'si cancelas la elección no hace nada', async prueba(p) { await finge(p, 'PickFolder', 'return "";'); await p.pulsa('#bk-add'); await espera(150); igual((await pedido(p, 'addBackupTarget')).length, 0); } },
  { donde: 'Copias', boton: 'Añadir carpeta (en C:)', debe: 'avisa de que es el mismo disco; Cancelar no la añade y «Usarla igualmente» sí', async prueba(p) { await finge(p, 'PickFolder', 'return "C:\\\\Users\\\\yo\\\\Copias";'); await p.pulsa('#bk-add'); await p.hasta(() => p.hay('#cf-ok'), 'no avisa'); await p.pulsa('.modal .btn[data-close]'); await espera(120); igual((await pedido(p, 'addBackupTarget')).length, 0); await p.pulsa('#bk-add'); await p.hasta(() => p.hay('#cf-ok')); await p.pulsa('#cf-ok'); await avisa(p, /configurada/); igual((await pedido(p, 'addBackupTarget')).length, 1); } },
  { donde: 'Copias', boton: 'Añadir carpeta', debe: 'la misma carpeta dos veces no sale repetida', async prueba(p) { await p.pulsa('#bk-add'); await p.hasta(() => p.hay('#backup .titem')); await espera(300); await p.pulsa('#bk-add'); await espera(500); igual(await p.cuantos('#backup .titem'), 1, 'carpetas en la lista (en Go también quedan dos)'); } },
  { donde: 'Copias', boton: 'Añadir carpeta', debe: 'si no se puede, dice por qué', async prueba(p) { await falla(p, 'addBackupTarget', 'Elige una carpeta de un disco o un USB (las de red no se admiten).'); await p.pulsa('#bk-add'); await avisa(p, /las de red no se admiten/); } },
  { donde: 'Copias', boton: 'Copiar ahora', debe: 'hace la copia y lo dice', en: destinos(USB), async prueba(p) { await p.pulsa('#bk-now'); await avisa(p, /Copia hecha/); igual(await pedido(p, 'backupNow'), [{}]); } },
  { donde: 'Copias', boton: 'Copiar ahora', debe: 'con el USB sin conectar no dice que la ha hecho', en: destinos({ ...USB, connected: false, current: '', lastError: 'no conectado' }),
    async prueba(p) { await finge(p, 'backupNow', 'return __finge.backupTargets();'); /* Go contesta la lista de destinos, sin error */ await p.pulsa('#bk-now'); await espera(300); cierto(!/Copia hecha/.test(await avisos(p)), `dice «${await avisos(p)}»`); } },
  { donde: 'Copias', boton: 'Abrir carpeta', debe: 'abre la carpeta de las copias', en: destinos(USB), async prueba(p) { await p.pulsa('[data-open]'); igual(await pedido(p, 'ShowInFolder'), [['E:\\Copias']]); } },
  { donde: 'Copias', boton: 'Quitar', debe: 'pregunta y deja de copiar ahí', async prueba(p) { await p.pulsa('#bk-add'); await p.hasta(() => p.hay('[data-rm]')); await p.pulsa('[data-rm]'); await p.hasta(() => p.hay('#cf-ok'), 'no pregunta'); await p.pulsa('#cf-ok'); await p.hasta(async () => !(await p.hay('.titem')), 'sigue'); igual(await pedido(p, 'removeBackupTarget'), [{ id: 'b1' }]); } },
  { donde: 'Copias', boton: 'Quitar › Cancelar', debe: 'la deja', en: destinos(USB), async prueba(p) { await p.pulsa('[data-rm]'); await p.hasta(() => p.hay('#cf-ok')); await p.tecla('Escape'); await espera(100); igual([(await pedido(p, 'removeBackupTarget')).length, await p.cuantos('.titem')], [0, 1]); } },
  { donde: 'Copias', boton: 'Guardar una copia en…', debe: 'la guarda en esa carpeta y «Ver» la enseña', async prueba(p) { await finge(p, 'PickFolder', 'return "F:\\\\Viaje";'); await p.pulsa('#bk-once'); await avisa(p, /Copia guardada/); igual(await pedido(p, 'backupNow'), [{ path: 'F:\\Viaje' }]); await p.pulsa('#toasts button:texto(Ver)'); igual(await pedido(p, 'ShowInFolder'), [['F:\\Viaje\\TurboVAULT-2026-10-24.tvault']]); } },
  { donde: 'Copias', boton: 'Restaurar…', debe: 'con otra contraseña lo dice y no sigue', async prueba(p) { await p.pulsa('#bk-restore'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', 'mala'); await p.pulsa('#am-ok'); await p.hasta(async () => /no es esa/.test(await p.texto('#am-err')), 'no lo dice'); cierto(!(await p.hay('#cf-ok')), 'sigue'); } },
  { donde: 'Copias', boton: 'Restaurar…', debe: 'sin escribir la contraseña la pide', async prueba(p) { await p.pulsa('#bk-restore'); await p.hasta(() => p.hay('#am-pw')); await p.pulsa('#am-ok'); igual(await p.texto('#am-err'), 'Escribe la contraseña maestra.'); } },
  { donde: 'Copias', boton: 'Restaurar…', debe: 'cancelar en la última pregunta no cambia nada', async prueba(p) { await p.pulsa('#bk-restore'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', MAESTRA); await p.pulsa('#am-ok'); await p.hasta(() => p.hay('#cf-ok')); cierto(/se guardará al lado/.test(await p.texto('.modal')), 'no dice qué pasa con la de ahora'); await p.pulsa('.modal .btn[data-close]'); await espera(120); igual((await pedido(p, 'restore')).length, 0); } },
  { donde: 'Copias', boton: 'Restaurar…', debe: 'un archivo que no es una copia lo dice enseguida', async prueba(p) { await falla(p, 'checkBackup', 'Ese archivo no es una copia de TurboVAULT.'); await p.pulsa('#bk-restore'); await avisa(p, /no es una copia/); cierto(!(await abierta(p)), 'pide la contraseña igualmente'); } },
];

const importa = [
  { donde: 'Importar', boton: 'Elegir el archivo…', debe: 'importa lo marcado, borra el archivo y cuenta cuántas', async prueba(p) { await importar(p); cierto(/Contraseñas de Chrome\.csv/.test(await p.texto('.modal')), 'no dice qué archivo'); await p.pulsa('#im-go'); await p.hasta(() => p.hay('.modal h2:texto(Importación hecha)'), 'no lo cuenta'); const m = una(await pedido(p, 'import'), 'importaciones'); igual([m.path, m.mark, m.pick.length, m.wipe], ['C:\\Users\\yo\\Descargas\\Contraseñas de Chrome.csv', 'huella', 42, true]); const t = await p.texto('.modal'); cierto(/42 añadidas desde Chrome · 3 ya estaban · 1 vacía/.test(t) && /El archivo se ha borrado/.test(t), t); await p.pulsa('.modal button:texto(Hecho)'); cierto(!(await abierta(p)), 'no se cierra'); } },
  { donde: 'Importar', boton: 'Borrar ese archivo al terminar', debe: 'desmarcada, no lo borra, y recuerda que sigue ahí sin cifrar', async prueba(p) { await importar(p); await p.pulsa('label.chk:has(#im-wipe)'); await p.pulsa('#im-go'); await p.hasta(() => p.hay('.modal h2:texto(Importación hecha)')); igual((await ultimo(p, 'import')).wipe, false); cierto(/El archivo sigue ahí, con tus contraseñas a la vista/.test(await p.texto('.modal')), 'no lo recuerda'); await p.pulsa('#im-ver'); igual(await pedido(p, 'ShowInFolder'), [['C:\\Users\\yo\\Descargas\\Contraseñas de Chrome.csv']]); } },
  { donde: 'Importar', boton: 'Elegir el archivo…', debe: 'de otro gestor no manda quitarlas de Chrome, y dice lo que no ha entrado', async prueba(p) { await finge(p, 'importPlan', 'const r = await real(); r.data.source = "Bitwarden"; r.data.left = ["GitHub (su llave de acceso no se puede sacar de Bitwarden; lo demás sí entra)"]; r.data.rows[0].more = true; return r;'); await finge(p, 'import', 'const r = await real(); Object.assign(r.data, { source: "Bitwarden", wiped: false, left: ["GitHub (su llave de acceso no se puede sacar de Bitwarden; lo demás sí entra)"] }); return r;'); await importar(p); let t = await p.texto('.modal'); cierto(/1 con algo que no entra/.test(t) && /llave de acceso/.test(t) && /esta trae algo más/.test(t), t); await p.pulsa('#im-go'); await p.hasta(() => p.hay('.modal h2:texto(Importación hecha)')); t = await p.texto('.modal'); cierto(!/de Chrome/.test(t), 'habla de Chrome'); cierto(/llave de acceso/.test(t) && /lleva algo que no se ha traído/.test(t) && !/solo tiene/.test(t), t); } },
  { donde: 'Importar', boton: 'Borrar ese archivo al terminar', debe: 'si no se ha podido borrar, avisa', async prueba(p) { await finge(p, 'import', 'const r = await real(); r.data.wiped = false; return r;'); await importar(p); await p.pulsa('#im-go'); await p.hasta(() => p.hay('.modal h2:texto(Importación hecha)')); cierto(/no se ha podido borrar|sigue ahí|bórralo/i.test(await p.texto('.modal')), 'no avisa'); } },
  { donde: 'Importar', boton: 'Elegir el archivo…', debe: 'si el archivo no vale, lo dice y deja elegir otro', async prueba(p) { await falla(p, 'import', 'No parece un CSV de contraseñas.'); await importar(p); await p.pulsa('#im-go'); await avisa(p, /No parece un CSV/); } },
  { donde: 'Importar', boton: 'Cancelar', debe: 'no importa', async prueba(p) { await importar(p); await p.pulsa('.modal .btn[data-close]'); igual([(await pedido(p, 'import')).length, await abierta(p)], [0, false]); } },
  { donde: 'Exportar', boton: 'Exportar CSV…', debe: 'pide la contraseña maestra, el sitio y dice cuántas', async prueba(p) { await p.pulsa('#bk-export'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', MAESTRA); await p.pulsa('#am-ok'); await avisa(p, /10 entradas exportadas/); igual(await pedido(p, 'export'), [{ path: 'C:\\Users\\yo\\Desktop\\exportacion.csv', master: MAESTRA }]); await p.pulsa('#toasts button:texto(Ver)'); igual((await pedido(p, 'ShowInFolder')).length, 1); } },
  { donde: 'Exportar', boton: 'Exportar CSV…', debe: 'con otra contraseña no exporta', async prueba(p) { await p.pulsa('#bk-export'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', 'mala'); await p.tecla('Enter'); await p.hasta(async () => /incorrecta/.test(await p.texto('#am-err')), 'no lo dice'); igual([(await pedido(p, 'PickSaveFile')).length, (await pedido(p, 'export')).length], [0, 0]); } },
  { donde: 'Exportar', boton: 'Exportar CSV…', debe: 'avisa de todo lo que se queda fuera', async prueba(p) { await p.pulsa('#bk-export'); await p.hasta(() => p.hay('#am-pw')); cierto(/campos extra/i.test(await p.texto('.modal')), 'no lo dice'); } },
];

// =====================================================================
const guardaAjuste = async (p, patch) => { await avisa(p, /Guardado/); igual(await pedido(p, 'setSettings'), [patch], 'lo que se guarda'); };
const vuelve = async (p) => { await seccion(p, 'gen'); await seccion(p, 'settings'); await p.hasta(() => p.hay('#st-session')); await espera(100); };
const maestraNueva = async (p, { vieja = MAESTRA, nueva: n = CLAVE_NUEVA, otra = n } = {}) => { await p.pulsa('#st-master'); await p.hasta(() => p.hay('#cm-old')); await espera(60); await p.escribe('#cm-old', vieja); await p.escribe('#cm-new', n); await p.escribe('#cm-new2', otra); await espera(300); };
const ajustes = [
  { donde: 'Ajustes', boton: 'Tiempo que se queda abierta', debe: 'lo guarda y el contador vuelve a empezar con el tiempo nuevo', async prueba(p) { await p.elige('#st-session', '30'); await avisa(p, /Se cerrará dentro de 30 min/); igual(await pedido(p, 'setSettings'), [{ sessionMin: 30 }]); cierto(/^(30:00|29:5\d)$/.test(await p.texto('#session-left')), await p.texto('#session-left')); await vuelve(p); igual(await p.valor('#st-session'), '30'); } },
  { donde: 'Ajustes', boton: 'Tiempo que se queda abierta', debe: 'con muchas horas recuerda bloquear Windows', async prueba(p) { await p.elige('#st-session', '240'); await avisa(p, /Se cerrará dentro de 4 h.*bloquear Windows/); } },
  { donde: 'Ajustes', boton: 'Borrar el portapapeles a los', debe: 'lo guarda y sigue marcado al volver', async prueba(p) { await p.pulsa('#st-clip [data-v="60"]'); await guardaAjuste(p, { clipSeconds: 60 }); await vuelve(p); igual(await p.texto('#st-clip .on'), '60 s'); } },
  { donde: 'Ajustes', boton: 'Volver a ocultar lo que muestras', debe: 'lo guarda y sigue marcado al volver', async prueba(p) { await p.pulsa('#st-reveal [data-v="10"]'); await guardaAjuste(p, { revealSec: 10 }); await vuelve(p); igual(await p.texto('#st-reveal .on'), '10 s'); } },
  ...[['st-lockclose', 'Cerrar la bóveda al cerrar la ventana', 'lockOnClose', true], ['st-lockmin', 'Cerrar la bóveda al minimizar', 'lockOnMin', true], ['st-capture', 'Ocultar la ventana en capturas', 'hideCapture', false], ['st-notify', 'Avisar al rellenar', 'notifyFill', true], ['st-breach', 'Buscar filtraciones al abrir', 'autoBreach', true], ['st-auto', 'Arrancar con Windows', 'autostart', false], ['st-cards', 'Rellenar tarjetas en el navegador', 'cards', false], ['st-cardmask', 'Tapar los datos en la página', 'cardMask', false]].map(([id, boton, k, v]) => ({
    donde: 'Ajustes', boton, debe: `${v ? 'se enciende' : 'se apaga'}, lo guarda y sigue igual al volver`, async prueba(p) { igual(await p.valor('#' + id), !v, 'de partida'); await p.pulsa(interruptor(id)); await guardaAjuste(p, { [k]: v }); if (id === 'st-capture') igual(await pedido(p, 'Protect'), [[false]], 'la ventana'); await vuelve(p); igual(await p.valor('#' + id), v, 'al volver'); } })),
  { donde: 'Ajustes', boton: 'Un interruptor', debe: 'si no se puede guardar, vuelve a como estaba', async prueba(p) { await falla(p, 'setSettings'); await p.pulsa(interruptor('st-lockclose')); await avisa(p, /disco está lleno/); igual(await p.valor('#st-lockclose'), false, 'el interruptor'); } },
  { donde: 'Ajustes', boton: 'Pedir la contraseña maestra al rellenar', debe: 'para quitarlo la pide, y con la buena se apaga', async prueba(p) { await p.pulsa(interruptor('st-cardask')); await p.hasta(() => p.hay('#am-pw'), 'no la pide'); igual((await pedido(p, 'setSettings')).length, 0); await p.escribe('#am-pw', MAESTRA); await p.pulsa('#am-ok'); await guardaAjuste(p, { cardAsk: false }); await vuelve(p); igual(await p.valor('#st-cardask'), false); await p.js('__go.length = 0'); await p.pulsa(interruptor('st-cardask')); await espera(200); igual(await pedido(p, 'setSettings'), [{ cardAsk: true }], 'al volver a ponerlo'); } },
  { donde: 'Ajustes', boton: 'Pedir la contraseña maestra al rellenar › Cancelar', debe: 'sigue encendido', async prueba(p) { await p.pulsa(interruptor('st-cardask')); await p.hasta(() => p.hay('#am-pw')); await p.tecla('Escape'); await espera(150); igual([await p.valor('#st-cardask'), (await pedido(p, 'setSettings')).length], [true, 0]); } },
  { donde: 'Ajustes › maestra', boton: 'Cambiar', debe: 'la cambia con la vieja y la nueva repetida', async prueba(p) { await maestraNueva(p); await p.pulsa('#cm-go'); await avisa(p, /Contraseña maestra cambiada/); igual(await pedido(p, 'changeMaster'), [{ old: MAESTRA, new: CLAVE_NUEVA }]); cierto(!(await abierta(p)), 'el cuadro sigue'); } },
  { donde: 'Ajustes › maestra', boton: 'Cambiar', debe: 'apagado si no coinciden o es floja', async prueba(p) { await maestraNueva(p, { otra: 'otra' }); cierto(await p.js('document.querySelector("#cm-go").disabled'), 'deja sin coincidir'); await p.escribe('#cm-new', 'corta'); await p.escribe('#cm-new2', 'corta'); await espera(300); cierto(await p.js('document.querySelector("#cm-go").disabled'), 'deja una floja'); } },
  { donde: 'Ajustes › maestra', boton: 'Repite la nueva', debe: 'si no coinciden lo dice', async prueba(p) { await maestraNueva(p, { otra: 'otra cosa' }); cierto(/no coinciden/i.test(await p.texto('.modal')), 'no lo dice'); } },
  { donde: 'Ajustes › maestra', boton: 'Cambiar', debe: 'si la de ahora está mal lo dice y no cierra', async prueba(p) { await finge(p, 'changeMaster', 'return { ok: false, error: "contraseña maestra incorrecta", code: "wrong" };'); await maestraNueva(p, { vieja: 'mala' }); await p.pulsa('#cm-go'); await p.hasta('document.querySelector("#cm-err").textContent === "La contraseña actual no es correcta."', 'no lo dice'); cierto(await abierta(p), 'se cierra'); } },
  { donde: 'Ajustes › maestra', boton: 'Sugerir una frase', debe: 'la enseña y hay que repetirla', async prueba(p) { await p.pulsa('#st-master'); await p.hasta(() => p.hay('#cm-old')); await p.escribe('#cm-old', MAESTRA); await p.pulsa('#cm-sug'); await p.hasta('document.querySelector("#cm-new").value.split("-").length === 5', 'no pone nada'); await espera(200); igual([await p.atributo('#cm-new', 'type'), await foco(p)], ['text', 'cm-new2']); cierto(await p.js('document.querySelector("#cm-go").disabled'), 'deja sin repetirla'); } },
  { donde: 'Ajustes › maestra', boton: 'Intro', debe: 'cambia la contraseña, como el botón', async prueba(p) { await maestraNueva(p); await p.tecla('Enter'); await espera(300); igual((await pedido(p, 'changeMaster')).length, 1, 'cambios'); } },
  { donde: 'Ajustes', boton: 'Extensión: Preparar', debe: 'la prepara y explica los pasos del navegador que se abre', async prueba(p) { await p.pulsa('#st-ext'); await p.hasta(() => p.hay('.modal h2:texto(Cargar la extensión en Edge)'), 'no lo explica'); cierto(/Cargar desempaquetada/.test(await p.texto('.modal')), 'no es el texto de Edge'); await p.pulsa('.modal button:texto(Entendido)'); cierto(!(await abierta(p)), 'no se cierra'); } },
  { donde: 'Ajustes', boton: 'Desvincular', debe: 'pregunta y desvincula ese navegador', async prueba(p) { await p.pulsa('[data-unpair]'); await p.hasta(() => p.hay('#cf-ok')); igual((await pedido(p, 'unpair')).length, 0); await finge(p, 'pairs', 'return { ok: true, data: [] };'); await p.pulsa('#cf-ok'); await p.hasta(() => p.hay('b:texto(Ningún navegador vinculado)'), 'sigue en la lista'); igual(await pedido(p, 'unpair'), [{ hash: 'h' }]); } },
  { donde: 'Ajustes', boton: 'Webs donde no ofrecer guardar › Quitar', debe: 'la quita de la lista', async prueba(p) { await finge(p, 'never', 'return { ok: true, data: [] };'); await p.pulsa('[data-never]'); await p.hasta(async () => !(await p.hay('[data-never]')), 'sigue'); igual(await pedido(p, 'setNever'), [{ host: 'facebook.com', on: false }]); } },
  { donde: 'Ajustes', boton: 'Carpeta de la bóveda › Abrir', debe: 'la abre', async prueba(p) { await p.pulsa('#st-folder'); await p.hasta(async () => (await pedido(p, 'ShowInFolder')).length === 1, 'no la abre'); } },
];

// =====================================================================
const sobreLaVentana = [
  { donde: 'Vincular navegador', boton: 'Vincular', debe: 'acepta el código que se ve', async prueba(p) { await p.js('__mockPair()'); await p.hasta(() => p.hay('.pair-code')); await p.pulsa('#pr-yes'); await avisa(p, /Navegador vinculado/); igual(await pedido(p, 'approvePair'), [{ code: '482 913' }]); cierto(!(await abierta(p)), 'el cuadro sigue'); } },
  { donde: 'Vincular navegador', boton: 'Rechazar', debe: 'lo rechaza', async prueba(p) { await p.js('__mockPair()'); await p.hasta(() => p.hay('.pair-code')); await p.pulsa('#pr-no'); await p.hasta(async () => !(await abierta(p)), 'el cuadro sigue'); igual([(await pedido(p, 'rejectPair')).length, (await pedido(p, 'approvePair')).length], [1, 0]); } },
  { donde: 'Vincular navegador', boton: 'Cerrar (la X)', debe: 'cuenta como rechazar', async prueba(p) { await p.js('__mockPair()'); await p.hasta(() => p.hay('.pair-code')); await p.pulsa('.modal [data-close]'); await espera(100); await estado(p, {}); await espera(200); igual([(await pedido(p, 'rejectPair')).length, await abierta(p)], [1, false], 'rechazos y si vuelve a salir'); } },
  { donde: 'Vincular navegador', boton: 'El código', debe: 'si entretanto lo pide otro navegador, enseña el nuevo', async prueba(p) { await p.js('__mockPair()'); await p.hasta(() => p.hay('.pair-code')); await estado(p, { pair: { code: '555 000', browser: 'Edge' } }); await espera(200); igual(await p.texto('.pair-code'), '555 000'); } },
  { donde: 'Tarjeta pedida por el navegador', boton: 'Rellenar', debe: 'con la contraseña maestra la da y lo dice', async prueba(p) { await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw')); await p.escribe('#cq-pw', MAESTRA); await p.pulsa('#cq-go'); await p.hasta(async () => (await pedido(p, 'approveCard')).length === 1, 'no la pide'); await p.hasta(async () => !(await abierta(p)), 'el cuadro sigue'); await espera(200); cierto(/Tarjeta confirmada/.test(await avisos(p)), 'no dice nada'); } },
  { donde: 'Tarjeta pedida por el navegador', boton: 'Rellenar', debe: 'con otra contraseña lo dice y no la da', async prueba(p) { await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw')); await p.escribe('#cq-pw', 'mala'); await p.pulsa('#cq-go'); await p.hasta(async () => (await p.texto('#cq-err')) === 'Contraseña maestra incorrecta.', 'no lo dice'); cierto(await abierta(p), 'se cierra'); } },
  { donde: 'Tarjeta pedida por el navegador', boton: 'No rellenar', debe: 'la niega', async prueba(p) { await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw')); await p.pulsa('#cq-no'); await p.hasta(async () => !(await abierta(p)), 'el cuadro sigue'); igual((await pedido(p, 'rejectCard')).length, 1); } },
  { donde: 'Tarjeta pedida por el navegador', boton: 'Cerrar (la X)', debe: 'cuenta como «No rellenar»', async prueba(p) { await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw')); await p.pulsa('.modal [data-close]'); await espera(150); igual([(await pedido(p, 'rejectCard')).length, await abierta(p)], [1, false]); } },
  { donde: 'Tarjeta pedida por el navegador', boton: 'Escape con el editor debajo', debe: 'cierra solo la petición; lo que escribías sigue ahí', async prueba(p) { await nueva(p); await p.escribe('#ed-title', 'A medias'); await p.js('__mockCard()'); await p.hasta(() => p.hay('#cq-pw')); await p.tecla('Escape'); await espera(200); cierto(!(await p.hay('#cq-pw')), 'la petición sigue'); igual(await p.valor('#ed-title'), 'A medias', 'lo escrito'); } },
  { donde: 'Sin conexión con TurboVAULT', boton: 'Cerrar el otro TurboVAULT', debe: 'lo cierra, y al volver la conexión se quita el aviso', async prueba(p) { await p.js('__avisa.agent.forEach((f) => f({ ok: false, error: "Hay otro TurboVAULT en marcha", other: true }))'); await p.pulsa('#kill-other'); igual((await pedido(p, 'KillOtherAgent')).length, 1); await avisa(p, /Reconectando/); await p.js('__avisa.agent.forEach((f) => f({ ok: true }))'); await espera(150); cierto(!(await p.hay('#agent-down')), 'el aviso sigue'); igual((await titulos(p)).length, 10); } },
];

const teclado = [
  { donde: 'Teclado', boton: 'Ctrl+F', debe: 'desde cualquier sección lleva al buscador con lo escrito marcado', async prueba(p) { await p.escribe('#q', 'net'); await seccion(p, 'gen'); await p.tecla('f', { mods: ctrl }); igual([await foco(p), await p.js('[document.querySelector("#q").selectionStart, document.querySelector("#q").selectionEnd]')], ['q', [0, 3]]); cierto(await p.js('document.querySelector("#v-items").classList.contains("on")'), 'no vuelve a la lista'); } },
  { donde: 'Teclado', boton: 'Ctrl+N', debe: 'abre una entrada nueva', async prueba(p) { await seccion(p, 'health'); await p.js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }))`); /* Chrome se queda Ctrl+N para él; la ventana de TurboVAULT no */ await p.hasta(abreEditor, 'no se abre'); igual(await p.texto('.modal h2'), 'Nueva entrada'); } },
  { donde: 'Teclado', boton: 'Ctrl+L', debe: 'cierra la bóveda', async prueba(p) { await p.tecla('l', { mods: ctrl }); await p.hasta(() => p.hay('#lk-pw'), 'no la cierra'); } },
  { donde: 'Teclado', boton: 'Ctrl+L', debe: 'también con un cuadro abierto', async prueba(p) { await editor(p, 'Banco'); await p.tecla('l', { mods: ctrl }); await espera(300); cierto(await p.hay('#lk-pw'), 'sigue abierta'); } },
  { donde: 'Teclado', boton: 'Flechas', debe: 'recorren la lista y se paran en las puntas', async prueba(p) { const t = async () => { await espera(120); return p.texto('#detail h2'); }; await p.tecla('ArrowDown'); igual(await t(), 'Amazon'); await p.tecla('ArrowDown'); igual(await t(), 'Banco'); await p.tecla('ArrowUp'); await p.tecla('ArrowUp'); igual(await t(), 'Amazon'); for (let i = 0; i < 12; i++) await p.tecla('ArrowDown'); igual(await t(), 'Wifi de casa'); cierto(await p.js('(() => { const r = document.querySelector(".row-i.sel").getBoundingClientRect(); return r.bottom <= innerHeight; })()'), 'la marcada queda fuera de la vista'); } },
  { donde: 'Teclado', boton: 'Ctrl+C', debe: 'copia la contraseña de la marcada (o el número, si es tarjeta)', async prueba(p) { await ficha(p, 'Netflix'); await p.tecla('c', { mods: ctrl }); await espera(100); await ficha(p, 'Visa del banco'); await p.tecla('c', { mods: ctrl }); await espera(100); igual(await pedido(p, 'copy'), [{ id: 'm4', field: 'password' }, { id: 'm9', field: 'card:number' }]); } },
  { donde: 'Teclado', boton: 'Ctrl+B', debe: 'copia el usuario', async prueba(p) { await ficha(p, 'Netflix'); await p.tecla('b', { mods: ctrl }); igual(await copia1(p), { id: 'm4', field: 'username' }); } },
  { donde: 'Teclado', boton: 'Ctrl+Mayús+C', debe: 'copia el código 2FA', async prueba(p) { await ficha(p, 'GitHub'); await p.tecla('C', { mods: ctrl + mayus }); igual(await copia1(p), { id: 'm6', field: 'totp' }); } },
  { donde: 'Teclado', boton: 'Intro', debe: 'edita la marcada', async prueba(p) { await ficha(p, 'Netflix'); await p.tecla('Enter'); await p.hasta(abreEditor, 'no se abre'); await espera(80); igual(await p.valor('#ed-title'), 'Netflix'); } },
  { donde: 'Teclado', boton: 'Supr', debe: 'la mueve a la papelera', async prueba(p) { await ficha(p, 'Netflix'); await p.tecla('Delete'); await avisa(p, /Movida a la papelera/); igual(await pedido(p, 'delete'), [{ id: 'm4' }]); } },
  { donde: 'Teclado', boton: 'Supr en el buscador', debe: 'borra letras, no la entrada', async prueba(p) { await ficha(p, 'Netflix'); await p.pulsa('#q'); await p.tecla('Delete'); await espera(120); igual((await pedido(p, 'delete')).length, 0); } },
  { donde: 'Teclado', boton: 'Escape en el buscador', debe: 'primero borra lo escrito y luego sale', async prueba(p) { await p.escribe('#q', 'net'); await p.tecla('Escape'); igual([await p.valor('#q'), (await titulos(p)).length, await foco(p)], ['', 10, 'q']); await p.tecla('Escape'); cierto((await foco(p)) !== 'q', 'no sale'); } },
  { donde: 'Teclado', boton: 'Tabulador hasta una fila e Intro', debe: 'abre esa fila', async prueba(p) { await ficha(p, 'Google'); await p.js('document.querySelector("#list .row-i[data-id=m8]").focus()'); await p.tecla('Enter'); await espera(250); igual([await p.texto('#detail h2'), await p.js(abreEditor)], ['Amazon', false], 'ficha abierta y editor'); } },
  { donde: 'Teclado', boton: 'Intro sobre un botón', debe: 'solo pulsa ese botón', async prueba(p) { await ficha(p, 'Google'); await p.js('document.querySelector("#d-fav").focus()'); await p.tecla('Enter'); await espera(250); cierto(!(await p.js(abreEditor)), 'se abre el editor'); } },
];

// =====================================================================
// La ventanita del navegador: aquí se apunta lo que se le pide al programa de fondo.
const VENTANITA = (como) => extension('turbovault-ventanita', { url: 'popup.html?' + como, async preparar(p) {
  await p.js(`(() => { const envia = chrome.runtime.sendMessage; window.__msg = []; window.__fingeExt = {}; window.close = () => __msg.push({ type: 'SE CIERRA' });
    chrome.runtime.sendMessage = (m, f) => { __msg.push(m); const x = __fingeExt[m.type]; return x ? void setTimeout(() => f(x), 15) : envia(m, f); }; })()`);
  await espera(150);
} });
const mandado = (p, tipo) => p.js(`__msg.filter((m) => m.type === ${JSON.stringify(tipo)}).map(({ type, ...x }) => x)`);
const cierra = async (p) => p.hasta(async () => (await mandado(p, 'SE CIERRA')).length === 1, 'no se cierra');
const diceV = async (p, re) => p.hasta(async () => re.test(await p.texto('#toast')), `no dice ${re}`);
const niega = (p, tipo, error) => p.js(`void (__fingeExt[${JSON.stringify(tipo)}] = { ok: false, error: ${JSON.stringify(error)} })`);
const v = (como, l) => ({ en: VENTANITA(como), casos: l.map((c) => ({ donde: 'Ventanita del navegador', ...c })) });
const navegador = [
  v('abierta', [
    { boton: 'Lo guardado para esta web', debe: 'enseña las cuentas y cuánto queda abierta', async prueba(p) { igual(await p.js('[...document.querySelectorAll("#main > .item b")].map((x) => x.innerText)'), ['Tienda de ejemplo', 'Tienda (trabajo)', 'Foro']); cierto(/^Abierta · (9:00|8:5\d)$/.test(await p.texto('#pill')), await p.texto('#pill')); } },
    { boton: 'Rellenar', debe: 'rellena esa cuenta y se cierra', async prueba(p) { await p.pulsa('[data-fill=b]'); await cierra(p); igual(await mandado(p, 'popup:fill'), [{ id: 'b' }]); } },
    { boton: 'Rellenar', debe: 'en una web sin https avisa antes, y rellena si se insiste', async prueba(p) { await p.js('void (__fingeExt["popup:fill"] = { ok: true, data: { insecure: true } })'); await p.pulsa('[data-fill=b]'); await p.hasta(() => p.hay('.risk'), 'no avisa'); igual((await mandado(p, 'SE CIERRA')).length, 0); await p.js('void delete __fingeExt["popup:fill"]'); await p.pulsa('.risk button'); await cierra(p); igual(await mandado(p, 'popup:fill'), [{ id: 'b' }, { id: 'b', sure: true }]); } },
    { boton: 'Rellenar', debe: 'si no se puede, lo dice y no se cierra', async prueba(p) { await niega(p, 'popup:fill', 'Esta página no admite rellenar.'); await p.pulsa('[data-fill=b]'); await diceV(p, /no admite rellenar/); igual((await mandado(p, 'SE CIERRA')).length, 0); } },
    ...[['usuario', 'username', 0], ['contraseña', 'password', 0], ['código 2FA', 'totp', 0]].map(([q, f]) => ({ boton: 'Copiar ' + q, debe: 'copia eso de esa cuenta y lo dice', async prueba(p) { await p.pulsa(`[data-c=${f}][data-id=a]`); await diceV(p, /Copiado · se borra en 20 s/); igual(await mandado(p, 'popup:copy'), [{ id: 'a', field: f }]); } })),
    { boton: 'Copiar', debe: 'si falla lo dice', async prueba(p) { await niega(p, 'popup:copy', 'La bóveda está cerrada.'); await p.pulsa('[data-c=password][data-id=a]'); await diceV(p, /está cerrada/); } },
    { boton: 'Buscar en la bóveda', debe: 'busca lo escrito y enseña lo que sale', async prueba(p) { await p.escribe('#q', 'foro'); await p.hasta(async () => (await p.cuantos('#results .item')) === 3, 'no salen'); igual(await mandado(p, 'popup:search'), [{ q: 'foro' }]); await p.pulsa('#results [data-c=password][data-id=c]'); igual(await mandado(p, 'popup:copy'), [{ id: 'c', field: 'password' }]); } },
    { boton: 'Buscar en la bóveda', debe: 'con una letra no busca y sin resultados lo dice', async prueba(p) { await p.escribe('#q', 'f'); await espera(300); igual((await mandado(p, 'popup:search')).length, 0); await p.js('void (__fingeExt["popup:search"] = { ok: true, data: [] })'); await p.escribe('#q', 'zzz'); await p.hasta(() => p.hay('#results .empty:texto(Nada coincide.)'), 'no lo dice'); } },
    { boton: 'Buscar en la bóveda', debe: 'si está en las notas lo dice, sin enseñar el texto', async prueba(p) { await p.js('void (__fingeExt["popup:search"] = { ok: true, data: [{ id: "z", title: "Gimnasio", username: "ana", where: "encontrado en las notas", hasPassword: true }] })'); await p.escribe('#q', 'cajón'); await p.hasta(() => p.hay('#results .item:texto(Encontrado en las notas)'), 'no lo dice'); } },
    { boton: 'Otra', debe: 'da otra contraseña', async prueba(p) { const a = await p.texto('#gpw'); await p.pulsa('#gnew'); await p.hasta(async () => (await p.texto('#gpw')) !== a, 'es la misma'); } },
    { boton: 'Copiar la contraseña nueva', debe: 'copia justo la que se ve', async prueba(p) { await p.pulsa('#gnew'); await espera(120); const t = await p.js('document.querySelector("#gpw").textContent'); await p.pulsa('#gcopy'); await diceV(p, /Copiada · se borra en 20 s/); igual(await mandado(p, 'popup:copyText'), [{ text: t }]); } },
    { boton: 'Candado', debe: 'cierra la bóveda', async prueba(p) { await p.pulsa('#lock'); igual((await mandado(p, 'lock')).length, 1); } },
    { boton: 'Abrir TurboVAULT', debe: 'abre el programa y se cierra', async prueba(p) { await p.pulsa('#app'); await cierra(p); igual((await mandado(p, 'openApp')).length, 1); } },
  ]),
  v('sin-nada', [{ boton: 'Web sin nada guardado', debe: 'lo dice y deja buscar', async prueba(p) { cierto(/Nada guardado para esta web/.test(await p.texto('#main')) && await p.hay('#q'), await p.texto('#main')); } }]),
  v('cerrada', [{ boton: 'Abrir la bóveda', debe: 'pide abrirla y se cierra', async prueba(p) { await p.pulsa('#unlock'); await cierra(p); igual((await mandado(p, 'unlock')).length, 1); cierto(!(await p.hay('#lock')), 'enseña el candado con la bóveda ya cerrada'); } }]),
  v('sin-vincular', [
    { boton: 'Vincular', debe: 'lo pide una sola vez y dice dónde confirmar', async prueba(p) { igual(await p.texto('.code'), '482 913'); await p.pulsa('#pair', { veces: 2 }); await diceV(p, /Confirma en la ventana de TurboVAULT/); igual((await mandado(p, 'pair')).length, 1); } },
    { boton: 'Vincular', debe: 'si falla lo dice y se puede repetir', async prueba(p) { await niega(p, 'pair', 'TurboVAULT no responde'); await p.pulsa('#pair'); await diceV(p, /no responde/); cierto(!(await p.js('document.querySelector("#pair").disabled')), 'se queda apagado'); } },
  ]),
  v('sin-boveda', [{ boton: 'Abrir TurboVAULT', debe: 'lo abre para crear la bóveda', async prueba(p) { await p.pulsa('#open'); await cierra(p); igual((await mandado(p, 'openApp')).length, 1); } }]),
  v('sin-conexion', [{ boton: 'Reintentar', debe: 'vuelve a preguntar', async prueba(p) { cierto(/no está instalado/.test(await p.texto('#main')), 'no dice el motivo'); await p.pulsa('#retry'); await espera(120); igual((await mandado(p, 'popup:info')).length, 1); } }]),
];

// =====================================================================
// lo nuevo de la 1.0.9: etiquetas, códigos, marcar varias, arreglar una a una, buscador rápido…
// =====================================================================
/** Clic con Ctrl o Mayús pulsado. */
const conTecla = async (p, sel, mods) => { const c = await p.punto(sel); for (const type of ['mousePressed', 'mouseReleased']) await p.p.pide('Input.dispatchMouseEvent', { type, x: c.x, y: c.y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1, modifiers: mods }); await espera(80); };
const marcadas = (p) => p.js('[...document.querySelectorAll("#list .row-i.mark .t b span")].map((x) => x.innerText)');
const marca = async (p, ...l) => { for (const t of l) await conTecla(p, fila(t), ctrl); };
const deUna = async (p, cmd) => una(await pedido(p, cmd), cmd);
const AJUSTES_CON = (o, luego) => con({ antes: `;window.__finge.settings = async (a, real) => { const r = await real(); Object.assign(r.data, ${JSON.stringify(o)}); return r; };`, luego });
/** Una carpeta de copias que lleva «dias» sin poder copiar. */
const SIN_COPIA = (dias, que = 'no conectado') => AJUSTES_CON({ backups: [{ id: 'u1', path: 'E:\\Copias', label: 'KINGSTON', keep: 10, lastCopy: Date.now() - dias * 864e5, lastError: que }] });

const etiquetas = [
  { donde: 'Lateral › Etiquetas', boton: 'Una etiqueta', debe: 'enseña solo las suyas, con su número', async prueba(p) { igual(await p.texto('[data-tag=Juegos] small'), '1', 'número'); await p.pulsa('[data-tag=Juegos]'); igual([await titulos(p), await p.js('[...document.querySelectorAll(".nav-i.on")].map((x) => x.dataset.tag)')], [['Steam'], ['Juegos']]); } },
  { donde: 'Lateral › Etiquetas', boton: 'Plegar', debe: 'las esconde y las vuelve a enseñar', async prueba(p) { await p.pulsa('#tags-fold'); igual(await p.cuantos('[data-tag]'), 0, 'plegadas'); await p.pulsa('#tags-fold'); igual(await p.cuantos('[data-tag]'), 2, 'desplegadas'); } },
  { donde: 'Lateral › Etiquetas', boton: 'Soltar una entrada encima', debe: 'se la pone, y «Deshacer» se la quita', async prueba(p) { await p.arrastra(fila('Netflix'), '[data-tag=Juegos]'); await avisa(p, /Ya tiene la etiqueta «Juegos»/); igual([await deUna(p, 'bulk'), await p.texto('[data-tag=Juegos] small')], [{ do: 'tag', ids: ['m4'], tag: 'Juegos' }, '2']); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await p.texto('[data-tag=Juegos] small')) === '1', 'no se la quita'); } },
  { donde: 'Lateral › Etiquetas', boton: 'Soltar varias marcadas', debe: '«Deshacer» no se la quita a la que ya la tenía', async prueba(p) { await marca(p, 'Netflix', 'Steam'); await p.arrastra(fila('Netflix'), '[data-tag=Juegos]'); await avisa(p, /Ya tiene la etiqueta «Juegos»/); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await pedido(p, 'bulk')).length === 2, 'no deshace'); igual((await ultimo(p, 'bulk')), { do: 'untag', ids: ['m4'], tag: 'Juegos' }); await p.hasta(async () => (await p.texto('[data-tag=Juegos] small')) === '1', 'Steam se queda sin la suya'); } },
  { donde: 'Lateral › Etiquetas', boton: 'Soltar varias marcadas', debe: 'se la pone a todas', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.arrastra(fila('Amazon'), '[data-tag=Trabajo]'); await avisa(p, /2 ya tienen la etiqueta «Trabajo»/); igual((await deUna(p, 'bulk')).ids.sort(), ['m4', 'm8']); } },
  { donde: 'Lateral › Etiquetas › botón derecho', boton: 'Cambiar el nombre', debe: 'se lo cambia a todas y sigue enseñándolas', async prueba(p) { await p.pulsa('[data-tag=Juegos]'); await p.derecho('[data-tag=Juegos]'); await p.pulsa('.ctx button:texto(Cambiar el nombre)'); await p.hasta(() => p.hay('#tg-name')); await espera(80); await p.escribe('#tg-name', 'Ocio'); await p.pulsa('#tg-ok'); await p.hasta(() => p.hay('[data-tag=Ocio].on'), 'no sale con el nombre nuevo'); igual([await titulos(p), await p.hay('[data-tag=Juegos]')], [['Steam'], false]); } },
  { donde: 'Lateral › Etiquetas › botón derecho', boton: 'Quitarla de todas', debe: 'pregunta, la quita y no borra entradas', async prueba(p) { await p.derecho('[data-tag=Juegos]'); await p.pulsa('.ctx button:texto(Quitarla de todas)'); await p.hasta(() => p.hay('#cf-ok'), 'no pregunta'); igual((await pedido(p, 'bulk')).length, 0); await p.pulsa('#cf-ok'); await p.hasta(async () => !(await p.hay('[data-tag=Juegos]')), 'sigue'); igual((await titulos(p)).length, 10); } },
  { donde: 'Lateral', boton: 'El orden', debe: 'la Papelera va con las listas, antes de las herramientas', async prueba(p) { igual(await p.js('[...document.querySelectorAll("[data-nav]")].map((x) => x.dataset.nav)'), ['all', 'fav', 'login', 'note', 'card', 'otp', 'trash', 'gen', 'health', 'activity', 'backup', 'io', 'settings']); } },
  { donde: 'Ficha', boton: 'Una etiqueta', debe: 'enseña las que la llevan', async prueba(p) { await ficha(p, 'GitHub'); await p.pulsa('[data-tagf=Trabajo]'); igual(await titulos(p), ['GitHub']); cierto(await p.hay('[data-tag=Trabajo].on'), 'no queda marcada en el lateral'); } },
  { donde: 'Editor', boton: 'Etiquetas', debe: 'se escriben separadas por comas y se guardan', async prueba(p) { await editor(p, 'Netflix'); await mas(p); await p.escribe('#ed-tags', 'Casa, Series ,'); await guarda(p); igual((await loGuardado(p)).item.tags, ['Casa', 'Series']); cierto(await p.hay('[data-tag=Series]'), 'no sale en el lateral'); } },
  { donde: 'Editor', boton: 'Etiqueta sugerida', debe: 'la añade a las que hay y deja de ofrecerla', async prueba(p) { await editor(p, 'Netflix'); await mas(p); await p.pulsa('[data-sug=Juegos]'); igual([await p.valor('#ed-tags'), await p.hay('[data-sug=Juegos]')], ['Juegos', false]); await guarda(p); igual((await loGuardado(p)).item.tags, ['Juegos']); } },
];

const buscarMas = [
  { donde: 'Lista', boton: 'Buscar', debe: 'mira en las notas y dice dónde, sin enseñar el texto', async prueba(p) { await p.escribe('#q', 'alcachofa'); await p.hasta(async () => (await titulos(p)).join() === 'Wifi de casa', 'no la encuentra'); const t = await p.texto('#list'); cierto(/Encontrado en las notas/.test(t) && !/alcachofa/i.test(t), t); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'mira en el nombre de los campos extra', async prueba(p) { await p.escribe('#q', 'codigo de recuperacion'); await p.hasta(async () => (await titulos(p)).join() === 'Steam', 'no la encuentra'); const t = await p.texto('#list'); cierto(/Encontrado en el campo «Código de recuperación»/.test(t) && !/R12345/.test(t), t); } },
  { donde: 'Lista', boton: 'Buscar', debe: 'con 3000 entradas no se atasca al escribir ni al elegir una', async prueba(p) {
    await finge(p, 'items', `return { ok: true, data: a.trash ? [] : Array.from({ length: 3000 }, (_, i) => ({ id: 'x' + i, type: 'login', title: 'Web ' + i, username: 'yo' + i + '@example.com', urls: ['https://web' + i + '.example'], hasPassword: true, score: 3, created: 1, updated: 1, tags: i % 9 ? undefined : ['Casa'] })) };`);
    await estado(p, { rev: 9999 }); await p.hasta(async () => /3000/.test(await p.texto('#count')), 'no salen', 8000);
    const tarda = (que) => p.js(`(async () => { const t = performance.now(); ${que}; await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); return Math.round(performance.now() - t); })()`);
    const ms = [];
    for (const q of ['w', 'we', 'web', 'web 2', '']) { ms.push(await tarda(`{ const q = document.querySelector('#q'); q.value = ${JSON.stringify(q)}; q.dispatchEvent(new Event('input', { bubbles: true })); }`)); await espera(300); }
    ms.push(await tarda(`document.querySelector('#list [data-id=x5]').click()`));
    console.log('3000 entradas: ' + ms.join(', ') + ' ms'); cierto(Math.max(...ms) < 900, `tarda ${ms.join(', ')} ms`);
  } },
  { donde: 'Lista', boton: 'Una fila', debe: 'al pasar el ratón dice lo del doble clic', async prueba(p) { igual([await p.atributo('#list .row-i[data-id=m4] .t', 'title'), await p.atributo('#list .row-i[data-id=m9] .t', 'title'), await p.atributo('#list .row-i[data-id=m7] .t', 'title')], ['Doble clic: copiar la contraseña', 'Doble clic: copiar el número', null]); } },
  { donde: 'Lista', boton: 'Una tarjeta que caduca pronto', debe: 'lleva un punto ámbar', async prueba(p) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); await siembra(p, { type: 'card', title: 'Casi caducada' }, { card: { holder: 'YO', number: '4111111111111111', expMonth: String(d.getMonth() + 1), expYear: String(d.getFullYear()) } }); igual([await p.cuantos('#list .soon'), await p.hay(`${fila('Casi caducada')}`)], [1, true]); } },
  { donde: 'Lista › aviso de copia', boton: 'Ahora no', debe: 'lo calla una semana', async prueba(p) { await p.pulsa('#bn-x'); await p.hasta(async () => !(await p.hay('.banner')), 'sigue'); const d = ((await deUna(p, 'setSettings')).backupQuiet - Date.now()) / 864e5; cierto(d > 6.9 && d <= 7, `lo calla ${d} días`); } },
  { donde: 'Lista › aviso de copia', boton: 'Días sin copia', debe: 'a las dos semanas lo dice y «Ver» lleva a Copias', en: SIN_COPIA(32), async prueba(p) { cierto(/Hace 32 días que no se hace copia\. Conecta «KINGSTON» y se hará sola/.test(await p.texto('.banner')), await p.texto('.banner')); await p.pulsa('#bn-go'); await p.hasta(() => p.hay('#bk-add'), 'no llega'); } },
  { donde: 'Lista › aviso de copia', boton: 'Días sin copia', debe: 'si no es por el disco, dice lo que pasa', en: SIN_COPIA(20, 'El disco está lleno'), async prueba(p) { const t = await p.texto('.banner'); cierto(/Hace 20 días.*El disco está lleno/.test(t) && !/Conecta/.test(t), t); } },
  { donde: 'Lista › aviso de copia', boton: 'Días sin copia', debe: 'antes de las dos semanas no molesta', en: SIN_COPIA(9), async prueba(p) { await espera(200); cierto(!(await p.hay('.banner')), await p.texto('.banner')); } },
];

const varias = [
  { donde: 'Lista › varias', boton: 'Ctrl+clic', debe: 'va marcando y, otra vez, desmarca', async prueba(p) { await marca(p, 'Netflix', 'Amazon', 'Banco'); igual([await marcadas(p), await p.texto('#sel-bar b')], [['Amazon', 'Banco', 'Netflix'], '3 marcadas']); await marca(p, 'Banco'); igual(await marcadas(p), ['Amazon', 'Netflix']); } },
  { donde: 'Lista › varias', boton: 'Mayús+clic', debe: 'marca desde la elegida hasta esa', async prueba(p) { await ficha(p, 'Banco'); await conTecla(p, fila('Google'), mayus); igual(await marcadas(p), ['Banco', 'GitHub', 'Google']); } },
  { donde: 'Lista › varias', boton: 'Ctrl+clic', debe: 'mientras hay marcadas, el aviso de las copias se aparta', async prueba(p) { const sale = () => p.hay('#bn-go'); igual(await sale(), true); await marca(p, 'Netflix'); igual(await sale(), false); await p.tecla('Escape'); igual(await sale(), true); } },
  { donde: 'Lista › varias', boton: 'Ctrl+A', debe: 'las marca todas, y Escape las suelta', async prueba(p) { await ficha(p, 'Banco'); await p.tecla('a', { mods: ctrl }); igual((await marcadas(p)).length, 10); await p.tecla('Escape'); igual([(await marcadas(p)).length, await p.hay('#sel-bar')], [0, false]); } },
  { donde: 'Lista › varias', boton: 'Mayús+flecha', debe: 'va marcando con el teclado', async prueba(p) { await ficha(p, 'Banco'); await p.tecla('ArrowDown', { mods: mayus }); await p.tecla('ArrowDown', { mods: mayus }); igual(await marcadas(p), ['Banco', 'GitHub', 'Google']); } },
  { donde: 'Lista › varias', boton: 'Barra espaciadora', debe: 'marca la fila que tiene el foco', async prueba(p) { await p.js('document.querySelector("#list .row-i[data-id=m4]").focus()'); await p.tecla(' '); igual(await marcadas(p), ['Netflix']); } },
  { donde: 'Lista › varias', boton: 'Borrar', debe: 'van a la papelera de una vez y se puede deshacer', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.pulsa('#sb-del'); await avisa(p, /2 movidas a la papelera/); igual([(await deUna(p, 'bulk')).do, (await titulos(p)).length, await p.hay('#sel-bar')], ['delete', 8, false]); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await titulos(p)).length === 10, 'no vuelven'); } },
  { donde: 'Lista › varias', boton: 'Tecla Supr', debe: 'las borra todas', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.tecla('Delete'); await avisa(p, /2 movidas a la papelera/); igual((await titulos(p)).length, 8); } },
  { donde: 'Lista › varias', boton: 'Favoritas', debe: 'las hace favoritas; si ya lo son todas, se lo quita', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.pulsa('#sb-fav'); await avisa(p, /2 ya son favoritas/); igual(await p.texto('[data-nav=fav] small'), '5'); await marca(p, 'Netflix', 'Amazon'); igual(await p.texto('#sb-fav'), 'Quitar de favoritas'); await p.pulsa('#sb-fav'); await p.hasta(async () => (await p.texto('[data-nav=fav] small')) === '3', 'no se lo quita'); } },
  { donde: 'Lista › varias', boton: 'Quitar las marcas (la X)', debe: 'las suelta sin tocar nada', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.pulsa('#sb-x'); igual([await marcadas(p), await p.hay('#sel-bar'), (await pedido(p, 'bulk')).length], [[], false, 0]); } },
  { donde: 'Lista › varias', boton: 'Menú de botón derecho', debe: 'es para todas las marcadas', async prueba(p) { await marca(p, 'Netflix', 'Amazon'); await p.derecho(fila('Netflix')); igual(await opciones(p), ['Marcar las 2 como favoritas', 'Mover las 2 a la papelera']); await p.pulsa('.ctx button:texto(Mover las 2)'); await avisa(p, /2 movidas a la papelera/); } },
  { donde: 'Papelera › varias', boton: 'Restaurar', debe: 'vuelven todas', en: PAPELERA, async prueba(p) { await marca(p, 'Amazon', 'Router de casa'); await p.pulsa('#sb-un'); await avisa(p, /2 restauradas/); igual((await titulos(p)).length, 0); await seccion(p, 'all'); igual((await titulos(p)).length, 10); } },
  { donde: 'Papelera › varias', boton: 'Borrar para siempre', debe: 'dice cuántas y pregunta', en: PAPELERA, async prueba(p) { await marca(p, 'Amazon', 'Router de casa'); await p.pulsa('#sb-purge'); await p.hasta(() => p.hay('#cf-ok'), 'no pregunta'); cierto(/Estas 2 entradas/.test(await p.texto('.modal')), await p.texto('.modal')); igual((await pedido(p, 'bulk')).length, 0); await p.pulsa('#cf-ok'); await p.hasta(() => p.hay('.empty b:texto(La papelera está vacía)'), 'no se borran'); } },
];

/** Códigos que se quieren ver, con los segundos que les quedan. */
const LOS_CODIGOS = (left, extra = {}) => con({ antes: `;window.__finge.codes = async () => ({ ok: true, data: [{ id: 'm1', code: '111222', next: '333444', left: ${left}, period: 30 }, { id: 'm6', code: '555666', next: '777888', left: ${left}, period: 30 }] });window.__finge.settings = async (a, real) => { const r = await real(); Object.assign(r.data, ${JSON.stringify(extra)}); return r; };`, luego: async (p) => { await seccion(p, 'otp'); await p.hasta(async () => !/••• •••/.test(await p.texto('#list .cod')), 'no salen los códigos'); } });
const codigoDe = (p, id) => p.texto(`#list .row-i[data-id=${id}] .code`);
const dosFA = [
  { donde: 'Códigos 2FA', boton: 'Un código', debe: 'se ve en su fila y con un clic se copia', en: LOS_CODIGOS(25), async prueba(p) { igual([await codigoDe(p, 'm1'), await codigoDe(p, 'm6')], ['111 222', '555 666']); await p.pulsa('#list .row-i[data-id=m6] .cod'); igual(await copia1(p), { id: 'm6', field: 'totp' }); await avisa(p, /Código 2FA copiado/); } },
  { donde: 'Códigos 2FA', boton: 'Un código a punto de caducar', debe: 'enseña y copia ya el siguiente', en: LOS_CODIGOS(4), async prueba(p) { igual(await codigoDe(p, 'm1'), '333 444'); cierto(/el siguiente, en \d s/.test(await p.texto('#list .row-i[data-id=m1] .cod')), 'no lo dice'); await p.pulsa('#list .row-i[data-id=m1] .cod'); igual(await copia1(p), { id: 'm1', field: 'totp:next' }); } },
  { donde: 'Códigos 2FA', boton: 'Volver a enseñarlos', debe: 'se tapan al rato, como las contraseñas, y se destapan', en: LOS_CODIGOS(28, { revealSec: 2 }), async prueba(p) { await p.hasta(async () => (await codigoDe(p, 'm1')) === '••• •••', 'no se tapan', 6000); await p.pulsa('#cod-ver'); igual(await codigoDe(p, 'm1'), '111 222'); } },
  { donde: 'Códigos 2FA', boton: 'La explicación', debe: 'dice para qué sirven, sin jerga', en: LOS_CODIGOS(20), async prueba(p) { cierto(/además de la contraseña, piden un número que cambia cada 30 segundos/.test(await p.texto('.nota-l')), 'no lo dice'); } },
  { donde: 'Editor', boton: 'Leer QR', debe: 'pone la clave y dice que funciona, con el número de ahora', async prueba(p) { await editor(p, 'Netflix'); cierto(/cuadradito/.test(await p.texto('#ed-qr-h')), 'no explica qué es'); await p.pulsa('#ed-qr'); await p.hasta(async () => /Funciona \(Ejemplo, yo@example\.com\)\. El número de ahora es \d{3} \d{3}/.test(await p.texto('#ed-qr-h')), 'no lo dice'); igual((await pedido(p, 'ReadScreenQR')).length, 1); await guarda(p); cierto(/^otpauth:\/\/totp\/Ejemplo/.test((await loGuardado(p)).secret.totp), 'no lo guarda'); } },
  { donde: 'Editor', boton: 'Leer QR', debe: 'si no lo encuentra, dice qué hacer y no borra lo que había', async prueba(p) { await editor(p, 'Netflix'); await p.escribe('#ed-totp', 'JBSWY3DPEHPK3PXP'); await finge(p, 'ReadScreenQR', 'throw new Error("No veo ningún código QR en la pantalla.");'); await p.pulsa('#ed-qr'); await p.hasta(() => p.hay('#ed-qrpick'), 'no da otra salida'); const t = await p.texto('#ed-qr-h'); cierto(/No veo ningún código QR/.test(t) && /pegar aquí una captura/.test(t), t); igual(await p.valor('#ed-totp'), 'JBSWY3DPEHPK3PXP'); } },
  { donde: 'Editor', boton: 'Leer QR › elegir una imagen', debe: 'lee la que se elija', async prueba(p) { await editor(p, 'Netflix'); await imagen(p, '(f) => { const d = new DataTransfer(); d.items.add(f); const i = document.querySelector("#ed-qrfile"); i.files = d.files; i.dispatchEvent(new Event("change", { bubbles: true })); }'); await p.hasta(async () => /^otpauth:/.test(await p.valor('#ed-totp')), 'no la lee'); const a = una(await pedido(p, 'ReadImageQR'), 'lecturas'); igual([Buffer.from(a[0], 'base64').length, a[1], a[2]], [40 * 30, 40, 30], 'los puntos que se mandan'); } },
  { donde: 'Editor', boton: 'Pegar una captura', debe: 'lee el código que lleve', async prueba(p) { await editor(p, 'Netflix'); await imagen(p, '(f) => { const d = new DataTransfer(); d.items.add(f); document.querySelector("#ed-totp").dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }'); await p.hasta(async () => /^otpauth:/.test(await p.valor('#ed-totp')), 'no la lee'); } },
  { donde: 'Editor', boton: 'Soltar una imagen', debe: 'lee el código y no se va a otra página', async prueba(p) { await editor(p, 'Netflix'); await p.sueltaArchivos('#ed-totp', ['turbovault/build/appicon.png']); await p.hasta(async () => /^otpauth:/.test(await p.valor('#ed-totp')), 'no la lee'); cierto(await p.js(abreEditor), 'se ha ido'); } },
  { donde: 'Editor', boton: 'Clave 2FA', debe: 'si no vale lo dice al escribirla', async prueba(p) { await editor(p, 'Netflix'); await p.escribe('#ed-totp', '¿?1890'); await p.hasta(async () => /Esa clave no vale/.test(await p.texto('#ed-qr-h')), 'no lo dice'); } },
  { donde: 'Interrogación (?)', boton: '¿Qué es esto?', debe: 'explica la palabra rara y Escape la cierra sin cerrar el editor', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('.modal [data-q="2fa"]'); cierto(/piden un número que cambia cada 30 segundos/.test(await p.texto('.globo')), 'no lo explica'); await p.tecla('Escape'); igual([await p.hay('.globo'), await p.js(abreEditor)], [false, true]); } },
];
/** Una imagen de 40×30 hecha en la página; f dice cómo llega. */
const imagen = (p, f) => p.js(`(async () => { const c = document.createElement('canvas'); c.width = 40; c.height = 30; const b = await new Promise((r) => c.toBlob(r, 'image/png')); (${f})(new File([b], 'captura.png', { type: 'image/png' })); })()`);

const recuperar = [
  { donde: 'Ficha', boton: 'Un código de recuperación', debe: 'lo copia y lo tacha; «No lo he usado» lo devuelve', async prueba(p) { await ficha(p, 'Google'); cierto(/^•+$/.test(await p.texto('[data-rec="1"]')), 'está a la vista'); await p.pulsa('[data-rec="1"]'); await avisa(p, /Código copiado y tachado · se borra del portapapeles en 20 s/); igual(await deUna(p, 'recovery'), { id: 'm1', code: '3333 4444', used: true }); cierto(await p.hay('[data-rec="1"].used'), 'no se tacha'); await p.pulsa('#toasts button:texto(No lo he usado)'); await p.hasta(() => p.js('!document.querySelector(`[data-rec="1"]`).classList.contains("used")'), 'no vuelve'); } },
  { donde: 'Ficha', boton: 'Un código ya usado', debe: 'vuelve a estar disponible y no copia nada', async prueba(p) { await ficha(p, 'Google'); await p.pulsa('[data-rec="0"]'); await avisa(p, /vuelve a estar disponible/); igual(await deUna(p, 'recovery'), { id: 'm1', code: '1111 2222', used: false }); } },
  { donde: 'Ficha', boton: 'Ver los códigos de recuperación (ojo)', debe: 'los enseña y los tapa', async prueba(p) { await ficha(p, 'Google'); await p.pulsa('#d-eyer'); igual(await p.texto('[data-rec="1"]'), '3333 4444'); await p.pulsa('#d-eyer'); cierto(/^•+$/.test(await p.texto('[data-rec="1"]')), 'siguen a la vista'); } },
  { donde: 'Ficha', boton: 'Códigos de recuperación', debe: 'cuando quedan dos avisa de que pidas más', async prueba(p) { await ficha(p, 'Google'); cierto(!/Solo te quedan/.test(await p.texto('#detail')), 'avisa antes de tiempo'); for (const i of [1, 2]) { await p.pulsa(`[data-rec="${i}"]`); await p.hasta(() => p.hay(`[data-rec="${i}"].used`)); } cierto(/Solo te quedan dos.*pide códigos nuevos/.test(await p.texto('#detail')), 'no avisa'); } },
  { donde: 'Editor', boton: 'Añadir códigos de recuperación', debe: 'separa la lista pegada entera, sin la frase de la web', async prueba(p) { await editor(p, 'Netflix'); await p.pulsa('#ed-addrec'); igual(await foco(p), 'ed-rec'); await p.p.escribir('Guarda estos códigos en un sitio seguro\n1. abcd-1234\n2. efgh-5678\n3. ijkl-9012'); await p.hasta(async () => /^3 códigos · 1 línea no parece un código/.test(await p.texto('#ed-rec-h')), 'no los cuenta'); await guarda(p); igual((await loGuardado(p)).secret.recovery, ['abcd-1234', 'efgh-5678', 'ijkl-9012'].map((code) => ({ code, used: false }))); } },
  { donde: 'Editor', boton: 'Códigos de recuperación', debe: 'al guardar otra cosa siguen los que hay, y el usado sigue usado', async prueba(p) { await editor(p, 'Google'); await p.escribe('#ed-user', 'otra@gmail.com'); await guarda(p); igual((await loGuardado(p)).secret.recovery.map((c) => [c.code, !!c.used]), [['1111 2222', true], ['3333 4444', false], ['5555 6666', false], ['7777 8888', false], ['9999 0000', false]]); } },
  { donde: 'Ficha', boton: 'Volver a esta', debe: 'la de antes vuelve a ser la buena, la otra queda en la lista y se puede deshacer', async prueba(p) { await ficha(p, 'Google'); await p.pulsa('[data-back="0"]'); await avisa(p, /Esa vuelve a ser la contraseña/); const g = await porDetras(p, 'get', { id: 'm1' }); igual([g.secret.password, g.secret.history[0].password], ['viejaClave2021', 'tH7$-qPz!8vK-2mW#9xR']); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await porDetras(p, 'get', { id: 'm1' })).secret.password === 'tH7$-qPz!8vK-2mW#9xR', 'no se deshace'); } },
];

const saludMas = [
  { donde: 'Salud', boton: 'Webs sin https', debe: 'enseña las de fuera, no las de casa', async prueba(p) { await siembra(p, { title: 'Foro viejo', urls: ['http://foro.example'] }, { password: 'abc-DEF-123-xyz' }).catch(() => {}); await seccion(p, 'all'); await seccion(p, 'health'); await p.hasta(async () => (await p.texto('[data-tab=insecure] b')) === '1', 'no la cuenta'); await p.pulsa('[data-tab=insecure]'); igual(await enSalud(p), ['Foro viejo']); } },
  { donde: 'Salud', boton: 'Ignorar', debe: 'deja de avisar de esa y se puede deshacer', async prueba(p) { await p.encima('#h-list .row-i[data-hid=m5] .t'); await p.pulsa('[data-ign=m5]'); await avisa(p, /Ya no se avisa de esta/); await p.hasta(async () => (await enSalud(p)).join() === 'Banco,Netflix', 'sigue'); igual(await deUna(p, 'ignore'), { ids: ['m5'], kinds: ['weak'], on: true }); await p.pulsa('#toasts button:texto(Deshacer)'); await p.hasta(async () => (await enSalud(p)).length === 3, 'no vuelve'); } },
  { donde: 'Salud', boton: 'Ver las que ignoras › Volver a avisar', debe: 'la vuelve a contar', async prueba(p) { await p.encima('#h-list .row-i[data-hid=m5] .t'); await p.pulsa('[data-ign=m5]'); await p.hasta(() => p.hay('#h-ign:texto(Ver la que ignoras)'), 'no se puede ver'); await p.pulsa('#h-ign'); await p.pulsa('[data-noign=m5]'); await avisa(p, /Se vuelve a avisar/); await p.hasta(async () => (await enSalud(p)).length === 3, 'no vuelve'); } },
  { donde: 'Salud', boton: 'Poner la nueva (tarjeta)', debe: 'abre una con el titular puesto y ofrece quitar la que caduca', async prueba(p) {
    await p.pulsa('[data-tab=cards]'); await p.pulsa('[data-nueva=m10]'); await p.hasta(() => p.hay('#ed-cnum'), 'no se abre'); await espera(120);
    igual([await p.valor('#ed-chold'), await p.valor('#ed-cnum'), await p.valor('#ed-title'), await foco(p)], ['FERNANDO GARCIA', '', 'Mastercard antigua', 'ed-cnum']);
    await p.escribe('#ed-cnum', '5105105105105100'); await p.escribe('#ed-cmon', '09'); await p.escribe('#ed-cyear', '31'); await p.pulsa('#ed-save'); await p.hasta(() => p.hay('.modal h2:texto(¿Quitar la que caduca?)'), 'no pregunta'); igual((await pedido(p, 'delete')).length, 0); await p.pulsa('#cf-ok'); await avisa(p, /La anterior está en la papelera/); igual(await pedido(p, 'delete'), [{ id: 'm10' }]);
  } },
];
/** «Empezar a arreglar» abierto por la primera (Netflix y Banco comparten contraseña). */
const arreglando = async (p) => { await p.pulsa('#h-go'); await p.hasta(() => p.hay('#ar-copy'), 'no sale'); await espera(60); };
const cual = (p) => p.texto('#ar h2');
const arreglar = [
  { donde: 'Salud › Arreglar', boton: 'Empezar a arreglar', debe: 'empieza por la peor y dice por qué', async prueba(p) { await arreglando(p); igual([await p.texto('.ar-n'), await cual(p)], ['1 de 3', 'Banco']); cierto(/Es la misma que en Netflix.*Se adivina con facilidad/.test(await p.texto('#ar')), await p.texto('#ar')); } },
  { donde: 'Salud › Arreglar', boton: 'Abrir la web', debe: 'la abre', async prueba(p) { await arreglando(p); await p.pulsa('#ar-web'); igual(await pedido(p, 'OpenURL'), [['https://www.mibanco.es']]); } },
  { donde: 'Salud › Arreglar', boton: 'Copiar el usuario, la de ahora y verla', debe: 'cada uno hace lo suyo', async prueba(p) { await arreglando(p); await p.pulsa('#ar-user'); await p.pulsa('#ar-old'); await espera(80); igual(await pedido(p, 'copy'), [{ id: 'm3', field: 'username' }, { id: 'm3', field: 'password' }]); cierto(!/Fernando1999/.test(await p.texto('#ar')), 'está a la vista'); await p.pulsa('#ar-eye'); cierto(/Fernando1999!/.test(await p.texto('#ar')), 'no la enseña'); } },
  { donde: 'Salud › Arreglar', boton: 'Hacer otra', debe: 'cambia la nueva', async prueba(p) { await arreglando(p); const a = await p.texto('#ar-new'); await p.pulsa('#ar-otra'); await p.hasta(async () => { const b = await p.texto('#ar-new'); return b && b !== a; }, 'es la misma'); } },
  { donde: 'Salud › Arreglar', boton: 'Copiar la nueva', debe: 'la copia y la apunta, pero aún no cambia la contraseña', async prueba(p) { await arreglando(p); const n = await p.js('document.querySelector("#ar-new").textContent'); await p.pulsa('#ar-copy'); await avisa(p, /Contraseña nueva copiada/); igual([await pedido(p, 'pending'), await pedido(p, 'copyText'), (await pedido(p, 'save')).length], [[{ id: 'm3', password: n }], [{ text: n, secret: true }], 0]); igual((await porDetras(p, 'get', { id: 'm3' })).secret.password, 'Fernando1999!'); cierto(!(await p.hay('#ar-otra')), 'aún deja hacer otra'); } },
  { donde: 'Salud › Arreglar', boton: 'Ya la he cambiado', debe: 'la guarda, la de antes va al historial y pasa a la siguiente', async prueba(p) { await arreglando(p); const n = await p.js('document.querySelector("#ar-new").textContent'); await p.pulsa('#ar-copy'); await espera(120); await p.pulsa('#ar-ok'); await p.hasta(async () => (await cual(p)) !== 'Banco' && p.hay('#ar-copy'), 'no sigue'); const g = await porDetras(p, 'get', { id: 'm3' }); igual([g.secret.password, g.secret.history[0].password, (g.secret.fields || []).length], [n, 'Fernando1999!', 0]); } },
  { donde: 'Salud › Arreglar', boton: 'Ya la he cambiado', debe: 'sin haber copiado la nueva, pregunta antes', async prueba(p) { await arreglando(p); await p.pulsa('#ar-ok'); await p.hasta(() => p.hay('.modal h2:texto(Aún no has copiado la nueva)'), 'no pregunta'); await p.tecla('Escape'); await espera(100); igual([(await pedido(p, 'save')).length, await cual(p)], [0, 'Banco']); } },
  { donde: 'Salud › Arreglar', boton: 'Saltar', debe: 'pasa a la siguiente sin cambiar nada y al final lo cuenta', async prueba(p) { await arreglando(p); for (const n of [2, 3]) { await p.pulsa('#ar-skip'); await p.hasta(async () => (await p.texto('.ar-n')) === `${n} de 3`, `no pasa a la ${n}`); } await p.pulsa('#ar-skip'); await p.hasta(() => p.hay('#ar-fin'), 'no termina'); cierto(/3 saltadas/.test(await p.texto('#ar')), await p.texto('#ar')); igual((await pedido(p, 'save')).length, 0); await p.pulsa('#ar-fin'); cierto(!(await abierta(p)), 'no se cierra'); } },
  { donde: 'Salud › Arreglar', boton: 'Saltar (con la nueva ya copiada)', debe: 'pregunta si llegaste a ponerla', async prueba(p) { await arreglando(p); await p.pulsa('#ar-copy'); await espera(120); await p.pulsa('#ar-skip'); await p.hasta(() => p.hay('.modal h2:texto(¿La cambiaste en la web?)'), 'no pregunta'); await p.pulsa('#cf-ok'); await p.hasta(async () => (await p.texto('.ar-n')) === '2 de 3', 'no pasa'); igual((await ultimo(p, 'pending')).password, '', 'la apuntada se quita'); } },
  { donde: 'Salud › Arreglar', boton: 'Ignorar esta', debe: 'no vuelve a avisar de ella y pasa a la siguiente', async prueba(p) { await arreglando(p); await p.pulsa('#ar-ign'); await p.hasta(async () => (await cual(p)) !== 'Banco' && p.hay('#ar-copy'), 'no pasa'); igual(await deUna(p, 'ignore'), { ids: ['m3'], kinds: ['weak', 'reused', 'breached'], on: true }); } },
  { donde: 'Salud › Arreglar', boton: 'Cerrar a medias', debe: 'dice que la nueva queda apuntada, y al volver pregunta por ella', async prueba(p) { await arreglando(p); const n = await p.js('document.querySelector("#ar-new").textContent'); await p.pulsa('#ar-copy'); await espera(120); await p.tecla('Escape'); await avisa(p, /La nueva queda apuntada/); await arreglando(p); igual(await p.js('document.querySelector("#ar-new").textContent'), n, 'la apuntada'); cierto(/¿La cambiaste en la web\?/.test(await p.texto('#ar')), 'no pregunta'); } },
];

/** La copia elegida, con su contraseña ya puesta. */
const recupera = async (p) => { await p.pulsa('#bk-restore'); await p.hasta(() => p.hay('#am-pw')); await p.escribe('#am-pw', MAESTRA); await p.pulsa('#am-ok'); await p.hasta(() => p.hay('#cf-ok'), 'no sale lo que hay en la copia'); };
const copiasMas = [
  { donde: 'Copias', boton: 'Cuántas copias se guardan', debe: 'se elige en cada carpeta y se guarda', async prueba(p) { await p.pulsa('#bk-add'); await p.hasta(() => p.hay('[data-keep]')); igual(await p.js('[...document.querySelectorAll("[data-keep] option")].map((x) => x.value)'), ['10', '30', '100']); await p.elige('[data-keep]', '30'); await avisa(p, /Se guardan las 30 últimas/); igual(await deUna(p, 'setBackupKeep'), { id: 'b1', keep: 30 }); } },
  { donde: 'Copias › Restaurar', boton: 'Lo que falta en la copia', debe: 'dice cuántas y cuáles antes de tocar nada', async prueba(p) { await recupera(p); cierto(/Tu bóveda tiene 2 entradas que no están en esta copia/.test(await p.texto('.modal')), await p.texto('.modal')); await p.pulsa('.modal details > summary'); cierto(/Amazon.*Visa del banco/.test(await p.texto('.faltan')), 'no dice cuáles'); igual([(await pedido(p, 'restore')).length, (await pedido(p, 'merge')).length], [0, 0]); } },
  { donde: 'Copias › Restaurar', boton: 'Sustituir todo', debe: 'pone la copia en su lugar', async prueba(p) { await recupera(p); await p.pulsa('#cf-ok'); await p.hasta(async () => (await pedido(p, 'restore')).length === 1, 'no la restaura'); igual((await deUna(p, 'restore')).master, MAESTRA); } },
  { donde: 'Copias › Restaurar', boton: 'Elegir qué traer…', debe: 'trae solo lo marcado; lo que borraste viene sin marcar', async prueba(p) { await recupera(p); await p.pulsa('#cf-pick'); await p.hasta(() => p.hay('#mg-go'), 'no deja elegir'); igual([await p.texto('#mg-go'), await p.valor('[data-ck=g1]')], ['Traer 4', false]); await p.pulsa('label.ck:has([data-ck=n2])'); await p.pulsa('label.ck:has([data-ck=g1])'); await p.pulsa('#mg-go'); await avisa(p, /1 añadida · 3 puestas al día/); igual((await deUna(p, 'merge')).keys, ['n1', 'u1', 'h1', 'g1']); igual((await pedido(p, 'restore')).length, 0); } },
  { donde: 'Copias › Restaurar', boton: 'La casilla de un grupo', debe: 'marca o desmarca todo el grupo; sin nada, no deja traer', async prueba(p) { await recupera(p); await p.pulsa('#cf-pick'); await p.hasta(() => p.hay('#mg-go')); await p.pulsa('label.ck-h:has([data-ckg=new])'); igual(await p.texto('#mg-go'), 'Traer 2'); for (const g of ['update', 'history']) await p.pulsa(`label.ck-h:has([data-ckg=${g}])`); cierto(await p.js('document.querySelector("#mg-go").disabled'), 'deja traer nada'); } },
  { donde: 'Copias', boton: 'Hoja de emergencia', debe: 'enseña lo que se imprime, con un hueco para la maestra', async prueba(p) { await p.js('window.print = () => { window.__impreso = document.querySelector("#hoja").innerText; }'); await p.pulsa('#bk-sheet'); await p.hasta(() => p.hay('#hj-print'), 'no sale'); cierto(/escríbela a mano/.test(await p.texto('.hoja-v')), 'no dice que se escribe a mano'); await p.pulsa('#hj-print'); const t = await p.js('window.__impreso'); cierto(/Dónde están las copias/.test(t) && !t.includes(MAESTRA) && !/Fernando1999|tH7\$/.test(t), t); await p.pulsa('.modal .btn[data-close]'); igual(await p.js('document.querySelector("#hoja").innerHTML'), '', 'lo que queda escrito'); } },
];

const importaMas = [
  { donde: 'Importar', boton: 'Lo que va a entrar', debe: 'se ve antes, con las contraseñas tapadas, y no guarda nada todavía', async prueba(p) { await importar(p); igual([await p.cuantos('.modal [data-ck]') > 0, await p.texto('#im-n'), await p.texto('#im-go')], [true, '42', 'Importar 42']); const t = await p.texto('.modal'); cierto(/Spotify/.test(t) && /••••/.test(t) && /De una ya tienes esa cuenta con otra contraseña/.test(t), t.slice(0, 400)); igual((await pedido(p, 'import')).length, 0); } },
  { donde: 'Importar', boton: 'Una casilla', debe: 'esa no entra, y avisa de que se perdería con el archivo', async prueba(p) { await importar(p); await p.pulsa('label.ck:has([data-ck="1"])'); igual(await p.texto('#im-go'), 'Importar 41'); cierto(/La que no has marcado se perderá/.test(await p.texto('#im-solo')), 'no avisa'); await p.pulsa('#im-go'); await p.hasta(() => p.hay('.modal h2:texto(Importación hecha)')); const x = await deUna(p, 'import'); igual([x.pick.length, x.pick.includes(1)], [41, false]); } },
  { donde: 'Importar', boton: 'Todas', debe: 'las quita y las pone de una vez; sin ninguna no deja', async prueba(p) { await importar(p); await p.pulsa('label.ck-h:has([data-ckg=t])'); cierto(await p.js('document.querySelector("#im-go").disabled'), 'deja importar nada'); await p.pulsa('label.ck-h:has([data-ckg=t])'); igual(await p.texto('#im-go'), 'Importar 42'); } },
  { donde: 'Importar', boton: 'Soltar un CSV en la ventana', debe: 'enseña qué va a entrar, desde cualquier sección', en: DENTRO, async prueba(p) { await p.js('__mockDrop("C:\\\\Temp\\\\claves.csv")'); await p.hasta(() => p.hay('#im-go'), 'no sale'); igual(await pedido(p, 'importPlan'), [{ path: 'C:\\Temp\\claves.csv' }]); } },
  { donde: 'Importar', boton: 'Soltar el JSON de Bitwarden', debe: 'también vale', en: DENTRO, async prueba(p) { await p.js('__mockDrop("C:\\\\Temp\\\\bitwarden.json")'); await p.hasta(() => p.hay('#im-go'), 'no sale'); cierto(/Bitwarden/.test(await p.texto('.modal')), 'no dice de dónde'); } },
  { donde: 'Importar', boton: 'Soltar una copia', debe: 'ofrece recuperarla', en: DENTRO, async prueba(p) { await p.js('__mockDrop("E:\\\\TurboVAULT.tvault")'); await p.hasta(() => p.hay('#am-pw'), 'no la abre'); igual(await pedido(p, 'checkBackup'), [{ path: 'E:\\TurboVAULT.tvault' }]); } },
  { donde: 'Importar', boton: 'Soltar otra cosa', debe: 'dice qué se puede soltar', en: DENTRO, async prueba(p) { await p.js('__mockDrop("C:\\\\Temp\\\\foto.docx")'); await avisa(p, /Aquí puedes soltar un CSV o JSON/); cierto(!(await abierta(p)), 'abre algo'); } },
  { donde: 'Exportar', boton: 'Copias (el enlace)', debe: 'lleva a Copias', async prueba(p) { await p.pulsa('#io-bk'); await p.hasta(() => p.hay('#bk-add'), 'no llega'); } },
];

const teclas = async (p, codigo, mods) => { await p.p.tecla(codigo === 'Space' ? ' ' : codigo.slice(3).toLowerCase(), { code: codigo, vk: codigo === 'Space' ? 32 : codigo.charCodeAt(3), mods }); await espera(60); };
const ajustesMas = [
  { donde: 'Ajustes', boton: 'Preguntar antes de cerrarse', debe: 'apagado, la bóveda se cierra siempre a su hora', async prueba(p) { igual(await p.valor('#st-ask'), true, 'de partida'); await p.pulsa(interruptor('st-ask')); await guardaAjuste(p, { sessionFixed: true }); await vuelve(p); igual(await p.valor('#st-ask'), false, 'al volver'); } },
  { donde: 'Ajustes', boton: 'Buscador rápido', debe: 'se apaga, y al encenderlo vuelve con sus teclas', async prueba(p) { igual(await p.texto('#st-qkey'), 'Ctrl + Mayús + Espacio'); await p.pulsa(interruptor('st-quick')); await p.hasta(async () => !(await p.hay('#st-qkey')), 'siguen las teclas'); igual(await ultimo(p, 'setSettings'), { quickKey: '' }); await p.pulsa(interruptor('st-quick')); await p.hasta(() => p.hay('#st-qkey'), 'no vuelven'); igual(await ultimo(p, 'setSettings'), { quickKey: 'ctrl+shift+space' }); } },
  { donde: 'Ajustes', boton: 'Las teclas del buscador rápido', debe: 'se cambian pulsándolas', async prueba(p) { await p.pulsa('#st-qkey'); await p.hasta('document.activeElement?.id === "tk"', 'no está lista'); cierto(await p.js('document.querySelector("#tk-ok").disabled'), 'deja sin pulsar nada'); await teclas(p, 'KeyK', ctrl + mayus); igual(await p.texto('#tk'), 'Ctrl + Mayús + K'); await p.pulsa('#tk-ok'); await avisa(p, /Ahora se abre con Ctrl \+ Mayús \+ K/); igual([await pedido(p, 'setSettings'), await p.texto('#st-qkey')], [[{ quickKey: 'ctrl+shift+k' }], 'Ctrl + Mayús + K']); } },
  { donde: 'Ajustes', boton: 'Las teclas del buscador rápido', debe: 'si las usa otro programa lo dice y deja probar otras', async prueba(p) { await p.pulsa('#st-qkey'); await p.hasta('document.activeElement?.id === "tk"'); await teclas(p, 'KeyA', ctrl + mayus); await p.pulsa('#tk-ok'); await p.hasta(async () => /Ese atajo ya lo usa otro programa/.test(await p.texto('#tk-err')), 'no lo dice'); cierto(await p.hay('#tk'), 'se cierra'); } },
  { donde: 'Ajustes', boton: 'Las teclas del buscador rápido', debe: 'con Ctrl+Alt y una letra explica por qué no vale', async prueba(p) { await p.pulsa('#st-qkey'); await p.hasta('document.activeElement?.id === "tk"'); await teclas(p, 'KeyE', 3); await p.pulsa('#tk-ok'); await p.hasta(async () => /AltGr/.test(await p.texto('#tk-err')), 'no lo explica'); } },
  { donde: 'Ajustes', boton: 'Buscador rápido', debe: 'si al arrancar ya estaban cogidas, se ve en Ajustes', en: AJUSTES_CON({ quickBusy: true }, async (p) => { await seccion(p, 'settings'); await p.hasta(() => p.hay('#st-qkey')); }), async prueba(p) { cierto(await p.hay('#st-qbusy'), 'no lo dice'); } },
  { donde: 'Ajustes › maestra', boton: 'Ver (ojo)', debe: 'enseña y tapa las dos nuevas', async prueba(p) { await maestraNueva(p); const t = async () => [await p.atributo('#cm-new', 'type'), await p.atributo('#cm-new2', 'type')]; await p.pulsa('#cm-eye'); igual(await t(), ['text', 'text']); await p.pulsa('#cm-eye'); igual(await t(), ['password', 'password']); } },
  { donde: 'Ajustes › maestra', boton: 'Cambiar (apagado)', debe: 'dice siempre qué falta', async prueba(p) { await p.pulsa('#st-master'); await p.hasta(() => p.hay('#cm-old')); igual(await p.texto('#cm-why'), 'Falta la actual.'); await p.escribe('#cm-old', MAESTRA); igual(await p.texto('#cm-why'), 'Falta la nueva.'); await p.escribe('#cm-new', CLAVE_NUEVA); await espera(300); igual(await p.texto('#cm-why'), 'Repite la nueva.'); await p.escribe('#cm-new2', CLAVE_NUEVA); igual([await p.texto('#cm-why'), await p.js('document.querySelector("#cm-go").disabled')], ['', false]); } },
];

const sueltas = [
  { donde: 'Barra de arriba', boton: 'Seguir abierta (último minuto)', debe: 'vuelve a contar desde el principio', async prueba(p) { await estado(p, '{ expires: Date.now() + 40000 }'); await avisa(p, /La bóveda se va a cerrar en \d+ s/); await p.pulsa('#toasts button:texto(Seguir abierta)'); await avisa(p, /Sigue abierta 10 min más/); igual((await pedido(p, 'extend')).length, 1); cierto(/^(10:00|9:5\d)$/.test(await p.texto('#session-left')), await p.texto('#session-left')); } },
  { donde: 'Barra de arriba', boton: 'Seguir abierta (último minuto)', debe: 'el aviso se va si la bóveda se cierra antes', async prueba(p) { await estado(p, '{ expires: Date.now() + 40000 }'); await avisa(p, /La bóveda se va a cerrar en \d+ s/); await p.pulsa('#wb-lock'); await p.hasta(() => p.hay('#lk-pw')); await espera(350); cierto(!/Seguir abierta/.test(await avisos(p)), 'sigue ofreciendo seguir'); } },
  { donde: 'Barra de arriba', boton: 'Seguir abierta (último minuto)', debe: 'en una sesión de un minuto no sale nada más abrir', async prueba(p) { await estado(p, '{ expires: Date.now() + 55000, sessionMin: 1 }'); await espera(1300); igual([await avisos(p), await p.js('document.querySelector("#session").classList.contains("soon")')], ['', false]); await estado(p, '{ expires: Date.now() + 15000, sessionMin: 1 }'); await avisa(p, /se va a cerrar en \d+ s/); } },
  { donde: 'Barra de arriba', boton: 'Último minuto con el cierre fijo', debe: 'no pregunta nada', en: AJUSTES_CON({ sessionFixed: true }), async prueba(p) { await estado(p, '{ expires: Date.now() + 40000 }'); await espera(1300); igual(await avisos(p), ''); } },
  { donde: 'Primera vez', boton: 'Atrás', debe: 'vuelve al principio', en: NUEVA, async prueba(p) { await p.pulsa('#cr-start'); await p.hasta(() => p.hay('#cr-back')); await p.pulsa('#cr-back'); await p.hasta(() => p.hay('#cr-start'), 'no vuelve'); cierto(await p.hay('#lk-restore'), 'falta «Ya tengo una copia»'); } },
  { donde: 'Primera vez', boton: 'Imprimir la hoja de emergencia', debe: 'la enseña nada más crear la bóveda', en: NUEVA, async prueba(p) { await creada(p); await p.pulsa('#cr-sheet'); await p.hasta(() => p.hay('#hj-print'), 'no sale'); cierto(!(await p.texto('.hoja-v')).includes(CLAVE_NUEVA), 'lleva la maestra'); } },
  { donde: 'Teclado', boton: 'Tecla ?', debe: 'enseña la lista de atajos; escribiendo en el buscador, no', async prueba(p) { await p.pulsa('#q'); await p.tecla('?', { code: 'Minus', vk: 189, mods: mayus, texto: '?' }); igual([await abierta(p), await p.valor('#q')], [false, '?']); await p.escribe('#q', ''); await p.js('document.activeElement.blur()'); await p.tecla('?', { code: 'Minus', vk: 189, mods: mayus, texto: '?' }); await p.hasta(() => p.hay('.atajos'), 'no sale'); cierto(/Copiar la contraseña/.test(await p.texto('.atajos')), 'no los dice'); await p.tecla('Escape'); cierto(!(await abierta(p)), 'no se cierra'); } },
  { donde: 'Ficha vacía', boton: 'Atajos de teclado (?)', debe: 'enseña la lista de atajos', async prueba(p) { await p.pulsa('#d-keys'); await p.hasta(() => p.hay('.atajos'), 'no sale'); } },
];

// La ventanita que sale con Ctrl+Mayús+Espacio.
const RAPIDO = (extra = '') => con({ url: `index.html?mode=quick${extra}`, abre: false, luego: async (p) => { await p.escribe('#lk-pw', MAESTRA); await p.tecla('Enter'); await p.hasta(() => p.hay('#rp-q'), 'no sale el buscador'); await p.hasta(() => p.hay('#rp-l [data-n]'), 'no sale la lista'); await espera(80); } });
const enRapido = (p) => p.js('[...document.querySelectorAll("#rp-l .t b span")].map((x) => x.innerText)');
const elegida = (p) => p.texto('#rp-l .sel .t b');
const seEsconde = (p) => p.hasta(async () => (await pedido(p, 'QuickHide')).length === 1, 'no se esconde');
const rapido = [
  { donde: 'Buscador rápido', boton: 'Con la bóveda cerrada', debe: 'pide la contraseña maestra y no enseña nada', en: modo('quick'), async prueba(p) { igual([await p.hay('#lk-pw'), await p.hay('#rp-q')], [true, false]); cierto(/para buscar/.test(await p.texto('#lock')), 'no dice para qué'); await p.tecla('Escape'); await seEsconde(p); } },
  { donde: 'Buscador rápido', boton: 'Con la bóveda cerrada', debe: 'cabe entera en su ventanita', en: { ...modo('quick'), tam: [560, 440] }, async prueba(p) { const [alto, cabe] = await p.js('[document.querySelector("#lock").scrollHeight, document.querySelector("#lock").clientHeight]'); cierto(alto <= cabe, `ocupa ${alto} y solo hay ${cabe}`); } },
  { donde: 'Buscador rápido', boton: 'Buscar', debe: 'se escribe directamente; perdona las tildes y lo que empieza así va primero', en: RAPIDO(), async prueba(p) { igual(await foco(p), 'rp-q'); await p.p.escribir('ga'); await p.escribe('#rp-q', 'banco'); igual((await enRapido(p))[0], 'Banco'); await p.escribe('#rp-q', 'gíthub'); igual(await enRapido(p), ['GitHub']); await p.escribe('#rp-q', 'zzz'); cierto(/Nada coincide/.test(await p.texto('#rp-l')), 'no lo dice'); } },
  { donde: 'Buscador rápido', boton: 'Buscar', debe: 'mira en las notas y dice dónde', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'alcachofa'); await p.hasta(async () => (await enRapido(p)).join() === 'Wifi de casa', 'no la encuentra'); cierto(/encontrado en las notas/i.test(await p.texto('#rp-l')), await p.texto('#rp-l')); } },
  { donde: 'Buscador rápido', boton: 'Intro', debe: 'copia la contraseña, lo dice y se quita de en medio', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'steam'); await p.tecla('Enter'); await p.hasta(async () => /Contraseña copiada · se borra del portapapeles en 20 s/.test(await p.texto('#rp-pie')), 'no lo dice'); igual(await deUna(p, 'copy'), { id: 'm2', field: 'password' }); await seEsconde(p); igual([await p.valor('#rp-q'), await p.js('document.querySelector("#rp-l").innerHTML')], ['', ''], 'lo que queda escrito'); } },
  { donde: 'Buscador rápido', boton: 'Ctrl+T', debe: 'copia el código 2FA', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'github'); await p.js(`document.querySelector('#rp-q').dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, bubbles: true, cancelable: true }))`); /* Chrome se queda Ctrl+T para él */ igual(await copia1(p), { id: 'm6', field: 'totp' }); await seEsconde(p); } },
  { donde: 'Buscador rápido', boton: 'Copiar el código 2FA (abajo)', debe: 'hace lo mismo, y solo sale si lo tiene', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'steam'); cierto(!(await p.hay('[data-r=codigo]')), 'sale sin tenerlo'); await p.escribe('#rp-q', 'github'); await p.pulsa('[data-r=codigo]'); igual((await copia1(p)).field, 'totp'); } },
  { donde: 'Buscador rápido', boton: 'Copiar (abajo)', debe: 'dice qué copia según lo que sea', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'visa'); cierto(/Copiar el número/.test(await p.texto('[data-r=copia]')), await p.texto('#rp-pie')); await p.pulsa('[data-r=copia]'); igual(await copia1(p), { id: 'm9', field: 'card:number' }); } },
  { donde: 'Buscador rápido', boton: 'Ctrl+Intro', debe: 'dice en qué ventana va a escribir y solo escribe en esa', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'steam'); cierto(/Escribir usuario y contraseña en Iniciar sesión en Steam/.test(await p.texto('[data-r=escribe]')), await p.texto('#rp-pie')); await p.tecla('Enter', { mods: ctrl }); await p.hasta(async () => (await pedido(p, 'quickWrite')).length === 1, 'no escribe'); const l = (await ordenes(p)).filter((x) => /Quick|quickWrite|^copy$/.test(x)); igual([await deUna(p, 'quickWrite'), l], [{ id: 'm2', target: 'v1' }, ['QuickHide', 'quickWrite']]); } },
  { donde: 'Buscador rápido', boton: 'Escribir (abajo)', debe: 'si la ventana ha cambiado, vuelve y dice que no ha escrito', en: RAPIDO(), async prueba(p) { await falla(p, 'quickWrite', 'La ventana de delante ha cambiado: no se ha escrito nada.'); await p.escribe('#rp-q', 'steam'); await p.pulsa('[data-r=escribe]'); await p.hasta(async () => /ha cambiado: no se ha escrito nada/.test(await p.texto('#rp-pie')), 'no lo dice'); igual((await pedido(p, 'QuickBack')).length, 1, 'no vuelve a salir'); igual(await p.valor('#rp-q'), 'steam', 'se pierde lo buscado'); } },
  { donde: 'Buscador rápido', boton: 'Escribir (abajo)', debe: 'en un programa abierto como administrador no se ofrece y dice por qué', en: RAPIDO('&admin'), async prueba(p) { await p.escribe('#rp-q', 'steam'); cierto(!(await p.hay('[data-r=escribe]')) && /está abierto como administrador\. Copia y pega/.test(await p.texto('#rp-pie')), await p.texto('#rp-pie')); await p.tecla('Enter', { mods: ctrl }); await espera(150); igual((await pedido(p, 'quickWrite')).length, 0); } },
  { donde: 'Buscador rápido', boton: 'Flechas', debe: 'cambian la elegida y se paran en las puntas', en: RAPIDO(), async prueba(p) { const l = await enRapido(p); igual(await elegida(p), l[0]); await p.tecla('ArrowDown'); await p.tecla('ArrowDown'); igual(await elegida(p), l[2]); for (let i = 0; i < 4; i++) await p.tecla('ArrowUp'); igual(await elegida(p), l[0]); } },
  { donde: 'Buscador rápido', boton: 'Una fila', debe: 'copia la suya', en: RAPIDO(), async prueba(p) { await p.pulsa('#rp-l .row-i:texto(Netflix)'); igual(await copia1(p), { id: 'm4', field: 'password' }); } },
  { donde: 'Buscador rápido', boton: 'Escape', debe: 'se esconde sin copiar nada', en: RAPIDO(), async prueba(p) { await p.escribe('#rp-q', 'steam'); await p.tecla('Escape'); await seEsconde(p); igual([(await pedido(p, 'copy')).length, await p.valor('#rp-q')], [0, '']); } },
  { donde: 'Buscador rápido', boton: 'Escape', debe: 'escondido no se queda leyendo la bóveda, y al volver está al día', en: RAPIDO(), async prueba(p) { await p.tecla('Escape'); await seEsconde(p); await p.js('__go.length = 0'); await porDetras(p, 'save', { item: { type: 'login', title: 'Recién puesta', urls: [], username: '' }, secret: { password: 'x', fields: [] } }); await espera(450); igual((await ordenes(p)).filter((x) => /items|health|find/.test(x)), [], 'lo que pide escondido'); await p.js('__avisa.prompt.forEach((f) => f("quick"))'); await p.hasta(async () => (await enRapido(p)).length === 11, 'no sale la nueva'); await porDetras(p, 'save', { item: { type: 'login', title: 'Otra más', urls: [], username: '' }, secret: { password: 'x', fields: [] } }); await p.hasta(async () => (await enRapido(p)).length === 12, 'a la vista no se pone al día'); } },
  { donde: 'Buscador rápido', boton: 'Una nota vacía', debe: 'no ofrece copiar lo que no hay', en: RAPIDO(), async prueba(p) { await porDetras(p, 'save', { item: { type: 'note', title: 'Nota vacía' }, secret: { notes: '' } }); await p.hasta(async () => (await enRapido(p)).includes('Nota vacía')); await p.escribe('#rp-q', 'nota vacia'); igual([await elegida(p), await p.hay('[data-r=copia]')], ['Nota vacía', false]); await p.tecla('Enter'); await espera(100); igual((await pedido(p, 'copy')).length, 0); } },
  { donde: 'Buscador rápido', boton: 'Cerrar y minimizar', debe: 'lo esconden, no cierran la bóveda', en: RAPIDO(), async prueba(p) { await p.pulsa('#wb-close'); await seEsconde(p); igual([(await pedido(p, 'lock')).length, await p.llamo('ventana.Quit')], [0, false]); } },
  { donde: 'Buscador rápido', boton: 'Abrir TurboVAULT completo', debe: 'abre la ventana grande y se esconde', en: RAPIDO(), async prueba(p) { await p.pulsa('[data-r=completa]'); await p.hasta(async () => (await pedido(p, 'OpenMain')).length === 1, 'no la abre'); await seEsconde(p); } },
];

await correr('turbovault', [
  { en: DENTRO, casos: [...barra, ...bloqueo, ...primera, ...ventanitas, ...lateral, ...lista, ...papelera, ...laFicha, ...elEditor, ...sobreLaVentana, ...teclado, ...etiquetas, ...buscarMas, ...varias, ...dosFA, ...recuperar, ...sueltas, ...rapido] },
  { en: EN('gen'), casos: generador },
  { en: EN('health'), casos: [...salud, ...saludMas, ...arreglar] },
  { en: EN('backup'), casos: [...copias, ...copiasMas] },
  { en: EN('io'), casos: [...importa, ...importaMas] },
  { en: EN('settings'), casos: [...ajustes, ...ajustesMas] },
  ...navegador,
]);
