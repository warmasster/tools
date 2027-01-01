// Pruebas botón a botón: cada caso dice qué se pulsa y qué tiene que pasar, y lo comprueba.
// (interfaz.mjs pulsa todo y mira que pase «algo»; aquí se mira que pase lo que toca.)
//
//   node qa/botones/turbocut.mjs            todas        --solo=texto   solo las que lo lleven en el nombre
//                                                          --obreros=4    cuántas a la vez (2 si no se dice)
//                                                          --parte=1/2    solo la mitad (para pasar las dos a la vez)
//
// Un archivo por herramienta:
//   import { correr, ventana, cierto, igual } from './_base.mjs';
//   await correr('turbosetup', [{ en: ventana('turbosetup'), casos: [
//     { donde: 'Barra de arriba', boton: 'Buscar actualizaciones', debe: 'vuelve a pedir el catálogo',
//       async prueba(p) { await p.pulsa('#wb-refresh'); await p.hasta(() => p.llamo('go.Catalog')); } },
//   ] }]);
//
// Cada caso empieza con la ventana recién abierta. «pendiente» marca un fallo ya apuntado:
// no hace fallar la pasada, y si un día pasa, lo dice.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archivos, copia, EXTENSIONES, lee } from '../extensiones.mjs';
import { INTERFACES } from '../herramientas.mjs';
import { espera, Navegador } from '../lib/navegador.mjs';
import { arrancar } from '../lib/puente.mjs';
import { servir } from '../lib/servidor.mjs';
import { MOVILES } from '../moviles.mjs';

export { espera };
const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PAGINA = readFileSync(join(RAIZ, 'qa', 'lib', 'pagina.js'), 'utf8');

export function cierto(v, que) { if (!v) throw new Error(que); }
export function igual(a, b, que = 'valor') { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${que}: sale ${JSON.stringify(a)} y tenía que salir ${JSON.stringify(b)}`); }

// ---------- de dónde sale cada pantalla ----------
/** La ventana de una herramienta (con su Go de verdad en TurboSEND y TurboCUT; las demás, con su muestra).
 *  url: lo que se añade («?mal», «#reduce»); preparar(p): lo que se hace antes de cada caso;
 *  modo: 'largo' | 'vacio' | 'fallos' | 'lento'; guardado: localStorage de partida. */
export const ventana = (id, o = {}) => ({ tipo: 'ventana', id, ...o });
/** La ventanita u opciones de una extensión: turbodl-ventanita, turbodl-gestor, turboblock-ventanita, turboblock-opciones, turbovault-ventanita. */
export const extension = (id, o = {}) => ({ tipo: 'extension', id, ...o });
/** Lo que se abre en el móvil o en otro PC: turbosend-web, turbomenu-movil. */
export const movil = (id, o = {}) => ({ tipo: 'movil', id, ...o });

async function abreFuente(f) {
  if (f.tipo === 'ventana') {
    const h = INTERFACES.find((x) => x.id === f.id);
    if (!h) throw new Error(`No hay ninguna ventana «${f.id}»`);
    const srv = h.puente ? await arrancar(h.id, h.carpeta) : await servir(join(RAIZ, h.carpeta));
    const nav = await new Navegador().abrir();
    return { h, nav, url: srv.url, srv, aislada: true, cerrar: async () => { await nav.cerrar(); await srv.cerrar(); } };
  }
  if (f.tipo === 'movil') {
    const h = MOVILES.find((x) => x.id === f.id), srv = await h.abre(), nav = await new Navegador({ camara: h.camara }).abrir();
    return { h, nav, url: srv.url, srv, aislada: true, cerrar: async () => { await nav.cerrar(); await srv.cerrar(); } };
  }
  const h = EXTENSIONES.find((x) => x.id === f.id), nav = await new Navegador({ extensiones: true }).abrir();
  if (!h.falso) { const srv = await servir(join(RAIZ, h.de)); return { h, nav, url: srv.url, srv, aislada: true, cerrar: async () => { await nav.cerrar(); await srv.cerrar(); } }; }
  const s = await archivos(), dir = copia(h.de, h.falso);
  writeFileSync(join(dir, 'qa-falso.js'), `globalThis.__qaServidor = 'http://127.0.0.1:${s.address().port}/';\n` + lee(h.falso));
  const url = `chrome-extension://${(await nav.pide('Extensions.loadUnpacked', { path: dir })).id}/`;
  await espera(1200);
  return { h, nav, url, aislada: false, uno: true, cerrar: async () => { await nav.cerrar(); s.close(); s.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); } };
}

