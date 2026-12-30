// Recorre una interfaz como lo haría una persona muy pesada: pulsa todo lo que se puede
// pulsar, entra en cada sitio nuevo que aparece y lo revisa en varios tamaños de ventana.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { espera } from './navegador.mjs';

const GUION = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pagina.js'), 'utf8');
const parecido = (a, b) => { const B = new Set(b); let k = 0; for (const x of a) if (B.has(x)) k++; return k / Math.max(1, a.length + b.length - k); };

/** Una pestaña que sabe ir a una pantalla, pulsar y revisar. Hay varias a la vez. */
class Obrero {
  constructor(ex, modo = '', n = 0) {
    // Chrome solo abre 6 conexiones con cada dirección: cada pestaña usa la suya.
    this.url = ex.h.puente || ex.h.subdominios ? ex.h.url.replace('127.0.0.1', `p${n}.localhost`) : ex.h.url;
    this.ex = ex; this.nav = ex.navs[n % ex.navs.length]; this.h = ex.h; this.inf = ex.inf; this.modo = modo;
  }

  async nueva() {
    const [w, a] = this.h.normal;
    this.p = await this.nav.pagina({ inicio: `window.__qaModo=${JSON.stringify(this.modo)};window.__qaCSS=${JSON.stringify(this.h.css || '')};${this.h.antes || ''};${GUION}`, ancho: w, alto: a, aislada: !!this.h.aislada });
  }
  async otra() { await this.p.cerrar(); await this.nueva(); }

