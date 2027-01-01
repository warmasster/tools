// Guion que el QA mete en la página antes que los suyos. Hace tres cosas:
//   1. Aísla: portapapeles, ventanas nuevas y window.runtime son de mentira.
//   2. Apunta lo que pasa (llamadas a Go, cambios en pantalla) para saber si un botón hace algo.
//   3. Revisa la pantalla: __qa.revisar() devuelve lo que está tapado, cortado, fuera…
(() => {
  'use strict';
  if (window.__qa) return;
  const Q = window.__qa = { n: 0, llamadas: [], cambios: 0, modo: window.__qaModo || '' };
  const anota = (que, det) => { Q.n++; Q.llamadas.push(det ? `${que} ${det}` : que); if (Q.llamadas.length > 400) Q.llamadas.splice(0, 200); };
  Q.anota = anota;

  // ---------- 1. aislar ----------
  let porta = '';
  const clip = {
    writeText: async (t) => { porta = String(t); anota('portapapeles.escribir'); },
    readText: async () => { anota('portapapeles.leer'); return porta; },
    write: async () => anota('portapapeles.escribir'), read: async () => [],
  };
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clip }); } catch { }
  const exec = document.execCommand;
  document.execCommand = function (c, ...a) { if (/^(copy|cut|paste)$/i.test(c)) { anota('portapapeles.' + c); return true; } return exec.call(this, c, ...a); };
  window.open = (u) => { anota('window.open', String(u).slice(0, 80)); return null; };
  window.print = () => anota('window.print');
  const clicReal = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () { if (this.type === 'file') anota('elegir archivo'); else clicReal.call(this); };
  // Lo mismo si se llega pulsando su etiqueta: la ventana de Windows no se abre nunca.
  addEventListener('click', (e) => { if (e.target.tagName === 'INPUT' && e.target.type === 'file') { e.preventDefault(); anota('elegir archivo'); } }, true);

  // Convierte las respuestas para probar casos difíciles: textos largos, listas vacías o todo fallando.
  const LARGO = ' con un nombre larguísimo que no cabe de ninguna manera en su sitio y sigue y sigue';
  const claveTexto = /^(name|title|alias|persona|notes?|game|label|text|path|root|summary|author|from|username|model|desc|description|message|url|host|pc|serial|vendor)$/i;
  function transforma(v, prof = 0) {
    if (prof > 8 || v == null) return v;
    if (Array.isArray(v)) return Q.modo === 'nulos' ? null : Q.modo === 'vacio' ? [] : v.map((x) => transforma(x, prof + 1));
    if (typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v)) {
        const x = v[k];
        o[k] = Q.modo === 'largo' && typeof x === 'string' && x && claveTexto.test(k) && !/^(https?|data|blob):/.test(x) ? x + LARGO : transforma(x, prof + 1);
      }
      return o;
    }
    return v;
  }
  // Modo «lento»: los datos tardan, para ver qué pasa si se pulsa algo antes de que lleguen.
  const LENTO = 3500, tarde = (f) => new Promise((r) => setTimeout(r, Math.max(0, LENTO - performance.now()))).then(f);
  Q.cargado = () => tarde(() => new Promise((r) => setTimeout(r, 400)));
  const NOFALLA = /^(Init|GetInfo|GetSettings|Settings|State|GetState|Status|Version|Info)$/;
  Q.envolver = (api) => new Proxy(api, {
    get(t, k) {
      const f = t[k];
      if (typeof f !== 'function') return f;
      return (...a) => {
        anota('go.' + String(k));
        if (Q.fallar && !NOFALLA.test(String(k))) return Promise.reject(`Error de prueba en ${String(k)}: el disco está lleno`); // cada uno el suyo: dos iguales seguidos se avisan una vez
        if (Q.modo === 'lento' && performance.now() < LENTO) return tarde(() => f.apply(t, a));
        const r = f.apply(t, a);
        if (!/^(largo|vacio|nulos)$/.test(Q.modo)) return r;
        return r && r.then ? r.then((v) => transforma(v)) : transforma(r);
      };
    },
  });
  let go;
  if (!window.go) Object.defineProperty(window, 'go', {
    configurable: true, enumerable: true, get: () => go,
    set(v) { if (v && v.main && v.main.App) v = { ...v, main: { ...v.main, App: Q.envolver(v.main.App) } }; go = v; },
  });
  Q.envolverRuntime = (rt) => new Proxy(rt, { get(t, k) { const f = t[k]; return typeof f !== 'function' ? f : (...a) => { if (!/^EventsO/.test(String(k))) anota('ventana.' + String(k)); else if (Q.modo === 'lento' && typeof a[1] === 'function') { const g = a[1]; a[1] = (...x) => { if (performance.now() < LENTO) tarde(() => g(...x)); else g(...x); }; } return f.apply(t, a); }; } });

  let rtm;
  if (!window.runtime) Object.defineProperty(window, 'runtime', { configurable: true, enumerable: true, get: () => rtm, set(v) { rtm = v && !v.__qa ? Q.envolverRuntime(v) : v; } });

  // Páginas de las extensiones: preguntar al programa de fondo cuenta como hacer algo, y nada
  // abre pestañas ni descargas de verdad.
  const cr = window.chrome;
  if (cr?.runtime?.id) {
    const envia = cr.runtime.sendMessage.bind(cr.runtime);
    cr.runtime.sendMessage = (m, f) => {
      if (m?.qa) return envia(m);
      const que = m?.cmd || m?.type || '';
      anota('go.' + que);
      const falla = Q.fallar && !/^(popup:info|tabInfo|overview|detectNative|state)$/.test(que);
      const p = falla ? Promise.resolve({ ok: false, error: `Error de prueba en ${que}: el disco está lleno` }) : (Q.modo === 'lento' ? tarde(() => envia(m)) : envia(m)).then((r) => (/^(largo|vacio)$/.test(Q.modo) ? transforma(r) : r));
      if (typeof f !== 'function') return p;
      p.then(f);
    };
    const calla = (o, k, r) => { if (o?.[k]) o[k] = async () => { anota('chrome.' + k); return r; }; };
    for (const k of ['create', 'update', 'remove', 'reload', 'goBack']) calla(cr.tabs, k, { id: 1 });
    for (const k of ['open', 'show', 'showDefaultFolder', 'download']) calla(cr.downloads, k, 1);
    calla(cr.windows, 'create', { id: 1 }); calla(cr.runtime, 'openOptionsPage'); calla(cr.runtime, 'reload');
    if (cr.tabs) cr.tabs.query = async () => [{ id: 1, url: 'https://www.periodico.example/', active: true }];
    window.close = () => anota('window.close');
  }

  // ---------- 2. apuntar cambios ----------
  // En reposo se apunta qué cambia solo (relojes, medidores); luego, tras un clic, eso no cuenta.
  const ruido = new Set();
  Q.fase = 'carga'; Q.efecto = 0;
  const cuenta = (ms) => {
    for (const m of ms) {
      const e = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      Q.cambios++;
      if (!e || Q.fase === 'carga') continue;
      const f = Q.familia(e);
      if (Q.fase === 'reposo') ruido.add(f); else if (!ruido.has(f)) Q.efecto++;
    }
  };
  Q.reposo = async (ms) => { Q.fase = 'reposo'; await new Promise((r) => setTimeout(r, ms)); Q.fase = 'clic'; };
  const arranca = () => new MutationObserver(cuenta).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  if (window.__qaCSS) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = window.__qaCSS; document.head.append(s); });
  if (document.documentElement) arranca(); else document.addEventListener('readystatechange', arranca, { once: true });
  for (const ev of ['input', 'change', 'toggle']) addEventListener(ev, () => { Q.cambios++; Q.efecto++; }, true);
  /** Lo que hay escrito y marcado en los campos: cambiarlo desde el código no toca el DOM. */
  Q.valores = () => [...document.querySelectorAll('input,select,textarea')].map((e) => (/checkbox|radio/.test(e.type) ? e.checked : e.value)).join('\u0001');
  addEventListener('click', (e) => { Q.ultimo = e.composedPath()[0]; }, true);
  addEventListener('contextmenu', (e) => { Q.menu = e.defaultPrevented; }, false);

  // ---------- 3. revisar ----------
  const SEL = 'a[href],button,input:not([type=hidden]),select,textarea,summary,label,[role=button],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[role=option],[role=radio],[contenteditable=""],[contenteditable=true],[onclick]';
  const cs = (e) => getComputedStyle(e);
  const vacio = (r) => r.width < 1 || r.height < 1;
  function opacidad(e) { let o = 1; for (; e && e.nodeType === 1; e = e.parentElement) o *= +cs(e).opacity; return o; }
  function visible(e) {
    const r = e.getBoundingClientRect();
    if (vacio(r)) return false;
    if (e.checkVisibility && !e.checkVisibility({ visibilityProperty: true })) return false;
    return opacidad(e) > 0.05;
  }
  function apagado(e) {
    if (e.closest('[disabled],[aria-disabled=true],[inert]') || e.closest('label')?.control?.disabled) return true;
    for (let p = e; p && p.nodeType === 1; p = p.parentElement) { const v = cs(p).pointerEvents; if (v === 'none') return true; if (p === e && v !== 'auto') return v === 'none'; }
    return false;
  }
  const texto = (e) => (e.getAttribute('aria-label') || e.innerText || e.value || e.title || e.placeholder || '').replace(/\s+/g, ' ').trim();
  const clases = (e) => [...e.classList].filter((c) => !/^(on|active|sel|open|focus|hover|some|show|current|activo|selected|out|in)$/.test(c)).join('.');
  /** Nombre corto y legible de un elemento para el informe. */
  function nombre(e) {
    const t = texto(e).slice(0, 40);
    return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (clases(e) ? '.' + clases(e) : '') + (t ? ` «${t}»` : '');
  }
  /** Tipo de elemento: igual para todas las filas de una lista. */
  function familia(e) {
    const p = [];
    for (let x = e, i = 0; x && x !== document.body && i < 5; x = x.parentElement, i++) {
      if (x.id) { p.unshift('#' + x.id.replace(/\d+/g, 'N')); break; }
      p.unshift(x.tagName.toLowerCase() + (clases(x) ? '.' + clases(x) : ''));
    }
    return p.join('>');
  }
  function ruta(e) {
    const p = [];
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) {
      if (x.id && document.querySelectorAll('#' + CSS.escape(x.id)).length === 1) { p.unshift('#' + CSS.escape(x.id)); break; }
      let i = 1;
      for (let s = x; (s = s.previousElementSibling);) i++;
      p.unshift(`${x.tagName.toLowerCase()}:nth-child(${i})`);
    }
    return p.join('>');
  }
  Q.ruta = ruta; Q.familia = familia; Q.nombre = nombre; Q.visible = visible;

  function interactivos() {
    const out = new Set();
    for (const e of document.querySelectorAll(SEL)) {
      if (e.tagName === 'LABEL' && !(e.control || e.querySelector('input,select,textarea'))) continue;
      out.add(e);
    }
    // Filas y tarjetas que se pulsan sin ser botones: las delata el cursor de mano.
    for (const e of document.body.querySelectorAll('*')) {
      if (out.has(e) || e.closest('svg') && e.tagName !== 'svg') continue;
      if (cs(e).cursor === 'pointer' && (!e.parentElement || cs(e.parentElement).cursor !== 'pointer')) out.add(e);
    }
    // Un control dentro de su etiqueta es la misma cosa.
    for (const e of [...out]) if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) {
      const l = e.closest('label');
      if (l && (opacidad(e) < 0.05 || vacio(e.getBoundingClientRect()) || /checkbox|radio/.test(e.type))) out.delete(e);
      else if (l) out.delete(l);
    }
    return [...out];
  }

  const recorta = (a, b) => ({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });
  const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
  const contenedorFijo = (e) => { const c = cs(e); return c.transform !== 'none' || c.filter !== 'none' || (c.backdropFilter && c.backdropFilter !== 'none') || /paint|layout|strict|content/.test(c.contain); };
  /** Padres que de verdad recortan a e (según su posición). */
  function recortadores(e) {
    const out = [];
    let pos = cs(e).position;
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const c = cs(p);
      if (pos === 'fixed' && !contenedorFijo(p)) continue;
      if (pos === 'absolute' && c.position === 'static' && !contenedorFijo(p)) continue;
      if (c.overflowX !== 'visible' || c.overflowY !== 'visible') out.push(p);
      pos = c.position;
    }
    return out;
  }
  /** Lleva e a la vista moviendo solo lo que una persona puede mover (barras de desplazamiento). */
  function acercar(e) {
    for (const p of recortadores(e)) {
      const c = cs(p), r = e.getBoundingClientRect(), b = p.getBoundingClientRect();
      if (/auto|scroll/.test(c.overflowY) && p.scrollHeight > p.clientHeight + 1 && (r.top < b.top + 2 || r.bottom > b.bottom - 2)) p.scrollTop += r.top - b.top - Math.max(0, (p.clientHeight - r.height) / 2);
      if (/auto|scroll/.test(c.overflowX) && p.scrollWidth > p.clientWidth + 1 && (r.left < b.left + 2 || r.right > b.right - 2)) p.scrollLeft += r.left - b.left - Math.max(0, (p.clientWidth - r.width) / 2);
    }
    const d = document.scrollingElement, r = e.getBoundingClientRect();
    if (d.scrollHeight > d.clientHeight + 1 && !/hidden|clip/.test(cs(document.body).overflowY + cs(d).overflowY) && (r.top < 0 || r.bottom > innerHeight)) d.scrollTop += r.top - innerHeight / 2;
  }
  Q.acercar = acercar;
  function zonaVisible(e) {
    const r = e.getBoundingClientRect();
    let z = recorta(r, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    for (const p of recortadores(e)) z = recorta(z, p.getBoundingClientRect());
    return { r, z, parte: area(z) / Math.max(1, r.width * r.height) };
  }
  const mio = (e, h) => !!h && (e === h || e.contains(h) || (h.tagName === 'LABEL' && h.control === e) || (e.tagName === 'LABEL' && e.control === h) || (h.closest('label') && h.closest('label').control === e));

  /** Capa flotante (menú, ventana, velo) a la que pertenece h y que no contiene a e. */
  function capa(h, e) {
    for (let p = h; p && p !== document.body; p = p.parentElement) {
      if (p.contains(e)) return null;
      const c = cs(p);
      if (/fixed|absolute|sticky/.test(c.position)) {
        let sube = p; // la más externa de esa pila
        for (let q = p.parentElement; q && q !== document.body && !q.contains(e); q = q.parentElement) if (/fixed|absolute/.test(cs(q).position)) sube = q;
        return sube;
      }
    }
    return null;
  }
  const cubreTodo = (c) => { const r = c.getBoundingClientRect(); return r.width >= innerWidth * 0.8 && r.height >= innerHeight * 0.75; };

  // Chrome no pinta lo que queda lejos en una lista (content-visibility) y, hasta el fotograma
  // siguiente a acercarlo, dice que está vacío y que un clic no le llega: hay que esperarlo.
  const sinPintar = (e) => !!e.checkVisibility && [e, e.firstElementChild].some((x) => x && !x.checkVisibility({ contentVisibilityAuto: true }) && x.checkVisibility());
  const fotograma = () => Promise.race([new Promise((r) => requestAnimationFrame(() => setTimeout(r))), new Promise((r) => setTimeout(r, 400))]);
  async function pintado(e) {
    for (const fin = performance.now() + 8000; sinPintar(e);) {
      if (performance.now() > fin) throw new Error('Chrome lleva 8 s sin pintar la ventana');
      await fotograma();
    }
  }

  /** Cómo le llega un clic a e: 'bien', 'velado' (hay algo abierto encima a propósito) o tapado. */
  function alcance(e, base) {
    const { z, parte } = zonaVisible(e);
    if (parte < 0.02) return { estado: 'fuera', parte };
    const w = z.right - z.left, h = z.bottom - z.top;
    let pts = [[.5, .5], [.2, .5], [.8, .5], [.5, .25], [.5, .75]].map(([a, b]) => [z.left + w * a, z.top + h * b]);
    // Un enlace que ocupa varios renglones: se mide en sus renglones, no en el hueco que dejan.
    const ren = cs(e).display === 'inline' ? [...e.getClientRects()].map((r) => recorta(r, z)).filter((r) => area(r) > 20) : [];
    if (ren.length > 1) pts = ren.map((r) => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]);
    let mal = 0, centro = null, por = null;
    pts.forEach(([x, y], i) => {
      const t = document.elementFromPoint(x, y);
      if (mio(e, t)) return;
      if (t && e.contains(t.parentElement)) return;
      // Un botón dentro de otra zona pulsable no la tapa: es parte de ella.
      if (!i) centro = t;
      mal++; por = por || t;
    });
    if (!mal) return { estado: 'bien', parte, x: pts[0][0], y: pts[0][1] };
    const c = por && capa(por, e);
    if (c && (cubreTodo(c) || (base && !base.has(c)))) return { estado: 'velado', parte };
    return { estado: centro || mal > 2 ? 'tapado' : 'rozado', parte, por: por ? nombre(por) : '(nada)', x: pts[0][0], y: pts[0][1] };
  }
  Q.alcance = alcance;

  // ----- colores -----
  const rgba = (s) => { // también «color(srgb .9 .7 .2 / .85)», que es como queda un color-mix()
    const m = /rgba?\(([^)]+)\)|color\(srgb ([^)]+)\)/.exec(s); if (!m) return null;
    const v = (m[1] || m[2]).split(/[\s,/]+/).map(parseFloat), k = m[1] ? 1 : 255;
    return [v[0] * k, v[1] * k, v[2] * k, v[3] === undefined || isNaN(v[3]) ? 1 : v[3]];
  };
  const mezcla = (a, b) => { const k = a[3]; return [a[0] * k + b[0] * (1 - k), a[1] * k + b[1] * (1 - k), a[2] * k + b[2] * (1 - k), 1]; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  function fondo(e) {
    const capas = [];
    for (let p = e; p; p = p.parentElement) {
      const c = cs(p);
      if (c.backgroundImage !== 'none') {
        const cols = (c.backgroundImage.match(/rgba?\([^)]+\)|color\(srgb [^)]+\)/g) || []).map(rgba).filter(Boolean);
        if (!cols.length || /url\(/.test(c.backgroundImage)) return null;
        // degradado: el tono medio (para no quejarse de más)
        const m = cols.reduce((a, x) => [a[0] + x[0], a[1] + x[1], a[2] + x[2], a[3] + x[3]], [0, 0, 0, 0]).map((v) => v / cols.length);
        capas.push(m); if (m[3] > .95) break;
      }
      const b = rgba(c.backgroundColor);
      if (b && b[3] > 0) { capas.push(b); if (b[3] > .99) break; }
    }
    let base = [12, 14, 22, 1];
    for (const c of capas.reverse()) base = mezcla(c, base);
    return base;
  }

  const fondoPropio = (c) => { const b = rgba(cs(c).backgroundColor); return Math.max(b ? b[3] : 0, cs(c).backgroundImage !== 'none' ? 1 : 0); };
  const opaco = (c) => fondoPropio(c) > .6;
  function tapaTexto(t, e) {
    let o = 0;
    for (let p = t; p && !p.contains(e); p = p.parentElement) { o = Math.max(o, fondoPropio(p)); if (/^(IMG|VIDEO|CANVAS)$/.test(p.tagName)) o = 1; const c = cs(p); if (/fixed|absolute/.test(c.position) && cubreTodo(p)) return true; }
    return o > .6;
  }

  function hojasTexto() {
    const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      const e = n.parentElement;
      if (!n.data.trim() || !e || /^(SCRIPT|STYLE|TITLE|NOSCRIPT|OPTION|TEXTAREA)$/.test(e.tagName) || !visible(e)) continue;
      const g = document.createRange(); g.selectNodeContents(n);
      const r = g.getBoundingClientRect();
      if (!vacio(r)) out.push({ n, e, r, lineas: [...g.getClientRects()] });
    }
    return out;
  }

  /** Revisa la pantalla tal como está. base: capas que ya estaban (no son menús recién abiertos). */
  Q.revisar = async (opt = {}) => {
    const fallos = [], pon = (tipo, nivel, e, detalle) => fallos.push({ tipo, nivel, familia: familia(e), nombre: nombre(e), ruta: ruta(e), detalle });
    const guarda = [...document.querySelectorAll('*')].filter((e) => e.scrollTop || e.scrollLeft).map((e) => [e, e.scrollLeft, e.scrollTop]);
    const activos = [];
    for (const e of interactivos()) {
      if (!visible(e)) continue;
      const off = apagado(e);
      acercar(e);
      if (sinPintar(e) && zonaVisible(e).parte > .02) { await pintado(e); acercar(e); }
      const a = alcance(e, Q.base);
      if (a.estado === 'velado') continue;
      if (off) { continue; }
      const r = e.getBoundingClientRect();
      if (a.estado === 'fuera') { pon('fuera', 'grave', e, 'No se puede llegar a él: está fuera de la ventana o de su zona'); continue; }
      if (a.parte < .55) pon('cortado', 'grave', e, `Solo se ve el ${Math.round(a.parte * 100)} %`);
      else if (a.parte < .93 && r.height < 200 && r.width < innerWidth * .9) pon('cortado', 'medio', e, `Se ve el ${Math.round(a.parte * 100)} %`);
      if (a.estado === 'tapado') pon('tapado', 'grave', e, `Lo tapa ${a.por}`);
      else if (a.estado === 'rozado') pon('tapado', 'leve', e, `Lo tapa en parte ${a.por}`);
      activos.push(e);
      const ctl = e.tagName === 'LABEL' ? e.control || e.querySelector('input,select,textarea') : null; // el nombre puede llevarlo la casilla de dentro
      const nom = (e.getAttribute('aria-label') || e.title || ctl?.getAttribute('aria-label') || ctl?.title || e.innerText || e.placeholder || (e.labels && e.labels[0] && e.labels[0].innerText) || e.querySelector('img[alt]:not([alt=""])')?.alt || e.closest('[title]')?.title || '').trim();
      // Un campo o un interruptor pueden llevar su texto al lado, en la misma fila.
      let aLado = '';
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || e.matches('label,[role=switch],.toggle,.sw')) for (let p = e.parentElement, i = 0; p && i < 3 && !aLado; p = p.parentElement, i++) if (p.getBoundingClientRect().height < 160) aLado = (p.innerText || '').trim();
      if (!nom && !aLado) pon('sin-nombre', 'medio', e, 'No dice qué hace (ni texto, ni title, ni aria-label)');
      if ((r.width < 24 || r.height < 24) && !(e.tagName === 'A' && cs(e).display === 'inline') && !(e.tagName === 'INPUT' && e.type === 'range') && !(e.tagName === 'LABEL')) {
        // vale si no hay otro botón a menos de 24 px de su centro
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (r.width < 16 || r.height < 16) e.__peq = [cx, cy, r]; else e.__peq = [cx, cy, r];
      }
    }
    for (const e of activos) if (e.__peq) {
      const [cx, cy, r] = e.__peq; delete e.__peq;
      const junto = activos.some((o) => { if (o === e || o.contains(e) || e.contains(o)) return false; const q = o.getBoundingClientRect(); const dx = Math.max(q.left - cx, 0, cx - q.right), dy = Math.max(q.top - cy, 0, cy - q.bottom); return Math.hypot(dx, dy) < 12; });
      if (junto || Math.min(r.width, r.height) < 14) pon('pequeño', 'leve', e, `Mide ${Math.round(r.width)} × ${Math.round(r.height)}`);
    }
    for (const [e, x, y] of guarda) { e.scrollLeft = x; e.scrollTop = y; }
    for (const e of document.querySelectorAll('*')) if ((e.scrollTop || e.scrollLeft) && !guarda.some((g) => g[0] === e)) { e.scrollTop = 0; e.scrollLeft = 0; }

    // ----- textos -----
    await fotograma(); // al volver a su sitio la lista, lo de arriba se pinta otra vez
    const hojas = [];
    for (const h of hojasTexto()) {
      let z = recorta(h.r, { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
      for (const p of recortadores(h.e)) z = recorta(z, p.getBoundingClientRect());
      if (/hidden|clip/.test(cs(h.e).overflowX)) z = recorta(z, h.e.getBoundingClientRect());
      if (area(z) < 8) continue;
      if (sinPintar(h.e)) await pintado(h.e);
      const t = document.elementFromPoint((z.left + z.right) / 2, (z.top + z.bottom) / 2);
      // Lo que queda debajo de algo opaco (un menú, una ventana) no se ve: no cuenta.
      if (t && t !== h.e && !h.e.contains(t) && !t.contains(h.e) && tapaTexto(t, h.e)) continue;
      h.z = z; hojas.push(h);
    }
    const vistos = new Set();
    for (const { n, e, r } of hojas) {
      const t = n.data.trim();
      if (/\bundefined\b|\bNaN\b|\[object |^null$|\bnull\b(?! )/.test(t)) pon('texto-roto', 'grave', e, `Pone «${t.slice(0, 60)}»`);
      if (vistos.has(e)) continue; vistos.add(e);
      const c = cs(e);
      const corta = /hidden|clip/.test(c.overflowX), puntos = c.textOverflow === 'ellipsis', clamp = c.webkitLineClamp !== 'none' && c.webkitLineClamp !== '';
      const conTitle = () => { e.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); for (let p = e, i = 0; p && i < 4; p = p.parentElement, i++) if (p.title) return true; return false; };
      if (corta && !clamp && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && c.display !== 'inline') {
        if (!puntos) pon('texto-cortado', 'medio', e, `«${t.slice(0, 50)}» se corta sin puntos suspensivos`);
        else if (!conTitle()) pon('texto-sin-title', 'leve', e, `«${t.slice(0, 50)}» se corta y no se puede leer entero`);
      }
      if (clamp && e.scrollHeight > e.clientHeight + 3 && !conTitle()) pon('texto-sin-title', 'leve', e, `«${t.slice(0, 50)}» se corta y no se puede leer entero`);
      if (/hidden|clip/.test(c.overflowY) && !clamp && e.scrollHeight > e.clientHeight + 4 && c.display !== 'inline' && e.clientHeight > 0 && c.whiteSpace !== 'nowrap') pon('texto-cortado', 'medio', e, `«${t.slice(0, 50)}» se corta por abajo`);
      // sale de su botón, píldora o tarjeta
      const b = e.closest('button,.btn,.pill,.tag,.badge,.chip,a[class]');
      let suelto = false; // una etiqueta colocada adrede en el borde
      for (let p = e; p && p !== b; p = p.parentElement) if (cs(p).position === 'absolute') suelto = true;
      if (b && !suelto && !/hidden|clip/.test(cs(b).overflowX) && !corta) { const q = b.getBoundingClientRect(); if (r.right > q.right + 2 || r.left < q.left - 2 || r.bottom > q.bottom + 3 || r.top < q.top - 3) pon('texto-se-sale', 'medio', b, `«${t.slice(0, 50)}» se sale de su botón`); }
      // contraste
      if (!apagado(e) && opacidad(e) > .5 && c.webkitTextFillColor !== 'rgba(0, 0, 0, 0)' && !/text/.test(c.backgroundClip + c.webkitBackgroundClip)) {
        const f = rgba(c.color), g = fondo(e);
        if (f && g) {
          f[3] *= opacidad(e);
          const L1 = lum(mezcla(f, g)), L2 = lum(g), k = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
          const px = parseFloat(c.fontSize), grande = px >= 24 || (px >= 18.6 && +c.fontWeight >= 700);
          // Los botones de marca (blanco en negrita sobre el degradado) valen con 3.
          let marca = false;
          for (let p = e, i = 0; p && i < 3; p = p.parentElement, i++) if (/gradient/.test(cs(p).backgroundImage) && +c.fontWeight >= 600) marca = true;
          if ([...t].length <= 2 && e.closest('.av,.avatar,.brand')) marca = true; // la inicial de un avatar: el nombre está al lado
          if (k < (grande || marca ? 3 : 4.5)) pon('contraste', k < 3 ? 'medio' : 'leve', e, `Contraste ${k.toFixed(1)} en «${t.slice(0, 30)}»`);
        }
      }
    }
    // textos montados unos sobre otros
    const cajas = hojas.map(({ e, n, z, lineas }) => { const l = lineas.map((x) => recorta(x, z)).filter((x) => area(x) > 4); return { e, n, z, l, a: l.reduce((t, x) => t + area(x), 0) }; }).filter((c) => c.a > 20);
    cajas.sort((a, b) => a.z.top - b.z.top);
    for (let i = 0; i < cajas.length; i++) for (let j = i + 1; j < cajas.length && cajas[j].z.top < cajas[i].z.bottom; j++) {
      const A = cajas[i], B = cajas[j];
      if (A.e === B.e || A.e.contains(B.e) || B.e.contains(A.e)) continue;
      let s = 0; // línea a línea: un texto en dos renglones no ocupa todo su recuadro
      for (const x of A.l) for (const y of B.l) s += area(recorta(x, y));
      if (s > 30 && s > .25 * Math.min(A.a, B.a)) {
        const ca = capa(A.e, B.e), cb = capa(B.e, A.e);
        if ((ca && (opaco(ca) || tapaTexto(A.e, B.e))) || (cb && (opaco(cb) || tapaTexto(B.e, A.e)))) continue;
        pon('textos-montados', 'grave', B.e, `«${B.n.data.trim().slice(0, 30)}» encima de «${A.n.data.trim().slice(0, 30)}»`);
      }
    }

    // ----- página -----
    const d = document.scrollingElement;
    if (d.scrollWidth > innerWidth + 1) pon('desborde', 'grave', d, `La página es ${d.scrollWidth - innerWidth} px más ancha que la ventana`);
    if (opt.fija && d.scrollHeight > innerHeight + 1 && /hidden/.test(cs(document.body).overflowY + cs(d).overflowY)) pon('desborde', 'medio', d, `Hay ${d.scrollHeight - innerHeight} px por debajo de la ventana`);
    const ids = {};
    for (const e of document.querySelectorAll('[id]')) (ids[e.id] = ids[e.id] || []).push(e);
    for (const k in ids) if (ids[k].length > 1 && !ids[k][0].closest('svg')) pon('id-repetido', 'medio', ids[k][1], `Hay ${ids[k].length} con el id «${k}»`);
    for (const i of document.images) if (visible(i) && i.getAttribute('src') && i.complete && !i.naturalWidth && !/^https?:\/\/(?!127\.0\.0\.1)/.test(i.src)) pon('imagen-rota', 'medio', i, i.src.slice(0, 100));
    return fallos;
  };

  /** Lo que se puede pulsar ahora mismo, con su familia para no repetir filas iguales. */
  Q.pulsables = () => {
    const out = [];
    for (const e of interactivos()) {
      if (!visible(e) || apagado(e)) continue;
      const a0 = alcance(e, Q.base);
      if (a0.estado === 'velado') continue;
      out.push({ ruta: ruta(e), familia: familia(e), nombre: nombre(e), texto: texto(e).replace(/\d+/g, '#').slice(0, 40), tipo: e.tagName === 'INPUT' ? e.type : e.tagName.toLowerCase(), activo: /(^| )(on|active|sel|current|activo|selected)( |$)/.test(e.className) || e.getAttribute('aria-selected') === 'true' });
    }
    return out;
  };

  /** Resumen de qué hay en pantalla, para saber si un clic ha llevado a un sitio nuevo. */
  Q.firma = () => {
    const s = new Set();
    for (const e of interactivos()) if (visible(e)) { const a = alcance(e, null); if (a.estado !== 'velado') s.add(familia(e)); }
    for (const e of document.querySelectorAll('h1,h2,h3')) if (visible(e) && alcance(e, null).estado !== 'velado') s.add('h:' + texto(e).replace(/\d+/g, '#').slice(0, 40));
    return [...s].sort();
  };
  Q.fijarBase = () => { Q.base = new Set([...document.querySelectorAll('*')].filter((e) => /fixed|absolute|sticky/.test(cs(e).position) && visible(e))); };
  /** Quieto: sin cambios en pantalla ni animaciones cortas en marcha. */
  Q.quieto = async (ms = 1500) => {
    const fin = performance.now() + ms;
    let antes = -99, iguales = 0;
    while (performance.now() < fin && iguales < 3) {
      const anim = document.getAnimations().filter((a) => { const t = a.effect && a.effect.getComputedTiming(); return a.playState === 'running' && a.transitionProperty !== 'stroke-dashoffset' && t && isFinite(t.endTime) && t.endTime < 1200; }).length;
      iguales = Q.cambios - antes < 5 && !anim ? iguales + 1 : 0; // unos pocos cambios seguidos son relojes y medidores
      antes = Q.cambios;
      await new Promise((r) => setTimeout(r, 40));
    }
  };
})();
