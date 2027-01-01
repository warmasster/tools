// La pantalla «Aspecto» de TurboSETUP: que cada cosa cambie lo que dice, se guarde y se pueda deshacer.
import { correr, ventana, cierto, igual } from './_base.mjs';

const abre = async (p) => {
  await p.hasta('document.querySelectorAll(".tool").length > 0', 'no sale la lista');
  await p.pulsa('[data-ir=aspecto]');
  await p.hasta(() => p.hay('#ests .est'), 'no salen los estilos');
};
const color = (p, n) => p.js(`getComputedStyle(document.documentElement).getPropertyValue('${n}').trim()`);
const muestra = (p, n) => p.js(`getComputedStyle(document.querySelector('#pv')).getPropertyValue('${n}').trim()`);
/** Lo guardado de verdad (lo que leerían las demás herramientas). */
const guardado = (p) => p.js('Setup.api.Aspecto().then((x) => ({ todas: x.todas || null, cada: x.cada || {}, mios: x.mios }))');
const espera = async (p, f, msg) => p.hasta(async () => f(await guardado(p)), msg);
/** Mueve un deslizador como al arrastrarlo: varios pasos y al final lo suelta. */
const desliza = (p, k, v) => p.js(`(() => { const e = document.querySelector('#asp-l [data-k="${k}"]'), de = +e.value; for (const x of [de + (${v} - de) / 3, de + (${v} - de) / 1.5, ${v}]) { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); } e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const ponColor = (p, sel, v) => p.js(`(() => { const e = document.querySelector('${sel}'); e.value = '${v}'; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);

const deslizador = (k, nombre, v, mira) => ({ donde: 'Aspecto', boton: nombre, debe: 'cambia la muestra y la ventana, se guarda y se deshace de una vez', async prueba(p) {
  const antes = await p.js(`(${mira})()`);
  await desliza(p, k, v);
  cierto((await p.js(`(${mira})()`)) !== antes, 'no cambia nada en la muestra');
  await espera(p, (g) => g.todas?.ajustes?.[k] === v, 'no se guarda');
  await p.pulsa('#asp-des');
  igual(await p.js(`(${mira})()`), antes, 'deshacer');
  await espera(p, (g) => g.todas === null, 'al deshacer no queda como al principio');
} });

await correr('turbosetup-aspecto', [{ en: ventana('turbosetup', { preparar: abre }), casos: [
  { donde: 'Barra de arriba', boton: 'Herramientas / Aspecto', debe: 'cambia de pantalla y vuelve', async prueba(p) {
    cierto(await p.hay('#v-aspecto'), 'no se ve Aspecto'); cierto(!(await p.hay('#v-herramientas')), 'se ven las dos');
    await p.pulsa('[data-ir=herramientas]'); cierto(await p.hay('.tool'), 'no vuelve a la lista'); cierto(!(await p.hay('#v-aspecto')), 'Aspecto sigue ahí');
  } },
  { donde: 'Estilos hechos', boton: 'Cada estilo', debe: 'cambia los colores al momento, se marca y se guarda', async prueba(p) {
    const ids = await p.js('Paleta.ESTILOS.map((e) => [e.id, Paleta.completa(e.a).fondo])');
    for (const [id, fondo] of [...ids.slice(1), ids[0]]) {
      await p.pulsa(`[data-est=${id}]`);
      igual(await color(p, '--bg'), fondo, id + ': fondo de la ventana'); igual(await muestra(p, '--bg'), fondo, id + ': fondo de la muestra');
      cierto(await p.hay(`[data-est=${id}].on`), id + ' no se marca');
    }
    await espera(p, (g) => g.todas === null, 'Tinta no es exactamente lo de siempre');
  } },
  { donde: 'Colores', boton: 'Fondo (recuadro)', debe: 'cambia el fondo y lo que sale de él', async prueba(p) {
    const panel = await color(p, '--panel'); await ponColor(p, '[data-c=fondo]', '#1a1030');
    igual(await color(p, '--bg'), '#1a1030', 'fondo'); cierto((await color(p, '--panel')) !== panel, 'las fichas no acompañan'); igual(await p.valor('[data-h=fondo]'), '#1a1030', 'código');
    await espera(p, (g) => g.todas?.colores['--bg'] === '#1a1030', 'no se guarda');
  } },
  { donde: 'Colores', boton: 'Fondo (código escrito)', debe: 'vale con y sin #, corto o largo, y avisa si está mal', async prueba(p) {
    await p.escribe('[data-h=fondo]', '#fff'); await p.tecla('Tab'); igual(await color(p, '--bg'), '#ffffff', '#fff');
    await p.escribe('[data-h=fondo]', '202830'); await p.tecla('Tab'); igual(await color(p, '--bg'), '#202830', 'sin #');
    await p.escribe('[data-h=fondo]', 'azul'); cierto(await p.hay('[data-h=fondo].mal'), 'no avisa'); igual(await color(p, '--bg'), '#202830', 'cambia con algo mal escrito');
    await p.tecla('Tab'); igual(await p.valor('[data-h=fondo]'), '#202830', 'al salir se queda lo mal escrito');
  } },
  { donde: 'Colores', boton: 'Normal / Como la letra / Automática', debe: 'vuelve cada color a lo automático', async prueba(p) {
    for (const [k, v, n] of [['fondo', '#203040', '--bg'], ['acento', '#ff8800', '--acento'], ['texto', '#ffe0a0', '--txt']]) {
      const antes = await color(p, n); await ponColor(p, `[data-c=${k}]`, v); cierto((await color(p, n)) !== antes, k + ' no cambia'); cierto(!(await p.hay(`[data-auto=${k}].on`)), k + ': sigue marcado');
      await p.pulsa(`[data-auto=${k}]`); igual(await color(p, n), antes, k); cierto(await p.hay(`[data-auto=${k}].on`), k + ' no se marca');
    }
    await espera(p, (g) => g.todas === null, 'queda algo cambiado');
  } },
  { donde: 'Colores', boton: 'Colores rápidos', debe: 'cada uno cambia los botones y su letra se lee', async prueba(p) {
    for (const c of await p.js("[...document.querySelectorAll('[data-ac]')].map((b) => b.dataset.ac)")) {
      await p.pulsa(`[data-ac="${c}"]`); igual(await muestra(p, '--acento'), c, 'botón'); cierto(await p.hay(`[data-ac="${c}"].on`), c + ' no se marca');
      const k = await p.js("Paleta.contraste(getComputedStyle(document.documentElement).getPropertyValue('--sobre').trim(), getComputedStyle(document.documentElement).getPropertyValue('--acento').trim())");
      cierto(k >= 4.4, `en ${c} la letra del botón se lee mal (${k.toFixed(1)})`);
    }
  } },
  deslizador('contraste', 'Contraste de la letra', 1, "() => getComputedStyle(document.querySelector('#pv')).getPropertyValue('--dim').trim()"),
  deslizador('curva', 'Esquinas', 3, "() => getComputedStyle(document.querySelector('.pv-b')).borderTopLeftRadius"),
  deslizador('lineas', 'Líneas', 2.5, "() => getComputedStyle(document.querySelector('.pv-f')).borderTopColor"),
  deslizador('capas', 'Relieve de las fichas', 2, "() => getComputedStyle(document.querySelector('.pv-f')).backgroundColor"),
  deslizador('zoom', 'Tamaño', 1.25, "() => String(document.querySelector('#pv').style.zoom)"),
  { donde: 'Forma', boton: 'Doble clic en un deslizador', debe: 'vuelve a lo normal', async prueba(p) {
    await desliza(p, 'curva', 4); await p.js("document.querySelector('[data-k=curva]').scrollIntoView({ block: 'center' })"); await p.doble('[data-k=curva]');
    igual(await p.valor('[data-k=curva]'), '1', 'esquinas');
  } },
  { donde: 'Forma', boton: 'Sombra: Ninguna / Suave / Marcada', debe: 'cambia la sombra del menú de la muestra', async prueba(p) {
    const s = () => p.js("getComputedStyle(document.querySelector('.pv-menu')).boxShadow"), nada = await s(); await p.pulsa('[data-seg=sombra][data-val="1"]'); const suave = await s(); await p.pulsa('[data-seg=sombra][data-val="2"]'); const fuerte = await s();
    cierto(suave !== nada && fuerte !== suave, 'no cambia'); await p.pulsa('[data-seg=sombra][data-val="0"]'); igual(await s(), nada, 'ninguna');
  } },
  { donde: 'Letra', boton: 'Tipo de letra', debe: 'cambia la letra de la ventana y vuelve a Hanken', async prueba(p) {
    const f = () => p.js('getComputedStyle(document.body).fontFamily'), antes = await f(); await p.elige('[data-k=letra]', 'Georgia'); cierto((await f()).startsWith('Georgia'), 'no cambia: ' + (await f()));
    await espera(p, (g) => g.todas?.letra === 'Georgia', 'no se guarda'); await p.elige('[data-k=letra]', ''); igual(await f(), antes, 'letra');
  } },
  { donde: 'Movimiento', boton: 'Animaciones', debe: 'al quitarlas nada se anima', async prueba(p) {
    const d = () => p.js("getComputedStyle(document.querySelector('.nav button')).transitionDuration"), antes = await d(); await p.js("document.querySelector('[data-anima]').scrollIntoView({ block: 'center' })"); await p.pulsa('label.check:has([data-anima])');
    cierto((await d()) !== antes, 'siguen las animaciones'); await espera(p, (g) => g.todas?.quieto === true, 'no se guarda'); await p.pulsa('label.check:has([data-anima])'); igual(await d(), antes, 'duración');
  } },
  { donde: 'Color a color', boton: 'Cada color y su ✕', debe: 'cambia solo ese y la ✕ lo devuelve', async prueba(p) {
    await p.pulsa('#asp-fino summary');
    for (const n of await p.js("[...document.querySelectorAll('[data-fc]')].map((e) => e.dataset.fc)")) {
      const antes = await color(p, n); await ponColor(p, `[data-fc="${n}"]`, '#336699'); igual(await color(p, n), '#336699', n);
      await p.js(`document.querySelector('[data-f="${n}"]').scrollIntoView({ block: 'center' })`); await p.pulsa(`[data-fx="${n}"]`); igual(await color(p, n), antes, n + ' al quitarlo');
    }
  } },
  { donde: 'Aspecto', boton: 'Aviso «cuesta leerse»', debe: 'avisa si la letra se pierde en el fondo y «Como al principio» se sigue viendo', async prueba(p) {
    await p.pulsa('#asp-fino summary'); await ponColor(p, '[data-fc="--txt"]', '#15181d'); cierto(/no se distingue/.test(await p.texto('#asp-pega')), 'no avisa');
    igual(await p.js("(() => { const c = getComputedStyle(document.querySelector('#asp-fabrica')); return c.color + c.backgroundColor; })()"), 'rgb(238, 240, 243)rgb(23, 26, 32)', 'colores del botón de volver');
    await p.pulsa('#asp-fabrica'); igual(await color(p, '--txt'), '#eef0f3', 'letra'); cierto(!(await p.hay('#asp-pega')), 'el aviso se queda');
  } },
  { donde: 'Aspecto', boton: 'Fondo ni claro ni oscuro', debe: 'lo lleva a uno donde se lea y lo dice', async prueba(p) { await ponColor(p, '[data-c=fondo]', '#808080'); cierto(/ni claro ni oscuro/.test(await p.texto('#asp-pega')), 'no lo dice'); cierto(await p.js("Paleta.contraste(getComputedStyle(document.documentElement).getPropertyValue('--muted').trim(), getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()) > 4.5"), 'se lee mal'); } },
  { donde: 'Pie', boton: 'Deshacer y rehacer (botones y teclas)', debe: 'recorren los cambios hacia atrás y hacia delante', async prueba(p) {
    cierto(await p.js("document.querySelector('#asp-des').disabled"), 'se puede deshacer sin haber hecho nada');
    await p.pulsa('[data-est=papel]'); await p.pulsa('[data-est=vino]'); await p.pulsa('#asp-des'); igual(await color(p, '--bg'), '#f4f2ed', 'deshacer'); await p.pulsa('#asp-reh'); igual(await color(p, '--bg'), '#1b1015', 'rehacer');
    await p.tecla('z', { mods: 2 }); igual(await color(p, '--bg'), '#f4f2ed', 'Ctrl+Z'); await p.tecla('y', { mods: 2 }); igual(await color(p, '--bg'), '#1b1015', 'Ctrl+Y');
  } },
  { donde: 'Cambiar', boton: 'Solo una herramienta / Como las demás', debe: 'cambia solo esa; TurboSETUP se queda igual; luego vuelve con las demás', async prueba(p) {
    await p.elige('#asp-para', 'turbocam'); cierto(/va ahora como las demás/.test(await p.texto('#asp-nota')), 'no lo explica'); await p.pulsa('[data-est=papel]');
    igual(await color(p, '--bg'), '#101216', 'TurboSETUP cambia'); igual(await muestra(p, '--bg'), '#f4f2ed', 'muestra'); igual(await p.texto('#pv-n'), 'TurboCAM', 'nombre en la muestra');
    await espera(p, (g) => g.cada.turbocam?.claro && !g.todas, 'no se guarda solo para TurboCAM');
    await p.pulsa('#asp-como'); await espera(p, (g) => !g.cada.turbocam, 'sigue con el suyo'); igual(await muestra(p, '--bg'), '#101216', 'muestra al volver');
  } },
  { donde: 'Estilos hechos', boton: 'Guardar este / borrar uno mío', debe: 'pide nombre, lo guarda, se puede volver a él y borrarlo', async prueba(p) {
    await p.pulsa('[data-ac="#ffd166"]'); await p.pulsa('#est-nuevo'); await p.pulsa('#mt-ok'); cierto(/nombre/.test(await p.texto('#mt-mal')), 'guarda sin nombre');
    await p.escribe('#mt-valor', 'Amarillo'); await p.tecla('Enter'); await espera(p, (g) => g.mios.some((m) => m.nombre === 'Amarillo'), 'no se guarda');
    await p.pulsa('[data-est=tinta]'); await p.pulsa('[data-est="mio:Amarillo"]'); igual(await color(p, '--acento'), '#ffd166', 'al volver a él');
    await p.encima('[data-est="mio:Amarillo"]'); await p.pulsa('[data-estx="mio:Amarillo"]'); await espera(p, (g) => !g.mios.some((m) => m.nombre === 'Amarillo'), 'no se borra'); await p.pulsa('#asp-des'); await espera(p, (g) => g.mios.some((m) => m.nombre === 'Amarillo'), 'borrarlo no se deshace');
  } },
  { donde: 'Compartir', boton: 'Copiar código', debe: 'copia un código que al usarlo deja el mismo aspecto', async prueba(p) {
    await p.pulsa('[data-est=lavanda]'); await p.pulsa('#asp-copia'); await p.hasta('/copiado/i.test(document.body.innerText)', 'no dice nada');
    const cod = await p.js('Paleta.aCodigo(Paleta.completa(Paleta.ESTILOS.find((e) => e.id === "lavanda").a))'); cierto(/^TAS1:/.test(cod), 'código');
    await p.pulsa('[data-est=tinta]'); await p.pulsa('#asp-pega-cod'); await p.escribe('#mt-valor', 'mira qué bonito: ' + cod); await p.pulsa('#mt-ok'); igual(await color(p, '--acento'), '#6440bd', 'acento');
  } },
  { donde: 'Compartir', boton: 'Usar un código (malo)', debe: 'dice qué pasa y no cambia nada', async prueba(p) {
    await p.pulsa('#asp-pega-cod'); for (const [t, re] of [['hola', /TAS1/], ['TAS1:e30x%%', /cortado/]]) { await p.escribe('#mt-valor', t); await p.pulsa('#mt-ok'); cierto(re.test(await p.texto('#mt-mal')), `con «${t}» dice «${await p.texto('#mt-mal')}»`); }
    await p.pulsa('#m-texto .modal-foot [data-cierra-texto]'); cierto(!(await p.hay('#m-texto')), 'no se cierra'); igual(await color(p, '--bg'), '#101216', 'fondo');
  } },
  { donde: 'Pie', boton: 'Como al principio', debe: 'quita todo, también lo de cada herramienta, y se puede deshacer', async prueba(p) {
    await p.pulsa('[data-est=vino]'); await p.elige('#asp-para', 'turbocut'); await p.pulsa('[data-est=papel]'); await p.elige('#asp-para', 'todas'); await p.pulsa('#asp-fabrica');
    await espera(p, (g) => !g.todas && !Object.keys(g.cada).length, 'queda algo'); cierto(!(await p.hay('#asp-fabrica')), 'el botón se queda sin nada que hacer'); await p.pulsa('#asp-des'); await espera(p, (g) => g.todas && g.cada.turbocut, 'no se deshace');
  } },
  { donde: 'Aspecto', boton: 'Guardar falla (disco lleno, permisos)', debe: 'lo dice una vez y vuelve a guardar cuando se puede', async prueba(p) {
    await p.js("window.__g = Setup.api.GuardaAspecto; Setup.api.GuardaAspecto = async () => { throw new Error('El disco está lleno'); }"); await p.pulsa('[data-est=papel]'); await p.hasta('/disco está lleno/.test(document.body.innerText)', 'no lo dice');
    await p.js('Setup.api.GuardaAspecto = window.__g'); await p.pulsa('[data-est=vino]'); await espera(p, (g) => g.todas?.colores['--bg'] === '#1b1015', 'ya no guarda');
  } },
] }]);