  /** ini: por dónde se empieza ({ nombre, url, preparar }). */
  async cargar(ini = {}) {
    this.tam = { min: this.h.min, normal: this.h.normal, grande: this.h.grande, ...ini.tam }; // hay ventanas que cambian de tamaño según para qué se abren
    await this.p.tam(...this.tam.normal);
    // El chat web limita las entradas por persona: aquí cada carga es una persona distinta.
    if (this.h.subdominios) { const b = () => Math.floor(Math.random() * 254) + 1; await this.p.pide('Network.setExtraHTTPHeaders', { headers: { 'Cf-Connecting-Ip': `10.${b()}.${b()}.${b()}` } }); }
    if (ini.url?.includes('#')) await this.p.ir('about:blank'); // solo cambiaría la almohadilla y no recargaría
    // Siempre se empieza sin nada guardado (o con lo que diga guardado): si no, qué vistas se
    // miran dependería de lo que pulsó antes otra ventana.
    let pone;
    if (this.h.aislada) pone = (await this.p.pide('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.clear(); for (const [k, v] of ${JSON.stringify(Object.entries(ini.guardado || {}))}) localStorage.setItem(k, v); } catch { }` })).identifier;
    await this.p.ir(this.url + (ini.url || ''));
    if (pone) await this.p.pide('Page.removeScriptToEvaluateOnNewDocument', { identifier: pone });
    await this.p.js('__qa.quieto(2500)');
    this.enQue = `abrir «${ini.nombre || 'Al abrir'}»`;
    if (ini.preparar) { await ini.preparar(this.p, this.modo); await this.p.js('__qa.quieto()'); }
    await this.p.js('__qa.fijarBase()');
  }

  errores(donde) {
    for (const e of this.p.sacaErrores()) {
      e.texto = e.texto.replace(/https?:\/\/[\w.]+:\d+\//g, ''); // el mismo fallo en otra pestaña es el mismo fallo
      if ((this.h.ignorarErrores || []).some((r) => r.test(e.texto + ' ' + e.donde))) continue;
      this.inf.fallo({ herramienta: this.h.id, pantalla: donde, tipo: 'js-' + e.tipo, nivel: 'grave', nombre: e.donde, familia: e.texto.slice(0, 160), detalle: e.texto });
    }
  }

  /** Revisa lo que hay ahora en los tres tamaños. */
  async revisar(donde, { foto = true, tams = ['normal', 'min', 'grande'] } = {}) {
    for (const t of tams) {
      if (!this.tam[t]) continue;
      this.enQue = `revisar «${donde}» (${t})`;
      await this.p.tam(...this.tam[t]);
      await espera(120);
      await this.p.js('__qa.quieto(900)');
      const mira = () => this.p.js(`__qa.revisar({fija:${!this.h.pagina}})`, 60_000);
      let ff = await mira();
      if (ff.length) { // con el PC cargado puede pillar algo a media aparición: solo cuenta lo que sigue ahí
        await espera(500); await this.p.js('__qa.quieto(1500)');
        const clave = (f) => `${f.tipo}|${f.familia}`, sigue = new Set((await mira()).map(clave));
        ff = ff.filter((f) => sigue.has(clave(f)));
      }
      const hay = ff.filter((f) => !(this.h.ignorar || []).some((r) => r.test(`${f.tipo} ${f.familia} ${f.nombre} ${f.detalle}`)));
      let img = null;
      if (foto && (t !== 'grande' || hay.some((f) => f.nivel === 'grave'))) img = this.inf.foto(this.h.id, donde, t, await this.p.foto());
      for (const f of hay) this.inf.fallo({ herramienta: this.h.id, pantalla: donde, tam: t, foto: img, ...f });
    }
    await this.p.tam(...this.tam.normal);
    await espera(60);
    this.errores(donde);
  }

  async ir(q) {
    await this.cargar(q.ini);
    for (const x of q.pasos) if (!await this.pulsar(x)) return false;
    return true;
  }

  /** Pulsa un elemento con el ratón de verdad. Devuelve qué ha pasado. */
  async pulsar(x) {
    this.enQue = `pulsar ${x.nombre}`;
    const pos = await this.p.js(`(() => {
      let e = document.querySelector(${JSON.stringify(x.ruta)});
      if (!e || __qa.familia(e) !== ${JSON.stringify(x.familia)}) e = [...document.querySelectorAll('*')].find((o) => __qa.familia(o) === ${JSON.stringify(x.familia)} && __qa.nombre(o) === ${JSON.stringify(x.nombre)} && __qa.visible(o));
      if (!e || !__qa.visible(e)) return null;
      __qa.acercar(e);
      const a = __qa.alcance(e, __qa.base), r = e.getBoundingClientRect();
      window.__qaEl = e;
      if (e.type === 'range') a.x = r.left + r.width * (+e.value > (+e.max + +e.min) / 2 ? .2 : .85); // a un sitio donde no esté ya
      return { x: a.x ?? r.left + r.width / 2, y: a.y ?? r.top + r.height / 2, tipo: e.tagName === 'INPUT' ? e.type : e.tagName.toLowerCase(), estado: a.estado };
    })()`);
    if (!pos) return null;
    // Lo que solo se enseña al pasar el ratón se enseña antes de medir.
    await this.p.mover(pos.x, pos.y);
    await this.p.js('__qa.reposo(130)');
    await this.p.js('__qa.efecto=0;__qa.n0=__qa.n;__qa.val0=__qa.valores();window.__qaAqui=1;__qa.foco=document.activeElement;__qa.scroll=[...document.querySelectorAll("*")].reduce((a,e)=>a+e.scrollTop+e.scrollLeft,0)');
    const d0 = this.p.dialogos.length;
    await this.p.clic(pos.x, pos.y);
    if (/^(text|search|password|email|url|tel|number|textarea)$/.test(pos.tipo)) await this.p.escribir(pos.tipo === 'number' ? '7' : 'Prueba');
    if (pos.tipo === 'select') { await this.p.escape(); await this.p.js(`(() => { const e = window.__qaEl; if (e.options.length > 1) { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } })()`); }
    await espera(60);
    await this.p.js('__qa.quieto(1200)');
    this.ex.clics++;
    if (process.env.QA_VER) console.log('clic', x.nombre, pos.estado);
    // Se ha ido a otra página: es un efecto. Si es de fuera, no hay nada nuestro que mirar.
    const va = await this.p.js('({ misma: !!window.__qaAqui, url: location.href })');
    if (!va.misma) return { efecto: 1, llamadas: [], fuera: !va.url.startsWith(this.url) };
    const dialogos = this.p.dialogos.length - d0;
    const r = await this.p.js(`({ efecto: __qa.efecto + (__qa.n - __qa.n0) + (__qa.valores() !== __qa.val0 ? 1 : 0), llamadas: __qa.llamadas.slice(-(__qa.n - __qa.n0) || 1e9).slice(-8), foco: document.activeElement !== __qa.foco && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName), scroll: Math.abs([...document.querySelectorAll("*")].reduce((a,e)=>a+e.scrollTop+e.scrollLeft,0) - __qa.scroll) > 2 })`);
    r.efecto += dialogos; // una pregunta o un aviso del navegador también es hacer algo
    return r;
  }

  /** Escape tiene que cerrar lo que se haya abierto encima. */
  async escape(q) {
    const antes = await this.p.js(`(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); for (let p = e; p && p !== document.body; p = p.parentElement) { const c = getComputedStyle(p); const r = p.getBoundingClientRect(); if (/fixed|absolute/.test(c.position) && r.width >= innerWidth * .8 && r.height >= innerHeight * .75 && !__qa.base.has(p)) return __qa.ruta(p); } return null; })()`);
    if (!antes) return;
    await this.p.escape();
    await this.p.js('__qa.quieto(1000)');
    const sigue = await this.p.js(`(() => { const e = document.querySelector(${JSON.stringify(antes)}); return !!e && __qa.visible(e) && getComputedStyle(e).pointerEvents !== 'none'; })()`);
    if (sigue && !(this.h.sinEscape || []).some((r) => r.test(antes + ' ' + q.nombre))) this.inf.fallo({ herramienta: this.h.id, pantalla: q.nombre, tipo: 'escape', nivel: 'medio', nombre: antes, familia: antes, detalle: 'Escape no cierra esta ventana' });
  }

  /** Pulsa cada elemento de una lista en la pantalla q y apunta los sitios nuevos. */
  async pulsarLista(q, lista) {
    let aqui = false;
    for (const x of lista) {
      if (!aqui && !await this.ir(q)) return;
      aqui = true;
      const pulsa = () => this.pulsar(x).catch((e) => ({ fallo: e.message }));
      const nada = (r) => r && !r.fallo && !r.efecto && !r.foco && !r.scroll && !x.activo && !(this.h.sinEfecto || []).some((re) => re.test(x.familia + ' ' + x.nombre));
      let r = await pulsa();
      if (nada(r) && await this.ir(q)) { // se repite desde cero: el clic pudo caer mientras la página se movía
        const r2 = await pulsa();
        if (r2 && !nada(r2)) { this.inf.nota(this.h.id, `«${x.nombre}» no respondió a la primera en «${q.nombre}»`); r = r2; }
      }
      this.errores(`${q.nombre} › ${x.nombre}`);
      if (!r) continue; // ya no está (la lista ha cambiado)
      if (r.fallo) { this.inf.fallo({ herramienta: this.h.id, pantalla: q.nombre, tipo: 'cuelgue', nivel: 'grave', nombre: x.nombre, familia: x.familia, detalle: `Al pulsarlo la página deja de responder: ${r.fallo}` }); await this.otra(); aqui = false; continue; }
      if (nada(r)) {
        this.inf.fallo({ herramienta: this.h.id, pantalla: q.nombre, tipo: 'no-hace-nada', nivel: 'grave', nombre: x.nombre, familia: x.familia, detalle: 'Se pulsa y no pasa nada' });
      }
      if (r.fuera) { this.p.sacaErrores(); aqui = false; continue; }
      const f = await this.p.js('__qa.firma()');
      if (parecido(q.firma, f) <= UMBRAL) this.ex.descubrir(q, x, f);
      if (r.efecto || parecido(q.firma, f) <= UMBRAL) aqui = false; // se vuelve a empezar limpio
    }
  }

  /** Con todo fallando, cada botón tiene que decir algo y no dejar promesas sin atender. */
  async pulsarConFallos(q, titulo) {
    
    const lista = await this.p.js('__qa.pulsables()');
    for (const x of lista) {
      const k = x.familia + '|' + x.texto;
      if (this.ex.probF.has(k)) continue;
      const iguales = [...this.ex.probF].filter((y) => y.startsWith(x.familia + '|')).length;
      if (iguales >= 14) continue;
      this.ex.probF.add(k);
      await this.p.js('__qa.fallar = true');
      const r = await this.pulsar(x).catch((e) => { if (/no contesta/.test(e.message)) { this.ex.probF.delete(k); throw e; } return null; }); // si se ha colgado, se repite desde cero
      this.errores(`${titulo} › ${q.nombre} › ${x.nombre}`);
      if (r && r.llamadas && r.efecto === r.llamadas.length && r.llamadas.some((l) => l.startsWith('go.') && !(this.h.calladas || []).includes(l.slice(3)))) {
        this.inf.fallo({ herramienta: this.h.id, pantalla: `${titulo} › ${q.nombre}`, tipo: 'fallo-callado', nivel: 'medio', nombre: x.nombre, familia: x.familia, detalle: `Falla ${r.llamadas.filter((l) => l.startsWith('go.')).join(', ')} y no se dice nada` });
      }
      const f = await this.p.js('__qa.firma()');
      if (r && (r.efecto || parecido(q.firma, f) < UMBRAL)) {
        await this.p.js('__qa.fallar = false');
        await this.cargar(q.ini);
        for (const y of q.pasos) if (!await this.pulsar(y)) return;
        this.p.sacaErrores();
      }
    }
  }
}

const UMBRAL = 0.93;

export class Explorador {
  /** h: { id, url, min:[w,h], normal:[w,h], grande:[w,h], preparar(p), ignorar:[RegExp], profundidad, maxPantallas } */
  // nav: un navegador, o varios si lo que se prueba guarda cosas y las pestañas se estorbarían.
  constructor(nav, h, informe, obreros = 4) { this.navs = [nav].flat(); this.h = h; this.inf = informe; this.obreros = obreros; this.pantallas = []; this.probados = new Set(); this.probF = new Set(); this.probM = new Set(); this.menusVistos = 0; this.clics = 0; this.cola = []; }

  descubrir(q, x, firma) {
    const { profundidad = 3, maxPantallas = 45 } = this.h;
    if (q.pasos.length >= (q.ini.profundidad ?? profundidad)) return;
    if (this.pantallas.some((o) => parecido(o.firma, firma) > UMBRAL)) return;
    if (this.pantallas.length >= maxPantallas) { if (!this.tope) this.inf.nota(this.h.id, `Hay más de ${maxPantallas} pantallas: las demás no se han mirado`); this.tope = true; return; }
    const n = { ini: q.ini, pasos: [...q.pasos, x], nombre: (q.pasos.length || q.ini.nombre ? q.nombre + ' › ' : '') + (x.nombre.match(/«(.+)»/)?.[1] || x.nombre), firma };
    this.pantallas.push(n);
    this.cola.unshift((o) => this.pantalla(o, n));
  }

  async pantalla(o, q) {
    if (!await o.ir(q)) { this.inf.nota(this.h.id, `No se ha podido volver a «${q.nombre}»`); return; }
    const lista = this.elegir(await o.p.js('__qa.pulsables()'));
    for (let i = 0; i < lista.length; i += 5) this.cola.push((w) => w.pulsarLista(q, lista.slice(i, i + 5)));
    await o.revisar(q.nombre);
    if (q.pasos.length) await o.escape(q);
  }

  /** Reparte la cola entre las pestañas hasta que no queda nada. */
  async repartir(modo = '') {
    let ocupados = 0;
    await Promise.all(Array.from({ length: this.obreros }, async (_, n) => {
      const o = new Obrero(this, modo, n);
      await o.nueva();
      for (;;) {
        const t = this.cola.shift();
        if (!t) { if (!ocupados) break; await espera(50); continue; }
        ocupados++;
        try { await t(o); } catch (e) {
          // Lo que no se ha podido mirar se cuenta: no es lo mismo que estar bien.
          const cuelga = /no contesta/.test(e.message), que = o.enQue || 'al empezar';
          if (t.otra) this.inf.fallo({ herramienta: this.h.id, pantalla: o.donde || que, nombre: que, familia: que, ...(cuelga ? { tipo: 'cuelgue', nivel: 'grave', detalle: `La página deja de responder, dos veces seguidas: ${e.message}` } : { tipo: 'sin-mirar', nivel: 'medio', detalle: e.message.split('\n')[0] }) });
          else { t.otra = true; this.cola.push(t); } // un atasco del PC no deja esa parte sin mirar
          await o.otra().catch(() => {}); }
        ocupados--;
      }
      await o.p.cerrar();
    }));
  }

  async explorar() {
    for (const ini of this.h.inicios || [{}]) this.cola.push(async (o) => {
      await o.cargar(ini);
      const nombre = ini.nombre || 'Al abrir';
      o.errores(nombre);
      const q = { ini, pasos: [], nombre, firma: await o.p.js('__qa.firma()') };
      this.pantallas.push(q);
      await this.pantalla(o, q);
    });
    await this.repartir();
  }

  /** Clic derecho en lo que se puede pulsar: los menús también se revisan. */
  async menus() {
    for (const q of [...this.pantallas]) this.cola.push(async (o) => {
      if (!await o.ir(q)) return;
      const xs = (await o.p.js('__qa.pulsables()')).filter((x, i, l) => l.findIndex((y) => y.familia === x.familia) === i && !this.probM.has(x.familia));
      let limpio = true;
      for (const x of xs) {
        this.probM.add(x.familia);
        if (!limpio && !await o.ir(q)) return;
        limpio = true;
        o.enQue = `botón derecho en ${x.nombre} de «${q.nombre}»`;
        const r = await o.p.js(`(() => { const e = document.querySelector(${JSON.stringify(x.ruta)}); if (!e || !__qa.visible(e)) return null; __qa.acercar(e); const a = __qa.alcance(e, __qa.base); __qa.menu = false; return a.x ? a : null; })()`);
        if (!r) continue;
        await o.p.clic(r.x, r.y, { boton: 'right' });
        await espera(80);
        await o.p.js('__qa.quieto(800)');
        const f = await o.p.js('__qa.firma()');
        if (parecido(q.firma, f) > 0.97) continue;
        limpio = false;
        const n = { ini: q.ini, pasos: q.pasos, nombre: `${q.nombre} › botón derecho en ${x.nombre}`, firma: f };
        await o.revisar(n.nombre, { tams: ['normal'] });
        this.menusVistos++;
      }
    });
    await this.repartir();
  }

  /** Vuelve a pasar por cada pantalla con los datos cambiados (textos largos, nada, todo fallando). */
  async variante(modo, titulo) {
    for (const q of this.pantallas) this.cola.push(async (o) => {
      const donde = `${titulo} › ${q.nombre}`;
      await o.cargar(q.ini);
      o.errores(`${titulo} › Al abrir`);
      o.donde = donde;
      if (modo === 'fallos') await o.p.js('__qa.fallar = true');
      for (const x of q.pasos) { if (!await o.pulsar(x)) return; o.errores(donde); }
      const veces = await o.p.js('(async () => { const a = __qa.n; await new Promise((r) => setTimeout(r, 600)); return __qa.n - a; })()');
      if (veces > 20) this.inf.fallo({ herramienta: this.h.id, pantalla: donde, tipo: 'bucle', nivel: 'grave', nombre: await o.p.js('__qa.llamadas.at(-1)'), familia: q.nombre, detalle: `Llama ${veces} veces en 0,6 s sin que nadie toque nada` });
      await o.revisar(donde, { tams: modo === 'largo' ? ['min'] : ['normal'] });
      if (modo === 'fallos') await o.pulsarConFallos(q, titulo);
    });
    await this.repartir(modo);
  }

  /** Pulsa todo lo que se ve antes de que lleguen los datos: nada puede dar un error. */
  async antesDeCargar() {
    for (const ini of this.h.inicios || [{}]) if (!ini.preparar) this.cola.push(async (o) => {
      const donde = `Antes de cargar › ${ini.nombre || 'Al abrir'}`;
      await o.p.tam(...this.h.normal);
      // Se apuntan todos al principio: si uno abre un menú o una ventana, los demás no se saltan.
      const abre = async () => {
        if (ini.url?.includes('#')) await o.p.ir('about:blank');
        await o.p.ir(o.url + (ini.url || ''));
        o.errores(donde);
        return o.p.js('(window.__qaTodos = __qa.pulsables().map((x) => [document.querySelector(x.ruta), x.nombre])).map((x) => x[1])');
      };
      let xs = await abre();
      for (let i = 0; i < xs.length; i++) {
        let sigue = await o.p.js(`(window.__qaTodos[${i}][0]?.click(), true)`).catch(() => false);
        await espera(30);
        sigue &&= await o.p.js('!!window.__qaTodos').catch(() => false);
        o.errores(`${donde} › ${xs[i]}`);
        this.clics++;
        if (!sigue) { await espera(300); xs = await abre(); } // ese botón recarga la página: se sigue por el siguiente
      }
      // Si el último clic ha recargado la página, se espera a que cargue la nueva.
      await o.p.js('__qa.cargado()').catch(async () => { await espera(300); await o.p.js('__qa.cargado()'); });
      o.errores(`${donde} › al llegar los datos`);
    });
    await this.repartir('lento');
  }

  /** Si algo falla dos veces porque se ha pulsado dos veces, se dice las dos; si falla solo, una. */
  async avisosRepetidos() {
    this.cola.push(async (o) => {
      await o.cargar(this.h.inicios?.[0]);
      const n = await o.p.js(`(async () => {
        if (!window.avisar) return null;
        const suyo = window.avisar; let n = 0; window.avisar = (t) => { if (/repetido/.test(t)) n++; };
        const falla = async (toca) => { await new Promise((r) => setTimeout(r, 30)); if (toca) document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise((r) => setTimeout(r, 30)); Promise.reject('Aviso repetido de prueba'); await new Promise((r) => setTimeout(r, 60)); };
        await falla(true); await falla(true); const dos = n; await falla(false); window.avisar = suyo; return [dos, n];
      })()`);
      o.p.sacaErrores();
      const pon = (detalle) => this.inf.fallo({ herramienta: this.h.id, pantalla: 'Todo falla', tipo: 'fallo-callado', nivel: 'grave', nombre: 'window.avisar', familia: 'comun.js', detalle });
      if (n && n[0] !== 2) pon('Si se pulsa otra vez un botón que falla, la segunda vez no se dice nada');
      if (n && n[1] !== n[0]) pon('Algo que falla solo repite el mismo aviso sin parar');
    });
    await this.repartir();
  }

  /** De cada familia de elementos iguales (filas de una lista) se prueban unos pocos. */
  elegir(lista) {
    const g = new Map();
    for (const x of lista) { if (!g.has(x.familia)) g.set(x.familia, []); g.get(x.familia).push(x); }
    const out = [];
    for (const [fam, xs] of g) {
      const max = this.h.porFamilia || 14;
      const quien = xs.length <= max ? xs : [...xs.slice(0, 3), xs[xs.length - 1]];
      for (const x of quien) {
        const k = fam + '|' + x.texto;
        if (this.probados.has(k)) continue;
        this.probados.add(k); out.push(x);
      }
    }
    return out;
  }
}