// ---------- lo que se puede hacer en la pantalla ----------
// Un selector es CSS, o CSS con «:texto(…)» al final: «button:texto(Guardar)» (sin mirar mayúsculas).
const BUSCA = `window.__busca = (s, n = 0) => {
  const m = /^(.*?):texto\\((.*)\\)$/s.exec(s);
  const ver = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden'; };
  const limpia = (t) => (t || '').replace(/\\s+/g, ' ').trim().toLowerCase();
  let l = [...document.querySelectorAll(m ? m[1] || '*' : s)];
  if (m) { const q = limpia(m[2]); l = l.filter((e) => limpia(e.innerText || e.title || e.value).includes(q)); l = l.filter((e) => !l.some((x) => x !== e && e.contains(x))); }
  return l.filter(ver)[n];
};`;

export class Mano {
  constructor(p) { this.p = p; this.n0 = 0; }
  js(e, ms) { return this.p.js(typeof e === 'function' ? `(${e})()` : e, ms); }
  async punto(sel, n = 0) {
    const r = await this.js(`(async () => {
      ${BUSCA}
      const e = __busca(${JSON.stringify(sel)}, ${n});
      if (!e) return { mal: 'no está o no se ve' };
      e.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const b = e.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2, d = document.elementFromPoint(x, y);
      if (e.disabled) return { mal: 'está desactivado' };
      if (!d || !(e.contains(d) || d.contains(e) || (e.id && d.closest('label')?.htmlFor === e.id) || d.closest('label')?.contains(e))) return { mal: 'lo tapa ' + (d ? d.tagName.toLowerCase() + (d.id ? '#' + d.id : '') + (typeof d.className === 'string' && d.className ? '.' + d.className.trim().split(/\\s+/).join('.') : '') : 'algo') };
      return { x, y, w: b.width, h: b.height };
    })()`);
    if (r.mal) throw new Error(`«${sel}» ${r.mal}`);
    return r;
  }
  /** Clic de verdad en el centro. Falla si no se ve, está desactivado o hay algo encima. */
  async pulsa(sel, { n = 0, boton = 'left', veces = 1, espera: ms = 60 } = {}) { const c = await this.punto(sel, n); await this.p.clic(c.x, c.y, { boton, veces }); await espera(ms); }
  doble(sel, o) { return this.pulsa(sel, { ...o, veces: 2 }); }
  derecho(sel, o) { return this.pulsa(sel, { ...o, boton: 'right' }); }
  async encima(sel, n = 0) { const c = await this.punto(sel, n); await this.p.mover(c.x, c.y); await espera(60); }
  /** Borra lo que haya y escribe, como con el teclado. */
  async escribe(sel, texto) {
    await this.pulsa(sel, { veces: 3 });
    await this.js(`document.activeElement.select?.()`);
    if (texto) await this.p.escribir(texto); else await this.tecla('Delete', { vk: 46 });
    await espera(40);
  }
  /** 'Enter', 'Escape', 'Delete', 'F5', flechas… mods: 1 Alt, 2 Ctrl, 4 Win, 8 Mayús (se suman). */
  async tecla(k, o = {}) {
    const vk = { Enter: 13, Escape: 27, Delete: 46, Backspace: 8, Tab: 9, ' ': 32, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, PageUp: 33, PageDown: 34 }[k] || (/^F\d+$/.test(k) ? 111 + +k.slice(1) : k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0);
    const code = k.length === 1 ? (/[a-z]/i.test(k) ? 'Key' + k.toUpperCase() : /\d/.test(k) ? 'Digit' + k : k === ' ' ? 'Space' : k) : k;
    await this.p.tecla(k, { vk, code, texto: k === 'Enter' ? '\r' : k.length === 1 && !(o.mods & 6) ? k : '', ...o });
    await espera(60);
  }
  async elige(sel, valor) { await this.js(`(() => { ${BUSCA} const e = __busca(${JSON.stringify(sel)}); if (!e) throw new Error('no está ${sel.replace(/['\\]/g, '')}'); e.value = ${JSON.stringify(valor)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`); await espera(40); }
  /** Arrastra con el ratón de «de» a «a» (selectores o {x, y}). Vale para lo draggable y para lo que se mueve a mano. */
  async arrastra(de, a, { pasos = 12, dx = 0, dy = 0, suelta = true } = {}) {
    const A = de.x === undefined ? await this.punto(de) : de, B = a.x === undefined ? await this.punto(a) : a;
    const bx = B.x + dx, by = B.y + dy, s = this.p;
    let datos;
    const oye = (m) => { if (m.sessionId === s.s && m.method === 'Input.dragIntercepted') datos = m.params.data; };
    s.nav.oyentes.add(oye);
    await s.pide('Input.setInterceptDrags', { enabled: true });
    try {
      const raton = (type, x, y) => s.pide('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
      const dnd = (type, x, y) => s.pide('Input.dispatchDragEvent', { type, x, y, data: datos });
      await s.mover(A.x, A.y); await raton('mousePressed', A.x, A.y);
      let dentro = false;
      for (let i = 1; i <= pasos; i++) {
        const x = A.x + (bx - A.x) * i / pasos, y = A.y + (by - A.y) * i / pasos;
        if (!datos) { await raton('mouseMoved', x, y); await espera(15); }
        if (datos) { if (!dentro) { await dnd('dragEnter', x, y); dentro = true; } await dnd('dragOver', x, y); await espera(15); }
      }
      if (suelta) { if (datos) await dnd('drop', bx, by); await raton('mouseReleased', bx, by); }
    } finally { s.nav.oyentes.delete(oye); await s.pide('Input.setInterceptDrags', { enabled: false }); }
    await espera(120);
    return datos ? 'draggable' : 'ratón';
  }
  /** Suelta archivos del disco encima de algo, como desde el Explorador. */
  async sueltaArchivos(sel, rutas) {
    const c = await this.punto(sel), data = { items: [], files: rutas.map((r) => resolve(r)), dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) { await this.p.pide('Input.dispatchDragEvent', { type, x: c.x, y: c.y, data }); await espera(30); }
    await espera(120);
  }
  async rueda(sel, dy) { const c = await this.punto(sel); await this.p.pide('Input.dispatchMouseEvent', { type: 'mouseWheel', x: c.x, y: c.y, deltaX: 0, deltaY: dy }); await espera(120); }

  // --- mirar ---
  hay(sel, n = 0) { return this.js(`(() => { ${BUSCA} return !!__busca(${JSON.stringify(sel)}, ${n}); })()`); }
  cuantos(sel) { return this.js(`(() => { ${BUSCA} let i = 0; while (__busca(${JSON.stringify(sel)}, i)) i++; return i; })()`); }
  texto(sel = 'body', n = 0) { return this.js(`(() => { ${BUSCA} return (__busca(${JSON.stringify(sel)}, ${n})?.innerText ?? '').replace(/\\s+/g, ' ').trim(); })()`); }
  valor(sel) { return this.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e?.type === 'checkbox' ? e.checked : e?.value; })()`); }
  atributo(sel, a) { return this.js(`document.querySelector(${JSON.stringify(sel)})?.getAttribute(${JSON.stringify(a)})`); }
  /** Lo que se ha llamado (go.Metodo, ventana.X, portapapeles.escribir, window.open …) desde olvida() o desde que empezó el caso. */
  llamadas() { return this.js(`window.__qa.llamadas.slice(${this.n0})`); }
  async olvida() { this.n0 = await this.js('window.__qa.llamadas.length'); }
  async llamo(que) { return (await this.llamadas()).some((x) => x === que || x.startsWith(que + ' ')); }
  /** Espera a que se cumpla (función de aquí o expresión de la página). */
  async hasta(f, que = 'no llega a pasar', ms = 4000) {
    for (const t = Date.now(); Date.now() - t < ms; await espera(40)) if (await (typeof f === 'string' ? this.js(f) : f())) return;
    throw new Error(que + (typeof f === 'string' ? ` (${f})` : ''));
  }
  sacaErrores() { return this.p.sacaErrores(); }
}

// ---------- pasarlas ----------
export async function correr(id, grupos, { obreros = 2 } = {}) {
  obreros = +process.argv.find((a) => a.startsWith('--obreros='))?.slice(10) || obreros;
  const solo = process.argv.find((a) => a.startsWith('--solo='))?.slice(7).toLowerCase();
  const [parte, partes] = (process.argv.find((a) => a.startsWith('--parte='))?.slice(8) || '1/1').split('/').map(Number);
  const sal = join(RAIZ, 'qa', 'informe', 'botones-' + id + (partes > 1 ? '-' + parte : '')), res = [];
  rmSync(sal, { recursive: true, force: true }); mkdirSync(sal, { recursive: true });
  const t0 = Date.now();
  let nCaso = 0;
  for (const g of grupos) {
    const casos = g.casos.filter((c) => !solo || `${c.donde} ${c.boton} ${c.debe}`.toLowerCase().includes(solo)).filter(() => nCaso++ % partes === parte - 1);
    if (!casos.length) continue;
    let f;
    try { f = await abreFuente(g.en); } catch (e) { for (const c of casos) res.push({ donde: c.donde, boton: c.boton, debe: c.debe, ok: false, error: 'No se abre: ' + e.message, pendiente: c.pendiente }); continue; }
    const tam = g.en.tam || f.h.normal, cola = [...casos];
    const obrero = async () => {
      for (let c; (c = cola.shift());) {
        const t1 = Date.now(), r = { donde: c.donde, boton: c.boton, debe: c.debe, ok: true, ...(c.pendiente ? { pendiente: c.pendiente } : {}) };
        const en = { ...g.en, ...(c.en || {}) }, modo = en.modo || '';
        let p;
        try {
          const antes = typeof f.h.antes === 'string' ? f.h.antes : '';
          const guardado = en.guardado ? `try { if (!sessionStorage.__qa1) { sessionStorage.__qa1 = 1; for (const [k, v] of Object.entries(${JSON.stringify(en.guardado)})) localStorage.setItem(k, v); } } catch {}` : '';
          p = await f.nav.pagina({ aislada: f.aislada, ancho: tam[0], alto: tam[1], inicio: `window.__qaModo=${JSON.stringify(modo)};${PAGINA}\n${antes}\n${guardado}` });
          const m = new Mano(p);
          m.fuente = f;
          await p.ir(f.url + (en.url ?? f.h.inicios?.[0]?.url ?? ''));
          if (f.h.css) await p.js(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(f.h.css)}; document.head.append(s); })()`);
          await espera(en.reposo ?? 350);
          if (en.siembra !== false && f.uno) await f.h.inicios[0].preparar?.(p);
          if (en.preparar) await en.preparar(m, p);
          await m.olvida(); p.sacaErrores();
          await Promise.race([c.prueba(m, p), espera(c.plazo || 25_000).then(() => { throw new Error('Se queda parada'); })]);
          const e = p.sacaErrores().filter((x) => !(c.errores || /$^/).test(x.texto) && !(f.h.ignorarErrores || []).some((y) => y.test(x.texto + x.donde)));
          if (e.length) throw new Error('Error en la página: ' + e[0].texto.split('\n')[0]);
        } catch (e) {
          r.ok = false; r.error = String(e.message || e).slice(0, 500);
          if (p) try { r.foto = `${res.length}-${c.boton.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}.webp`; writeFileSync(join(sal, r.foto), await p.foto()); } catch { delete r.foto; }
        }
        r.ms = Date.now() - t1;
        res.push(r);
        await p?.cerrar().catch(() => {});
      }
    };
    await Promise.all(Array.from({ length: f.uno ? 1 : obreros }, obrero));
    await f.cerrar();
  }
  const mal = res.filter((r) => !r.ok && !r.pendiente), pend = res.filter((r) => !r.ok && r.pendiente), ya = res.filter((r) => r.ok && r.pendiente);
  writeFileSync(join(sal, 'resultado.json'), JSON.stringify(res, null, 1));
  for (const r of mal) console.log(`  MAL  ${r.donde} › ${r.boton}: ${r.debe}\n       ${r.error}`);
  for (const r of pend) console.log(`  pendiente  ${r.donde} › ${r.boton}: ${r.pendiente}`);
  for (const r of ya) console.log(`  YA PASA (quitar «pendiente»)  ${r.donde} › ${r.boton}`);
  console.log(`${id}: ${res.length} pruebas · ${res.length - mal.length - pend.length} bien, ${mal.length} mal, ${pend.length} pendientes · ${Math.round((Date.now() - t0) / 1000)} s`);
  process.exitCode = mal.length ? 1 : 0;
}
